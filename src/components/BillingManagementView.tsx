import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  CreditCard,
  Gift,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useI18n } from '../lib/i18n';
import type {
  BillingSettings,
  PromoAllowedRole,
  PromoCode,
  SubscriptionOrder,
  UserProfile,
} from '../types';

interface BillingManagementViewProps {
  users: UserProfile[];
  realtimeTick: number;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export const BillingManagementView: React.FC<BillingManagementViewProps> = ({
  users,
  realtimeTick,
  onRefresh,
  onNotify,
}) => {
  const { lang } = useI18n();
  const ar = lang === 'ar';
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<BillingSettings>({
    instapay_handle: '',
    instapay_link: '',
    instapay_account_name: 'Campfire Education',
    teacher_annual_fee_per_student: 500,
    teacher_min_students: 20,
    parent_annual_fee: 1000,
    currency: 'EGP',
  });
  const [instapayHandle, setInstapayHandle] = useState('');
  const [instapayLink, setInstapayLink] = useState('');
  const [instapayAccountName, setInstapayAccountName] = useState('Campfire Education');
  const [savingSettings, setSavingSettings] = useState(false);

  const [promoCodes, setPromoCodes] = useState<PromoCode[]>([]);
  const [orders, setOrders] = useState<SubscriptionOrder[]>([]);

  // Promo generator state
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [promoDurationType, setPromoDurationType] = useState<'timed' | 'lifetime'>('timed');
  const [promoDurationDays, setPromoDurationDays] = useState<number>(30);
  const [promoRoles, setPromoRoles] = useState<PromoAllowedRole[]>(['teacher', 'parent', 'student']);
  const [promoMaxUses, setPromoMaxUses] = useState<number>(1);
  const [promoGiftNote, setPromoGiftNote] = useState('');
  const [creatingPromo, setCreatingPromo] = useState(false);

  // Direct waiver directory state
  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'teacher' | 'parent' | 'student'>('all');
  const [timedWaiverDays, setTimedWaiverDays] = useState<number>(30);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const data = await apiRequest<{
        settings: BillingSettings;
        promo_codes: PromoCode[];
        orders: SubscriptionOrder[];
      }>('/api/owner/billing/overview');
      setSettings(data.settings);
      setInstapayHandle(data.settings.instapay_handle || '');
      setInstapayLink(data.settings.instapay_link || '');
      setInstapayAccountName(data.settings.instapay_account_name || 'Campfire Education');
      setPromoCodes(data.promo_codes || []);
      setOrders(data.orders || []);
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر تحميل بيانات الفوترة.' : 'Could not load billing data.'), 'error');
    } finally {
      setLoading(false);
    }
  }, [ar, onNotify]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview, realtimeTick]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await apiRequest<{ settings: BillingSettings }>('/api/owner/billing/settings', {
        method: 'PUT',
        body: JSON.stringify({
          instapay_handle: instapayHandle,
          instapay_link: instapayLink,
          instapay_account_name: instapayAccountName,
        }),
      });
      setSettings(res.settings);
      onNotify(ar ? 'تم حفظ إعدادات حساب إنستاباي!' : 'InstaPay account settings saved!', 'success');
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر حفظ إعدادات إنستاباي.' : 'Could not save InstaPay settings.'), 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (promoRoles.length === 0) {
      onNotify(ar ? 'اختر دوراً واحداً على الأقل (معلم، ولي أمر، أو طالب).' : 'Select at least one role (Teacher, Parent, or Student).', 'error');
      return;
    }
    setCreatingPromo(true);
    try {
      const res = await apiRequest<{ promo: PromoCode }>('/api/owner/billing/promo-codes', {
        method: 'POST',
        body: JSON.stringify({
          code: promoCodeInput.trim() || undefined,
          duration_type: promoDurationType,
          duration_days: promoDurationType === 'timed' ? promoDurationDays : null,
          allowed_roles: promoRoles,
          max_uses: promoMaxUses,
          gift_note: promoGiftNote.trim() || undefined,
        }),
      });
      setPromoCodes((prev) => [res.promo, ...prev]);
      setPromoCodeInput('');
      setPromoGiftNote('');
      onNotify(ar ? `تم إنشاء كود هدية ${res.promo.code}!` : `Created gift promo code ${res.promo.code}!`, 'success');
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر إنشاء كود الخصم.' : 'Could not create promo code.'), 'error');
    } finally {
      setCreatingPromo(false);
    }
  };

  const handleTogglePromo = async (promo: PromoCode) => {
    try {
      const res = await apiRequest<{ promo: PromoCode }>(`/api/owner/billing/promo-codes/${promo.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !promo.active }),
      });
      setPromoCodes((prev) => prev.map((p) => (p.id === promo.id ? res.promo : p)));
      onNotify(
        ar
          ? `تم ${res.promo.active ? 'تفعيل' : 'إيقاف'} الكود ${promo.code}.`
          : `Promo code ${promo.code} ${res.promo.active ? 'enabled' : 'paused'}.`,
        'info',
      );
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر تحديث كود الخصم.' : 'Could not update promo code.'), 'error');
    }
  };

  const handleDeletePromo = async (promo: PromoCode) => {
    try {
      await apiRequest(`/api/owner/billing/promo-codes/${promo.id}`, { method: 'DELETE' });
      setPromoCodes((prev) => prev.filter((p) => p.id !== promo.id));
      onNotify(ar ? `تم حذف الكود ${promo.code}.` : `Deleted promo code ${promo.code}.`, 'info');
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر حذف كود الخصم.' : 'Could not delete promo code.'), 'error');
    }
  };

  const handleVerifyOrder = async (orderId: string, decision: 'approve' | 'reject') => {
    setBusyOrderId(orderId);
    try {
      const res = await apiRequest<{ order: SubscriptionOrder }>(`/api/owner/billing/orders/${orderId}/verify`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      onNotify(
        decision === 'approve'
          ? ar ? 'تم قبول دفعة إنستاباي وتفعيل الحساب!' : 'InstaPay payment approved and account activated!'
          : ar ? 'تم رفض الطلب.' : 'Order marked as rejected.',
        decision === 'approve' ? 'success' : 'info',
      );
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر تحديث الطلب.' : 'Could not update order.'), 'error');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleWaiveUser = async (
    target: UserProfile,
    waived: boolean,
    durationDays?: number | null,
  ) => {
    setBusyUserId(target.id);
    try {
      await apiRequest(`/api/users/${target.id}/waive`, {
        method: 'PATCH',
        body: JSON.stringify({
          waived,
          ...(waived && durationDays ? { duration_days: durationDays } : {}),
        }),
      });
      onNotify(
        waived
          ? durationDays
            ? ar
              ? `تم إعفاء ${target.full_name} من الرسوم لمدة ${durationDays} يوماً.`
              : `Removed subscription fee for ${target.full_name} for ${durationDays} days.`
            : ar
              ? `تم إعفاء ${target.full_name} من الرسوم مدى الحياة.`
              : `Removed subscription fee for ${target.full_name} (lifetime).`
          : ar
            ? `تمت استعادة الرسوم القياسية لحساب ${target.full_name}.`
            : `Restored standard fee status for ${target.full_name}.`,
        'success',
      );
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر تحديث الإعفاء من الرسوم.' : 'Could not update fee waiver.'), 'error');
    } finally {
      setBusyUserId(null);
    }
  };

  const copyCode = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify(ar ? `تم نسخ ${label}!` : `${label} copied!`, 'success');
    } catch {
      onNotify(ar ? `تعذر نسخ ${label}.` : `Could not copy ${label.toLowerCase()}.`, 'error');
    }
  };

  const roleLabel = (role: string) => {
    if (!ar) return role;
    if (role === 'teacher') return 'معلم';
    if (role === 'parent') return 'ولي أمر';
    if (role === 'student') return 'طالب';
    return role;
  };

  const toggleRoleSelection = (role: PromoAllowedRole) => {
    setPromoRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role],
    );
  };

  const eligibleUsers = users.filter((u) => {
    if (u.role !== 'teacher' && u.role !== 'parent' && u.role !== 'student') return false;
    if (roleFilter !== 'all' && u.role !== roleFilter) return false;
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      u.full_name.toLowerCase().includes(q) ||
      (u.email || '').toLowerCase().includes(q) ||
      (u.username || '').toLowerCase().includes(q) ||
      (u.school_name || '').toLowerCase().includes(q)
    );
  });

  const pendingOrdersCount = orders.filter((o) => o.status === 'pending_verification').length;
  const waivedUsersCount = users.filter(
    (u) => (u.role === 'teacher' || u.role === 'parent' || u.role === 'student') && u.subscription_waived,
  ).length;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">
          {ar ? 'الاشتراكات وإنستاباي وأكواد الهدايا' : 'Subscriptions, InstaPay & Gift Promo Codes'}
        </h2>
        <p className="mt-0.5 text-sm text-slate-600 break-words">
          {ar
            ? 'اربط حساب إنستاباي، واعتمد الاشتراكات الواردة، وأزل الرسوم للمعلمين وأولياء الأمور والطلاب، وأنشئ أكواد هدايا مؤقتة أو مدى الحياة.'
            : 'Link your InstaPay account, approve incoming subscriptions, remove fees for Teachers, Parents, or Students, and generate timed or lifetime gift promo codes.'}
        </p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">{ar ? 'باقة المعلم' : 'Teacher Plan'}</p>
          <p className="mt-1 font-mono-num text-lg font-bold text-slate-900">
            {settings.teacher_annual_fee_per_student} {settings.currency}/{ar ? 'طالب' : 'student'}
          </p>
          <p className="text-[11px] text-slate-500">
            {ar ? `الحد الأدنى ${settings.teacher_min_students} طالب/سنة` : `Min ${settings.teacher_min_students} students/yr`}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">{ar ? 'باقة ولي الأمر' : 'Parent Plan'}</p>
          <p className="mt-1 font-mono-num text-lg font-bold text-slate-900">
            {settings.parent_annual_fee.toLocaleString()} {settings.currency}/{ar ? 'سنة' : 'yr'}
          </p>
          <p className="text-[11px] text-slate-500">{ar ? 'لطالب واحد سنوياً' : 'For 1 student annually'}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">{ar ? 'طلبات إنستاباي المعلقة' : 'Pending InstaPay Orders'}</p>
          <p className="mt-1 font-mono-num text-2xl font-bold text-amber-600">{pendingOrdersCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">{ar ? 'الحسابات المعفاة من الرسوم' : 'Fee-Waived Accounts'}</p>
          <p className="mt-1 font-mono-num text-2xl font-bold text-emerald-700">{waivedUsersCount}</p>
        </div>
      </div>

      {/* Top Grid: InstaPay Config + Gift Promo Code Generator */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* InstaPay Account Settings */}
        <form
          onSubmit={handleSaveSettings}
          className="space-y-3.5 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5"
        >
          <div className="flex items-center gap-2 text-base font-bold text-slate-900">
            <CreditCard className="h-4 w-4 text-blue-700" />
            {ar ? 'ربط حساب إنستاباي' : 'Link Your InstaPay Account'}
          </div>
          <p className="text-xs text-slate-500">
            {ar
              ? 'يظهر في شاشة الاشتراك حتى يعرف أولياء الأمور والمعلمون حساب التحويل الصحيح.'
              : 'Shown on the landing Subscribe screen so Parents and Teachers know exactly where to send annual InstaPay transfers.'}
          </p>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {ar ? 'اسم المستفيد / العرض' : 'Beneficiary / Display Name'}
            </label>
            <input
              type="text"
              dir="auto"
              placeholder={ar ? 'مثال: Campfire Education / أحمد حسن' : 'e.g. Campfire Education / Ahmed Hassan'}
              value={instapayAccountName}
              onChange={(e) => setInstapayAccountName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {ar ? 'عنوان إنستاباي / الهاتف / IPA' : 'InstaPay Address / Phone / IPA Handle'}
            </label>
            <input
              type="text"
              dir="ltr"
              placeholder="e.g. myaccount@instapay or 010xxxxxxxx"
              value={instapayHandle}
              onChange={(e) => setInstapayHandle(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {ar ? 'رابط الدفع عبر إنستاباي (اختياري)' : 'InstaPay Payment Link (optional)'}
            </label>
            <input
              type="url"
              dir="ltr"
              placeholder="https://ipn.eg/S/..."
              value={instapayLink}
              onChange={(e) => setInstapayLink(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={savingSettings}
            className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
          >
            {savingSettings ? (ar ? 'جارٍ حفظ بيانات إنستاباي…' : 'Saving InstaPay Details…') : ar ? 'حفظ حساب إنستاباي' : 'Save InstaPay Account'}
          </button>
        </form>

        {/* Generate Gift Promo Code */}
        <form
          onSubmit={handleCreatePromo}
          className="space-y-3.5 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7"
        >
          <div className="flex items-center gap-2 text-base font-bold text-slate-900">
            <Gift className="h-4 w-4 text-amber-600" />
            {ar ? 'إنشاء كود هدية (مؤقت أو مدى الحياة)' : 'Generate Gift Promo Code (Timed or Lifetime)'}
          </div>
          <p className="text-xs text-slate-500">
            {ar
              ? 'أزل رسوم الاشتراك لمدة محددة أو مدى الحياة، وشارك الأكواد كهدايا للمعلمين أو أولياء الأمور أو الطلاب.'
              : 'Remove subscription fees for a specific duration or for lifetime. Share generated codes as gifts with Teachers, Parents, or Students.'}
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {ar ? 'الكود (اتركه فارغاً للتوليد التلقائي)' : 'Code (leave blank to auto-generate)'}
              </label>
              <input
                type="text"
                dir="ltr"
                placeholder="e.g. GIFT2026"
                value={promoCodeInput}
                onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono uppercase focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {ar ? 'مدة الإعفاء من الرسوم' : 'Fee Removal Duration'}
              </label>
              <select
                value={promoDurationType}
                onChange={(e) => setPromoDurationType(e.target.value as 'timed' | 'lifetime')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="timed">{ar ? 'مدة محددة (بالأيام)' : 'Specific Time (Days)'}</option>
                <option value="lifetime">{ar ? 'مجاني مدى الحياة' : 'Lifetime Free'}</option>
              </select>
            </div>

            {promoDurationType === 'timed' ? (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {ar ? 'الأيام المجانية' : 'Free Days'}
                </label>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  value={promoDurationDays}
                  onChange={(e) => setPromoDurationDays(Math.max(1, Number(e.target.value) || 30))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {ar ? 'مدة الوصول' : 'Access Length'}
                </label>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">
                  {ar ? 'وصول مدى الحياة (لا ينتهي)' : 'Lifetime Access (Never Expires)'}
                </div>
              </div>
            )}
          </div>

          {promoDurationType === 'timed' && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="font-semibold text-slate-500">{ar ? 'اختيارات سريعة:' : 'Quick presets:'}</span>
              {[7, 30, 90, 180, 365].map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setPromoDurationDays(days)}
                  className={`rounded-md border px-2 py-0.5 font-semibold cursor-pointer ${
                    promoDurationDays === days
                      ? 'border-teal-600 bg-teal-600 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {days === 365 ? (ar ? 'سنة (365 يوماً)' : '1 Year (365d)') : ar ? `${days} يوم` : `${days} days`}
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="sm:col-span-5">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {ar ? 'من يمكنه استخدام كود الهدية؟' : 'Who Can Redeem This Gift Code?'}
              </label>
              <div className="flex flex-wrap gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                {(['teacher', 'parent', 'student'] as PromoAllowedRole[]).map((r) => (
                  <label key={r} className="inline-flex items-center gap-1.5 capitalize text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={promoRoles.includes(r)}
                      onChange={() => toggleRoleSelection(r)}
                    />
                    <span>{ar ? roleLabel(r) : `${r}s`}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {ar ? 'أقصى استخدام' : 'Max Uses'}
              </label>
              <input
                type="number"
                min={1}
                max={10000}
                value={promoMaxUses}
                onChange={(e) => setPromoMaxUses(Math.max(1, Number(e.target.value) || 1))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div className="sm:col-span-5">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {ar ? 'ملاحظة الهدية (اختياري)' : 'Gift Note (optional)'}
              </label>
              <input
                type="text"
                dir="auto"
                placeholder={ar ? 'مثال: هدية العيد / منحة دراسية' : 'e.g. Eid gift / Scholarship pass'}
                value={promoGiftNote}
                onChange={(e) => setPromoGiftNote(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={creatingPromo}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            {creatingPromo ? (ar ? 'جارٍ الإنشاء…' : 'Generating…') : ar ? 'إنشاء كود الهدية' : 'Generate Gift Promo Code'}
          </button>
        </form>
      </div>

      {/* Promo Codes Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-base font-bold text-slate-900">
            {ar ? `أكواد الهدايا المنشأة (${promoCodes.length})` : `Generated Gift Promo Codes (${promoCodes.length})`}
          </h3>
        </div>
        {loading ? (
          <p className="text-xs text-slate-500">{ar ? 'جارٍ تحميل الأكواد…' : 'Loading promo codes…'}</p>
        ) : promoCodes.length === 0 ? (
          <p className="text-xs text-slate-500">
            {ar ? 'لم يتم إنشاء أكواد هدايا بعد. أنشئ كوداً أعلاه لمنح وصول مجاني.' : 'No promo codes generated yet. Create one above to gift free access.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-start text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <th className="px-3 py-2.5 whitespace-nowrap text-start">{ar ? 'الكود' : 'Code'}</th>
                  <th className="px-3 py-2.5 whitespace-nowrap text-start">{ar ? 'الإعفاء' : 'Fee Removal'}</th>
                  <th className="px-3 py-2.5 whitespace-nowrap text-start">{ar ? 'الفئات المتاحة' : 'Gift Roles'}</th>
                  <th className="px-3 py-2.5 whitespace-nowrap text-start">{ar ? 'الاستخدام' : 'Uses'}</th>
                  <th className="px-3 py-2.5 whitespace-nowrap text-start">{ar ? 'ملاحظة الهدية' : 'Gift Note'}</th>
                  <th className="px-3 py-2.5 whitespace-nowrap text-start">{ar ? 'الحالة' : 'Status'}</th>
                  <th className="px-3 py-2.5 text-end whitespace-nowrap">{ar ? 'الإجراءات' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {promoCodes.map((p) => (
                  <tr key={p.id}>
                    <td className="px-3 py-2.5 font-mono font-bold text-slate-900">
                      <div className="flex items-center gap-1.5">
                        <span>{p.code}</span>
                        <button
                          type="button"
                          onClick={() => void copyCode(p.code, ar ? 'كود الهدية' : 'Promo code')}
                          className="rounded border border-slate-200 p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
                          title={ar ? 'نسخ كود الهدية' : 'Copy promo code'}
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-emerald-700">
                      {p.duration_type === 'lifetime'
                        ? ar ? 'مجاني مدى الحياة' : 'Lifetime Free'
                        : ar ? `${p.duration_days} يوماً مجاناً` : `${p.duration_days} Days Free`}
                    </td>
                    <td className="px-3 py-2.5 capitalize text-slate-700">
                      {p.allowed_roles.map((r) => roleLabel(r)).join(ar ? '، ' : ', ')}
                    </td>
                    <td className="px-3 py-2.5 tabular-nums">
                      <span className="font-semibold">{p.used_count}</span> / {p.max_uses}
                      {p.redeemed_by.length > 0 && (
                        <span className="block text-[10px] text-slate-500">
                          {ar ? 'آخر مستخدم:' : 'Last:'} {p.redeemed_by[p.redeemed_by.length - 1].user_name}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">{p.gift_note || '—'}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          p.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {p.active ? (ar ? 'نشط' : 'Active') : ar ? 'متوقف' : 'Paused'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-end">
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => void handleTogglePromo(p)}
                          className="rounded border border-slate-200 px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          {p.active ? (ar ? 'إيقاف' : 'Pause') : ar ? 'تفعيل' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeletePromo(p)}
                          className="rounded border border-rose-200 p-1 text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title={ar ? 'حذف الكود' : 'Delete promo code'}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Incoming InstaPay Subscription Orders */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="mb-3 text-base font-bold text-slate-900">
          {ar ? `طلبات إنستاباي والاشتراكات (${orders.length})` : `InstaPay & Subscription Orders (${orders.length})`}
        </h3>
        {orders.length === 0 ? (
          <p className="text-xs text-slate-500">
            {ar ? 'لم يتم تقديم طلبات اشتراك بعد.' : 'No subscription orders submitted yet.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px] border-collapse text-start text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <th className="px-3 py-2.5 whitespace-nowrap text-start">{ar ? 'المشترك' : 'Subscriber'}</th>
                  <th className="px-3 py-2.5 whitespace-nowrap text-start">{ar ? 'الباقة والمقاعد' : 'Plan & Seats'}</th>
                  <th className="px-3 py-2.5 whitespace-nowrap text-start">{ar ? 'إنستاباي / الكود' : 'InstaPay / Promo'}</th>
                  <th className="px-3 py-2.5 whitespace-nowrap text-start">{ar ? 'الإجمالي' : 'Total'}</th>
                  <th className="px-3 py-2.5 whitespace-nowrap text-start">{ar ? 'الحالة' : 'Status'}</th>
                  <th className="px-3 py-2.5 text-end whitespace-nowrap">{ar ? 'التحقق' : 'Verification'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((ord) => (
                  <tr key={ord.id}>
                    <td className="px-3 py-2.5">
                      <p className="font-bold text-slate-900">{ord.subscriber_name}</p>
                      <p className="text-[11px] text-slate-500 capitalize">
                        {roleLabel(ord.subscriber_role)} · {ord.subscriber_email || '—'}
                      </p>
                      {ord.child_username && (
                        <p className="text-[11px] text-teal-700">
                          {ar ? 'الطالب:' : 'Child:'} {ord.child_name} (@{ord.child_username})
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-slate-800">
                        {ord.plan_type === 'teacher_annual'
                          ? ar ? 'الباقة السنوية للمعلم' : 'Teacher Annual'
                          : ar ? 'الباقة السنوية لولي الأمر' : 'Parent Annual'}
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {ar
                          ? `${ord.student_count} طالب`
                          : `${ord.student_count} student${ord.student_count === 1 ? '' : 's'}`}
                      </p>
                    </td>
                    <td className="px-3 py-2.5">
                      {ord.promo_code ? (
                        <span className="rounded bg-amber-50 border border-amber-200 px-2 py-0.5 font-mono font-semibold text-amber-900">
                          {ar ? `هدية: ${ord.promo_code}` : `Gift: ${ord.promo_code}`}
                        </span>
                      ) : (
                        <div>
                          <p className="font-mono font-semibold text-slate-800">
                            {ar ? `مرجع: ${ord.instapay_reference || '—'}` : `Ref: ${ord.instapay_reference || '—'}`}
                          </p>
                          {ord.instapay_sender && (
                            <p className="text-[11px] text-slate-500">
                              {ar ? `من: ${ord.instapay_sender}` : `From: ${ord.instapay_sender}`}
                            </p>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono-num font-bold text-slate-900">
                      {ord.total_amount.toLocaleString()} {settings.currency}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 font-semibold ${
                          ord.status === 'active'
                            ? 'bg-emerald-100 text-emerald-800'
                            : ord.status === 'pending_verification'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {ord.status === 'active'
                          ? ar ? 'نشط' : 'Active'
                          : ord.status === 'pending_verification'
                            ? ar ? 'بانتظار مراجعة إنستاباي' : 'Pending InstaPay Check'
                            : ar ? 'مرفوض' : 'Rejected'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-end">
                      {ord.status === 'pending_verification' ? (
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            disabled={busyOrderId === ord.id}
                            onClick={() => void handleVerifyOrder(ord.id, 'approve')}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> {ar ? 'موافقة' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            disabled={busyOrderId === ord.id}
                            onClick={() => void handleVerifyOrder(ord.id, 'reject')}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
                          >
                            <XCircle className="h-3.5 w-3.5" /> {ar ? 'رفض' : 'Reject'}
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          {ord.verified_at ? new Date(ord.verified_at).toLocaleDateString() : '—'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Owner Fee Waiver Manager (Teachers, Parents, Students) */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <ShieldCheck className="h-4 w-4 text-teal-700" />
              {ar ? 'إزالة / إعفاء الرسوم للمعلمين وأولياء الأمور والطلاب' : 'Remove / Waive Fees for Teachers, Parents & Students'}
            </h3>
            <p className="text-xs text-slate-500 break-words">
              {ar
                ? 'أزل رسوم الاشتراك بشكل دائم (مدى الحياة) أو لعدد مخصص من الأيام لأي معلم أو ولي أمر أو طالب.'
                : 'Remove subscription fees permanently (lifetime) or for a custom number of days on any Teacher, Parent, or Student account.'}
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs shrink-0">
            <label className="font-semibold text-slate-600">
              {ar ? 'أيام الإعفاء المؤقت:' : 'Timed Waiver Days:'}
            </label>
            <input
              type="number"
              min={1}
              max={3650}
              value={timedWaiverDays}
              onChange={(e) => setTimedWaiverDays(Math.max(1, Number(e.target.value) || 30))}
              className="w-20 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-bold tabular-nums"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute start-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              placeholder={ar ? 'ابحث عن معلم أو ولي أمر أو طالب…' : 'Search teacher, parent, or student…'}
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              className="w-full rounded-lg border border-slate-300 ps-8 pe-3 py-1.5 text-xs"
            />
          </div>
          {(['all', 'teacher', 'parent', 'student'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRoleFilter(r)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold capitalize cursor-pointer ${
                roleFilter === r
                  ? 'border-teal-600 bg-teal-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {r === 'all' ? (ar ? 'كل الحسابات' : 'All Accounts') : ar ? roleLabel(r) : `${r}s`}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full min-w-[600px] border-collapse text-start text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                <th className="px-3 py-2 whitespace-nowrap text-start">{ar ? 'الحساب' : 'Account'}</th>
                <th className="px-3 py-2 whitespace-nowrap text-start">{ar ? 'الدور' : 'Role'}</th>
                <th className="px-3 py-2 whitespace-nowrap text-start">{ar ? 'حالة الاشتراك / الرسوم' : 'Subscription / Fee Status'}</th>
                <th className="px-3 py-2 text-end whitespace-nowrap">{ar ? 'إجراءات المالك للرسوم' : 'Owner Fee Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {eligibleUsers.map((u) => {
                const statusLabel = u.subscription_waived
                  ? u.waiver_expires_at
                    ? ar
                      ? `معفى من الرسوم حتى ${new Date(u.waiver_expires_at).toLocaleDateString()}`
                      : `Fee Waived until ${new Date(u.waiver_expires_at).toLocaleDateString()}`
                    : ar
                      ? 'معفى من الرسوم (مدى الحياة)'
                      : 'Fee Waived (Lifetime)'
                  : u.subscription_status === 'pending_payment'
                    ? ar ? 'بانتظار مراجعة إنستاباي' : 'Pending InstaPay Check'
                    : u.subscription_status === 'active' && u.subscription_expires_at
                      ? ar
                        ? `نشط حتى ${new Date(u.subscription_expires_at).toLocaleDateString()}`
                        : `Active until ${new Date(u.subscription_expires_at).toLocaleDateString()}`
                      : u.trial_ends_at
                        ? ar
                          ? `تنتهي التجربة ${new Date(u.trial_ends_at).toLocaleDateString()}`
                          : `Trial ends ${new Date(u.trial_ends_at).toLocaleDateString()}`
                        : ar ? 'نشط قياسياً' : 'Standard Active';

                return (
                  <tr key={u.id}>
                    <td className="px-3 py-2.5">
                      <p className="font-bold text-slate-900">{u.full_name}</p>
                      <p className="text-[11px] text-slate-500">
                        {u.email || u.username || (ar ? 'بانتظار الدخول' : 'Pending login')}
                        {u.school_name ? ` · ${u.school_name}` : ''}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 capitalize font-semibold text-slate-700">{roleLabel(u.role)}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold ${
                          u.subscription_waived
                            ? 'bg-emerald-100 text-emerald-800'
                            : u.subscription_status === 'pending_payment'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {u.subscription_waived && <Sparkles className="h-3 w-3" />}
                        {statusLabel}
                      </span>
                      {u.redeemed_promo_code && (
                        <span className="ms-1.5 font-mono text-[10px] text-amber-700">
                          [{u.redeemed_promo_code}]
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-end">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={busyUserId === u.id}
                          onClick={() => void handleWaiveUser(u, true, null)}
                          className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
                        >
                          {ar ? 'إزالة الرسوم (مدى الحياة)' : 'Remove Fee (Lifetime)'}
                        </button>
                        <button
                          type="button"
                          disabled={busyUserId === u.id}
                          onClick={() => void handleWaiveUser(u, true, timedWaiverDays)}
                          className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
                        >
                          {ar ? `مجاني ${timedWaiverDays} ي` : `Free ${timedWaiverDays}d`}
                        </button>
                        {u.subscription_waived && (
                          <button
                            type="button"
                            disabled={busyUserId === u.id}
                            onClick={() => void handleWaiveUser(u, false)}
                            className="rounded-lg border border-rose-200 px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
                          >
                            {ar ? 'إلغاء الإعفاء' : 'Revoke'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
