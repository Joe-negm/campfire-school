import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api';
import { useI18n } from '../lib/i18n';
import type { School, UserRole } from '../types';
import { CollapsibleSection } from './CollapsibleSection';

interface OwnerCredentialAccount {
  id: string;
  role: UserRole;
  full_name: string;
  email: string | null;
  username: string | null;
  school_id: string | null;
  school_name: string | null;
  class_name: string | null;
  year_group: string | null;
  staff_title: string | null;
  has_password: boolean;
  credentials_pending: boolean;
  password_updated_at: string | null;
  created_at: string;
  last_seen_at: string | null;
  is_self: boolean;
}

interface OwnerCredentialsManagerProps {
  schools: School[];
  onRefresh: () => void | Promise<void>;
  onNotify: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const ROLE_BADGE_CLASSES: Record<UserRole, string> = {
  owner: 'bg-purple-50 text-purple-700 border-purple-200',
  admin: 'bg-blue-50 text-blue-700 border-blue-200',
  teacher: 'bg-teal-50 text-teal-700 border-teal-200',
  parent: 'bg-amber-50 text-amber-800 border-amber-200',
  student: 'bg-slate-100 text-slate-700 border-slate-200',
};

export const OwnerCredentialsManager: React.FC<OwnerCredentialsManagerProps> = ({
  schools,
  onRefresh,
  onNotify,
}) => {
  const { lang } = useI18n();
  const [accounts, setAccounts] = useState<OwnerCredentialAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [envLocked, setEnvLocked] = useState(false);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [schoolFilter, setSchoolFilter] = useState<string>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [editing, setEditing] = useState<OwnerCredentialAccount | null>(null);
  const [editEmail, setEditEmail] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [revokeSessions, setRevokeSessions] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<{
    identifier: string;
    password: string;
    revoked: boolean;
  } | null>(null);

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        accounts: OwnerCredentialAccount[];
        owner_password_env_locked?: boolean;
      }>('/api/owner/users/credentials');
      setAccounts(res.accounts || []);
      setEnvLocked(Boolean(res.owner_password_env_locked));
      setLoaded(true);
    } catch (err: any) {
      onNotify(
        err?.message ||
          (lang === 'ar' ? 'تعذر تحميل بيانات الدخول.' : 'Could not load user credentials.'),
        'error',
      );
    } finally {
      setLoading(false);
    }
  }, [lang, onNotify]);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  const roleLabel = (role: UserRole) => {
    if (lang === 'ar') {
      switch (role) {
        case 'owner':
          return 'المالك';
        case 'admin':
          return 'إدارة مدرسة';
        case 'teacher':
          return 'معلم';
        case 'parent':
          return 'ولي أمر';
        case 'student':
          return 'طالب';
      }
    }
    switch (role) {
      case 'owner':
        return 'Owner';
      case 'admin':
        return 'School Admin';
      case 'teacher':
        return 'Teacher';
      case 'parent':
        return 'Parent';
      case 'student':
        return 'Student';
    }
  };

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(key);
      setTimeout(() => {
        setCopiedId((prev) => (prev === key ? null : prev));
      }, 1600);
    } catch {
      onNotify(
        lang === 'ar' ? 'تعذر النسخ التلقائي.' : 'Could not copy automatically.',
        'error',
      );
    }
  };

  const openEditor = (acc: OwnerCredentialAccount) => {
    setEditing(acc);
    setEditEmail(acc.email || '');
    setEditUsername(acc.username || '');
    setEditPassword('');
    setShowPassword(false);
    setRevokeSessions(!acc.is_self);
    setSavedNotice(null);
  };

  const closeEditor = () => {
    setEditing(null);
    setEditPassword('');
    setShowPassword(false);
    setSavedNotice(null);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((a) => {
      if (roleFilter !== 'all' && a.role !== roleFilter) return false;
      if (schoolFilter === '__independent__' && a.school_id) return false;
      if (schoolFilter !== 'all' && schoolFilter !== '__independent__' && a.school_id !== schoolFilter) {
        return false;
      }
      if (!q) return true;
      return (
        a.full_name.toLowerCase().includes(q) ||
        (a.email || '').toLowerCase().includes(q) ||
        (a.username || '').toLowerCase().includes(q) ||
        (a.school_name || '').toLowerCase().includes(q) ||
        (a.class_name || '').toLowerCase().includes(q) ||
        (a.staff_title || '').toLowerCase().includes(q)
      );
    });
  }, [accounts, roleFilter, schoolFilter, search]);

  const handleSave = async (generateTemp = false) => {
    if (!editing) return;
    setSaving(true);
    setSavedNotice(null);
    try {
      const payload: Record<string, unknown> = {
        email: editEmail.trim(),
        username: editUsername.trim(),
        revoke_sessions: editing.is_self ? false : revokeSessions,
      };
      if (generateTemp) {
        payload.generate_password = true;
      } else if (editPassword.length > 0) {
        payload.password = editPassword;
      }

      const res = await apiRequest<{
        user: { email?: string; username?: string };
        generated_password?: string;
        new_token?: string;
        revoked_sessions?: boolean;
      }>(`/api/owner/users/${editing.id}/credentials`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });

      if (res.new_token) {
        setAuthToken(res.new_token);
      }

      const finalIdentifier =
        editing.role === 'student'
          ? res.user.username || editUsername.trim() || res.user.email || ''
          : res.user.email || editEmail.trim() || res.user.username || '';
      const finalPassword = res.generated_password || editPassword;

      if (finalPassword) {
        setSavedNotice({
          identifier: finalIdentifier,
          password: finalPassword,
          revoked: Boolean(res.revoked_sessions),
        });
        setEditPassword('');
      } else {
        closeEditor();
      }

      onNotify(
        lang === 'ar'
          ? `تم تحديث بيانات الدخول لحساب ${editing.full_name}.`
          : `Updated login credentials for ${editing.full_name}.`,
        'success',
      );
      await loadAccounts();
      await onRefresh();
    } catch (err: any) {
      onNotify(
        err?.message ||
          (lang === 'ar' ? 'تعذر تحديث بيانات الدخول.' : 'Could not update login credentials.'),
        'error',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <CollapsibleSection
        title={
          lang === 'ar'
            ? 'بيانات الدخول لجميع مستخدمي المنصة'
            : 'All Platform Login Credentials'
        }
        subtitle={
          lang === 'ar'
            ? 'عرض معرّف الدخول وتعديل البريد الإلكتروني أو اسم المستخدم أو إعادة تعيين كلمة المرور لأي حساب.'
            : 'View login identifiers and edit email, username, or reset passwords for any account on the platform.'
        }
        meta={loaded ? String(accounts.length) : undefined}
        icon={<KeyRound className="h-4 w-4" />}
        tone="indigo"
        compact
        defaultOpen={false}
      >
        <div className="space-y-3">
          <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
            <p>
              {lang === 'ar'
                ? 'تُحفظ كلمات المرور مشفرة بأمان ولا يمكن عرض الكلمات السابقة كنص عادي. يمكنك تعيين كلمة مرور جديدة أو توليد كلمة مرور مؤقتة ونسخها فوراً لأي مستخدم.'
                : 'Passwords are stored securely hashed and cannot be revealed in plaintext. You can inspect every account’s login identifier and set or generate a new password anytime.'}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
            <div className="relative sm:col-span-5">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                dir="auto"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  lang === 'ar'
                    ? 'بحث بالاسم أو البريد أو اسم المستخدم أو المدرسة...'
                    : 'Search name, email, username, or school...'
                }
                className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm"
              />
            </div>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'all' | UserRole)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm sm:col-span-3"
            >
              <option value="all">{lang === 'ar' ? 'كل الأدوار' : 'All Roles'}</option>
              <option value="owner">{lang === 'ar' ? 'المالك' : 'Owner'}</option>
              <option value="admin">{lang === 'ar' ? 'إدارة المدارس' : 'School Admins'}</option>
              <option value="teacher">{lang === 'ar' ? 'المعلمون' : 'Teachers'}</option>
              <option value="parent">{lang === 'ar' ? 'أولياء الأمور' : 'Parents'}</option>
              <option value="student">{lang === 'ar' ? 'الطلاب' : 'Students'}</option>
            </select>
            <div className="flex gap-2 sm:col-span-4">
              <select
                value={schoolFilter}
                onChange={(e) => setSchoolFilter(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="all">{lang === 'ar' ? 'كل المدارس والمستقلين' : 'All Schools & Independent'}</option>
                <option value="__independent__">{lang === 'ar' ? 'مستقل (بدون مدرسة)' : 'Independent / No School'}</option>
                {schools.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={loadAccounts}
                disabled={loading}
                aria-label={lang === 'ar' ? 'تحديث' : 'Refresh'}
                className="inline-flex shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-slate-600 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          <div className="max-h-[420px] overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white">
            {loading && !loaded ? (
              <div className="py-8 text-center text-sm text-slate-500">
                {lang === 'ar' ? 'جارٍ تحميل الحسابات...' : 'Loading accounts...'}
              </div>
            ) : filtered.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-500">
                {lang === 'ar' ? 'لا توجد حسابات مطابقة للبحث.' : 'No accounts match your filters.'}
              </div>
            ) : (
              filtered.map((acc) => {
                const primaryId = acc.role === 'student' ? acc.username || acc.email : acc.email || acc.username;
                const secondaryId =
                  acc.role === 'student'
                    ? acc.username && acc.email
                      ? acc.email
                      : null
                    : acc.email && acc.username
                      ? acc.username
                      : null;
                return (
                  <div
                    key={acc.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-3 hover:bg-slate-50/70"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900 break-words">
                          {acc.full_name}
                        </span>
                        <span
                          className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-semibold ${ROLE_BADGE_CLASSES[acc.role]}`}
                        >
                          {roleLabel(acc.role)}
                        </span>
                        {acc.is_self && (
                          <span className="text-[11px] font-medium text-purple-700">
                            {lang === 'ar' ? '(أنت)' : '(You)'}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 break-words">
                        {acc.school_name || (lang === 'ar' ? 'حساب مستقل' : 'Independent')}
                        {acc.class_name ? ` · ${acc.class_name}` : acc.year_group ? ` · ${acc.year_group}` : ''}
                        {acc.staff_title ? ` · ${acc.staff_title}` : ''}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-xs">
                        {primaryId ? (
                          <span className="inline-flex items-center gap-1.5 font-mono text-slate-800 break-all">
                            {primaryId}
                            <button
                              type="button"
                              onClick={() => copyText(`${acc.id}:p`, primaryId)}
                              className="text-slate-400 hover:text-slate-700 cursor-pointer"
                              aria-label={lang === 'ar' ? 'نسخ معرّف الدخول' : 'Copy login identifier'}
                            >
                              {copiedId === `${acc.id}:p` ? (
                                <Check className="h-3.5 w-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </span>
                        ) : (
                          <span className="font-medium text-amber-700">
                            {lang === 'ar' ? 'لا يوجد معرّف دخول' : 'No login ID set'}
                          </span>
                        )}
                        {secondaryId && (
                          <span className="font-mono text-[11px] text-slate-500 break-all">
                            {secondaryId}
                          </span>
                        )}
                        <span
                          className={`text-[11px] font-medium ${
                            acc.has_password ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {acc.has_password
                            ? lang === 'ar'
                              ? 'كلمة المرور: مفعّلة ومشفرة'
                              : 'Password: Set (hashed)'
                            : lang === 'ar'
                              ? 'كلمة المرور: غير محددة'
                              : 'Password: Not set'}
                          {acc.password_updated_at
                            ? ` · ${new Date(acc.password_updated_at).toLocaleDateString()}`
                            : ''}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => openEditor(acc)}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      {lang === 'ar' ? 'تعديل الدخول' : 'Edit Login'}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </CollapsibleSection>

      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900">
                  {lang === 'ar' ? 'تعديل بيانات الدخول' : 'Edit Login Credentials'}
                </h3>
                <p className="mt-0.5 text-xs text-slate-600 break-words">
                  {editing.full_name} · {roleLabel(editing.role)}
                  {editing.school_name ? ` · ${editing.school_name}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={closeEditor}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {editing.is_self && envLocked && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                {lang === 'ar'
                  ? 'ملاحظة: متغير البيئة لكلمة مرور المالك مفعّل حالياً على الخادم وقد يستمر في السماح بالدخول بجانب الكلمة المحفوظة.'
                  : 'Note: An environment-level owner password override is currently active on the server and remains accepted alongside the saved password.'}
              </div>
            )}

            {savedNotice && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 space-y-2 text-xs text-emerald-900">
                <div className="flex items-center gap-1.5 font-semibold">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  {lang === 'ar'
                    ? 'تم حفظ كلمة المرور الجديدة (تظهر الآن فقط — انسخها لإرسالها للمستخدم):'
                    : 'New password saved (shown once — copy now to share):'}
                </div>
                <div className="space-y-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-2 font-mono text-xs text-slate-900">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate">{savedNotice.identifier}</span>
                    <button
                      type="button"
                      onClick={() => copyText('modal:id', savedNotice.identifier)}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {copiedId === 'modal:id' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-1">
                    <span className="truncate">{savedNotice.password}</span>
                    <button
                      type="button"
                      onClick={() => copyText('modal:pw', savedNotice.password)}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {copiedId === 'modal:pw' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
                {savedNotice.revoked && (
                  <p className="text-[11px] text-emerald-800">
                    {lang === 'ar'
                      ? 'تم إنهاء جميع الجلسات النشطة السابقة لهذا الحساب.'
                      : 'All previous active sessions for this account were signed out.'}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {lang === 'ar' ? 'البريد الإلكتروني' : 'Email Address'}
                  {editing.role === 'student' && (
                    <span className="font-normal text-slate-400">
                      {' '}
                      {lang === 'ar' ? '(اختياري للطلاب)' : '(optional for students)'}
                    </span>
                  )}
                </label>
                <input
                  type="email"
                  dir="ltr"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  placeholder="user@school.com"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {lang === 'ar' ? 'اسم المستخدم' : 'Username'}
                  {editing.role !== 'student' && (
                    <span className="font-normal text-slate-400">
                      {' '}
                      {lang === 'ar' ? '(اختياري)' : '(optional)'}
                    </span>
                  )}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={editUsername}
                  onChange={(e) => setEditUsername(e.target.value)}
                  placeholder="username"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'كلمة مرور جديدة' : 'New Password'}
                    <span className="font-normal text-slate-400">
                      {' '}
                      {lang === 'ar' ? '(اتركها فارغة للإبقاء على الحالية)' : '(leave blank to keep current)'}
                    </span>
                  </label>
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    dir="ltr"
                    value={editPassword}
                    onChange={(e) => setEditPassword(e.target.value)}
                    placeholder={lang === 'ar' ? '6 أحرف على الأقل' : 'At least 6 characters'}
                    className="w-full rounded-lg border border-slate-300 py-2 pr-10 pl-3 text-sm font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {!editing.is_self && (
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={revokeSessions}
                    onChange={(e) => setRevokeSessions(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-600"
                  />
                  <span>
                    {lang === 'ar'
                      ? 'تسجيل خروج الجلسات النشطة الأخرى لهذا المستخدم عند الحفظ'
                      : 'Sign out existing active sessions for this user on save'}
                  </span>
                </label>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-50 cursor-pointer"
              >
                <KeyRound className="h-3.5 w-3.5" />
                {lang === 'ar' ? 'توليد وحفظ كلمة مؤقتة' : 'Generate & Save Password'}
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={closeEditor}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  {savedNotice ? (lang === 'ar' ? 'تم' : 'Done') : lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave(false)}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  {saving
                    ? lang === 'ar'
                      ? 'جارٍ الحفظ...'
                      : 'Saving...'
                    : lang === 'ar'
                      ? 'حفظ التغييرات'
                      : 'Save Changes'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
