import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Gift,
  GraduationCap,
  ShieldCheck,
  Sparkles,
  Tag,
  Users,
} from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api';
import { LanguageSwitcher, useI18n } from '../lib/i18n';
import {
  getRequestedSchoolIdFromLocation,
  getSchoolPwaIconUrl,
  resolveSafeUploadImageUrl,
  resolveSchoolTheme,
} from '../lib/schoolPwa';
import type { BillingSettings, PromoAllowedRole, School, UserProfile } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthScreenProps {
  needsOwnerSetup: boolean;
  schools?: School[];
  activeSchool?: School | null;
  onAuthenticated: (user: UserProfile) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

type AuthTab = 'student' | 'staff' | 'subscribe' | 'teacher-signup' | 'parent-signup';
type ParentChildMode = 'create' | 'later' | 'existing';

interface ValidatedPromoInfo {
  code: string;
  duration_type: 'timed' | 'lifetime';
  duration_days: number | null;
  allowed_roles: PromoAllowedRole[];
  gift_note: string;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  needsOwnerSetup,
  schools = [],
  activeSchool = null,
  onAuthenticated,
  onNotify,
}) => {
  const { lang, dir, t } = useI18n();
  const urlSchoolId = getRequestedSchoolIdFromLocation();
  const portalSchool =
    activeSchool || (urlSchoolId ? schools.find((s) => s.id === urlSchoolId) || null : null);
  const isSchoolPortal = Boolean(portalSchool);
  const portalTheme = resolveSchoolTheme(portalSchool);
  const portalBgUrl = resolveSafeUploadImageUrl(portalSchool?.background_url);
  const [tab, setTab] = useState<AuthTab>('student');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isSchoolPortal && (tab === 'subscribe' || tab === 'teacher-signup')) {
      setTab('student');
    }
  }, [isSchoolPortal, tab]);

  // First-run Owner claim (only displayed when ?owner=1 or #owner-setup is used)
  const showOwnerSetup =
    needsOwnerSetup &&
    typeof window !== 'undefined' &&
    (window.location.hash === '#owner-setup' ||
      new URLSearchParams(window.location.search).get('owner') === '1');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');

  // Student login
  const [studentUsername, setStudentUsername] = useState('');
  const [studentPassword, setStudentPassword] = useState('');

  // Staff / Parent login
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');

  // Teacher free-trial signup
  const [teacherName, setTeacherName] = useState('');
  const [teacherSchool, setTeacherSchool] = useState('');
  const [teacherEmail, setTeacherEmail] = useState('');
  const [teacherPassword, setTeacherPassword] = useState('');

  // Parent signup (quick)
  const [parentName, setParentName] = useState('');
  const [parentEmail, setParentEmail] = useState('');
  const [parentPassword, setParentPassword] = useState('');
  const [parentChildUsername, setParentChildUsername] = useState('');

  // Public billing & InstaPay info
  const [billingInfo, setBillingInfo] = useState<BillingSettings>({
    instapay_handle: '',
    instapay_link: '',
    instapay_account_name: 'Campfire Education',
    teacher_annual_fee_per_student: 500,
    teacher_min_students: 20,
    parent_annual_fee: 1000,
    currency: 'EGP',
  });

  // Subscription checkout state
  const [subPlanType, setSubPlanType] = useState<'parent_annual' | 'teacher_annual'>('parent_annual');
  const [subFullName, setSubFullName] = useState('');
  const [subEmail, setSubEmail] = useState('');
  const [subPassword, setSubPassword] = useState('');
  const [subSchoolName, setSubSchoolName] = useState('');
  const [subStudentCount, setSubStudentCount] = useState<number>(20);
  const [subChildMode, setSubChildMode] = useState<ParentChildMode>('create');
  const [subChildFullName, setSubChildFullName] = useState('');
  const [subChildUsername, setSubChildUsername] = useState('');
  const [subChildPassword, setSubChildPassword] = useState('');
  const [subExistingChildUsername, setSubExistingChildUsername] = useState('');
  const [subPromoInput, setSubPromoInput] = useState('');
  const [validatingPromo, setValidatingPromo] = useState(false);
  const [appliedPromo, setAppliedPromo] = useState<ValidatedPromoInfo | null>(null);
  const [instapaySender, setInstapaySender] = useState('');
  const [instapayReference, setInstapayReference] = useState('');

  useEffect(() => {
    if (isSchoolPortal) return;
    let active = true;
    apiRequest<BillingSettings>('/api/billing/public-info', { skipRateLimitRetry: true })
      .then((info) => {
        if (active && info) {
          setBillingInfo(info);
          setSubStudentCount((prev) =>
            prev < (info.teacher_min_students || 20) ? info.teacher_min_students || 20 : prev,
          );
        }
      })
      .catch(() => {
        // Use defaults if server is still warming up
      });
    return () => {
      active = false;
    };
  }, [isSchoolPortal]);

  const minTeacherStudents = billingInfo.teacher_min_students || 20;
  const teacherUnitFee = billingInfo.teacher_annual_fee_per_student || 500;
  const parentAnnualFee = billingInfo.parent_annual_fee || 1000;
  const currency = billingInfo.currency || 'EGP';
  const effectiveStudentCount = Math.max(minTeacherStudents, Number(subStudentCount) || minTeacherStudents);
  const baseTotal =
    subPlanType === 'teacher_annual'
      ? effectiveStudentCount * teacherUnitFee
      : parentAnnualFee;
  const finalTotal = appliedPromo ? 0 : baseTotal;

  const copyText = async (val: string, label: string) => {
    try {
      await navigator.clipboard.writeText(val);
      onNotify(lang === 'ar' ? `تم نسخ ${label}!` : `${label} copied!`, 'success');
    } catch {
      onNotify(lang === 'ar' ? `تعذر نسخ ${label}.` : `Could not copy ${label.toLowerCase()}.`, 'error');
    }
  };

  const handleValidatePromo = async () => {
    const code = subPromoInput.trim();
    if (!code) {
      onNotify(lang === 'ar' ? 'أدخل كود الهدية أولاً.' : 'Enter a gift promo code first.', 'error');
      return;
    }
    setValidatingPromo(true);
    try {
      const targetRole: PromoAllowedRole = subPlanType === 'teacher_annual' ? 'teacher' : 'parent';
      const res = await apiRequest<ValidatedPromoInfo & { valid: boolean }>('/api/billing/promo/validate', {
        method: 'POST',
        body: JSON.stringify({ code, role: targetRole }),
      });
      setAppliedPromo({
        code: res.code,
        duration_type: res.duration_type,
        duration_days: res.duration_days,
        allowed_roles: res.allowed_roles,
        gift_note: res.gift_note,
      });
      onNotify(
        res.duration_type === 'lifetime'
          ? lang === 'ar'
            ? `تم تطبيق كود الهدية ${res.code} — تم إعفاء الرسوم مدى الحياة!`
            : `Gift code ${res.code} applied — Fee waived for lifetime!`
          : lang === 'ar'
            ? `تم تطبيق كود الهدية ${res.code} — تم إعفاء الرسوم لمدة ${res.duration_days} يوماً!`
            : `Gift code ${res.code} applied — Fee waived for ${res.duration_days} days!`,
        'success',
      );
    } catch (err: any) {
      setAppliedPromo(null);
      onNotify(err.message || (lang === 'ar' ? 'كود الهدية غير صالح.' : 'Invalid promo code.'), 'error');
    } finally {
      setValidatingPromo(false);
    }
  };

  const handleClaimOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/claim-owner', {
        method: 'POST',
        body: JSON.stringify({
          full_name: ownerName,
          email: ownerEmail,
          password: ownerPassword,
        }),
      });
      setAuthToken(res.token);
      onNotify(
        lang === 'ar' ? 'مرحباً! تم تفعيل حساب مالك المنصة.' : 'Welcome! Platform Owner account initialized.',
        'success',
      );
      onAuthenticated(res.user);
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleStudentLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'student',
          username: studentUsername,
          password: studentPassword,
        }),
      });
      setAuthToken(res.token);
      onNotify(
        lang === 'ar' ? 'أهلاً بعودتك! جاهز للتعلم.' : 'Welcome back! Ready to learn.',
        'success',
      );
      onAuthenticated(res.user);
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleStaffLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'staff',
          email: staffEmail,
          password: staffPassword,
        }),
      });
      setAuthToken(res.token);
      onNotify(
        lang === 'ar' ? `تم تسجيل الدخول باسم ${res.user.full_name}` : `Signed in as ${res.user.full_name}`,
        'success',
      );
      onAuthenticated(res.user);
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleTeacherSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest<{
        token: string;
        user: UserProfile;
        pending_school_request?: { id: string; name: string; status: string } | null;
      }>('/api/auth/register-teacher', {
        method: 'POST',
        body: JSON.stringify({
          full_name: teacherName,
          school_name: teacherSchool,
          email: teacherEmail,
          password: teacherPassword,
        }),
      });
      setAuthToken(res.token);
      onNotify(
        res.pending_school_request
          ? lang === 'ar'
            ? `تم إنشاء حساب المعلم! تم إرسال طلب إنشاء مدرسة "${res.pending_school_request.name}" لمالك المنصة وبانتظار الموافقة.`
            : `Teacher account created! New school request "${res.pending_school_request.name}" sent to Platform Owner for approval.`
          : lang === 'ar'
            ? 'تم إنشاء مساحة عمل المعلم بفترة تجريبية مجانية لمدة 30 يوماً!'
            : 'Teacher workspace created with a 30-day free trial!',
        'success',
      );
      onAuthenticated(res.user);
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleParentSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/register-parent', {
        method: 'POST',
        body: JSON.stringify({
          full_name: parentName,
          email: parentEmail,
          password: parentPassword,
          student_username: parentChildUsername,
          ...(portalSchool?.id ? { school_id: portalSchool.id } : {}),
        }),
      });
      setAuthToken(res.token);
      onNotify(lang === 'ar' ? 'تم إنشاء حساب ولي الأمر بنجاح!' : 'Parent account created!', 'success');
      onAuthenticated(res.user);
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSubscribeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (subPlanType === 'teacher_annual' && effectiveStudentCount < minTeacherStudents) {
      onNotify(
        lang === 'ar'
          ? `يجب أن يكون اشتراك المعلم لـ ${minTeacherStudents} طالباً على الأقل.`
          : `Teachers must subscribe for at least ${minTeacherStudents} students.`,
        'error',
      );
      return;
    }
    if (!appliedPromo && instapayReference.trim().length < 3) {
      onNotify(
        lang === 'ar'
          ? 'أدخل رقم مرجع تحويل إنستاباي (أو طبّق كود هدية صالح).'
          : 'Enter your InstaPay transfer reference number (or apply a valid gift promo code).',
        'error',
      );
      return;
    }

    setBusy(true);
    try {
      const res = await apiRequest<{
        token: string;
        user: UserProfile;
        order: { status: string };
        child_created?: UserProfile | null;
        pending_approval?: boolean;
        pending_school_request?: { id: string; name: string; status: string } | null;
      }>('/api/billing/subscribe', {
        method: 'POST',
        body: JSON.stringify({
          plan_type: subPlanType,
          full_name: subFullName,
          email: subEmail,
          password: subPassword,
          ...(subPlanType === 'teacher_annual'
            ? {
                school_name: subSchoolName,
                student_count: effectiveStudentCount,
              }
            : {
                child_mode: subChildMode,
                ...(subChildMode === 'existing' ? { student_username: subExistingChildUsername } : {}),
                ...(subChildMode === 'create'
                  ? {
                      child_full_name: subChildFullName,
                      child_username: subChildUsername,
                      child_password: subChildPassword,
                    }
                  : {}),
              }),
          promo_code: appliedPromo?.code || '',
          instapay_sender: instapaySender,
          instapay_reference: instapayReference,
        }),
      });
      setAuthToken(res.token);
      const pendingSchoolNote = res.pending_school_request
        ? lang === 'ar'
          ? ` تم إرسال طلب إنشاء مدرسة "${res.pending_school_request.name}" لموافقة المالك.`
          : ` School creation request "${res.pending_school_request.name}" sent for Owner approval.`
        : '';
      onNotify(
        appliedPromo
          ? lang === 'ar'
            ? `تم تفعيل الاشتراك بكود الهدية ${appliedPromo.code}!${res.child_created ? ` تم إنشاء حساب الطالب "${res.child_created.username}".` : ''}${pendingSchoolNote}`
            : `Subscription activated with gift code ${appliedPromo.code}!${res.child_created ? ` Child login "${res.child_created.username}" created.` : ''}${pendingSchoolNote}`
          : lang === 'ar'
            ? `تم إرسال طلب الاشتراك! تحويل إنستاباي بانتظار تأكيد المالك.${pendingSchoolNote}`
            : `Subscription submitted! Your InstaPay transfer is awaiting Owner confirmation.${pendingSchoolNote}`,
        'success',
      );
      onAuthenticated(res.user);
    } catch (err: any) {
      onNotify(err.message || (lang === 'ar' ? 'تعذر إكمال الاشتراك.' : 'Could not complete subscription.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div dir={dir} className="math-grid-bg relative min-h-screen px-4 py-8 lg:px-10 lg:py-12 overflow-hidden">
      {portalBgUrl && (
        <div className="pointer-events-none fixed inset-0 z-0">
          <img
            src={portalBgUrl}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover opacity-20"
          />
          <div
            className="absolute inset-0"
            style={{
              background: `linear-gradient(135deg, ${portalTheme.primary}1F 0%, rgba(248,250,252,0.86) 60%, ${portalTheme.secondary}1A 100%)`,
            }}
          />
        </div>
      )}
      <div className="relative z-10 mx-auto grid grid-cols-1 max-w-6xl items-stretch gap-8 lg:grid-cols-12">
        {/* Left Welcoming Hero */}
        <section className="flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-white/95 backdrop-blur-xs shadow-sm min-w-0 lg:col-span-6">
          <div className="relative h-56 w-full overflow-hidden bg-slate-900 sm:h-64">
            <img
              src={portalBgUrl || '/src/assets/images/hero_math_classroom_1796152402694.jpg'}
              alt={
                portalSchool
                  ? `${portalSchool.name} portal background`
                  : 'Cheerful sunlit school classroom with students learning math'
              }
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <div
              className="absolute inset-0"
              style={
                portalSchool
                  ? {
                      background: `linear-gradient(to top, ${portalTheme.primary}EA 0%, ${portalTheme.primary}80 48%, rgba(15,23,42,0.18) 100%)`,
                    }
                  : {
                      background: 'linear-gradient(to top, rgba(15,41,66,0.90) 0%, rgba(15,41,66,0.45) 55%, transparent 100%)',
                    }
              }
            />
            {portalSchool && (
              <div
                className="absolute inset-x-0 bottom-0 h-1.5"
                style={{ backgroundColor: portalTheme.accent }}
              />
            )}
            <div className="absolute top-3 end-3 z-10">
              <LanguageSwitcher />
            </div>
            <div className="absolute bottom-5 inset-x-6 flex items-end justify-between gap-3 text-white min-w-0">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <img
                  src={portalSchool ? getSchoolPwaIconUrl(portalSchool, '192') : '/icon.svg'}
                  alt={portalSchool ? `${portalSchool.name} logo` : 'Campfire app icon'}
                  className="h-12 w-12 rounded-xl border border-white/35 bg-white object-contain p-0.5 shadow-md shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p
                    className="text-xs font-semibold tracking-wide break-words"
                    style={{ color: portalSchool ? '#FDE68A' : '#FCD34D' }}
                  >
                    {portalSchool
                      ? [
                          portalSchool.district || null,
                          lang === 'ar' ? 'بوابة وتطبيق المدرسة المخصص' : 'Dedicated School Portal App',
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      : t('auth_hero_subtitle', 'Primary & Lower Secondary · Multi-Subject School Hub')}
                  </p>
                  <h1 className="mt-0.5 text-balance text-2xl font-bold tracking-tight sm:text-3xl line-clamp-2 break-words">
                    {portalSchool ? portalSchool.name : t('auth_hero_title', 'Campfire')}
                  </h1>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-1 flex-col justify-between p-6 sm:p-8">
            <div>
              <p className="text-base leading-relaxed text-slate-600">
                {t(
                  'auth_hero_desc',
                  'A cheerful, welcoming classroom workspace uniting real-time attendance, automated grade reports, AI hints and grading, interactive PDF/PPT lessons, virtual classes, and competitive visual challenges.',
                )}
              </p>

              <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                    <ShieldCheck className="h-4 w-4 text-blue-700" />
                    {lang === 'ar' ? 'بوابات مخصصة لكل دور' : 'Role-Based Portals'}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {lang === 'ar'
                      ? 'مساحات عمل آمنة للمديرين والمعلمين والطلاب وأولياء الأمور.'
                      : 'Dedicated secure workspaces for School Admins, Teachers, Students, and Parents.'}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                    <Sparkles className="h-4 w-4 text-amber-600" />
                    {lang === 'ar' ? 'تلميحات وتصحيح بالذكاء الاصطناعي' : 'AI Hints & AI Grading'}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {lang === 'ar'
                      ? 'تلميحات ذكية للطلاب وتصحيح وتقارير تلقائية باللغة العربية والإنجليزية.'
                      : 'Gentle Socratic hints for students and rubric-aware AI grading and report card narratives.'}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    {lang === 'ar' ? 'الحضور والتقارير والواجبات' : 'Live Attendance & Reports'}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {lang === 'ar'
                      ? 'متابعة الحضور وتنبيهات الواجبات لأولياء الأمور وتقارير الدرجات الفورية.'
                      : 'Real-time roll-call synced to parents and admins alongside printable PDF & Excel grade reports.'}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                    <BookOpen className="h-4 w-4 text-blue-700" />
                    {lang === 'ar' ? 'دروس وتحديات تفاعلية' : 'Virtual Lessons & Challenges'}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {lang === 'ar'
                      ? 'ملفات PDF وPPT وروابط البث المباشر وأدوات الهندسة والكسور والأسس.'
                      : 'PDF/PPT decks, Zoom/Teams/Google Classroom links, Protractor/Ruler tools, 1v1 duels & Crossword Race.'}
                  </p>
                </div>
              </div>

              {/* Annual Plans & InstaPay Highlight (Original Platform Only) */}
              {!isSchoolPortal && (
                <div className="mt-6 rounded-xl border border-teal-200 bg-teal-50/70 p-4 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                    <div className="flex-1 min-w-[min(100%,220px)]">
                      <p className="flex items-center gap-1.5 text-sm font-bold text-teal-950 break-words">
                        <CreditCard className="h-4 w-4 text-teal-700 shrink-0" />
                        <span>
                          {lang === 'ar' ? 'الاشتراكات السنوية · إنستاباي وأكواد الهدايا' : 'Annual Subscriptions · InstaPay & Gift Codes'}
                        </span>
                      </p>
                      <p className="mt-0.5 text-xs text-teal-800 break-words">
                        {lang === 'ar' ? (
                          <>
                            اشتراك ولي الأمر: <span className="font-bold">{parentAnnualFee.toLocaleString()} {currency}/سنة</span> (طالب واحد، حتى لو لم يكن مسجلاً بعد) · اشتراك المعلم: <span className="font-bold">{teacherUnitFee.toLocaleString()} {currency}/طالب/سنة</span> (الحد الأدنى {minTeacherStudents} طالب).
                          </>
                        ) : (
                          <>
                            Parent Plan: <span className="font-bold">{parentAnnualFee.toLocaleString()} {currency}/year</span> (1 student, even if child is not on the system yet) · Teacher Plan: <span className="font-bold">{teacherUnitFee.toLocaleString()} {currency}/student/year</span> (min {minTeacherStudents} students).
                          </>
                        )}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab('subscribe')}
                      className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {lang === 'ar' ? 'اشترك الآن' : 'Subscribe Now'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 text-xs text-slate-500 min-w-0">
              <span className="flex-1 min-w-[min(100%,200px)] break-words">
                {portalSchool
                  ? lang === 'ar'
                    ? `ثبّت تطبيق ${portalSchool.name} بشعاره الخاص على أندرويد وآيفون وماك وويندوز`
                    : `Install ${portalSchool.name} with its school logo on Android, iOS, Mac & Windows`
                  : lang === 'ar'
                    ? 'يعمل كتطبيق على أندرويد وآيفون وماك وويندوز'
                    : 'Installable on Android, iOS, Mac & Windows'}
              </span>
              <PWAInstallButton school={portalSchool} />
            </div>
          </div>
        </section>

        {/* Right Auth & Subscription Card */}
        <section className="flex flex-col justify-center rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 lg:col-span-6">
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">
              {lang === 'ar' ? 'لغة المنصة والذكاء الاصطناعي' : 'Platform & AI Language'}
            </span>
            <LanguageSwitcher compact />
          </div>

          {showOwnerSetup && (
            <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-amber-900">
                <Users className="h-4 w-4" />
                {lang === 'ar' ? 'الإعداد الأولي: تفعيل مالك المنصة' : 'First-Run Setup: Claim Platform Owner'}
              </div>
              <p className="mt-1 text-xs text-amber-800">
                {lang === 'ar'
                  ? 'أنشئ حساب مالك المنصة لإدارة المدارس والمعلمين والاشتراكات وأكواد الهدايا.'
                  : 'Create the initial Platform Owner account to manage schools, admins, teachers, subscriptions, and promo codes.'}
              </p>
              <form onSubmit={handleClaimOwner} className="mt-3 space-y-2.5">
                <input
                  type="text"
                  dir="auto"
                  required
                  placeholder={lang === 'ar' ? 'الاسم الكامل للمالك' : 'Owner Full Name'}
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
                <input
                  type="email"
                  dir="ltr"
                  required
                  placeholder={lang === 'ar' ? 'البريد الإلكتروني للمالك' : 'Owner Email'}
                  value={ownerEmail}
                  onChange={(e) => setOwnerEmail(e.target.value)}
                  className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
                <input
                  type="password"
                  dir="ltr"
                  required
                  minLength={6}
                  placeholder={lang === 'ar' ? 'كلمة المرور (6 أحرف على الأقل)' : 'Choose Password (min 6 chars)'}
                  value={ownerPassword}
                  onChange={(e) => setOwnerPassword(e.target.value)}
                  className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-lg bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-amber-700 disabled:opacity-50"
                >
                  {busy
                    ? lang === 'ar' ? 'جاري الإنشاء…' : 'Creating Owner…'
                    : lang === 'ar' ? 'تفعيل حساب المالك' : 'Claim Platform Owner'}
                </button>
              </form>
            </div>
          )}

          {/* Segmented Role & Subscription Tabs */}
          <div
            className={`grid gap-1.5 rounded-xl bg-slate-100 p-1 ${
              isSchoolPortal ? 'grid-cols-3' : 'grid-cols-2 sm:grid-cols-5'
            }`}
          >
            <button
              type="button"
              onClick={() => setTab('student')}
              className={`rounded-lg px-2 py-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                tab === 'student' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {lang === 'ar' ? 'الطالب' : 'Student'}
            </button>
            <button
              type="button"
              onClick={() => setTab('staff')}
              className={`rounded-lg px-2 py-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                tab === 'staff' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {lang === 'ar' ? 'معلم / ولي أمر' : 'Staff / Parent'}
            </button>
            {!isSchoolPortal && (
              <>
                <button
                  type="button"
                  onClick={() => setTab('subscribe')}
                  className={`rounded-lg px-2 py-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    tab === 'subscribe' ? 'bg-teal-700 text-white shadow-sm' : 'text-teal-800 hover:bg-teal-50'
                  }`}
                >
                  {lang === 'ar' ? 'اشتراك جديد' : 'Subscribe'}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('teacher-signup')}
                  className={`rounded-lg px-2 py-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    tab === 'teacher-signup'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {lang === 'ar' ? 'تجربة المعلم' : 'Teacher Trial'}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setTab('parent-signup')}
              className={`rounded-lg px-2 py-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                tab === 'parent-signup'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {lang === 'ar' ? 'انضمام ولي أمر' : 'Parent Join'}
            </button>
          </div>

          {tab === 'student' && (
            <form onSubmit={handleStudentLogin} className="mt-6 space-y-4">
              <div>
                <h2 className="text-xl font-bold text-slate-900">{t('auth_tab_student', 'Student Sign In')}</h2>
                <p className="mt-0.5 text-sm text-slate-500">
                  {lang === 'ar'
                    ? 'استخدم اسم المستخدم وكلمة المرور المقدمة من معلمك أو ولي أمرك.'
                    : 'Use the username and password provided by your teacher or parent.'}
                </p>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {t('auth_student_username', 'Username')}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  required
                  autoComplete="username"
                  placeholder="e.g. ahmad.s5"
                  value={studentUsername}
                  onChange={(e) => setStudentUsername(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {t('auth_password', 'Password')}
                </label>
                <input
                  type="password"
                  dir="ltr"
                  required
                  autoComplete="current-password"
                  value={studentPassword}
                  onChange={(e) => setStudentPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
              >
                <GraduationCap className="h-4 w-4" />
                {busy
                  ? t('auth_signing_in', 'Signing in…')
                  : lang === 'ar' ? 'ابدأ التعلم' : 'Start Learning'}
              </button>
            </form>
          )}

          {tab === 'staff' && (
            <form onSubmit={handleStaffLogin} className="mt-6 space-y-4">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  {lang === 'ar' ? 'دخول المعلمين والإدارة وأولياء الأمور' : 'Staff & Parent Sign In'}
                </h2>
                <p className="mt-0.5 text-sm text-slate-500">
                  {lang === 'ar'
                    ? 'سجّل الدخول ببريدك الإلكتروني وكلمة المرور المسجلة.'
                    : 'Sign in with your registered email address and password.'}
                </p>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {t('auth_email', 'Email')}
                </label>
                <input
                  type="email"
                  dir="ltr"
                  required
                  autoComplete="email"
                  placeholder="name@school.edu"
                  value={staffEmail}
                  onChange={(e) => setStaffEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {t('auth_password', 'Password')}
                </label>
                <input
                  type="password"
                  dir="ltr"
                  required
                  autoComplete="current-password"
                  value={staffPassword}
                  onChange={(e) => setStaffPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
              >
                {busy ? t('auth_signing_in', 'Signing in…') : t('auth_sign_in', 'Sign In')}
              </button>
            </form>
          )}

          {!isSchoolPortal && tab === 'subscribe' && (
            <form onSubmit={handleSubscribeSubmit} className="mt-5 space-y-4">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  {lang === 'ar' ? 'الاشتراك السنوي أو تفعيل كود هدية' : 'Annual Subscription & Gift Access'}
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  {lang === 'ar'
                    ? 'اشترك عبر إنستاباي أو استخدم كود هدية. يمكن لولي الأمر الاشتراك حتى لو لم يكن ابنه مسجلاً على المنصة بعد.'
                    : 'Subscribe via InstaPay or apply a gift promo code. Parents can subscribe even if their child does not have an account on the system yet.'}
                </p>
              </div>

              {/* Plan Picker */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    setSubPlanType('parent_annual');
                    setAppliedPromo(null);
                  }}
                  className={`rounded-xl border p-3 text-start transition cursor-pointer ${
                    subPlanType === 'parent_annual'
                      ? 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-600'
                      : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50'
                  }`}
                >
                  <p className="text-xs font-bold text-slate-900">
                    {lang === 'ar' ? 'باقة ولي الأمر السنوية' : 'Parent Annual Plan'}
                  </p>
                  <p className="mt-0.5 text-sm font-extrabold text-teal-700 tabular-nums">
                    {parentAnnualFee.toLocaleString()} {currency} / {lang === 'ar' ? 'سنة' : 'year'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    {lang === 'ar'
                      ? 'طالب واحد · تعمل حتى لو لم يكن الطالب مسجلاً بعد'
                      : '1 student · works even if child is not registered yet'}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSubPlanType('teacher_annual');
                    setAppliedPromo(null);
                  }}
                  className={`rounded-xl border p-3 text-start transition cursor-pointer ${
                    subPlanType === 'teacher_annual'
                      ? 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-600'
                      : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50'
                  }`}
                >
                  <p className="text-xs font-bold text-slate-900">
                    {lang === 'ar' ? 'باقة المعلم السنوية' : 'Teacher Annual Plan'}
                  </p>
                  <p className="mt-0.5 text-sm font-extrabold text-teal-700 tabular-nums">
                    {teacherUnitFee.toLocaleString()} {currency} / {lang === 'ar' ? 'طالب / سنة' : 'student / yr'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    {lang === 'ar'
                      ? `الحد الأدنى ${minTeacherStudents} طالب (${(minTeacherStudents * teacherUnitFee).toLocaleString()} ${currency}/سنة)`
                      : `Minimum ${minTeacherStudents} students (${(minTeacherStudents * teacherUnitFee).toLocaleString()} ${currency}/yr)`}
                  </p>
                </button>
              </div>

              {/* Subscriber Account Info */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  type="text"
                  dir="auto"
                  required
                  placeholder={
                    subPlanType === 'teacher_annual'
                      ? lang === 'ar' ? 'اسم المعلم الكامل' : 'Teacher Full Name'
                      : lang === 'ar' ? 'اسم ولي الأمر الكامل' : 'Parent Full Name'
                  }
                  value={subFullName}
                  onChange={(e) => setSubFullName(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
                <input
                  type="email"
                  dir="ltr"
                  required
                  placeholder={t('auth_email', 'Email Address')}
                  value={subEmail}
                  onChange={(e) => setSubEmail(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
                <input
                  type="password"
                  dir="ltr"
                  required
                  minLength={6}
                  placeholder={lang === 'ar' ? 'أنشئ كلمة مرور (6 أحرف على الأقل)' : 'Create Password (min 6)'}
                  value={subPassword}
                  onChange={(e) => setSubPassword(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
                {subPlanType === 'teacher_annual' ? (
                  <input
                    type="text"
                    dir="auto"
                    required
                    placeholder={lang === 'ar' ? 'اسم المدرسة أو الأكاديمية' : 'School / Academy Name'}
                    value={subSchoolName}
                    onChange={(e) => setSubSchoolName(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                ) : (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 flex items-center justify-between">
                    <span>{lang === 'ar' ? 'مقاعد الطلاب' : 'Student seats'}</span>
                    <span className="font-bold text-slate-900">{lang === 'ar' ? 'طالب واحد' : '1 Student'}</span>
                  </div>
                )}
              </div>

              {subPlanType === 'teacher_annual' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-700">
                      {lang === 'ar'
                        ? `عدد الطلاب (الحد الأدنى ${minTeacherStudents})`
                        : `Number of Students (minimum ${minTeacherStudents})`}
                    </label>
                    <div className="flex items-center gap-1.5">
                      {[20, 30, 50, 100].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setSubStudentCount(preset)}
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold cursor-pointer ${
                            effectiveStudentCount === preset
                              ? 'border-teal-600 bg-teal-600 text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      type="number"
                      dir="ltr"
                      min={minTeacherStudents}
                      max={5000}
                      required
                      value={subStudentCount}
                      onChange={(e) => setSubStudentCount(Math.max(minTeacherStudents, Number(e.target.value) || minTeacherStudents))}
                      className="w-28 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold tabular-nums"
                    />
                    <p className="text-xs text-slate-600">
                      {effectiveStudentCount} {lang === 'ar' ? 'طالب' : 'students'} × {teacherUnitFee} {currency} ={' '}
                      <span className="font-bold text-slate-900 tabular-nums">
                        {baseTotal.toLocaleString()} {currency}/{lang === 'ar' ? 'سنة' : 'year'}
                      </span>
                    </p>
                  </div>
                </div>
              )}

              {subPlanType === 'parent_annual' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                  <p className="text-xs font-bold text-slate-800">
                    {lang === 'ar' ? 'إعداد حساب الطالب (طالب واحد مشمول)' : 'Child Account Setup (1 Student Included)'}
                  </p>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                    <button
                      type="button"
                      onClick={() => setSubChildMode('create')}
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold text-start cursor-pointer ${
                        subChildMode === 'create'
                          ? 'border-teal-600 bg-teal-600 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {lang === 'ar' ? 'غير مسجل بعد (إنشاء الآن)' : 'Not on system yet (Create now)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubChildMode('later')}
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold text-start cursor-pointer ${
                        subChildMode === 'later'
                          ? 'border-teal-600 bg-teal-600 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {lang === 'ar' ? 'اشترك الآن وأضف الطالب لاحقاً' : 'Subscribe now, add child later'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubChildMode('existing')}
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold text-start cursor-pointer ${
                        subChildMode === 'existing'
                          ? 'border-teal-600 bg-teal-600 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {lang === 'ar' ? 'ربط حساب طالب حالي' : 'Link existing username'}
                    </button>
                  </div>

                  {subChildMode === 'create' && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <input
                        type="text"
                        dir="auto"
                        required
                        placeholder={lang === 'ar' ? 'اسم الطالب الكامل' : 'Child Full Name'}
                        value={subChildFullName}
                        onChange={(e) => setSubChildFullName(e.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                      />
                      <input
                        type="text"
                        dir="ltr"
                        required
                        placeholder={lang === 'ar' ? 'اسم المستخدم للطالب' : 'New Student Username'}
                        value={subChildUsername}
                        onChange={(e) => setSubChildUsername(e.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                      />
                      <input
                        type="password"
                        dir="ltr"
                        required
                        minLength={6}
                        placeholder={lang === 'ar' ? 'كلمة مرور الطالب (+6)' : 'Child Password (6+)'}
                        value={subChildPassword}
                        onChange={(e) => setSubChildPassword(e.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                  )}

                  {subChildMode === 'later' && (
                    <p className="text-[11px] text-slate-600">
                      {lang === 'ar'
                        ? 'لا مشكلة إن لم يكن ابنك مسجلاً بعد — يمكنك إنشاء حسابه أو ربطه من بوابة ولي الأمر مباشرة بعد الاشتراك.'
                        : 'No problem if your child is not on the system yet — you can create or link their student username inside your Parent Portal right after subscribing.'}
                    </p>
                  )}

                  {subChildMode === 'existing' && (
                    <input
                      type="text"
                      dir="ltr"
                      required
                      placeholder={lang === 'ar' ? 'اسم مستخدم الطالب الحالي (مثال: ahmad.s5)' : 'Existing Child Student Username (e.g. ahmad.s5)'}
                      value={subExistingChildUsername}
                      onChange={(e) => setSubExistingChildUsername(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                    />
                  )}
                </div>
              )}

              {/* Gift Promo Code */}
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-2">
                <label className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
                  <Gift className="h-3.5 w-3.5 text-amber-700" />
                  {lang === 'ar' ? 'هل لديك كود هدية / خصم؟ (اختياري)' : 'Have a Gift / Promo Code? (Optional)'}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    dir="ltr"
                    placeholder={lang === 'ar' ? 'أدخل كود الهدية (مثال: GIFT-2026)' : 'Enter gift promo code (e.g. GIFT-2026)'}
                    value={subPromoInput}
                    onChange={(e) => {
                      setSubPromoInput(e.target.value.toUpperCase());
                      if (appliedPromo) setAppliedPromo(null);
                    }}
                    className="flex-1 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-mono uppercase focus:border-teal-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={validatingPromo || !subPromoInput.trim()}
                    onClick={handleValidatePromo}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <Tag className="h-3.5 w-3.5" />
                    {validatingPromo
                      ? lang === 'ar' ? 'جاري التحقق…' : 'Checking…'
                      : lang === 'ar' ? 'تطبيق الكود' : 'Apply Code'}
                  </button>
                </div>
                {appliedPromo && (
                  <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                    <p className="font-bold">
                      {lang === 'ar'
                        ? `تم تفعيل كود الهدية ${appliedPromo.code}! ${
                            appliedPromo.duration_type === 'lifetime'
                              ? 'تم إعفاء الرسوم مدى الحياة.'
                              : `تم إعفاء الرسوم لمدة ${appliedPromo.duration_days} يوماً.`
                          }`
                        : `Gift code ${appliedPromo.code} applied! ${
                            appliedPromo.duration_type === 'lifetime'
                              ? 'Subscription fee removed for lifetime.'
                              : `Subscription fee removed for ${appliedPromo.duration_days} days.`
                          }`}
                    </p>
                    {appliedPromo.gift_note && (
                      <p className="mt-0.5 text-[11px] text-emerald-800">{appliedPromo.gift_note}</p>
                    )}
                  </div>
                )}
              </div>

              {/* InstaPay Payment Box */}
              {!appliedPromo && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-blue-950">
                        {lang === 'ar' ? 'الدفع عبر إنستاباي (InstaPay)' : 'Pay via InstaPay'}
                      </p>
                      <p className="text-[11px] text-blue-800">
                        {lang === 'ar' ? 'اسم الحساب:' : 'Account:'}{' '}
                        <span className="font-semibold">{billingInfo.instapay_account_name || 'Campfire Education'}</span>
                      </p>
                    </div>
                    <p className="text-sm font-extrabold text-blue-950 tabular-nums">
                      {lang === 'ar' ? 'الإجمالي:' : 'Total:'} {finalTotal.toLocaleString()} {currency} / {lang === 'ar' ? 'سنة' : 'year'}
                    </p>
                  </div>

                  {billingInfo.instapay_handle || billingInfo.instapay_link ? (
                    <div className="space-y-2 rounded-lg border border-blue-200 bg-white p-2.5 text-xs">
                      {billingInfo.instapay_handle && (
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <span className="text-slate-600 min-w-0 flex-1 break-words">
                            {lang === 'ar' ? 'عنوان إنستاباي:' : 'InstaPay Address:'}{' '}
                            <span dir="ltr" className="font-mono font-bold text-slate-900 break-all">
                              {billingInfo.instapay_handle}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => void copyText(billingInfo.instapay_handle, 'InstaPay address')}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
                          >
                            <Copy className="h-3 w-3" /> {lang === 'ar' ? 'نسخ' : 'Copy'}
                          </button>
                        </div>
                      )}
                      {billingInfo.instapay_link && (
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <a
                            href={billingInfo.instapay_link}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline min-w-0 flex-1 truncate"
                          >
                            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">
                              {lang === 'ar' ? 'فتح رابط الدفع إنستاباي' : 'Open InstaPay Payment Link'}
                            </span>
                          </a>
                          <button
                            type="button"
                            onClick={() => void copyText(billingInfo.instapay_link, 'InstaPay link')}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
                          >
                            <Copy className="h-3 w-3" /> {lang === 'ar' ? 'نسخ' : 'Copy'}
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900">
                      {lang === 'ar'
                        ? 'لم يضف المالك عنوان إنستاباي بعد. أدخل رقم المرجع بعد التواصل مع المالك أو استخدم كود هدية بالأعلى.'
                        : 'Owner has not linked an InstaPay handle yet. Enter your reference after arranging payment with the Owner, or apply a Gift Promo Code above.'}
                    </p>
                  )}

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      dir="auto"
                      placeholder={lang === 'ar' ? 'حساب إنستاباي المرسل / اسمك' : 'Your InstaPay Handle / Sender Name'}
                      value={instapaySender}
                      onChange={(e) => setInstapaySender(e.target.value)}
                      className="rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs focus:border-blue-600 focus:outline-none"
                    />
                    <input
                      type="text"
                      dir="ltr"
                      required={!appliedPromo}
                      placeholder={lang === 'ar' ? 'رقم مرجع التحويل إنستاباي *' : 'InstaPay Reference Number *'}
                      value={instapayReference}
                      onChange={(e) => setInstapayReference(e.target.value)}
                      className="rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
              >
                {busy
                  ? lang === 'ar' ? 'جاري الإرسال…' : 'Submitting…'
                  : appliedPromo
                    ? lang === 'ar' ? 'تفعيل الاشتراك المجاني بكود الهدية' : 'Activate Free Subscription with Gift Code'
                    : lang === 'ar'
                      ? `تأكيد اشتراك إنستاباي (${finalTotal.toLocaleString()} ${currency})`
                      : `Submit InstaPay Subscription (${finalTotal.toLocaleString()} ${currency})`}
              </button>
            </form>
          )}

          {!isSchoolPortal && tab === 'teacher-signup' && (
            <form onSubmit={handleTeacherSignup} className="mt-6 space-y-3.5">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  {lang === 'ar' ? 'تسجيل معلم جديد' : 'Teacher Registration'}
                </h2>
                <p className="mt-0.5 text-sm text-amber-700">
                  {lang === 'ar' ? 'يشمل فترة تجربة مجانية 30 يوماً، أو ' : 'Includes a 30-day free trial, or '}
                  <button
                    type="button"
                    onClick={() => {
                      setSubPlanType('teacher_annual');
                      setTab('subscribe');
                    }}
                    className="font-bold underline cursor-pointer"
                  >
                    {lang === 'ar'
                      ? `اشترك سنوياً (${teacherUnitFee} ${currency}/طالب، بحد أدنى ${minTeacherStudents})`
                      : `subscribe annually (${teacherUnitFee} ${currency}/student, min ${minTeacherStudents})`}
                  </button>
                  .
                </p>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {t('auth_full_name', 'Full Name')}
                </label>
                <input
                  type="text"
                  dir="auto"
                  required
                  value={teacherName}
                  onChange={(e) => setTeacherName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {t('auth_school_name', 'School Name')}
                </label>
                <input
                  type="text"
                  dir="auto"
                  required
                  placeholder={lang === 'ar' ? 'مثال: مدرسة النور الحديثة' : 'e.g. Oakridge International Academy'}
                  value={teacherSchool}
                  onChange={(e) => setTeacherSchool(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-500 break-words">
                  {lang === 'ar'
                    ? 'إذا كانت المدرسة غير مسجلة بعد، يتم إرسال طلب لموافقة مالك المنصة قبل إنشائها.'
                    : 'If this is a new school, a creation request is sent to the Platform Owner for approval first.'}
                </p>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {t('auth_email', 'Email')}
                </label>
                <input
                  type="email"
                  dir="ltr"
                  required
                  value={teacherEmail}
                  onChange={(e) => setTeacherEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {lang === 'ar' ? 'كلمة المرور (6 أحرف على الأقل)' : 'Password (min 6)'}
                </label>
                <input
                  type="password"
                  dir="ltr"
                  required
                  minLength={6}
                  value={teacherPassword}
                  onChange={(e) => setTeacherPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
              >
                {busy
                  ? lang === 'ar' ? 'جاري إنشاء المساحة…' : 'Creating Workspace…'
                  : lang === 'ar' ? 'ابدأ التجربة المجانية (30 يوماً)' : 'Start 30-Day Free Trial'}
              </button>
            </form>
          )}

          {tab === 'parent-signup' && (
            <form onSubmit={handleParentSignup} className="mt-6 space-y-3.5">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  {lang === 'ar' ? 'تسجيل حساب ولي الأمر' : 'Parent Portal Sign Up'}
                </h2>
                <p className="mt-0.5 text-sm text-slate-500">
                  {isSchoolPortal ? (
                    lang === 'ar'
                      ? `اربط حسابك باسم مستخدم الطالب الخاص بك في ${portalSchool!.name} (أو أضفه لاحقاً).`
                      : `Link your account using your child's student username at ${portalSchool!.name} (or add it later).`
                  ) : (
                    <>
                      {lang === 'ar' ? 'اربط اسم مستخدم طالب حالي، أو ' : 'Link an existing student username, or '}
                      <button
                        type="button"
                        onClick={() => {
                          setSubPlanType('parent_annual');
                          setTab('subscribe');
                        }}
                        className="font-semibold text-teal-700 underline cursor-pointer"
                      >
                        {lang === 'ar'
                          ? `اشترك هنا إن لم يكن ابنك مسجلاً بعد (${parentAnnualFee.toLocaleString()} ${currency}/سنة)`
                          : `subscribe here if your child is not on the system yet (${parentAnnualFee.toLocaleString()} ${currency}/yr)`}
                      </button>
                      .
                    </>
                  )}
                </p>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {lang === 'ar' ? 'اسم ولي الأمر الكامل' : 'Parent Full Name'}
                </label>
                <input
                  type="text"
                  dir="auto"
                  required
                  value={parentName}
                  onChange={(e) => setParentName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {t('auth_email', 'Email')}
                </label>
                <input
                  type="email"
                  dir="ltr"
                  required
                  value={parentEmail}
                  onChange={(e) => setParentEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {lang === 'ar' ? 'كلمة المرور (6 أحرف على الأقل)' : 'Password (min 6)'}
                </label>
                <input
                  type="password"
                  dir="ltr"
                  required
                  minLength={6}
                  value={parentPassword}
                  onChange={(e) => setParentPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {lang === 'ar'
                    ? 'اسم مستخدم الطالب (اختياري، يمكن ربطه لاحقاً)'
                    : "Child's Student Username (optional, can link later)"}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  placeholder="e.g. ahmad.s5"
                  value={parentChildUsername}
                  onChange={(e) => setParentChildUsername(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
              >
                {busy
                  ? lang === 'ar' ? 'جاري إنشاء الحساب…' : 'Creating Parent Account…'
                  : lang === 'ar' ? 'إنشاء حساب ولي الأمر' : 'Create Parent Account'}
              </button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
};
