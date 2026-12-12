import React, { createContext, useContext, useEffect, useState } from 'react';
import { Globe } from 'lucide-react';
import { getAppLanguage, setAppLanguagePreference } from './api';
import type { UserRole } from '../types';

export type AppLang = 'en' | 'ar';

const TRANSLATIONS: Record<string, { en: string; ar: string }> = {
  // Brand & Common
  brand_name: { en: 'Campfire', ar: 'كامب فاير' },
  school_ai_hub: { en: 'School & AI Hub', ar: 'منصة المدرسة والذكاء الاصطناعي' },
  workspace: { en: 'Workspace', ar: 'مساحة العمل' },
  sign_out: { en: 'Sign out', ar: 'تسجيل الخروج' },
  online: { en: 'Online', ar: 'متصل' },
  messages: { en: 'Messages', ar: 'الرسائل' },
  refresh: { en: 'Refresh', ar: 'تحديث' },
  loading_workspace: { en: 'Loading Campfire workspace…', ar: 'جاري تحميل المنصة…' },
  save: { en: 'Save', ar: 'حفظ' },
  cancel: { en: 'Cancel', ar: 'إلغاء' },
  close: { en: 'Close', ar: 'إغلاق' },
  delete: { en: 'Delete', ar: 'حذف' },
  back: { en: 'Back', ar: 'رجوع' },
  exit: { en: 'Exit', ar: 'خروج' },
  pts: { en: 'pts', ar: 'نقطة' },
  solved: { en: 'solved', ar: 'محلولة' },
  add_only_staff_view: { en: 'Add-Only Staff View', ar: 'عرض الإضافة فقط للمشرف' },
  read_only_exit: { en: 'Back to My Account', ar: 'العودة إلى حسابي' },
  school_system_scope: { en: 'School System', ar: 'نظام المدرسة' },
  all_schools_platform: { en: 'All Schools (Platform)', ar: 'كل المدارس (المنصة)' },
  staff_account_view: { en: 'Staff Account View', ar: 'عرض حساب الموظف' },
  my_account: { en: 'My Account', ar: 'حسابي' },
  active_online_now: { en: 'Active & Online Now', ar: 'المتصلون الآن' },
  no_active_users: { en: 'No active users in your visibility scope yet.', ar: 'لا يوجد مستخدمون متصلون حالياً.' },

  // Roles
  role_owner: { en: 'Platform Owner', ar: 'مالك المنصة' },
  role_admin: { en: 'Principal / School Admin', ar: 'مدير المدرسة' },
  role_teacher: { en: 'Teacher', ar: 'معلم / معلمة' },
  role_student: { en: 'Student', ar: 'طالب / طالبة' },
  role_parent: { en: 'Parent / Guardian', ar: 'ولي أمر' },

  // Navigation Tabs
  tab_schools: { en: 'Schools', ar: 'المدارس' },
  tab_billing: { en: 'Subscriptions & Promo', ar: 'الاشتراكات والأكواد' },
  tab_questions: { en: 'Subjects & Bank', ar: 'المواد وبنك الأسئلة' },
  tab_topics_bank: { en: 'Topics & Bank', ar: 'الدروس وبنك الأسئلة' },
  tab_quiz_maker: { en: 'Quiz Maker', ar: 'صانع الاختبارات' },
  tab_quizzes: { en: 'Quizzes', ar: 'الاختبارات' },
  tab_teachers: { en: 'Leadership & Staff', ar: 'الإدارة والمعلمون' },
  tab_dept_staff: { en: 'Department Staff', ar: 'معلمو القسم' },
  tab_subj_staff: { en: 'Subject Staff', ar: 'معلمو المادة' },
  tab_classroom_owner: { en: 'Classes & Roster', ar: 'الفصول والطلاب' },
  tab_classroom_admin: { en: 'School Roster', ar: 'قائمة المدرسة' },
  tab_classroom_teacher: { en: 'My Classroom', ar: 'فصلي الدراسي' },
  tab_schedule: { en: 'School Schedule', ar: 'الجدول المدرسي' },
  tab_weekly_plans: { en: 'Weekly Plans', ar: 'الخطط الأسبوعية' },
  tab_tasks: { en: 'Task Requests', ar: 'المهام المطلوبة' },
  tab_my_tasks: { en: 'My Tasks', ar: 'مهامي' },
  tab_homework: { en: 'Homework', ar: 'الواجبات المنزلية' },
  tab_attendance: { en: 'Attendance', ar: 'الحضور والغياب' },
  tab_materials: { en: 'Materials & Live', ar: 'الدروس والبث المباشر' },
  tab_materials_student: { en: 'Lessons & Files', ar: 'الدروس والملفات' },
  tab_marks: { en: 'Marks & Notes', ar: 'الدرجات والملاحظات' },
  tab_reports: { en: 'Reports & AI', ar: 'التقارير والذكاء الاصطناعي' },
  tab_data_analysis: { en: 'Data Analysis', ar: 'تحليل البيانات' },
  tab_games_owner: { en: 'HTML Games', ar: 'الألعاب التعليمية' },
  tab_games: { en: 'Game Arcade', ar: 'صالة الألعاب' },
  tab_feed: { en: 'Campfire Feed', ar: 'ساحة التفاعل' },
  tab_certificates: { en: 'Certificates', ar: 'الشهادات' },
  tab_leaderboard: { en: 'Leaderboard', ar: 'لوحة الصدارة' },
  tab_global_ranks: { en: 'Global Ranks', ar: 'الترتيب العام' },
  tab_class_ranks: { en: 'Class Ranks', ar: 'ترتيب الفصل' },
  tab_practice: { en: 'Practice Arena', ar: 'ساحة التدريب' },
  tab_challenges: { en: '1v1 & Crossword', ar: 'تحدي ١ ضد ١ والكلمات' },
  tab_my_progress: { en: 'My Progress', ar: 'مستواي وتقدمي' },
  tab_child_progress: { en: 'Child Progress', ar: 'متابعة الأبناء' },

  // Auth & Landing Page
  auth_hero_title: { en: 'Campfire', ar: 'كامب فاير' },
  auth_hero_subtitle: {
    en: 'Multi-Subject Learning, AI Tutor & School Hub',
    ar: 'منصة تعليمية متعددة المواد مع معلّم ذكي وإدارة مدرسية متكاملة',
  },
  auth_hero_desc: {
    en: 'Interactive practice across Arabic, Mathematics, Science & English with AI hints and grading, live classes, homework parent alerts, attendance, and automated report cards.',
    ar: 'تدريبات تفاعلية في اللغة العربية والرياضيات والعلوم والإنجليزية بالذكاء الاصطناعي، مع فصول مباشرة، وتنبيهات الواجبات لأولياء الأمور، والحضور والتقارير التلقائية.',
  },
  auth_tab_student: { en: 'Student Sign In', ar: 'دخول الطالب' },
  auth_tab_staff: { en: 'Teacher / Admin / Parent Sign In', ar: 'دخول المعلم / المدير / ولي الأمر' },
  auth_tab_subscribe: { en: 'Subscribe (InstaPay / Gift Code)', ar: 'الاشتراك (إنستاباي / كود هدية)' },
  auth_tab_teacher_trial: { en: 'Teacher Trial', ar: 'تجربة مجانية للمعلم' },
  auth_tab_parent_link: { en: 'Parent Link', ar: 'ربط ولي الأمر' },
  auth_student_username: { en: 'Student Username', ar: 'اسم مستخدم الطالب' },
  auth_password: { en: 'Password', ar: 'كلمة المرور' },
  auth_email: { en: 'Email Address', ar: 'البريد الإلكتروني' },
  auth_full_name: { en: 'Full Name', ar: 'الاسم الكامل' },
  auth_school_name: { en: 'School Name', ar: 'اسم المدرسة' },
  auth_sign_in: { en: 'Sign In', ar: 'تسجيل الدخول' },
  auth_signing_in: { en: 'Signing in…', ar: 'جاري تسجيل الدخول…' },

  // Math Formula Buttons
  math_fraction: { en: 'Fraction', ar: 'كسر اعتيادي' },
  math_mixed: { en: 'Mixed Number', ar: 'عدد كسري' },
  math_power: { en: 'Power (Index)', ar: 'الأس (القوة)' },
  math_whole: { en: 'Whole', ar: 'العدد الصحيح' },
  math_numerator: { en: 'Numerator (Top)', ar: 'البسط (أعلى)' },
  math_denominator: { en: 'Denominator (Bottom)', ar: 'المقام (أسفل)' },
  math_base: { en: 'Base', ar: 'الأساس' },
  math_exponent: { en: 'Power / Index', ar: 'الأس (القوة)' },
  math_insert_fraction: { en: 'Insert Fraction', ar: 'إدراج الكسر' },
  math_insert_mixed: { en: 'Insert Mixed Number', ar: 'إدراج العدد الكسري' },
  math_insert_power: { en: 'Insert Power', ar: 'إدراج الأس' },
  math_preview: { en: 'Preview', ar: 'معاينة' },

  // AI Tutor / Practice
  ai_get_hint: { en: 'Get AI Hint', ar: 'احصل على تلميح ذكي' },
  ai_thinking: { en: 'AI Thinking…', ar: 'الذكاء الاصطناعي يفكر…' },
  ai_grade_steps: { en: 'Grade My Workings with AI', ar: 'تصحيح خطوات الحل بالذكاء الاصطناعي' },
  ai_grading: { en: 'AI Grading…', ar: 'جاري التصحيح بالذكاء الاصطناعي…' },
  check_answer: { en: 'Check Answer', ar: 'تحقق من الإجابة' },
  type_answer_placeholder: { en: 'Type your answer (Arabic, English, or math)…', ar: 'اكتب إجابتك هنا (بالعربية أو الإنجليزية أو بالأرقام)…' },
  explain_steps_placeholder: { en: 'Write your steps or explanation…', ar: 'اكتب خطوات الحل أو الشرح هنا…' },
  filter_all: { en: 'All', ar: 'الكل' },
  filter_unsolved: { en: 'Unsolved', ar: 'غير محلولة' },
  filter_solved: { en: 'Solved', ar: 'محلولة' },

  // Homework Tracker
  hw_title: { en: 'Homework Tracker & Parent Auto-Alerts', ar: 'متابعة الواجبات وتنبيهات أولياء الأمور' },
  hw_new: { en: 'New Homework', ar: 'واجب جديد' },
  hw_create_heading: { en: 'Create Homework Assignment', ar: 'إضافة واجب منزلي جديد' },
  hw_completed: { en: 'Completed', ar: 'تم الحل كاملاً' },
  hw_missing_pages: { en: 'Missing Pages', ar: 'صفحات ناقصة' },
  hw_not_done: { en: "Didn't Do It", ar: 'لم يحل الواجب' },
  hw_save_all: { en: 'Save All & Notify Parents', ar: 'حفظ الكل وإرسال التنبيهات للأهل' },
  hw_unsolved_pages: { en: 'Unsolved Page(s)', ar: 'أرقام الصفحات غير المحلولة' },

  // Messages
  msg_direct: { en: 'Direct Messages', ar: 'الرسائل المباشرة' },
  msg_broadcast: { en: 'Broadcast', ar: 'رسالة جماعية' },
  msg_groups: { en: 'Subject Groups', ar: 'مجموعات المواد' },
  msg_placeholder: { en: 'Write a message…', ar: 'اكتب رسالتك هنا…' },
  msg_send: { en: 'Send', ar: 'إرسال' },
};

