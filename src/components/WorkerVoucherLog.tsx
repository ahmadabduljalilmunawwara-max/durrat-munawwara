import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  Archive,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  ExternalLink,
  FileDown,
  Loader2,
  Plus,
  Printer,
  Search,
  AlertCircle,
  X,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../App';
import { beginBusyActivity } from '../lib/activityTracker';
import { createAuditLogEntry } from '../lib/auditLog';
import {
  archiveWorkerVoucherAtomically,
  cancelWorkerVoucherAtomically,
  formatWorkerVoucherNumber,
  WorkerVoucherRecord,
  WorkerVoucherStatus,
} from '../lib/workerVouchers';
import {
  DEFAULT_COMPANY_ADDRESS,
  DEFAULT_COMPANY_PHONE,
  DEFAULT_COMPANY_WEBSITE,
  DEFAULT_HIJRI_OFFSET_DAYS,
  DEFAULT_PDF_MARGINS,
  DEFAULT_PRINT_COPY_LABELS,
  normalizeHijriOffsetDays,
  normalizePdfMargins,
  normalizePrintCopies,
  normalizePrintCopyLabels,
  PdfMargins,
} from '../lib/printSettings';
import { exportVoucherLegacyPDF, generateVoucherPDF } from '../lib/pdfGenerator';
import { extractVoucherBusNumbers } from '../lib/busAssignments';
import { toEnglishDigits } from '../lib/voucherValidation';

const PAGE_SIZE = 12;

type StatusFilter = 'all' | WorkerVoucherStatus;

interface WorkerVoucherLogProps {
  onNewWorkerVoucher?: () => void;
}

