import React, { useState, useEffect, useContext } from 'react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { collection, doc, onSnapshot, query, updateDoc, serverTimestamp } from 'firebase/firestore';
import {
  UserPlus,
  User,
  Search,
  Save,
  Loader2,
  Crown,
  UserCog,
  UserCircle,
  Users,
  Pencil,
  X,
  Ban,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import { UserRole, AuthContext } from '../App';
import { format } from 'date-fns';
import { MAX_RECEIPT_NAME_LENGTH, sanitizeReceiptName } from '../lib/issuerName';

export function UsersManagement() {
  const { user: currentUser } = useContext(AuthContext);
  const [users, setUsers] = useState<any[]>([]);
  const [filter, setFilter] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [receiptModalUser, setReceiptModalUser] = useState<any | null>(null);
  const [receiptNameInput, setReceiptNameInput] = useState('');
  const [isSavingReceiptName, setIsSavingReceiptName] = useState(false);

  const isGM = currentUser?.role === 'general_manager';

  const openReceiptNameModal = (targetUser: any) => {
    if (!isGM) return;
    setReceiptModalUser(targetUser);
    setReceiptNameInput(sanitizeReceiptName(targetUser?.receiptName || ''));
  };

  const closeReceiptNameModal = () => {
    if (isSavingReceiptName) return;
    setReceiptModalUser(null);
    setReceiptNameInput('');
  };

  const handleSaveReceiptName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isGM || !receiptModalUser) return;
    const cleaned = sanitizeReceiptName(receiptNameInput);
    setIsSavingReceiptName(true);
    try {
      const userRef = doc(db, 'app_users', receiptModalUser.id);
      await updateDoc(userRef, {
        receiptName: cleaned,
        updatedAt: serverTimestamp(),
      });
      setReceiptModalUser(null);
      setReceiptNameInput('');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `app_users/${receiptModalUser.id}`);
    } finally {
      setIsSavingReceiptName(false);
    }
  };

  useEffect(() => {
    if (!receiptModalUser) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSavingReceiptName) {
        setReceiptModalUser(null);
        setReceiptNameInput('');
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [receiptModalUser, isSavingReceiptName]);

  const handleRoleUpdate = async (userId: string, newRole: UserRole) => {
    if (!isGM) return;
    setIsSaving(true);
    try {
      const userRef = doc(db, 'app_users', userId);
      await updateDoc(userRef, {
        role: newRole,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `app_users/${userId}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleWorkerVoucherAccessToggle = async (userId: string, enabled: boolean) => {
    if (!isGM) return;
    setIsSaving(true);
    try {
      const userRef = doc(db, 'app_users', userId);
      await updateDoc(userRef, {
        canIssueWorkerVouchers: enabled,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `app_users/${userId}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleActiveToggle = async (userId: string, nextActive: boolean) => {
    if (!isGM) return;
    const targetUser = users.find((u) => u.id === userId);
    if (targetUser?.role === 'general_manager' || userId === currentUser?.uid) {
      return;
    }
    setIsSaving(true);
    try {
      const userRef = doc(db, 'app_users', userId);
      await updateDoc(userRef, {
        active: nextActive,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `app_users/${userId}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleNameUpdate = async (userId: string) => {
    if (!isGM || !editingName.trim()) return;
    setIsSaving(true);
    try {
      const userRef = doc(db, 'app_users', userId);
      await updateDoc(userRef, {
        displayName: editingName.trim(),
        updatedAt: serverTimestamp(),
      });
      setEditingUserId(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `app_users/${userId}`);
    } finally {
      setIsSaving(false);
    }
  };

  useEffect(() => {
    if (!isGM) return;
    const q = query(collection(db, 'app_users'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const allUsers = snapshot.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }));
        allUsers.sort((a: any, b: any) => {
          if (a.role === 'pending' && b.role !== 'pending') return -1;
          if (a.role !== 'pending' && b.role === 'pending') return 1;
          const aActive = a.active !== false;
          const bActive = b.active !== false;
          if (aActive && !bActive) return -1;
          if (!aActive && bActive) return 1;
          const nameA = a.displayName || a.email || a.id || '';
          const nameB = b.displayName || b.email || b.id || '';
          return nameA.localeCompare(nameB, 'ar');
        });
        setUsers(allUsers);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'app_users');
      }
    );
    return () => unsubscribe();
  }, [isGM]);

  const normalizedFilter = filter.trim().toLowerCase();
  const filteredUsers = users.filter(
    (u) =>
      String(u.email || '').toLowerCase().includes(normalizedFilter) ||
      String(u.displayName || '').toLowerCase().includes(normalizedFilter) ||
      String(u.receiptName || '').toLowerCase().includes(normalizedFilter)
  );

  const pendingUsers = filteredUsers.filter((u) => u.role === 'pending' && u.active !== false);
  const activeUsers = filteredUsers.filter((u) => u.role !== 'pending' && u.active !== false);
  const disabledUsers = filteredUsers.filter((u) => u.active === false);

  const formatUserDate = (dateVal: any) => {
    if (!dateVal) return '';
    try {
      if (typeof dateVal?.toDate === 'function') {
        return format(dateVal.toDate(), 'yyyy/MM/dd HH:mm');
      }
      if (dateVal?.seconds) {
        return format(new Date(dateVal.seconds * 1000), 'yyyy/MM/dd HH:mm');
      }
      const d = new Date(dateVal);
      if (!isNaN(d.getTime())) {
        return format(d, 'yyyy/MM/dd HH:mm');
      }
    } catch (e) {
      console.error('Date formatting error:', e);
    }
    return '';
  };

  const UserCard = ({ u }: any) => {
    const formattedUpdateDate = formatUserDate(u.updatedAt);
    const isAccountActive = u.active !== false;
    const isTargetGM = u.role === 'general_manager';
    const isSelf = u.id === currentUser?.uid;
    const initialsSource = (u.displayName || u.email || '?').trim();

    return (
      <div
        className={`group flex flex-col sm:flex-row sm:items-center justify-between gap-[var(--space-4)] p-[var(--space-4)] lg:p-[var(--space-6)] border rounded-[1.5rem] transition-all ${
          !isAccountActive
            ? 'bg-red-50/50 dark:bg-red-950/20 border-red-200 dark:border-red-900/70 opacity-90'
            : u.role === 'pending'
            ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-800/70 hover:bg-amber-50 dark:hover:bg-amber-950/40 hover:shadow-md'
            : 'bg-[var(--surface-subtle)] border-[var(--border)] hover:bg-[var(--surface)] hover:shadow-md'
        }`}
      >
        <div className="flex items-start sm:items-center gap-[var(--space-4)] min-w-0">
          {u.photoURL ? (
            <img
              src={u.photoURL}
              alt={u.displayName || u.email || 'مستخدم'}
              className="w-12 h-12 rounded-2xl object-cover border border-[var(--border)] shrink-0 shadow-sm"
            />
          ) : (
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center font-bold text-lg shadow-sm shrink-0 ${
                !isAccountActive
                  ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300 border border-red-200 dark:border-red-800'
                  : u.role === 'general_manager'
                  ? 'bg-[var(--gold)] text-[#0F172A]'
                  : u.role === 'supervisor'
                  ? 'bg-[var(--btn-primary)] text-white'
                  : u.role === 'pending'
                  ? 'bg-[var(--surface)] text-[var(--gold-text)] border-2 border-amber-300 dark:border-amber-700'
                  : 'bg-[var(--surface)] text-[var(--text-secondary)] border border-[var(--border)]'
              }`}
            >
              {initialsSource[0]?.toUpperCase() || '?'}
            </div>
          )}

          <div className="min-w-0">
            <div className="flex items-center gap-[var(--space-2)] flex-wrap mb-[var(--space-1)]">
              {editingUserId === u.id ? (
                <div className="flex items-center gap-[var(--space-2)]">
                  <input
                    type="text"
                    value={editingName}
                    onChange={(e) => setEditingName(e.target.value)}
                    autoFocus
                    className="px-[var(--space-2)] py-[var(--space-1)] bg-[var(--surface)] text-[var(--text)] border border-[var(--primary)] rounded-lg text-sm font-bold focus:ring-2 focus:ring-blue-500/20 outline-none"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleNameUpdate(u.id);
                      if (e.key === 'Escape') setEditingUserId(null);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => handleNameUpdate(u.id)}
                    disabled={isSaving}
                    className="p-[var(--space-2)] bg-[var(--btn-primary)] text-white rounded-lg hover:bg-[var(--btn-primary-hover)] transition-colors cursor-pointer"
                  >
                    <Save size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingUserId(null)}
                    className="p-[var(--space-2)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border)] rounded-lg hover:bg-[var(--surface)] transition-colors cursor-pointer"
                  >
                    <span className="text-[13px] font-bold">إلغاء</span>
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-[var(--space-2)]">
                  <h3 className="font-black text-[var(--text)] leading-none truncate">
                    {u.displayName || u.email || 'مستخدم'}
                  </h3>
                  {!isAccountActive && (
                    <span className="text-[13px] bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300 border border-red-200 dark:border-red-800 px-[var(--space-2)] py-[var(--space-1)] rounded-full font-extrabold">
                      معطّل
                    </span>
                  )}
                  {isGM && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingUserId(u.id);
                        setEditingName(u.displayName || '');
                      }}
                      title="تعديل الاسم"
                      className="p-[var(--space-1)] text-[var(--text-muted)] hover:text-[var(--primary)] transition-colors opacity-0 group-hover:opacity-100 cursor-pointer"
                    >
                      <UserCog size={14} />
                    </button>
                  )}
                </div>
              )}

              <div className="group/role relative">
                {isGM && !isTargetGM ? (
                  <select
                    value={u.role}
                    onChange={(e) => handleRoleUpdate(u.id, e.target.value as UserRole)}
                    disabled={isSaving}
                    className={`text-[13px] px-[var(--space-2)] py-[var(--space-1)] rounded-full font-bold bg-[var(--surface)] border border-[var(--border)] focus:ring-2 focus:ring-blue-500/20 outline-none cursor-pointer hover:border-[var(--primary)] transition-all font-sans disabled:opacity-50 ${
                      u.role === 'pending'
                        ? 'text-[var(--gold-text)] border-amber-300 dark:border-amber-700'
                        : u.role === 'rejected'
                        ? 'text-[var(--danger)] border-red-300 dark:border-red-700'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <option value="pending">قيد الانتظار</option>
                    <option value="data_entry">مدخل بيانات</option>
                    <option value="supervisor">مشرف</option>
                    <option value="rejected">مرفوض</option>
                  </select>
                ) : (
                  <span
                    className={`text-[13px] px-[var(--space-3)] py-[var(--space-1)] rounded-full font-bold ${
                      u.role === 'general_manager'
                        ? 'bg-amber-100 text-[#B45309] dark:bg-amber-900/40 dark:text-[#FBBF24]'
                        : u.role === 'supervisor'
                        ? 'bg-blue-50 text-[#1D4ED8] dark:bg-blue-900/40 dark:text-[#93C5FD]'
                        : u.role === 'pending'
                        ? 'bg-amber-50 text-[var(--gold-text)] dark:bg-amber-950/40'
                        : u.role === 'rejected'
                        ? 'bg-red-50 text-[var(--danger)] dark:bg-red-950/40'
                        : 'bg-[var(--surface)] text-[var(--text-secondary)] border border-[var(--border)]'
                    }`}
                  >
                    {u.role === 'general_manager'
                      ? 'المدير العام'
                      : u.role === 'supervisor'
                      ? 'مشرف'
                      : u.role === 'pending'
                      ? 'قيد الانتظار'
                      : u.role === 'rejected'
                      ? 'مرفوض'
                      : 'مدخل بيانات'}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-[var(--space-2)] mb-[var(--space-1)] text-[13px]">
              <span className="font-semibold text-[var(--text-secondary)]">
                يظهر في السند:{' '}
                {sanitizeReceiptName(u.receiptName) ? (
                  <span className="font-extrabold text-[var(--text)]">
                    {sanitizeReceiptName(u.receiptName)}
                  </span>
                ) : (
                  <span className="font-bold text-amber-600 dark:text-amber-400">
                    لم يُحدد بعد
                  </span>
                )}
              </span>
              {isGM && (
                <button
                  type="button"
                  onClick={() => openReceiptNameModal(u)}
                  title="تعديل الاسم الظاهر في السند"
                  aria-label="تعديل الاسم الظاهر في السند"
                  className="p-[var(--space-1)] rounded-lg text-[var(--text-muted)] hover:text-[var(--primary)] hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors cursor-pointer"
                >
                  <Pencil size={13} />
                </button>
              )}
            </div>

            <div className="flex items-center gap-[var(--space-2)] flex-wrap">
              <span dir="ltr" className="text-[13px] font-bold text-[var(--text-muted)] tracking-wide">
                {u.email || '—'}
              </span>
              <span className="text-[var(--text-muted)] text-[13px] font-bold">·</span>
              <span className="text-[13px] bg-blue-50 dark:bg-blue-950/40 text-[var(--primary)] px-[var(--space-2)] py-[var(--space-1)] rounded-full font-bold">
                Google Auth
              </span>
              {formattedUpdateDate && (
                <>
                  <span className="text-[var(--text-muted)] text-[13px] font-bold">·</span>
                  <span className="text-[13px] text-[var(--text-muted)] font-medium border-b border-[var(--border)]">
                    تحديث: {formattedUpdateDate}
                  </span>
                </>
              )}
            </div>

            {isGM && (
              <div className="mt-[var(--space-2)]">
                <label className="inline-flex items-center gap-[var(--space-2)] px-[var(--space-3)] py-[var(--space-1)] rounded-xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--primary)] transition-colors cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={u.canIssueWorkerVouchers === true}
                    disabled={isSaving}
                    onChange={(e) => handleWorkerVoucherAccessToggle(u.id, e.target.checked)}
                    className="w-4 h-4 rounded accent-[var(--primary)] cursor-pointer disabled:opacity-50"
                  />
                  <span className="text-[13px] font-bold text-[var(--text)]">سندات نقل العمال</span>
                </label>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-[var(--space-2)] shrink-0">
          {isGM && !isTargetGM && !isSelf && (
            <button
              type="button"
              disabled={isSaving}
              onClick={() => handleActiveToggle(u.id, !isAccountActive)}
              className={`px-[var(--space-4)] py-[var(--space-2)] min-h-[42px] rounded-xl font-bold text-[13px] inline-flex items-center gap-[var(--space-2)] border transition-all cursor-pointer disabled:opacity-50 ${
                isAccountActive
                  ? 'bg-red-50 dark:bg-red-950/40 text-[var(--danger)] border-red-200 dark:border-red-800 hover:bg-red-100 dark:hover:bg-red-950/70'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 text-[var(--success)] border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-950/70'
              }`}
              title={isAccountActive ? 'تعطيل الحساب' : 'تفعيل الحساب'}
            >
              {isAccountActive ? <Ban size={15} /> : <CheckCircle2 size={15} />}
              <span>{isAccountActive ? 'تعطيل الحساب' : 'تفعيل الحساب'}</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  const stats = {
    total: users.length,
    gm: users.filter((u) => u.role === 'general_manager').length,
    supervisor: users.filter((u) => u.role === 'supervisor' && u.active !== false).length,
    dataEntry: users.filter((u) => u.role === 'data_entry' && u.active !== false).length,
    pending: users.filter((u) => u.role === 'pending' && u.active !== false).length,
  };

  return (
    <div className="w-full p-0 space-y-[var(--space-4)]">
      {/* User Summary Stats */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-[var(--space-4)]">
        <div className="bg-[var(--surface)] p-[var(--space-4)] lg:p-[var(--space-6)] rounded-2xl border border-[var(--border)] shadow-2xs transition-all hover:shadow-sm">
          <div className="flex items-center gap-[var(--space-3)] mb-[var(--space-3)]">
            <div className="w-8 h-8 bg-[var(--navy)] dark:bg-slate-700 dark:ring-1 dark:ring-slate-500/60 text-white rounded-xl flex items-center justify-center">
              <Users size={16} />
            </div>
            <span className="text-[13px] font-bold text-[var(--text-secondary)]">الإجمالي</span>
          </div>
          <div className="text-3xl font-extrabold text-[var(--text)] tabular-nums">{stats.total}</div>
          <div className="text-[13px] font-medium text-[var(--text-muted)] mt-[var(--space-1)]">مستخدم مسجل</div>
        </div>

        <div className="bg-[var(--surface)] p-[var(--space-4)] lg:p-[var(--space-6)] rounded-2xl border border-[var(--border)] shadow-2xs transition-all hover:shadow-sm">
          <div className="flex items-center gap-[var(--space-3)] mb-[var(--space-3)]">
            <div className="w-8 h-8 bg-[var(--gold)] text-[#0F172A] rounded-xl flex items-center justify-center">
              <Crown size={16} />
            </div>
            <span className="text-[13px] font-bold text-[var(--gold-text)]">المدراء</span>
          </div>
          <div className="text-3xl font-extrabold text-[var(--text)] tabular-nums">{stats.gm}</div>
          <div className="text-[13px] font-medium text-[var(--text-muted)] mt-[var(--space-1)]">مدير عام</div>
        </div>

        <div className="bg-[var(--surface)] p-[var(--space-4)] lg:p-[var(--space-6)] rounded-2xl border border-[var(--border)] shadow-2xs transition-all hover:shadow-sm">
          <div className="flex items-center gap-[var(--space-3)] mb-[var(--space-3)]">
            <div className="w-8 h-8 bg-[var(--navy)] dark:bg-slate-700 dark:ring-1 dark:ring-slate-500/60 text-[var(--gold)] rounded-xl flex items-center justify-center">
              <UserCog size={16} />
            </div>
            <span className="text-[13px] font-bold text-[var(--primary)]">المشرفين</span>
          </div>
          <div className="text-3xl font-extrabold text-[var(--text)] tabular-nums">{stats.supervisor}</div>
          <div className="text-[13px] font-medium text-[var(--text-muted)] mt-[var(--space-1)]">مشرف نشط</div>
        </div>

        <div className="bg-[var(--surface)] p-[var(--space-4)] lg:p-[var(--space-6)] rounded-2xl border border-[var(--border)] shadow-2xs transition-all hover:shadow-sm">
          <div className="flex items-center gap-[var(--space-3)] mb-[var(--space-3)]">
            <div className="w-8 h-8 bg-[var(--btn-primary)] text-white rounded-xl flex items-center justify-center">
              <UserCircle size={16} />
            </div>
            <span className="text-[13px] font-bold text-[var(--primary)]">المدخلين</span>
          </div>
          <div className="text-3xl font-extrabold text-[var(--text)] tabular-nums">{stats.dataEntry}</div>
          <div className="text-[13px] font-medium text-[var(--text-muted)] mt-[var(--space-1)]">مدخل بيانات</div>
        </div>

        <div className="bg-[var(--surface)] p-[var(--space-4)] lg:p-[var(--space-6)] rounded-2xl border border-amber-300 dark:border-amber-800/80 shadow-2xs transition-all hover:shadow-sm">
          <div className="flex items-center gap-[var(--space-3)] mb-[var(--space-3)]">
            <div className="w-8 h-8 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-[var(--gold-text)] rounded-xl flex items-center justify-center">
              <UserPlus size={16} />
            </div>
            <span className="text-[13px] font-bold text-[var(--gold-text)]">الانتظار</span>
          </div>
          <div className="text-3xl font-extrabold text-[var(--gold-text)] tabular-nums">{stats.pending}</div>
          <div className="text-[13px] font-medium text-[var(--text-muted)] mt-[var(--space-1)]">بانتظار الموافقة</div>
        </div>
      </div>

      {/* Policy Notice */}
      <div className="bg-[var(--surface)] rounded-2xl p-[var(--space-4)] lg:p-[var(--space-5)] border border-[var(--border)] shadow-2xs flex items-start gap-[var(--space-3)]">
        <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200/70 dark:border-blue-800 text-[var(--primary)] flex items-center justify-center shrink-0">
          <ShieldCheck size={20} />
        </div>
        <div className="text-[13px] sm:text-sm font-semibold text-[var(--text-secondary)] leading-relaxed">
          <p className="font-extrabold text-[var(--text)] mb-0.5">
            الدخول المعتمد عبر حسابات Google فقط
          </p>
          <p>
            عند تسجيل دخول أي موظف جديد بحساب Google يظهر هنا ضمن قائمة "بانتظار الموافقة"، ويمكن للمدير العام اعتماده وتحديد دوره واسمه الظاهر في السند أو تعطيل/تفعيل الحساب في أي وقت دون حذفه.
          </p>
        </div>
      </div>

      <div className="bg-[var(--surface)] rounded-[2rem] p-[var(--space-4)] lg:p-[var(--space-8)] shadow-sm border border-[var(--border)]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-[var(--space-4)] mb-[var(--space-6)]">
          <h3 className="text-xl font-extrabold text-[var(--text)]">قائمة المستخدمين</h3>
          <div className="relative">
            <Search className="absolute left-[var(--space-4)] top-1/2 -translate-y-1/2 text-[var(--text-muted)]" size={18} />
            <input
              type="text"
              placeholder="بحث عن مستخدم..."
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="pl-[var(--space-12)] pr-[var(--space-5)] py-[var(--space-3)] bg-[var(--surface-subtle)] border border-[var(--border)] rounded-xl focus:bg-[var(--surface)] focus:border-[var(--primary)] outline-none w-full md:w-72 transition-all text-sm font-semibold text-[var(--text)]"
            />
          </div>
        </div>

        <div className="space-y-[var(--space-6)]">
          {pendingUsers.length > 0 && (
            <div className="space-y-[var(--space-3)]">
              <div className="flex items-center gap-[var(--space-2)] px-[var(--space-1)] text-[var(--gold-text)]">
                <UserPlus size={17} />
                <span className="text-[13px] font-extrabold">بانتظار الموافقة ({pendingUsers.length})</span>
              </div>
              <div className="space-y-[var(--space-3)]">
                {pendingUsers.map((u) => (
                  <UserCard key={u.id} u={u} />
                ))}
              </div>
            </div>
          )}

          {activeUsers.length > 0 && (
            <div className="space-y-[var(--space-3)]">
              {(pendingUsers.length > 0 || disabledUsers.length > 0) && (
                <div className="flex items-center gap-[var(--space-2)] px-[var(--space-1)] text-[var(--text-secondary)] mt-[var(--space-2)]">
                  <User size={17} />
                  <span className="text-[13px] font-extrabold">المستخدمون المفعّلون ({activeUsers.length})</span>
                </div>
              )}
              <div className="space-y-[var(--space-3)]">
                {activeUsers.map((u) => (
                  <UserCard key={u.id} u={u} />
                ))}
              </div>
            </div>
          )}

          {disabledUsers.length > 0 && (
            <div className="space-y-[var(--space-3)]">
              <div className="flex items-center gap-[var(--space-2)] px-[var(--space-1)] text-[var(--danger)] mt-[var(--space-2)]">
                <Ban size={17} />
                <span className="text-[13px] font-extrabold">الحسابات المعطّلة ({disabledUsers.length})</span>
              </div>
              <div className="space-y-[var(--space-3)]">
                {disabledUsers.map((u) => (
                  <UserCard key={u.id} u={u} />
                ))}
              </div>
            </div>
          )}

          {filteredUsers.length === 0 && (
            <div className="py-[var(--space-16)] text-center border-2 border-dashed border-[var(--border)] rounded-2xl">
              <User size={42} className="mx-auto text-[var(--text-muted)] mb-[var(--space-3)]" />
              <p className="text-[var(--text-secondary)] font-semibold text-sm">لم يتم العثور على مستخدمين</p>
            </div>
          )}
        </div>
      </div>

      {/* Edit Receipt Name Modal (General Manager Only) */}
      {isGM && receiptModalUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-[var(--space-4)]"
          dir="rtl"
          onClick={closeReceiptNameModal}
        >
          <div
            className="w-full max-w-md bg-[var(--surface)] rounded-[1.75rem] border border-[var(--border)] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-[var(--space-6)] py-[var(--space-4)] border-b border-[var(--border)] bg-[var(--surface-subtle)] flex items-center justify-between gap-[var(--space-3)]">
              <div className="flex items-center gap-[var(--space-3)] min-w-0">
                <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200/80 dark:border-blue-800 text-[var(--primary)] flex items-center justify-center shrink-0">
                  <Pencil size={16} />
                </div>
                <div className="min-w-0">
                  <h4 className="text-sm font-black text-[var(--text)] truncate">
                    الاسم الظاهر في السند
                  </h4>
                  <p className="text-[13px] font-bold text-[var(--text-muted)] truncate">
                    {receiptModalUser.displayName || receiptModalUser.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeReceiptNameModal}
                disabled={isSavingReceiptName}
                aria-label="إغلاق"
                className="w-8 h-8 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer disabled:opacity-50"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveReceiptName} className="p-[var(--space-6)] space-y-[var(--space-4)]">
              <div>
                <div className="flex items-center justify-between mb-[var(--space-2)]">
                  <label
                    htmlFor="receipt-name-input"
                    className="block text-[13px] font-bold text-[var(--text-secondary)]"
                  >
                    الاسم الظاهر في السند
                  </label>
                  <span className="text-[13px] font-bold text-[var(--text-muted)] tabular-nums" dir="ltr">
                    {receiptNameInput.trim().length}/{MAX_RECEIPT_NAME_LENGTH}
                  </span>
                </div>
                <input
                  id="receipt-name-input"
                  type="text"
                  autoFocus
                  maxLength={MAX_RECEIPT_NAME_LENGTH}
                  value={receiptNameInput}
                  onChange={(e) => setReceiptNameInput(e.target.value.slice(0, MAX_RECEIPT_NAME_LENGTH))}
                  placeholder="مثال: أحمد عبدالجليل"
                  className="w-full px-[var(--space-4)] py-[var(--space-3)] bg-[var(--surface-subtle)] border border-[var(--border)] rounded-xl focus:bg-[var(--surface)] focus:ring-4 focus:ring-blue-500/10 focus:border-[var(--primary)] outline-none transition-all font-bold text-sm text-[var(--text)]"
                />
                <p className="mt-[var(--space-2)] text-[13px] font-semibold text-[var(--text-muted)] leading-relaxed">
                  هذا الاسم سيُطبع في السندات التي يصدرها هذا المستخدم
                </p>
              </div>

              <div className="flex items-center justify-end gap-[var(--space-3)] pt-[var(--space-2)]">
                <button
                  type="button"
                  onClick={closeReceiptNameModal}
                  disabled={isSavingReceiptName}
                  className="px-[var(--space-5)] py-[var(--space-2)] rounded-xl bg-[var(--surface-subtle)] hover:bg-[var(--border)] border border-[var(--border)] text-[13px] font-bold text-[var(--text-secondary)] transition-colors cursor-pointer disabled:opacity-50"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isSavingReceiptName}
                  className="px-[var(--space-5)] py-[var(--space-2)] rounded-xl bg-[var(--btn-primary)] hover:bg-[var(--btn-primary-hover)] text-white text-[13px] font-bold flex items-center gap-[var(--space-2)] transition-colors shadow-sm cursor-pointer disabled:opacity-60"
                >
                  {isSavingReceiptName ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Save size={14} className="text-[var(--gold)]" />
                  )}
                  <span>حفظ</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
