import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  MessageCircle,
  Phone,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useI18n } from '../lib/i18n';
import type {
  UserProfile,
  WhatsAppNotificationCategory,
  WhatsAppNotificationPreferences,
  WhatsAppNotificationRecord,
  WhatsAppPreferenceCategory,
  WhatsAppProviderStatus,
} from '../types';

interface ParentWhatsAppCardProps {
  currentUser: UserProfile;
  realtimeTick: number;
  readOnly?: boolean;
  onUserUpdated: (user: UserProfile) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const DEFAULT_PREFERENCES: WhatsAppNotificationPreferences = {
  attendance: true,
  homework: true,
  marks: true,
  messages: true,
  weekly_plans: true,
  certificates: true,
  lessons: true,
};

const CATEGORY_META: Array<{
  key: WhatsAppPreferenceCategory;
  en: string;
  ar: string;
}> = [
  { key: 'attendance', en: 'Attendance & Absence Alerts', ar: 'تنبيهات الحضور والغياب' },
  { key: 'homework', en: 'Homework & Missing Pages', ar: 'الواجبات والصفحات الناقصة' },
  { key: 'marks', en: 'Quiz Submissions & Marks', ar: 'الاختبارات والدرجات' },
  { key: 'messages', en: 'School & Teacher Messages', ar: 'رسائل المدرسة والمعلمين' },
  { key: 'weekly_plans', en: 'Weekly Study Plans', ar: 'الخطط الأسبوعية' },
  { key: 'certificates', en: 'Awards & Certificates', ar: 'الشهادات والتكريم' },
  { key: 'lessons', en: 'Live Lessons & Materials', ar: 'الدروس المباشرة والمواد' },
];

function buildSafeWhatsAppUrl(phone: string, text: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export const ParentWhatsAppCard: React.FC<ParentWhatsAppCardProps> = ({
  currentUser,
  realtimeTick,
  readOnly = false,
  onUserUpdated,
  onNotify,
}) => {
  const { lang } = useI18n();
  const isAr = lang === 'ar';

  const [phoneInput, setPhoneInput] = useState(currentUser.whatsapp_phone || '');
  const [enabled, setEnabled] = useState(Boolean(currentUser.whatsapp_enabled ?? true));
  const [preferences, setPreferences] = useState<WhatsAppNotificationPreferences>(() => ({
    ...DEFAULT_PREFERENCES,
    ...(currentUser.whatsapp_preferences || {}),
  }));
  const [linkedPhone, setLinkedPhone] = useState<string | null>(
    currentUser.whatsapp_phone || null,
  );
  const [linkedAt, setLinkedAt] = useState<string | null>(
    currentUser.whatsapp_linked_at || null,
  );
  const [providerStatus, setProviderStatus] = useState<WhatsAppProviderStatus | null>(null);
  const [notifications, setNotifications] = useState<WhatsAppNotificationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [unlinking, setUnlinking] = useState(false);

  const loadWhatsAppState = useCallback(async () => {
    try {
      const res = await apiRequest<{
        whatsapp_phone: string | null;
        whatsapp_enabled: boolean;
        whatsapp_linked_at: string | null;
        whatsapp_preferences: WhatsAppNotificationPreferences;
        provider_status: WhatsAppProviderStatus;
        notifications: WhatsAppNotificationRecord[];
      }>('/api/parent/whatsapp');
      setLinkedPhone(res.whatsapp_phone);
      setPhoneInput((prev) => prev || res.whatsapp_phone || '');
      setEnabled(Boolean(res.whatsapp_enabled));
      setLinkedAt(res.whatsapp_linked_at);
      setPreferences({
        ...DEFAULT_PREFERENCES,
        ...(res.whatsapp_preferences || {}),
      });
      setProviderStatus(res.provider_status);
      setNotifications(res.notifications || []);
    } catch {
      // Ignore silent background refresh errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWhatsAppState();
  }, [loadWhatsAppState, realtimeTick]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    setSaving(true);
    try {
      const res = await apiRequest<{
        user: UserProfile;
        provider_status: WhatsAppProviderStatus;
      }>('/api/parent/whatsapp', {
        method: 'PUT',
        body: JSON.stringify({
          whatsapp_phone: phoneInput.trim(),
          whatsapp_enabled: enabled,
          whatsapp_preferences: preferences,
        }),
      });
      setLinkedPhone(res.user.whatsapp_phone || null);
      setPhoneInput(res.user.whatsapp_phone || '');
      setEnabled(Boolean(res.user.whatsapp_enabled));
      setLinkedAt(res.user.whatsapp_linked_at || null);
      setProviderStatus(res.provider_status);
      onUserUpdated(res.user);
      onNotify(
        isAr
          ? 'تم ربط رقم الواتساب وحفظ تفضيلات التنبيهات التلقائية.'
          : 'WhatsApp number linked and automatic update preferences saved.',
        'success',
      );
      await loadWhatsAppState();
    } catch (err: any) {
      onNotify(err.message || (isAr ? 'تعذر حفظ رقم الواتساب.' : 'Could not save WhatsApp link.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSendTest = async () => {
    if (readOnly) return;
    setTesting(true);
    try {
      const res = await apiRequest<{
        notification: WhatsAppNotificationRecord;
        provider_status: WhatsAppProviderStatus;
      }>('/api/parent/whatsapp/test', {
        method: 'POST',
        body: JSON.stringify({ language: lang }),
      });
      setProviderStatus(res.provider_status);
      onNotify(
        res.notification.status === 'sent'
          ? isAr
            ? 'تم إرسال رسالة الاختبار إلى واتساب بنجاح!'
            : 'Test update sent directly to your WhatsApp!'
          : res.notification.status === 'failed'
            ? res.notification.error_detail ||
              (isAr ? 'فشل إرسال رسالة واتساب.' : 'WhatsApp delivery failed.')
            : isAr
              ? 'تم إنشاء إشعار الاختبار في سجل الإشعارات التلقائي (أضف مفاتيح مزود واتساب على الخادم للإرسال المباشر).'
              : 'Test alert logged in your automatic notification feed (configure WhatsApp Cloud/Twilio credentials on the server for live phone push).',
        res.notification.status === 'failed' ? 'error' : 'success',
      );
      await loadWhatsAppState();
    } catch (err: any) {
      onNotify(err.message || (isAr ? 'تعذر إرسال رسالة الاختبار.' : 'Could not send test update.'), 'error');
    } finally {
      setTesting(false);
    }
  };

  const handleUnlink = async () => {
    if (readOnly || !linkedPhone) return;
    setUnlinking(true);
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/parent/whatsapp', {
        method: 'DELETE',
      });
      setLinkedPhone(null);
      setPhoneInput('');
      setLinkedAt(null);
      onUserUpdated(res.user);
      onNotify(isAr ? 'تم إلغاء ربط رقم الواتساب.' : 'WhatsApp number unlinked.', 'info');
      await loadWhatsAppState();
    } catch (err: any) {
      onNotify(err.message || 'Could not unlink WhatsApp.', 'error');
    } finally {
      setUnlinking(false);
    }
  };

  const togglePref = (cat: WhatsAppPreferenceCategory) => {
    setPreferences((prev) => ({ ...prev, [cat]: !prev[cat] }));
  };

  const gatewayBadge = () => {
    if (!providerStatus) return null;
    if (providerStatus.configured) {
      return (
        <span className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-semibold text-emerald-800 text-start leading-snug break-words">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 break-words">
            {isAr
              ? `بوابة فعالة: ${providerStatus.label || providerStatus.provider_label}`
              : `Live Carrier: ${providerStatus.label || providerStatus.provider_label}`}
          </span>
        </span>
      );
    }
    return (
      <span className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1 text-xs font-semibold text-amber-800 text-start leading-snug break-words">
        <span className="min-w-0 break-words">
          {isAr
            ? 'السجل التلقائي جاهز (يتطلب مفتاح API على الخادم للإرسال للهاتف)'
            : 'Auto-Dispatch Feed Ready (add server Meta/Twilio keys for live SMS/WhatsApp push)'}
        </span>
      </span>
    );
  };

  const categoryLabel = (cat: WhatsAppNotificationCategory) => {
    if (cat === 'test') return isAr ? 'اختبار الربط' : 'Verification Test';
    const found = CATEGORY_META.find((c) => c.key === cat);
    return found ? (isAr ? found.ar : found.en) : cat;
  };

  const statusBadge = (status: WhatsAppNotificationRecord['status']) => {
    if (status === 'sent') {
      return (
        <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
          {isAr ? 'تم الإرسال لواتساب' : 'Sent to WhatsApp'}
        </span>
      );
    }
    if (status === 'sending') {
      return (
        <span className="rounded-md bg-teal-50 border border-teal-200 px-2 py-0.5 text-[11px] font-bold text-teal-700">
          {isAr ? 'جارٍ الإرسال…' : 'Sending…'}
        </span>
      );
    }
    if (status === 'failed') {
      return (
        <span className="rounded-md bg-rose-50 border border-rose-200 px-2 py-0.5 text-[11px] font-bold text-rose-700">
          {isAr ? 'فشل الإرسال' : 'Delivery Failed'}
        </span>
      );
    }
    return (
      <span className="rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-[11px] font-bold text-slate-700">
        {isAr ? 'تحديث تلقائي مسجّل' : 'Queued Auto-Alert'}
      </span>
    );
  };

  return (
    <div className="min-w-0 overflow-hidden rounded-2xl border border-emerald-200 bg-white p-4 sm:p-5 space-y-5 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
        <div className="flex items-start gap-3 flex-1 min-w-[min(100%,220px)]">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
            <MessageCircle className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-bold text-slate-900 break-words">
              {isAr ? 'ربط واتساب والتحديثات التلقائية لولي الأمر' : 'WhatsApp Parent Alerts & Auto-Updates'}
            </h3>
            <p className="mt-0.5 text-xs text-slate-600 break-words">
              {isAr
                ? 'اربط رقم الواتساب الخاص بك بصيغة دولية لتصلك إشعارات تلقائية عند تسجيل الحضور والواجبات والدرجات ورسائل المدرسة والشهادات.'
                : 'Link your WhatsApp number in international format to receive automatic updates for attendance, homework, quiz marks, school messages, weekly plans, and certificates.'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-w-full min-w-0">
          {linkedPhone && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-bold text-emerald-800 max-w-full">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span dir="ltr" className="truncate">{linkedPhone}</span>
            </span>
          )}
          {gatewayBadge()}
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12 items-end">
          <div className="md:col-span-6">
            <label htmlFor="parent-whatsapp-phone" className="mb-1 block text-xs font-bold text-slate-700">
              {isAr ? 'رقم الواتساب (بالصيغة الدولية مع رمز الدولة)' : 'WhatsApp Number (International E.164 format)'}
            </label>
            <div dir="ltr" className="relative">
              <Phone className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                id="parent-whatsapp-phone"
                type="tel"
                dir="ltr"
                required
                disabled={readOnly}
                placeholder="+201012345678 / +966501234567"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm font-medium text-slate-900 focus:border-emerald-600 focus:outline-none disabled:bg-slate-50"
              />
            </div>
          </div>

          <div className="md:col-span-3">
            <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                disabled={readOnly}
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="h-4 w-4 accent-emerald-600"
              />
              {isAr ? 'تفعيل الإشعارات التلقائية' : 'Auto-Updates Active'}
            </label>
          </div>

          <div className="md:col-span-3 flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={readOnly || saving || !phoneInput.trim()}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              {saving
                ? isAr ? 'جارٍ الحفظ…' : 'Saving…'
                : linkedPhone
                  ? isAr ? 'تحديث الربط' : 'Update WhatsApp'
                  : isAr ? 'ربط واتساب' : 'Link WhatsApp'}
            </button>
          </div>
        </div>

        {/* Category Preferences */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
          <p className="text-xs font-bold text-slate-700">
            {isAr ? 'اختر التحديثات التي تصلك تلقائياً على واتساب:' : 'Choose automatic updates to send to your WhatsApp:'}
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {CATEGORY_META.map((cat) => (
              <label
                key={cat.key}
                className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer transition ${
                  preferences[cat.key]
                    ? 'border-emerald-300 bg-white text-slate-900'
                    : 'border-slate-200 bg-slate-100/70 text-slate-500'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={Boolean(preferences[cat.key])}
                  onChange={() => togglePref(cat.key)}
                  className="h-3.5 w-3.5 accent-emerald-600"
                />
                <span>{isAr ? cat.ar : cat.en}</span>
              </label>
            ))}
          </div>
        </div>

        {linkedPhone && !readOnly && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="text-[11px] text-slate-500">
              {linkedAt
                ? isAr
                  ? `تم الربط بتاريخ: ${new Date(linkedAt).toLocaleString()}`
                  : `Linked on ${new Date(linkedAt).toLocaleString()}`
                : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={testing}
                onClick={() => void handleSendTest()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                {testing
                  ? isAr ? 'جارٍ الإرسال…' : 'Sending Test…'
                  : isAr ? 'إرسال رسالة اختبار' : 'Send Test WhatsApp'}
              </button>
              <button
                type="button"
                disabled={unlinking}
                onClick={() => void handleUnlink()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {isAr ? 'إلغاء الربط' : 'Unlink'}
              </button>
            </div>
          </div>
        )}
      </form>

      {/* Live Automatic WhatsApp Outbox Feed */}
      <div className="space-y-2.5 border-t border-slate-200 pt-4">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600">
            {isAr ? 'سجل تنبيهات واتساب التلقائية' : 'Automatic WhatsApp Notification Log'} ({notifications.length})
          </h4>
        </div>

        {loading ? (
          <p className="text-xs text-slate-500 py-3">
            {isAr ? 'جارٍ تحميل سجل التنبيهات…' : 'Loading notification log…'}
          </p>
        ) : notifications.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
            {linkedPhone
              ? isAr
                ? 'لا توجد تحديثات مرسلة بعد. ستظهر هنا وتُرسل تلقائياً فور تسجيل الحضور أو الواجبات أو الدرجات.'
                : 'No alerts sent yet. Updates will automatically appear and dispatch here as soon as attendance, homework, marks, or school messages occur.'
              : isAr
                ? 'اربط رقم الواتساب أعلاه لبدء استقبال التحديثات التلقائية لأبنائك.'
                : 'Link your WhatsApp number above to start receiving automatic alerts for your linked children.'}
          </div>
        ) : (
          <div className="max-h-72 space-y-2 overflow-y-auto pe-1">
            {notifications.map((n) => {
              const waLink = buildSafeWhatsAppUrl(n.phone, `${n.title}\n${n.message}`);
              return (
                <div
                  key={n.id}
                  className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
                      <span className="rounded-md bg-teal-50 border border-teal-200 px-2 py-0.5 text-[11px] font-bold text-teal-800">
                        {categoryLabel(n.category)}
                      </span>
                      {n.student_name && (
                        <span className="text-xs font-semibold text-slate-700 break-words">
                          {n.student_name}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
                      {statusBadge(n.status)}
                      <span className="text-[11px] text-slate-400">
                        {new Date(n.created_at).toLocaleString()}
                      </span>
                    </div>
                  </div>
                  <p dir="auto" className="text-xs font-bold text-slate-900 break-words">
                    {n.title}
                  </p>
                  <p dir="auto" className="whitespace-pre-wrap break-words text-xs text-slate-600">
                    {n.message}
                  </p>
                  {n.error_detail && (
                    <p className="text-[11px] text-rose-600 break-words">{n.error_detail}</p>
                  )}
                  {waLink && (
                    <div className="pt-1 flex justify-end">
                      <a
                        href={waLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50"
                      >
                        <ExternalLink className="h-3 w-3" />
                        {isAr ? 'فتح في واتساب' : 'Open in WhatsApp'}
                      </a>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