export function WorkerVoucherLog({ onNewWorkerVoucher }: WorkerVoucherLogProps) {
  const { user: authUser } = useAuth();

  const [vouchers, setVouchers] = useState<WorkerVoucherRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [currentPage, setCurrentPage] = useState(1);

  // Print settings from settings/app
  const [logoUrl, setLogoUrl] = useState<string>('/logo.png');
  const [pdfMargins, setPdfMargins] = useState<PdfMargins>({ ...DEFAULT_PDF_MARGINS });
  const [hijriOffsetDays, setHijriOffsetDays] = useState<number>(DEFAULT_HIJRI_OFFSET_DAYS);
  const [printCopies, setPrintCopies] = useState<number>(1);
  const [printCopyLabels, setPrintCopyLabels] = useState<string[]>([...DEFAULT_PRINT_COPY_LABELS]);
  const [companyAddress, setCompanyAddress] = useState<string>(DEFAULT_COMPANY_ADDRESS);
  const [companyWebsite, setCompanyWebsite] = useState<string>(DEFAULT_COMPANY_WEBSITE);
  const [companyPhone, setCompanyPhone] = useState<string>(DEFAULT_COMPANY_PHONE);

  // Action states
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);
  const [printAlert, setPrintAlert] = useState<{
    msg: string;
    blobUrl?: string;
    voucher?: WorkerVoucherRecord;
  } | null>(null);
  const [printingId, setPrintingId] = useState<string | null>(null);
  const [isLegacyExporting, setIsLegacyExporting] = useState(false);

  // Modals
  const [archiveTarget, setArchiveTarget] = useState<WorkerVoucherRecord | null>(null);
  const [isArchiving, setIsArchiving] = useState(false);

  const [cancelTarget, setCancelTarget] = useState<WorkerVoucherRecord | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);

  const actor = useMemo(() => {
    const uid = authUser?.uid || '';
    const name =
      (authUser?.receiptName || '').trim() ||
      (authUser?.displayName || '').trim() ||
      (authUser?.username || '').trim() ||
      'مستخدم';
    const role = authUser?.role || 'data_entry';
    return { uid, name, role };
  }, [authUser]);

  useEffect(() => {
    const q = query(collection(db, 'workerVouchers'), orderBy('timestamp', 'desc'));
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const list: WorkerVoucherRecord[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as Omit<WorkerVoucherRecord, 'id'>;
          const status: WorkerVoucherStatus =
            data.status === 'archived' || data.archived === true
              ? 'archived'
              : data.status === 'cancelled' || data.cancelled === true
              ? 'cancelled'
              : 'active';
          list.push({
            id: docSnap.id,
            ...data,
            type: 'workers',
            displayNumber:
              typeof data.displayNumber === 'string' && data.displayNumber.trim()
                ? data.displayNumber.trim()
                : formatWorkerVoucherNumber(data.voucherNumber),
            status,
          });
        });
        setVouchers(list);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        handleFirestoreError(err, OperationType.LIST, 'workerVouchers');
      }
    );

    const unsubSettings = onSnapshot(
      doc(db, 'settings', 'app'),
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          setLogoUrl(data.logoUrl || '/logo.png');
          setPdfMargins(normalizePdfMargins(data.pdfMargins));
          setHijriOffsetDays(normalizeHijriOffsetDays(data.hijriOffsetDays));
          setPrintCopies(normalizePrintCopies(data.printCopies));
          setPrintCopyLabels(normalizePrintCopyLabels(data.printCopyLabels));
          setCompanyAddress(
            typeof data.companyAddress === 'string' && data.companyAddress.trim()
              ? data.companyAddress.trim()
              : DEFAULT_COMPANY_ADDRESS
          );
          setCompanyWebsite(
            typeof data.companyWebsite === 'string' && data.companyWebsite.trim()
              ? data.companyWebsite.trim()
              : DEFAULT_COMPANY_WEBSITE
          );
          setCompanyPhone(
            typeof data.companyPhone === 'string' ? data.companyPhone.trim() : DEFAULT_COMPANY_PHONE
          );
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, 'settings/app')
    );

    return () => {
      unsub();
      unsubSettings();
    };
  }, []);

  const filteredVouchers = useMemo(() => {
    const rawSearch = toEnglishDigits(searchTerm).trim().toLowerCase();
    return vouchers.filter((v) => {
      if (statusFilter !== 'all' && v.status !== statusFilter) {
        return false;
      }
      if (!rawSearch) return true;

      const busNumbers = extractVoucherBusNumbers(v).join(' ').toLowerCase();
      const haystacks = [
        v.displayNumber || '',
        String(v.voucherNumber || ''),
        v.clientName || '',
        v.contractNumber || '',
        v.receiverName || '',
        v.receiverMobile || '',
        v.issuedByName || '',
        v.userName || '',
        busNumbers,
      ].map((s) => toEnglishDigits(s).toLowerCase());

      return haystacks.some((h) => h.includes(rawSearch));
    });
  }, [vouchers, searchTerm, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredVouchers.length / PAGE_SIZE));

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const pageItems = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredVouchers.slice(start, start + PAGE_SIZE);
  }, [filteredVouchers, currentPage]);

  const statusCounts = useMemo(() => {
    let active = 0;
    let archived = 0;
    let cancelled = 0;
    for (const v of vouchers) {
      if (v.status === 'active') active++;
      else if (v.status === 'archived') archived++;
      else if (v.status === 'cancelled') cancelled++;
    }
    return { all: vouchers.length, active, archived, cancelled };
  }, [vouchers]);

  const buildPrintPayload = (v: WorkerVoucherRecord) => ({
    ...v,
    mode: 'workers' as const,
    type: 'workers' as const,
    displayNumber: v.displayNumber || formatWorkerVoucherNumber(v.voucherNumber),
    logoUrl,
    pdfMargins,
    hijriOffsetDays,
    printCopies,
    printCopyLabels,
    companyAddress,
    companyWebsite,
    companyPhone,
  });

  const handleReprint = async (voucher: WorkerVoucherRecord) => {
    if (printingId) return;
    setPrintingId(voucher.id);
    setPrintAlert(null);
    setFeedback(null);
    const endBusy = beginBusyActivity();
    try {
      const res = await generateVoucherPDF(buildPrintPayload(voucher), {
        save: true,
        print: true,
      });
      if (actor.uid) {
        createAuditLogEntry({
          action: 'worker_voucher_reprint',
          targetPath: `workerVouchers/${voucher.id}`,
          summary: `إعادة طباعة سند نقل العمال ${voucher.displayNumber}`,
          metadata: {
            displayNumber: voucher.displayNumber,
          },
          performedByUid: actor.uid,
          performedByName: actor.name || 'المستخدم',
          performedByRole: actor.role || 'user',
        }).catch((logErr) => console.warn('Worker reprint auditLog error:', logErr));
      }
      if (res.status === 'popup_blocked') {
        setPrintAlert({
          msg: 'اسمح بالنوافذ المنبثقة لهذا الموقع ثم أعد المحاولة',
          blobUrl: res.blobUrl,
          voucher,
        });
      }
    } catch (err) {
      console.error('Worker voucher reprint error:', err);
      setPrintAlert({
        msg: 'تعذّر فتح نافذة الطباعة. يمكنك استخدام التصدير البديل كملف PDF.',
        voucher,
      });
    } finally {
      endBusy();
      setPrintingId(null);
    }
  };

  const handleLegacyExport = async (voucher: WorkerVoucherRecord) => {
    if (isLegacyExporting) return;
    setIsLegacyExporting(true);
    const endBusy = beginBusyActivity();
    try {
      await exportVoucherLegacyPDF(buildPrintPayload(voucher), { save: true });
    } catch (err) {
      console.error('Worker voucher legacy export error:', err);
      setFeedback({ type: 'error', msg: 'حدث خطأ أثناء التصدير البديل لملف PDF.' });
    } finally {
      endBusy();
      setIsLegacyExporting(false);
    }
  };

  const handleConfirmArchive = async () => {
    if (!archiveTarget || isArchiving) return;
    setIsArchiving(true);
    setFeedback(null);
    const endBusy = beginBusyActivity();
    try {
      const { releasedBusesCount } = await archiveWorkerVoucherAtomically(archiveTarget, actor);
      setFeedback({
        type: 'success',
        msg: `تمت أرشفة السند ${archiveTarget.displayNumber} وتحرير ${releasedBusesCount} حافلة بنجاح`,
      });
      setArchiveTarget(null);
    } catch (err: any) {
      console.error('Worker voucher archive error:', err);
      setFeedback({
        type: 'error',
        msg: err?.message || 'تعذرت أرشفة السند، حاول مرة أخرى.',
      });
    } finally {
      endBusy();
      setIsArchiving(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget || isCancelling) return;
    const trimmed = cancelReason.trim();
    if (trimmed.length < 5) {
      setCancelError('يجب كتابة سبب الإلغاء (5 أحرف على الأقل)');
      return;
    }

    setIsCancelling(true);
    setCancelError('');
    setFeedback(null);
    const endBusy = beginBusyActivity();
    try {
      const { releasedBusesCount } = await cancelWorkerVoucherAtomically(
        cancelTarget,
        trimmed,
        actor
      );
      setFeedback({
        type: 'success',
        msg: `تم إلغاء السند ${cancelTarget.displayNumber} وتحرير ${releasedBusesCount} حافلة بنجاح`,
      });
      setCancelTarget(null);
      setCancelReason('');
    } catch (err: any) {
      console.error('Worker voucher cancel error:', err);
      setCancelError(err?.message || 'تعذر إلغاء السند، حاول مرة أخرى.');
    } finally {
      endBusy();
      setIsCancelling(false);
    }
  };

  const renderStatusBadge = (status: WorkerVoucherStatus) => {
    if (status === 'active') {
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
          نشط
        </span>
      );
    }
    if (status === 'archived') {
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
          مؤرشف
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-bold bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800">
        ملغى
      </span>
    );
  };

  const formatRowDate = (v: WorkerVoucherRecord): string => {
    const raw = toEnglishDigits(v.customDate || v.dateKey || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      const [y, m, d] = raw.split('-');
      return `${d}/${m}/${y}`;
    }
    if (v.timestamp) {
      const parsed = new Date(v.timestamp);
      if (!Number.isNaN(parsed.getTime())) {
        const dd = String(parsed.getDate()).padStart(2, '0');
        const mm = String(parsed.getMonth() + 1).padStart(2, '0');
        return `${dd}/${mm}/${parsed.getFullYear()}`;
      }
    }
    return '—';
  };

  return (
    <div className="w-full max-w-6xl mx-auto px-[var(--space-2)] sm:px-[var(--space-4)] pt-[var(--space-1)] sm:pt-[var(--space-2)] pb-[var(--space-6)] space-y-[var(--space-5)]">
      {/* Header Card */}
      <div className="bg-[var(--surface)] rounded-3xl border border-[var(--border)] shadow-xs p-[var(--space-5)] sm:p-[var(--space-7)] relative overflow-hidden">
        <div className="absolute top-0 right-0 left-0 h-1 bg-[var(--primary)]" />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-[var(--space-4)]">
          <div className="flex items-center gap-[var(--space-4)]">
            <div className="w-12 h-12 bg-[var(--navy)] rounded-2xl flex items-center justify-center text-white shadow-sm shrink-0 border border-slate-700/40">
              <ClipboardList size={24} className="text-[var(--gold)]" />
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-[var(--text)]">
                سجل سندات العمال
              </h2>
              <p className="text-xs sm:text-sm font-medium text-[var(--text-secondary)] mt-1">
                عرض، إعادة طباعة، أرشفة، أو إلغاء سندات استلام حافلات نقل العمال
              </p>
            </div>
          </div>

          {onNewWorkerVoucher && (
            <button
              type="button"
              onClick={onNewWorkerVoucher}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[var(--btn-primary)] hover:bg-[var(--btn-primary-hover)] text-white font-bold text-sm shadow-sm transition-colors cursor-pointer shrink-0"
            >
              <Plus size={18} />
              <span>سند نقل عمال جديد</span>
            </button>
          )}
        </div>

        {/* Search & Status Filters */}
        <div className="mt-[var(--space-6)] flex flex-col lg:flex-row items-stretch lg:items-center gap-[var(--space-3)]">
          <div className="relative flex-1">
            <Search
              size={18}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none"
            />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="ابحث برقم السند (W-1)، اسم العميل، المستلم، رقم العقد، أو رقم الحافلة..."
              className="w-full pr-11 pl-4 py-3 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-2xl text-sm font-semibold text-[var(--text)] outline-none focus:bg-[var(--surface)] focus:border-[var(--primary)] focus:ring-4 focus:ring-blue-500/15 transition-all"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: 'all', label: 'الكل', count: statusCounts.all },
                { key: 'active', label: 'نشط', count: statusCounts.active },
                { key: 'archived', label: 'مؤرشف', count: statusCounts.archived },
                { key: 'cancelled', label: 'ملغى', count: statusCounts.cancelled },
              ] as { key: StatusFilter; label: string; count: number }[]
            ).map((f) => {
              const active = statusFilter === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setStatusFilter(f.key)}
                  className={`px-3.5 py-2.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer flex items-center gap-1.5 ${
                    active
                      ? 'bg-[var(--primary)] text-white border-[var(--primary)] shadow-xs'
                      : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border-[var(--border)] hover:border-[var(--primary)] hover:text-[var(--text)]'
                  }`}
                >
                  <span>{f.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] tabular-nums ${
                      active ? 'bg-white/20 text-white' : 'bg-[var(--surface)] text-[var(--text-muted)]'
                    }`}
                  >
                    {f.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      <AnimatePresence>
        {feedback && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className={`p-4 rounded-2xl border flex items-center justify-between gap-3 text-sm font-bold ${
              feedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === 'success' ? (
                <CheckCircle2 size={18} className="shrink-0" />
              ) : (
                <AlertCircle size={18} className="shrink-0" />
              )}
              <span>{feedback.msg}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="إغلاق"
              className="p-1 opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X size={16} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Print Alert Banner */}
      {printAlert && (
        <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 font-bold text-[var(--gold-text)]">
            <AlertCircle size={16} className="shrink-0" />
            <span>{printAlert.msg}</span>
          </div>
          <div className="flex items-center gap-2">
            {printAlert.blobUrl && (
              <a
                href={printAlert.blobUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--btn-primary)] text-white font-bold"
              >
                <ExternalLink size={13} />
                <span>فتح السند في تبويب جديد</span>
              </a>
            )}
            {printAlert.voucher && (
              <button
                type="button"
                disabled={isLegacyExporting}
                onClick={() => handleLegacyExport(printAlert.voucher!)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] font-bold cursor-pointer"
              >
                <FileDown size={13} />
                <span>تصدير بديل</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setPrintAlert(null)}
              aria-label="إغلاق"
              className="p-1 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Table Card */}
      <div className="bg-[var(--surface)] rounded-3xl border border-[var(--border)] shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3 text-[var(--text-secondary)]">
            <Loader2 size={28} className="animate-spin text-[var(--primary)]" />
            <span className="text-sm font-bold">جاري تحميل سندات نقل العمال...</span>
          </div>
        ) : pageItems.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-2">
            <ClipboardList size={38} className="mx-auto text-[var(--text-muted)] opacity-60" />
            <p className="text-base font-extrabold text-[var(--text)]">
              لا توجد سندات مطابقة للعرض
            </p>
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              {vouchers.length === 0
                ? 'لم يتم إصدار أي سندات لنقل العمال حتى الآن.'
                : 'جرّب تغيير عبارة البحث أو عامل التصفية.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-[var(--surface-subtle)] border-b border-[var(--border)] text-xs font-extrabold text-[var(--text-secondary)]">
                  <th className="py-3.5 px-4 whitespace-nowrap">رقم السند</th>
                  <th className="py-3.5 px-4 whitespace-nowrap">التاريخ</th>
                  <th className="py-3.5 px-4">العميل</th>
                  <th className="py-3.5 px-4 text-center whitespace-nowrap">عدد الحافلات</th>
                  <th className="py-3.5 px-4 text-center whitespace-nowrap">الحالة</th>
                  <th className="py-3.5 px-4 whitespace-nowrap">من أصدره</th>
                  <th className="py-3.5 px-4 text-center whitespace-nowrap">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] text-sm">
                {pageItems.map((v) => {
                  const busesCount =
                    Array.isArray(v.buses) && v.buses.length > 0
                      ? v.buses.length
                      : Number(v.busesQuantity) || (v.busNumber ? 1 : 0);
                  const issuerDisplay = v.issuedByName || v.userName || '—';

                  return (
                    <tr
                      key={v.id}
                      className="hover:bg-[var(--surface-subtle)]/60 transition-colors"
                    >
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          dir="ltr"
                          style={{ unicodeBidi: 'isolate' }}
                          className="font-mono font-extrabold text-[var(--primary)] tabular-nums"
                        >
                          {v.displayNumber}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap font-semibold text-[var(--text)] tabular-nums">
                        <span dir="ltr" style={{ unicodeBidi: 'isolate' }}>
                          {formatRowDate(v)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-[var(--text)]">{v.clientName || '—'}</div>
                        {v.contractNumber && (
                          <div className="text-[11px] font-medium text-[var(--text-secondary)] mt-0.5 tabular-nums">
                            عقد/اتفاقية:{' '}
                            <span dir="ltr" style={{ unicodeBidi: 'isolate' }}>
                              {v.contractNumber}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-center whitespace-nowrap font-extrabold text-[var(--text)] tabular-nums">
                        {busesCount}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <div className="flex flex-col items-center gap-1">
                          {renderStatusBadge(v.status)}
                          {v.status === 'cancelled' && v.cancelReason && (
                            <span
                              title={v.cancelReason}
                              className="text-[11px] text-red-600 dark:text-red-400 font-medium max-w-[180px] truncate"
                            >
                              {v.cancelReason}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap font-semibold text-[var(--text-secondary)]">
                        {issuerDisplay}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-center gap-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleReprint(v)}
                            disabled={printingId === v.id}
                            title="إعادة طباعة السند"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-[var(--primary)] border border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {printingId === v.id ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : (
                              <Printer size={14} />
                            )}
                            <span>طباعة</span>
                          </button>

                          {v.status === 'active' && (
                            <>
                              <button
                                type="button"
                                onClick={() => setArchiveTarget(v)}
                                title="أرشفة السند وتحرير حافلاته"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold transition-colors cursor-pointer"
                              >
                                <Archive size={14} />
                                <span>أرشفة</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setCancelTarget(v);
                                  setCancelReason('');
                                  setCancelError('');
                                }}
                                title="إلغاء السند مع ذكر السبب وتحرير حافلاته"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 hover:bg-red-100 dark:hover:bg-red-900/60 text-xs font-bold transition-colors cursor-pointer"
                              >
                                <Ban size={14} />
                                <span>إلغاء</span>
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {!loading && filteredVouchers.length > PAGE_SIZE && (
          <div className="px-5 py-4 border-t border-[var(--border)] bg-[var(--surface-subtle)]/50 flex items-center justify-between gap-3 text-xs font-bold text-[var(--text-secondary)]">
            <span className="tabular-nums">
              عرض {(currentPage - 1) * PAGE_SIZE + 1} –{' '}
              {Math.min(currentPage * PAGE_SIZE, filteredVouchers.length)} من{' '}
              {filteredVouchers.length}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] hover:border-[var(--primary)] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronRight size={15} />
                <span>السابق</span>
              </button>
              <span className="px-2 tabular-nums text-[var(--text)]">
                {currentPage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] hover:border-[var(--primary)] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                <span>التالي</span>
                <ChevronLeft size={15} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Archive Confirmation Modal */}
      <AnimatePresence>
        {archiveTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-md bg-[var(--surface)] border border-[var(--border)] rounded-3xl p-6 shadow-2xl space-y-5"
            >
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-blue-50 dark:bg-blue-950/60 text-[var(--primary)] flex items-center justify-center shrink-0">
                  <Archive size={22} />
                </div>
                <div>
                  <h3 className="text-lg font-extrabold text-[var(--text)]">
                    تأكيد أرشفة السند{' '}
                    <span dir="ltr" style={{ unicodeBidi: 'isolate' }}>
                      {archiveTarget.displayNumber}
                    </span>
                  </h3>
                  <p className="text-xs font-medium text-[var(--text-secondary)]">
                    {archiveTarget.clientName}
                  </p>
                </div>
              </div>

              <p className="text-sm font-semibold text-[var(--text)] leading-relaxed">
                عند أرشفة هذا السند سيتم تحرير{' '}
                <span className="font-extrabold text-[var(--primary)] tabular-nums">
                  {extractVoucherBusNumbers(archiveTarget).length}
                </span>{' '}
                حافلة مرتبطة به فوراً وإتاحتها لسندات أخرى، ولن يمكن التراجع عن الأرشفة.
              </p>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={isArchiving}
                  onClick={() => setArchiveTarget(null)}
                  className="px-4 py-2.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] text-sm font-bold text-[var(--text)] cursor-pointer disabled:opacity-50"
                >
                  تراجع
                </button>
                <button
                  type="button"
                  disabled={isArchiving}
                  onClick={handleConfirmArchive}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--btn-primary)] hover:bg-[var(--btn-primary-hover)] text-white text-sm font-bold cursor-pointer disabled:opacity-60"
                >
                  {isArchiving && <Loader2 size={16} className="animate-spin" />}
                  <span>تأكيد الأرشفة</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Cancel Modal with Mandatory Reason */}
      <AnimatePresence>
        {cancelTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-md bg-[var(--surface)] border border-[var(--border)] rounded-3xl p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-red-50 dark:bg-red-950/60 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                  <Ban size={22} />
                </div>
                <div>
                  <h3 className="text-lg font-extrabold text-[var(--text)]">
                    إلغاء السند{' '}
                    <span dir="ltr" style={{ unicodeBidi: 'isolate' }}>
                      {cancelTarget.displayNumber}
                    </span>
                  </h3>
                  <p className="text-xs font-medium text-[var(--text-secondary)]">
                    {cancelTarget.clientName}
                  </p>
                </div>
              </div>

              <p className="text-xs font-semibold text-[var(--text-secondary)] leading-relaxed">
                سيبقى السند محفوظاً في السجل بحالة "ملغى"، وسيتم تحرير{' '}
                <span className="font-extrabold text-[var(--text)] tabular-nums">
                  {extractVoucherBusNumbers(cancelTarget).length}
                </span>{' '}
                حافلة مرتبطة به فوراً.
              </p>

              <div className="space-y-2">
                <label className="block text-xs font-bold text-[var(--text)]">
                  سبب الإلغاء <span className="text-red-500">*</span> (5 أحرف على الأقل)
                </label>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={cancelReason}
                  onChange={(e) => {
                    setCancelReason(e.target.value);
                    if (e.target.value.trim().length >= 5) {
                      setCancelError('');
                    }
                  }}
                  placeholder="اكتب سبب إلغاء هذا السند..."
                  className="w-full px-4 py-3 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-2xl text-sm font-semibold text-[var(--text)] outline-none focus:bg-[var(--surface)] focus:border-red-500 focus:ring-4 focus:ring-red-500/15 resize-none"
                />
                {cancelError && (
                  <p className="text-xs font-bold text-red-600 dark:text-red-400 flex items-center gap-1">
                    <AlertCircle size={13} className="shrink-0" />
                    <span>{cancelError}</span>
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={() => {
                    setCancelTarget(null);
                    setCancelReason('');
                    setCancelError('');
                  }}
                  className="px-4 py-2.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] text-sm font-bold text-[var(--text)] cursor-pointer disabled:opacity-50"
                >
                  تراجع
                </button>
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={handleConfirmCancel}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold cursor-pointer disabled:opacity-60"
                >
                  {isCancelling && <Loader2 size={16} className="animate-spin" />}
                  <span>تأكيد الإلغاء</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