interface LanguageContextValue {
  lang: AppLang;
  dir: 'ltr' | 'rtl';
  isRtl: boolean;
  setLang: (next: AppLang) => void;
  toggleLang: () => void;
  t: (key: string, fallback?: string) => string;
  tr: (en: string, ar: string) => string;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: 'en',
  dir: 'ltr',
  isRtl: false,
  setLang: () => {},
  toggleLang: () => {},
  t: (k, fb) => fb || TRANSLATIONS[k]?.en || k,
  tr: (en) => en,
});

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<AppLang>(() => getAppLanguage());

  const setLang = (next: AppLang) => {
    setLangState(next);
    setAppLanguagePreference(next);
  };

  useEffect(() => {
    setAppLanguagePreference(lang);
  }, [lang]);

  const toggleLang = () => setLang(lang === 'ar' ? 'en' : 'ar');
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const t = (key: string, fallback?: string): string => {
    const entry = TRANSLATIONS[key];
    if (entry) return entry[lang];
    return fallback ?? key;
  };
  const tr = (en: string, ar: string): string => (lang === 'ar' ? ar : en);

  return (
    <LanguageContext.Provider value={{ lang, dir, isRtl: lang === 'ar', setLang, toggleLang, t, tr }}>
      {children}
    </LanguageContext.Provider>
  );
};

export function useI18n(): LanguageContextValue {
  return useContext(LanguageContext);
}

export function getLocalizedRoleLabel(role: UserRole, lang: AppLang): string {
  const key = `role_${role}`;
  return TRANSLATIONS[key]?.[lang] || role;
}

export const LanguageSwitcher: React.FC<{ className?: string; compact?: boolean }> = ({
  className = '',
  compact = false,
}) => {
  const { lang, setLang } = useI18n();
  return (
    <div
      className={`inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5 shadow-2xs ${className}`}
      role="group"
      aria-label="Language switcher"
    >
      <button
        type="button"
        onClick={() => setLang('en')}
        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
          lang === 'en' ? 'bg-teal-600 text-white' : 'text-slate-600 hover:bg-slate-100'
        }`}
      >
        {!compact && <Globe className="h-3 w-3" />}
        <span>EN</span>
      </button>
      <button
        type="button"
        onClick={() => setLang('ar')}
        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
          lang === 'ar' ? 'bg-teal-600 text-white' : 'text-slate-600 hover:bg-slate-100'
        }`}
      >
        <span>العربية</span>
      </button>
    </div>
  );
};
