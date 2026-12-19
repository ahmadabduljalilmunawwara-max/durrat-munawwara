import {
  doc,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from './firebase';
import { createAuditLogEntry } from './auditLog';
import { extractVoucherBusNumbers } from './busAssignments';

// ============================================================================
// إعداد بادئة ترقيم سندات نقل العمال (قابلة للتعديل من هنا فقط)
// ============================================================================
export const WORKER_VOUCHER_PREFIX = 'W';

export function formatWorkerVoucherNumber(voucherNumber: number | string | null | undefined): string {
  const clean = String(voucherNumber ?? '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .trim();
  if (!clean) return '';
  if (clean.startsWith(`${WORKER_VOUCHER_PREFIX}-`)) {
    return clean;
  }
  const num = Number(clean);
  if (Number.isFinite(num) && num > 0) {
    return `${WORKER_VOUCHER_PREFIX}-${Math.trunc(num)}`;
  }
  return `${WORKER_VOUCHER_PREFIX}-${clean}`;
}

export type WorkerVoucherStatus = 'active' | 'archived' | 'cancelled';

export interface WorkerVoucherBusItem {
  busNumber: string;
  driverName: string;
  busType: string;
  driverPhone: string;
  notes?: string;
}

export interface WorkerVoucherRecord {
  id: string;
  type: 'workers';
  voucherNumber: number;
  displayNumber: string;
  clientName: string;
  contractNumber?: string;
  busesQuantity: string;
  busNumber: string;
  driverName: string;
  driverPhone: string;
  busType: string;
  buses: WorkerVoucherBusItem[];
  timestamp: string;
  hijriDate: string;
  customDate: string;
  dateKey: string;
  eventTime: string;
  directionFrom: string;
  directionTo: string;
  loadingLocation: string;
  notes: string;
  receiverName: string;
  receiverMobile: string;
  receiverId: string;
  deviceName?: string;
  userId: string;
  userName: string;
  issuedByName: string;
  issuedByUid: string;
  status: WorkerVoucherStatus;
  archived: boolean;
  archivedAt?: string;
  archivedBy?: string;
  cancelled?: boolean;
  cancelledAt?: string;
  cancelledBy?: string;
  cancelReason?: string;
  updatedAt?: string;
}

export interface WorkerAuditActor {
  uid: string;
  name: string;
  role: string;
}

async function tryLogWorkerAudit(
  actor: WorkerAuditActor | undefined,
  params: {
    action: string;
    targetPath: string;
    summary: string;
    reason?: string;
    metadata?: Record<string, string | number | boolean>;
  }
): Promise<void> {
  if (!actor?.uid) return;
  if (actor.role !== 'general_manager' && actor.role !== 'admin') return;
  try {
    await createAuditLogEntry({
      action: params.action,
      targetPath: params.targetPath,
      summary: params.summary,
      reason: params.reason,
      metadata: params.metadata,
      performedByUid: actor.uid,
      performedByName: actor.name || 'المستخدم',
      performedByRole: actor.role,
    });
  } catch (err) {
    console.warn('Worker voucher auditLog skipped:', err);
  }
}

export async function archiveWorkerVoucherAtomically(
  voucher: WorkerVoucherRecord,
  actor: WorkerAuditActor
): Promise<{ releasedBusesCount: number }> {
  const voucherRef = doc(db, 'workerVouchers', voucher.id);
  const busNumbers = extractVoucherBusNumbers(voucher);
  const nowIso = new Date().toISOString();
  let releasedBusesCount = 0;

  await runTransaction(db, async (transaction) => {
    const voucherSnap = await transaction.get(voucherRef);
    if (!voucherSnap.exists()) {
      throw new Error('السند غير موجود في قاعدة البيانات');
    }
    const currentData = voucherSnap.data();
    if (currentData.status !== 'active') {
      throw new Error('لا يمكن أرشفة هذا السند لأنه غير نشط');
    }

    const busRefs = busNumbers.map((b) => doc(db, 'busAssignments', b));
    const busSnaps = await Promise.all(busRefs.map((ref) => transaction.get(ref)));

    transaction.update(voucherRef, {
      status: 'archived',
      archived: true,
      archivedAt: nowIso,
      archivedBy: actor.name || 'مستخدم',
      updatedAt: nowIso,
    });

    for (let i = 0; i < busNumbers.length; i++) {
      const snap = busSnaps[i];
      if (snap.exists()) {
        const data = snap.data();
        if (data.status === 'active' && data.voucherId === voucher.id) {
          transaction.update(busRefs[i], {
            status: 'released',
            releasedAt: serverTimestamp(),
            releaseReason: 'archived',
          });
          releasedBusesCount++;
        }
      }
    }
  });

  await tryLogWorkerAudit(actor, {
    action: 'worker_voucher_archive',
    targetPath: `workerVouchers/${voucher.id}`,
    summary: `أرشفة سند نقل العمال ${voucher.displayNumber} (${voucher.clientName}) وتحرير ${releasedBusesCount} حافلة`,
    metadata: {
      displayNumber: voucher.displayNumber,
      releasedBusesCount,
    },
  });

  return { releasedBusesCount };
}

export async function cancelWorkerVoucherAtomically(
  voucher: WorkerVoucherRecord,
  reason: string,
  actor: WorkerAuditActor
): Promise<{ releasedBusesCount: number }> {
  const trimmedReason = reason.trim();
  if (trimmedReason.length < 5) {
    throw new Error('يجب إدخال سبب الإلغاء (5 أحرف على الأقل)');
  }

  const voucherRef = doc(db, 'workerVouchers', voucher.id);
  const busNumbers = extractVoucherBusNumbers(voucher);
  const nowIso = new Date().toISOString();
  let releasedBusesCount = 0;

  await runTransaction(db, async (transaction) => {
    const voucherSnap = await transaction.get(voucherRef);
    if (!voucherSnap.exists()) {
      throw new Error('السند غير موجود في قاعدة البيانات');
    }
    const currentData = voucherSnap.data();
    if (currentData.status !== 'active') {
      throw new Error('لا يمكن إلغاء هذا السند لأنه غير نشط');
    }

    const busRefs = busNumbers.map((b) => doc(db, 'busAssignments', b));
    const busSnaps = await Promise.all(busRefs.map((ref) => transaction.get(ref)));

    transaction.update(voucherRef, {
      status: 'cancelled',
      cancelled: true,
      cancelledAt: nowIso,
      cancelledBy: actor.name || 'مستخدم',
      cancelReason: trimmedReason.slice(0, 500),
      updatedAt: nowIso,
    });

    for (let i = 0; i < busNumbers.length; i++) {
      const snap = busSnaps[i];
      if (snap.exists()) {
        const data = snap.data();
        if (data.status === 'active' && data.voucherId === voucher.id) {
          transaction.update(busRefs[i], {
            status: 'released',
            releasedAt: serverTimestamp(),
            releaseReason: 'cancelled',
          });
          releasedBusesCount++;
        }
      }
    }
  });

  await tryLogWorkerAudit(actor, {
    action: 'worker_voucher_cancel',
    targetPath: `workerVouchers/${voucher.id}`,
    summary: `إلغاء سند نقل العمال ${voucher.displayNumber} (${voucher.clientName}) وتحرير ${releasedBusesCount} حافلة`,
    reason: trimmedReason,
    metadata: {
      displayNumber: voucher.displayNumber,
      releasedBusesCount,
    },
  });

  return { releasedBusesCount };
}
