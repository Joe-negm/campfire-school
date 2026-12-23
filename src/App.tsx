import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Award,
  BarChart3,
  Bell,
  BellOff,
  BellRing,
  BookOpen,
  Building2,
  Calendar,
  CalendarDays,
  Camera,
  CheckSquare,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  Eye,
  FileSpreadsheet,
  FolderOpen,
  Gamepad2,
  Gift,
  GraduationCap,
  Grid3X3,
  Layers,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  Sparkles,
  Swords,
  TrendingUp,
  Trophy,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AttendanceView } from './components/AttendanceView';
import { AuthScreen } from './components/AuthScreen';
import { BillingManagementView } from './components/BillingManagementView';
import {
  CollapsibleSection,
  FoldControlsProvider,
  useFoldControls,
} from './components/CollapsibleSection';
import { ChallengesView } from './components/ChallengesView';
import { CommunityViews } from './components/CommunityViews';
import { DataAnalysisView } from './components/DataAnalysisView';
import { GamesGalleryView } from './components/GamesGalleryView';
import { HomeworkView } from './components/HomeworkView';
import { MaterialsLessonsView } from './components/MaterialsLessonsView';
import { MeasuringToolsModal } from './components/MeasuringToolsModal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { ProtectedWatermarkOverlay } from './components/AntiCheatShield';
import { MessagesModal } from './components/MessagesModal';
import { QuizMakerView } from './components/QuizMakerView';
import { QuizMarksAndReportsView } from './components/QuizMarksAndReportsView';
import { ScheduleView } from './components/ScheduleView';
import { SchoolAdminOwnerView } from './components/SchoolAdminOwnerView';
import { SeenActivityModal } from './components/SeenActivityModal';
import { StudentPracticeView } from './components/StudentPracticeView';
import { TasksView } from './components/TasksView';
import { UserAvatar } from './components/UserAvatar';
import { WeeklyPlansView } from './components/WeeklyPlansView';
import {
  applyDocumentSchoolBranding,
  getRequestedSchoolIdFromLocation,
  getSchoolPortalPath,
  getSchoolPwaIconUrl,
  resolveSafeUploadImageUrl,
  resolveSchoolTheme,
} from './lib/schoolPwa';
import {
  apiRequest,
  connectRealtimeSocket,
  hasActiveSession,
  setAuthToken,
  setOwnerSchoolId,
  setSessionActive,
  setViewAsUserId,
  uploadFile,
} from './lib/api';
import { getHierarchyLabel, isHeadOfDepartment, isHeadOfSubject } from './lib/hierarchy';
import { LanguageSwitcher, useI18n } from './lib/i18n';
import { formatOfflineDuration } from './lib/presence';
import {
  getCurrentPushSubscription,
  getNotificationPermission,
  isPushSupported,
  sendTestDevicePush,
  showBrowserFallbackNotification,
  subscribeUserToDevicePush,
  unsubscribeDevicePush,
} from './lib/pushNotifications';
import type {
  AttemptResult,
  DemoCredentialsGrouped,
  Department,
  MathQuestion,
  OnlinePresenceUser,
  OwnerAuditAlert,
  QuestionAssignment,
  RestrictedAccountSummary,
  School,
  SchoolClass,
  SchoolCreationRequest,
  Subject,
  TeacherTask,
  Topic,
  UserProfile,
  YearGroupConfig,
} from './types';

type AppTab =
  | 'practice'
  | 'quiz-maker'
  | 'challenges'
  | 'games'
  | 'materials'
  | 'homework'
  | 'attendance'
  | 'marks'
  | 'reports'
  | 'data-analysis'
  | 'parent-progress'
  | 'classroom'
  | 'schedule'
  | 'weekly-plans'
  | 'tasks'
  | 'schools'
  | 'questions'
  | 'teachers'
  | 'feed'
  | 'class-leaderboard'
  | 'certificates'
  | 'leaderboard'
  | 'billing';

interface NavItem {
  id: AppTab;
  label: string;
  icon: React.ReactNode;
}

interface ToastMessage {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'error';
}

function getLocalizedHierarchyLabel(
  user: UserProfile,
  departments: Department[],
  subjects: Subject[],
  lang: 'en' | 'ar',
): string {
  const en = getHierarchyLabel(user, departments, subjects);
  if (lang !== 'ar') return en;
  const map: Record<string, string> = {
    'Platform Owner': 'مالك المنصة',
    Principal: 'مدير المدرسة',
    'Principal / School Admin': 'مدير / إدارة المدرسة',
    'School Admin': 'إدارة المدرسة',
    'Head of Department': 'رئيس القسم',
    'Head of Subject': 'مشرف المادة',
    'Subject Staff': 'معلم المادة',
    'Subject Teacher': 'معلم المادة',
    'Parent / Guardian': 'ولي أمر',
    Student: 'طالب / طالبة',
  };
  return map[en] || en;
}

function getTabsForRole(
  user: UserProfile,
  departments: Department[],
  subjects: Subject[],
  t: (k: string, fb?: string) => string,
): NavItem[] {
  const isHoD = isHeadOfDepartment(user, departments);
  const isHoS = isHeadOfSubject(user, subjects);
  switch (user.role) {
    case 'owner':
      return [
        { id: 'schools', label: t('tab_schools', 'Schools'), icon: <Building2 className="h-4 w-4" /> },
        { id: 'billing', label: t('tab_billing', 'Subscriptions & Promo'), icon: <CreditCard className="h-4 w-4" /> },
        { id: 'questions', label: t('tab_questions', 'Subjects & Bank'), icon: <Layers className="h-4 w-4" /> },
        { id: 'quiz-maker', label: t('tab_quiz_maker', 'Quiz Maker'), icon: <CheckSquare className="h-4 w-4" /> },
        { id: 'teachers', label: t('tab_teachers', 'Leadership & Staff'), icon: <ShieldCheck className="h-4 w-4" /> },
        { id: 'classroom', label: t('tab_classroom_owner', 'Classes & Roster'), icon: <Users className="h-4 w-4" /> },
        { id: 'schedule', label: t('tab_schedule', 'School Schedule'), icon: <Calendar className="h-4 w-4" /> },
        { id: 'weekly-plans', label: t('tab_weekly_plans', 'Weekly Plans'), icon: <CalendarDays className="h-4 w-4" /> },
        { id: 'tasks', label: t('tab_tasks', 'Task Requests'), icon: <ClipboardList className="h-4 w-4" /> },
        { id: 'homework', label: t('tab_homework', 'Homework'), icon: <CheckSquare className="h-4 w-4" /> },
        { id: 'attendance', label: t('tab_attendance', 'Attendance'), icon: <ClipboardCheck className="h-4 w-4" /> },
        { id: 'materials', label: t('tab_materials', 'Materials & Live'), icon: <FolderOpen className="h-4 w-4" /> },
        { id: 'marks', label: t('tab_marks', 'Marks & Notes'), icon: <FileSpreadsheet className="h-4 w-4" /> },
        { id: 'reports', label: t('tab_reports', 'Reports & AI'), icon: <BarChart3 className="h-4 w-4" /> },
        { id: 'data-analysis', label: t('tab_data_analysis', 'Data Analysis'), icon: <TrendingUp className="h-4 w-4" /> },
        { id: 'games', label: t('tab_games_owner', 'HTML Games'), icon: <Gamepad2 className="h-4 w-4" /> },
        { id: 'feed', label: t('tab_feed', 'Campfire Feed'), icon: <Sparkles className="h-4 w-4" /> },
        { id: 'certificates', label: t('tab_certificates', 'Certificates'), icon: <Award className="h-4 w-4" /> },
        { id: 'leaderboard', label: t('tab_leaderboard', 'Leaderboard'), icon: <Trophy className="h-4 w-4" /> },
      ];
    case 'admin':
      return [
        { id: 'classroom', label: t('tab_classroom_admin', 'School Roster'), icon: <Users className="h-4 w-4" /> },
        { id: 'teachers', label: t('tab_teachers', 'Leadership & Staff'), icon: <ShieldCheck className="h-4 w-4" /> },
        { id: 'questions', label: t('tab_questions', 'Subjects & Bank'), icon: <Layers className="h-4 w-4" /> },
        { id: 'quiz-maker', label: t('tab_quiz_maker', 'Quiz Maker'), icon: <CheckSquare className="h-4 w-4" /> },
        { id: 'schedule', label: t('tab_schedule', 'School Schedule'), icon: <Calendar className="h-4 w-4" /> },
        { id: 'weekly-plans', label: t('tab_weekly_plans', 'Weekly Plans'), icon: <CalendarDays className="h-4 w-4" /> },
        { id: 'tasks', label: t('tab_tasks', 'Task Requests'), icon: <ClipboardList className="h-4 w-4" /> },
        { id: 'homework', label: t('tab_homework', 'Homework'), icon: <CheckSquare className="h-4 w-4" /> },
        { id: 'attendance', label: t('tab_attendance', 'Attendance'), icon: <ClipboardCheck className="h-4 w-4" /> },
        { id: 'materials', label: t('tab_materials', 'Materials & Live'), icon: <FolderOpen className="h-4 w-4" /> },
        { id: 'marks', label: t('tab_marks', 'Marks & Notes'), icon: <FileSpreadsheet className="h-4 w-4" /> },
        { id: 'reports', label: t('tab_reports', 'Reports & AI'), icon: <BarChart3 className="h-4 w-4" /> },
        { id: 'data-analysis', label: t('tab_data_analysis', 'Data Analysis'), icon: <TrendingUp className="h-4 w-4" /> },
        { id: 'games', label: t('tab_games', 'Game Arcade'), icon: <Gamepad2 className="h-4 w-4" /> },
        { id: 'feed', label: t('tab_feed', 'Campfire Feed'), icon: <Sparkles className="h-4 w-4" /> },
        { id: 'certificates', label: t('tab_certificates', 'Certificates'), icon: <Award className="h-4 w-4" /> },
        { id: 'leaderboard', label: t('tab_leaderboard', 'Leaderboard'), icon: <Trophy className="h-4 w-4" /> },
      ];
    case 'teacher':
      return [
        { id: 'classroom', label: t('tab_classroom_teacher', 'My Classroom'), icon: <Users className="h-4 w-4" /> },
        ...(isHoD || isHoS
          ? [
              {
                id: 'teachers' as AppTab,
                label: isHoD
                  ? t('tab_dept_staff', 'Department Staff')
                  : t('tab_subj_staff', 'Subject Staff'),
                icon: <ShieldCheck className="h-4 w-4" />,
              },
            ]
          : []),
        { id: 'questions', label: t('tab_topics_bank', 'Topics & Bank'), icon: <Layers className="h-4 w-4" /> },
        { id: 'quiz-maker', label: t('tab_quiz_maker', 'Quiz Maker'), icon: <CheckSquare className="h-4 w-4" /> },
        { id: 'schedule', label: t('tab_schedule', 'School Schedule'), icon: <Calendar className="h-4 w-4" /> },
        { id: 'weekly-plans', label: t('tab_weekly_plans', 'Weekly Plans'), icon: <CalendarDays className="h-4 w-4" /> },
        { id: 'tasks', label: t('tab_my_tasks', 'My Tasks'), icon: <ClipboardList className="h-4 w-4" /> },
        { id: 'homework', label: t('tab_homework', 'Homework'), icon: <CheckSquare className="h-4 w-4" /> },
        { id: 'attendance', label: t('tab_attendance', 'Attendance'), icon: <ClipboardCheck className="h-4 w-4" /> },
        { id: 'materials', label: t('tab_materials', 'Materials & Live'), icon: <FolderOpen className="h-4 w-4" /> },
        { id: 'marks', label: t('tab_marks', 'Marks & Notes'), icon: <FileSpreadsheet className="h-4 w-4" /> },
        { id: 'reports', label: t('tab_reports', 'Reports & AI'), icon: <BarChart3 className="h-4 w-4" /> },
        { id: 'data-analysis', label: t('tab_data_analysis', 'Data Analysis'), icon: <TrendingUp className="h-4 w-4" /> },
        { id: 'games', label: t('tab_games', 'Game Arcade'), icon: <Gamepad2 className="h-4 w-4" /> },
        { id: 'feed', label: t('tab_feed', 'Campfire Feed'), icon: <Sparkles className="h-4 w-4" /> },
        { id: 'certificates', label: t('tab_certificates', 'Certificates'), icon: <Award className="h-4 w-4" /> },
        { id: 'leaderboard', label: t('tab_leaderboard', 'Leaderboard'), icon: <Trophy className="h-4 w-4" /> },
      ];
    case 'student':
      return [
        { id: 'practice', label: t('tab_practice', 'Practice Arena'), icon: <BookOpen className="h-4 w-4" /> },
        { id: 'quiz-maker', label: t('tab_quizzes', 'Quizzes'), icon: <CheckSquare className="h-4 w-4" /> },
        { id: 'homework', label: t('tab_homework', 'Homework'), icon: <ClipboardList className="h-4 w-4" /> },
        { id: 'challenges', label: t('tab_challenges', '1v1 & Crossword'), icon: <Swords className="h-4 w-4" /> },
        { id: 'games', label: t('tab_games', 'Game Arcade'), icon: <Gamepad2 className="h-4 w-4" /> },
        { id: 'schedule', label: t('tab_schedule', 'School Schedule'), icon: <Calendar className="h-4 w-4" /> },
        { id: 'weekly-plans', label: t('tab_weekly_plans', 'Weekly Plans'), icon: <CalendarDays className="h-4 w-4" /> },
        { id: 'materials', label: t('tab_materials_student', 'Lessons & Files'), icon: <FolderOpen className="h-4 w-4" /> },
        { id: 'attendance', label: t('tab_attendance', 'Attendance'), icon: <ClipboardCheck className="h-4 w-4" /> },
        { id: 'parent-progress', label: t('tab_my_progress', 'My Progress'), icon: <BarChart3 className="h-4 w-4" /> },
        { id: 'feed', label: t('tab_feed', 'Campfire Feed'), icon: <Sparkles className="h-4 w-4" /> },
        { id: 'class-leaderboard', label: t('tab_class_ranks', 'Class Ranks'), icon: <Grid3X3 className="h-4 w-4" /> },
        { id: 'certificates', label: t('tab_certificates', 'Certificates'), icon: <Award className="h-4 w-4" /> },
        { id: 'leaderboard', label: t('tab_global_ranks', 'Global Ranks'), icon: <Trophy className="h-4 w-4" /> },
      ];
    case 'parent':
      return [
        { id: 'parent-progress', label: t('tab_child_progress', 'Child Progress'), icon: <BarChart3 className="h-4 w-4" /> },
        { id: 'homework', label: t('tab_homework', 'Homework'), icon: <CheckSquare className="h-4 w-4" /> },
        { id: 'weekly-plans', label: t('tab_weekly_plans', 'Weekly Plans'), icon: <CalendarDays className="h-4 w-4" /> },
        { id: 'schedule', label: t('tab_schedule', 'School Schedule'), icon: <Calendar className="h-4 w-4" /> },
        { id: 'attendance', label: t('tab_attendance', 'Attendance'), icon: <ClipboardCheck className="h-4 w-4" /> },
        { id: 'materials', label: t('tab_materials', 'Materials & Live'), icon: <FolderOpen className="h-4 w-4" /> },
        { id: 'feed', label: t('tab_feed', 'Campfire Feed'), icon: <Sparkles className="h-4 w-4" /> },
        { id: 'certificates', label: t('tab_certificates', 'Certificates'), icon: <Award className="h-4 w-4" /> },
        { id: 'leaderboard', label: t('tab_leaderboard', 'Leaderboard'), icon: <Trophy className="h-4 w-4" /> },
      ];
  }
}

type NavGroupId = 'management' | 'teaching' | 'schedule' | 'analytics' | 'community';

interface NavGroupConfig {
  id: NavGroupId;
  labelEn: string;
  labelAr: string;
  tabs: AppTab[];
}

const NAV_GROUPS: NavGroupConfig[] = [
  {
    id: 'management',
    labelEn: 'Overview & Management',
    labelAr: 'الإدارة والتنظيم',
    tabs: ['schools', 'billing', 'teachers', 'classroom', 'tasks'],
  },
  {
    id: 'teaching',
    labelEn: 'Teaching & Learning',
    labelAr: 'التعليم والمحتوى',
    tabs: ['practice', 'questions', 'quiz-maker', 'materials', 'homework', 'weekly-plans'],
  },
  {
    id: 'schedule',
    labelEn: 'Schedule & Attendance',
    labelAr: 'الجدول والحضور',
    tabs: ['schedule', 'attendance'],
  },
  {
    id: 'analytics',
    labelEn: 'Marks & Analytics',
    labelAr: 'الدرجات والتحليلات',
    tabs: ['marks', 'reports', 'data-analysis', 'parent-progress'],
  },
  {
    id: 'community',
    labelEn: 'Community & Rewards',
    labelAr: 'المجتمع والتفاعل',
    tabs: ['feed', 'challenges', 'games', 'certificates', 'class-leaderboard', 'leaderboard'],
  },
];

function FoldAllToolbarButton({ lang }: { lang: 'en' | 'ar' }) {
  const foldCtx = useFoldControls();
  if (!foldCtx) return null;
  const { allFolded, toggleAll } = foldCtx;
  return (
    <button
      type="button"
      onClick={toggleAll}
      className="inline-flex items-center gap-1 sm:gap-1.5 rounded-xl border border-slate-200 bg-white px-2 sm:px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
      title={
        allFolded
          ? lang === 'ar'
            ? 'توسيع كل الأقسام في هذه الصفحة'
            : 'Unfold all sections on this page'
          : lang === 'ar'
            ? 'طي كل الأقسام في هذه الصفحة'
            : 'Fold all sections on this page'
      }
      aria-label={
        allFolded
          ? lang === 'ar'
            ? 'توسيع الكل'
            : 'Unfold All'
          : lang === 'ar'
            ? 'طي الكل'
            : 'Fold All'
      }
    >
      {allFolded ? (
        <ChevronsUpDown className="h-3.5 w-3.5 text-teal-600" />
      ) : (
        <ChevronsDownUp className="h-3.5 w-3.5 text-teal-600" />
      )}
      <span className="hidden md:inline">
        {allFolded
          ? lang === 'ar'
            ? 'توسيع الكل'
            : 'Unfold All'
          : lang === 'ar'
            ? 'طي الكل'
            : 'Fold All'}
      </span>
    </button>
  );
}

export default function App() {
  const { lang, dir, t } = useI18n();
  const [booting, setBooting] = useState(true);
  const [needsOwnerSetup, setNeedsOwnerSetup] = useState(false);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [inspectedStaff, setInspectedStaff] = useState<UserProfile | null>(null);
  const [activeOwnerSchool, setActiveOwnerSchool] = useState<School | null>(null);
  const [supervisedStaff, setSupervisedStaff] = useState<UserProfile[]>([]);
  const [activeTab, setActiveTab] = useState<AppTab>('practice');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('campfire_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [openNavGroups, setOpenNavGroups] = useState<Record<string, boolean>>({});
  const [quickJumpOpen, setQuickJumpOpen] = useState(false);
  const quickJumpRef = useRef<HTMLDivElement | null>(null);

  const [schools, setSchools] = useState<School[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [yearGroups, setYearGroups] = useState<YearGroupConfig[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [questions, setQuestions] = useState<MathQuestion[]>([]);
  const [questionAssignments, setQuestionAssignments] = useState<QuestionAssignment[]>([]);
  const [tasks, setTasks] = useState<TeacherTask[]>([]);
  const [onlineUsers, setOnlineUsers] = useState<OnlinePresenceUser[]>([]);
  const [schoolRequests, setSchoolRequests] = useState<SchoolCreationRequest[]>([]);
  const [ownerAuditAlerts, setOwnerAuditAlerts] = useState<OwnerAuditAlert[]>([]);
  const [restrictedAccounts, setRestrictedAccounts] = useState<RestrictedAccountSummary[]>([]);
  const [demoSchoolPresent, setDemoSchoolPresent] = useState(false);
  const [demoCredentials, setDemoCredentials] = useState<DemoCredentialsGrouped | null>(null);
  const [solvedIds, setSolvedIds] = useState<Set<string>>(new Set());
  const [unreadCount, setUnreadCount] = useState(0);
  const [realtimeTick, setRealtimeTick] = useState(0);
  const [soloCwTrigger, setSoloCwTrigger] = useState(0);
  const [selectedStudentSubjectId, setSelectedStudentSubjectId] = useState<string>('all');
  const [presenceNowMs, setPresenceNowMs] = useState(() => Date.now());

  const effectiveUser = inspectedStaff || currentUser;
  const isReadOnlyStaffView = Boolean(inspectedStaff);

  const [linkChildUsername, setLinkChildUsername] = useState('');
  const [linkingChild, setLinkingChild] = useState(false);
  const [showCreateChildForm, setShowCreateChildForm] = useState(false);
  const [newChildFullName, setNewChildFullName] = useState('');
  const [newChildUsername, setNewChildUsername] = useState('');
  const [newChildPassword, setNewChildPassword] = useState('');
  const [newChildGender, setNewChildGender] = useState<'' | 'male' | 'female'>('');
  const [creatingChild, setCreatingChild] = useState(false);
  const [promoModalOpen, setPromoModalOpen] = useState(false);
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [redeemingPromo, setRedeemingPromo] = useState(false);

  const [measureModal, setMeasureModal] = useState<{
    url: string;
    tool: 'protractor' | 'ruler';
    widthCm?: number | null;
  } | null>(null);
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);
  const [messagesOpen, setMessagesOpen] = useState(false);
  const [messagesContactId, setMessagesContactId] = useState<string | null>(null);
  const [seenActivityOpen, setSeenActivityOpen] = useState(false);
  const [presenceOpen, setPresenceOpen] = useState(false);
  const [pushOpen, setPushOpen] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushSupported, setPushSupported] = useState(() => isPushSupported());
  const [pushPermission, setPushPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermission(),
  );
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [avatarModalOpen, setAvatarModalOpen] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [activeReminder, setActiveReminder] = useState<{
    key: string;
    title: string;
    detail: string;
    minutesUntil: number;
  } | null>(null);
  const shownReminderKeysRef = useRef<Set<string>>(new Set());
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastIdRef = useRef(1);

  const notify = useCallback((text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const brandedSchoolRef = useRef<School | null>(null);

  const loadAuthStatus = useCallback(async () => {
    try {
      const status = await apiRequest<{ needsOwnerSetup: boolean; schools: School[] }>('/api/auth/status');
      setNeedsOwnerSetup(Boolean(status.needsOwnerSetup));
      setSchools(status.schools || []);
    } catch {
      // Ignore transient startup error
    }
  }, []);

  const refreshUnread = useCallback(async () => {
    if (!hasActiveSession()) return;
    try {
      const res = await apiRequest<{ count: number }>('/api/messages/unread');
      setUnreadCount(res.count || 0);
    } catch {
      // Ignore
    }
  }, []);

  const loadPresence = useCallback(async () => {
    if (!hasActiveSession()) return;
    try {
      const res = await apiRequest<{ users: OnlinePresenceUser[] }>('/api/presence');
      setOnlineUsers(res.users || []);
    } catch {
      // Ignore transient presence fetch failure
    }
  }, []);

  const inFlightWorkspaceRef = useRef<{ key: string; token: symbol; promise: Promise<void> } | null>(null);

  const loadWorkspaceData = useCallback(
    async (userObj?: UserProfile | null) => {
      const targetUser = userObj || effectiveUser;
      if (!targetUser || !hasActiveSession()) return;
      const viewKey = `${targetUser.id}:${userObj ? 'explicit' : 'current'}`;
      if (inFlightWorkspaceRef.current && inFlightWorkspaceRef.current.key === viewKey) {
        return inFlightWorkspaceRef.current.promise;
      }

      const token = Symbol('workspaceBootstrap');
      const promise = (async () => {
        try {
          const data = await apiRequest<{
            schools: School[];
            classes: SchoolClass[];
            year_groups: YearGroupConfig[];
            departments: Department[];
            users: UserProfile[];
            subjects: Subject[];
            topics: Topic[];
            questions: MathQuestion[];
            unread_count: number;
            question_assignments: QuestionAssignment[];
            staff: UserProfile[];
            tasks: TeacherTask[];
            presence_users: OnlinePresenceUser[];
            solved_question_ids: string[];
            school_creation_requests?: SchoolCreationRequest[];
            owner_audit_alerts?: OwnerAuditAlert[];
            restricted_accounts?: RestrictedAccountSummary[];
            demo_school_present?: boolean;
            demo_credentials?: DemoCredentialsGrouped | null;
          }>('/api/workspace/bootstrap');

          setSchools(data.schools || []);
          setClasses(data.classes || []);
          setYearGroups(data.year_groups || []);
          setDepartments(data.departments || []);
          setUsers(data.users || []);
          setSubjects(data.subjects || []);
          setTopics(data.topics || []);
          setQuestions(data.questions || []);
          setUnreadCount(data.unread_count || 0);
          setQuestionAssignments(data.question_assignments || []);
          setSupervisedStaff(data.staff || []);
          setTasks(data.tasks || []);
          setSchoolRequests(data.school_creation_requests || []);
          setOwnerAuditAlerts(data.owner_audit_alerts || []);
          setRestrictedAccounts(data.restricted_accounts || []);
          setDemoSchoolPresent(Boolean(data.demo_school_present));
          setDemoCredentials(data.demo_credentials || null);
          if (Array.isArray(data.presence_users)) {
            setOnlineUsers(data.presence_users);
          }
          if (targetUser.role === 'student') {
            setSolvedIds(new Set(data.solved_question_ids || []));
          }
        } catch (err: any) {
          notify(
            err.message || (lang === 'ar' ? 'تعذر تحديث بيانات المنصة.' : 'Could not refresh workspace data.'),
            'error',
          );
        } finally {
          if (inFlightWorkspaceRef.current?.token === token) {
            inFlightWorkspaceRef.current = null;
          }
        }
      })();

      inFlightWorkspaceRef.current = { key: viewKey, token, promise };
      return promise;
    },
    [effectiveUser, lang, notify],
  );

  const redirectToDedicatedSchoolPortalIfCookieReady = useCallback(async (user: UserProfile): Promise<boolean> => {
    if (typeof window === 'undefined') return false;
    if (user.role === 'owner' || !user.school_id) return false;
    if (getRequestedSchoolIdFromLocation() === user.school_id) return false;
    try {
      const checkRes = await fetch('/api/auth/me', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!checkRes.ok) return false;
      window.location.replace(getSchoolPortalPath(user.school_id));
      return true;
    } catch {
      return false;
    }
  }, []);

  const handleAuthenticated = useCallback(
    async (user: UserProfile) => {
      setSessionActive(true);
      setViewAsUserId(null);
      setInspectedStaff(null);
      setOwnerSchoolId(null);
      setActiveOwnerSchool(null);
      setSelectedStudentSubjectId('all');
      setCurrentUser(user);
      setNeedsOwnerSetup(false);
      const roleTabs = getTabsForRole(user, departments, subjects, t);
      setActiveTab(roleTabs[0].id);
      if (await redirectToDedicatedSchoolPortalIfCookieReady(user)) {
        return;
      }
      await loadWorkspaceData(user);
    },
    [departments, loadWorkspaceData, redirectToDedicatedSchoolPortalIfCookieReady, subjects, t],
  );

  // Restore active persistent session on initial load / page reload until user explicitly signs out
  useEffect(() => {
    let cancelled = false;
    const safetyTimer = window.setTimeout(() => {
      if (!cancelled) {
        setBooting(false);
      }
    }, 10_000);
    (async () => {
      try {
        const [statusRes, meRes] = await Promise.all([
          apiRequest<{ needsOwnerSetup: boolean; schools: School[] }>('/api/auth/status').catch(() => null),
          apiRequest<{ user: UserProfile }>('/api/auth/me', { skipRateLimitRetry: true }).catch(() => null),
        ]);
        if (cancelled) return;
        if (statusRes) {
          setNeedsOwnerSetup(Boolean(statusRes.needsOwnerSetup));
          setSchools(statusRes.schools || []);
        }
        if (meRes?.user) {
          setSessionActive(true);
          setCurrentUser(meRes.user);
          setNeedsOwnerSetup(false);
          const roleTabs = getTabsForRole(meRes.user, [], [], t);
          setActiveTab(roleTabs[0].id);
          if (await redirectToDedicatedSchoolPortalIfCookieReady(meRes.user)) {
            return;
          }
          await loadWorkspaceData(meRes.user);
        } else {
          setSessionActive(false);
        }
      } finally {
        window.clearTimeout(safetyTimer);
        if (!cancelled) {
          setBooting(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      window.clearTimeout(safetyTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const enterSchoolView = useCallback(
    async (school: School) => {
      setViewAsUserId(null);
      setInspectedStaff(null);
      setOwnerSchoolId(school.id);
      setActiveOwnerSchool(school);
      setMessagesOpen(false);
      setMobileNavOpen(false);
      if (activeTab === 'schools' || activeTab === 'billing') {
        setActiveTab('classroom');
      }
      await loadWorkspaceData(currentUser);
      notify(
        lang === 'ar'
          ? `تم فتح نظام مدرسة ${school.name} ككيان مستقل.`
          : `Opened ${school.name} as a separate school system.`,
        'info',
      );
    },
    [activeTab, currentUser, lang, loadWorkspaceData, notify],
  );

  const exitSchoolView = useCallback(async () => {
    setOwnerSchoolId(null);
    setActiveOwnerSchool(null);
    setMessagesOpen(false);
    setMobileNavOpen(false);
    if (currentUser) {
      await loadWorkspaceData(currentUser);
      notify(lang === 'ar' ? 'تمت العودة إلى نظرة عامة لكل المدارس.' : 'Returned to all schools overview.', 'info');
    }
  }, [currentUser, lang, loadWorkspaceData, notify]);

  const enterStaffView = useCallback(
    async (staff: UserProfile) => {
      setOwnerSchoolId(null);
      setActiveOwnerSchool(null);
      setViewAsUserId(staff.id);
      setInspectedStaff(staff);
      setMessagesOpen(false);
      setMobileNavOpen(false);
      const staffTabs = getTabsForRole(staff, departments, subjects, t);
      if (!staffTabs.some((tab) => tab.id === activeTab)) {
        setActiveTab(staffTabs[0]?.id || 'classroom');
      }
      await loadWorkspaceData(staff);
      notify(
        lang === 'ar'
          ? `عرض حساب ${staff.full_name} بوضع الإضافة فقط.`
          : `Viewing ${staff.full_name}’s account in read-only mode.`,
        'info',
      );
    },
    [activeTab, departments, lang, loadWorkspaceData, notify, subjects, t],
  );

  const exitStaffView = useCallback(async () => {
    setViewAsUserId(null);
    setInspectedStaff(null);
    setMessagesOpen(false);
    setMobileNavOpen(false);
    if (currentUser) {
      const ownTabs = getTabsForRole(currentUser, departments, subjects, t);
      if (!ownTabs.some((tab) => tab.id === activeTab)) {
        setActiveTab(ownTabs[0]?.id || 'classroom');
      }
      await loadWorkspaceData(currentUser);
      notify(lang === 'ar' ? 'تمت العودة إلى حسابك.' : 'Returned to your account.', 'info');
    }
  }, [activeTab, currentUser, departments, lang, loadWorkspaceData, notify, subjects, t]);

  const loadWorkspaceDataRef = useRef(loadWorkspaceData);
  useEffect(() => {
    loadWorkspaceDataRef.current = loadWorkspaceData;
  }, [loadWorkspaceData]);

  const refreshPushState = useCallback(async () => {
    setPushSupported(isPushSupported());
    setPushPermission(getNotificationPermission());
    const sub = await getCurrentPushSubscription();
    setPushSubscribed(Boolean(sub));
  }, []);

  useEffect(() => {
    if (!currentUser) return;
    void refreshPushState();
  }, [currentUser, refreshPushState]);

  const handleEnableDevicePush = async () => {
    setPushBusy(true);
    try {
      const res = await subscribeUserToDevicePush(lang);
      await refreshPushState();
      notify(res.message, res.ok ? 'success' : 'error');
    } catch (err: any) {
      notify(
        err.message || (lang === 'ar' ? 'تعذر تفعيل إشعارات الجهاز.' : 'Could not enable device push.'),
        'error',
      );
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisableDevicePush = async () => {
    setPushBusy(true);
    try {
      await unsubscribeDevicePush();
      await refreshPushState();
      notify(lang === 'ar' ? 'تم إيقاف إشعارات الجهاز.' : 'Device push notifications disabled.', 'info');
    } catch (err: any) {
      notify(
        err.message || (lang === 'ar' ? 'تعذر إيقاف إشعارات الجهاز.' : 'Could not disable device push.'),
        'error',
      );
    } finally {
      setPushBusy(false);
    }
  };

  const handleSendTestPush = async () => {
    setPushBusy(true);
    try {
      const targetSchool = brandedSchoolRef.current;
      const res = await sendTestDevicePush(lang, targetSchool?.id || null);
      if (res.sent > 0) {
        notify(
          lang === 'ar'
            ? `تم إرسال إشعار تجريبي إلى ${res.sent} جهاز.`
            : `Sent test notification to ${res.sent} device(s).`,
          'success',
        );
      } else {
        const fallbackTitle = targetSchool
          ? `${targetSchool.name} — ${lang === 'ar' ? 'اختبار الإشعارات' : 'Notification Test'}`
          : lang === 'ar'
            ? 'اختبار إشعارات الجهاز'
            : 'Device Notification Test';
        const fallbackIcon = targetSchool
          ? getSchoolPwaIconUrl(targetSchool, '192')
          : '/pwa-192x192.png';
        showBrowserFallbackNotification(
          res.title || fallbackTitle,
          lang === 'ar' ? 'تم اختبار التنبيهات بنجاح على هذا المتصفح.' : 'Browser notifications verified on this device.',
          dir,
          res.icon || fallbackIcon,
          targetSchool ? `school-${targetSchool.id}-test` : 'test-push',
        );
        notify(
          lang === 'ar'
            ? 'تم عرض إشعار تجريبي على المتصفح.'
            : 'Displayed test alert on this browser.',
          'info',
        );
      }
    } catch (err: any) {
      notify(
        err.message || (lang === 'ar' ? 'تعذر إرسال الإشعار التجريبي.' : 'Could not send test notification.'),
        'error',
      );
    } finally {
      setPushBusy(false);
    }
  };

  useEffect(() => {
    if (!currentUser || !hasActiveSession()) return;
    const pingAndRefresh = async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      try {
        const res = await apiRequest<{ users?: OnlinePresenceUser[] }>('/api/presence/ping', {
          method: 'POST',
          skipRateLimitRetry: true,
        });
        if (Array.isArray(res?.users)) {
          setOnlineUsers(res.users);
        }
      } catch {
        // Ignore transient network ping failure
      }
    };
    const timer = setInterval(() => void pingAndRefresh(), 30_000);
    return () => clearInterval(timer);
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser || !hasActiveSession()) return;
    const getSchoolAlertMeta = () => {
      const sch = brandedSchoolRef.current;
      return {
        brandTitle: sch ? sch.name : lang === 'ar' ? 'إشعار المدرسة' : 'School Alert',
        brandIcon: sch ? getSchoolPwaIconUrl(sch, '192') : '/pwa-192x192.png',
        schoolTagPrefix: sch ? `school-${sch.id}-` : 'school-',
      };
    };
    const disconnect = connectRealtimeSocket((ev) => {
      setRealtimeTick((n) => n + 1);
      const { brandTitle, brandIcon, schoolTagPrefix } = getSchoolAlertMeta();
      if (ev.type === 'questions:updated') {
        loadWorkspaceDataRef.current();
        if (currentUser.role === 'student') {
          notify(
            lang === 'ar' ? 'تم تحديث أسئلة التدريب بواسطة معلمك.' : 'Practice questions updated by your teacher.',
            'info',
          );
        }
      } else if (ev.type === 'owner:audit') {
        loadWorkspaceDataRef.current();
        const alertObj = ev.payload?.alert as OwnerAuditAlert | undefined;
        if (currentUser.role === 'owner' && alertObj?.summary) {
          notify(alertObj.summary, 'info');
          showBrowserFallbackNotification(
            lang === 'ar' ? 'تنبيه أمني للمالك' : `${brandTitle} — Owner Audit`,
            alertObj.summary,
            dir,
            brandIcon,
            `${schoolTagPrefix}owner-audit`,
          );
        }
      } else if (ev.type === 'schools:requests_updated') {
        loadWorkspaceDataRef.current();
        const reqObj = ev.payload?.request as SchoolCreationRequest | undefined;
        if (reqObj) {
          const msg =
            reqObj.status === 'pending'
              ? lang === 'ar'
                ? `طلب إنشاء مدرسة جديد بانتظار موافقتك: ${reqObj.name} (من ${reqObj.requested_by_name})`
                : `New school request awaiting Owner approval: ${reqObj.name} (by ${reqObj.requested_by_name})`
              : reqObj.status === 'approved'
                ? lang === 'ar'
                  ? `تمت الموافقة على إنشاء مدرسة: ${reqObj.name}`
                  : `School creation approved: ${reqObj.name}`
                : lang === 'ar'
                  ? `تم رفض طلب إنشاء مدرسة: ${reqObj.name}`
                  : `School creation declined: ${reqObj.name}`;
          notify(msg, reqObj.status === 'rejected' ? 'error' : 'info');
          showBrowserFallbackNotification(brandTitle, msg, dir, brandIcon, `${schoolTagPrefix}school-req`);
        }
      } else if (ev.type === 'schedule:reminder') {
        const entry = ev.payload?.entry;
        const mins = Number(ev.payload?.minutes_until ?? 5);
        if (entry) {
          const key = `${entry.id}:${entry.start_time}`;
          if (!shownReminderKeysRef.current.has(key)) {
            shownReminderKeysRef.current.add(key);
            const isDuty = entry.entry_type === 'duty';
            const title = isDuty
              ? lang === 'ar'
                ? `مناوبة قادمة خلال ${mins} دقائق`
                : `Upcoming Duty in ${mins} min`
              : lang === 'ar'
                ? `حصة قادمة خلال ${mins} دقائق: ${entry.subject_name || 'الفصل'}`
                : `Upcoming Lesson in ${mins} min: ${entry.subject_name || 'Class'}`;
            const detail = [
              `${entry.start_time}–${entry.end_time}`,
              isDuty ? null : entry.class_name,
              entry.room ? (lang === 'ar' ? `قاعة ${entry.room}` : `Room ${entry.room}`) : null,
              entry.notes || null,
            ]
              .filter(Boolean)
              .join(' · ');
            setActiveReminder({ key, title, detail, minutesUntil: mins });
            notify(`${title} — ${detail}`, 'info');
            showBrowserFallbackNotification(`${brandTitle} — ${title}`, detail, dir, brandIcon, `${schoolTagPrefix}schedule`);
            try {
              const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
              if (AudioCtx) {
                const ctx = new AudioCtx();
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.value = 660;
                gain.gain.setValueAtTime(0.08, ctx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start();
                osc.stop(ctx.currentTime + 0.36);
              }
            } catch {
              // Audio playback ignored if blocked by browser
            }
          }
        }
      } else if (ev.type === 'tasks:updated') {
        loadWorkspaceDataRef.current();
        if (ev.payload?.task?.assigned_to === currentUser.id) {
          const msg =
            lang === 'ar'
              ? `تحديث مهمة: ${ev.payload.task.title}`
              : `Task update: ${ev.payload.task.title}`;
          notify(msg, 'info');
          showBrowserFallbackNotification(brandTitle, msg, dir, brandIcon, `${schoolTagPrefix}task`);
        }
      } else if (
        ev.type === 'schools:updated' ||
        ev.type === 'year_groups:updated' ||
        ev.type === 'users:updated' ||
        ev.type === 'billing:updated'
      ) {
        loadWorkspaceDataRef.current();
        if (ev.type === 'billing:updated' && hasActiveSession()) {
          void apiRequest<{ user: UserProfile }>('/api/auth/me', { skipRateLimitRetry: true })
            .then((me) => {
              if (me?.user) setCurrentUser(me.user);
            })
            .catch(() => {});
        }
      } else if (ev.type === 'group_message:new') {
        if (ev.payload?.message?.sender_id && ev.payload.message.sender_id !== currentUser.id) {
          const msg =
            lang === 'ar'
              ? `رسالة جديدة في مجموعة المادة من ${ev.payload.message.sender_name || 'عضو'}`
              : `New message in private subject group from ${ev.payload.message.sender_name || 'Member'}`;
          notify(msg, 'info');
          showBrowserFallbackNotification(brandTitle, msg, dir, brandIcon, `${schoolTagPrefix}group-msg`);
        }
      } else if (ev.type === 'message:new') {
        refreshUnread();
        if (ev.payload?.recipient_id === currentUser.id || ev.payload?.broadcast) {
          const msg = ev.payload?.broadcast_label
            ? lang === 'ar'
              ? `إعلان (${ev.payload.broadcast_label})`
              : `Announcement (${ev.payload.broadcast_label})`
            : lang === 'ar'
              ? `رسالة جديدة من ${ev.payload.sender_name || 'جهة اتصال مدرسية'}`
              : `New message from ${ev.payload.sender_name || 'school contact'}`;
          notify(msg, 'info');
          showBrowserFallbackNotification(brandTitle, msg, dir, brandIcon, `${schoolTagPrefix}msg`);
        }
      } else if (ev.type === 'message:read') {
        refreshUnread();
      } else if (ev.type === 'content:seen') {
        if (currentUser.role === 'owner' || currentUser.role === 'admin' || currentUser.role === 'teacher') {
          loadWorkspaceDataRef.current();
        }
      } else if (ev.type === 'attendance:updated') {
        if (currentUser.role === 'parent' || currentUser.role === 'student') {
          const msg = lang === 'ar' ? 'تم تحديث سجل الحضور والغياب مباشرة.' : 'Attendance updated in real time.';
          notify(msg, 'info');
          showBrowserFallbackNotification(brandTitle, msg, dir, brandIcon, `${schoolTagPrefix}attendance`);
        }
      } else if (ev.type === 'lesson:created') {
        const msg =
          lang === 'ar'
            ? `تم جدولة درس مباشر جديد: ${ev.payload?.title || 'درس'}`
            : `New live lesson scheduled: ${ev.payload?.title || 'Lesson'}`;
        notify(msg, 'info');
        showBrowserFallbackNotification(brandTitle, msg, dir, brandIcon, `${schoolTagPrefix}lesson`);
      } else if (ev.type === 'material:created') {
        const msg =
          lang === 'ar'
            ? `تمت إضافة مادة تعليمية جديدة: ${ev.payload?.title || 'ملف'}`
            : `New course material added: ${ev.payload?.title || 'Material'}`;
        notify(msg, 'info');
        showBrowserFallbackNotification(brandTitle, msg, dir, brandIcon, `${schoolTagPrefix}material`);
      } else if (ev.type === 'games:updated' && ev.payload?.game?.title) {
        notify(
          lang === 'ar'
            ? `تم نشر لعبة تعليمية جديدة: ${ev.payload.game.title}`
            : `New HTML game deployed: ${ev.payload.game.title}`,
          'info',
        );
      } else if (ev.type === 'quizzes:updated') {
        if (currentUser.role === 'student') {
          const msg = lang === 'ar' ? 'تم تحديث الاختبارات بواسطة معلمك.' : 'Quizzes updated by your teacher.';
          notify(msg, 'info');
          showBrowserFallbackNotification(brandTitle, msg, dir, brandIcon, `${schoolTagPrefix}quiz`);
        }
      } else if (ev.type === 'weekly_plans:updated') {
        if (currentUser.role === 'student' || currentUser.role === 'parent') {
          notify(
            lang === 'ar' ? 'تم تحديث الخطط الأسبوعية بواسطة المعلم.' : 'Weekly plans updated by a teacher.',
            'info',
          );
        }
      } else if (ev.type === 'arcade:updated' && ev.payload?.challenge) {
        const ch = ev.payload.challenge;
        if (ch.status === 'pending' && ch.opponent_id === currentUser.id) {
          const msg =
            lang === 'ar'
              ? `${ch.challenger_name || 'زميل'} تحداك في سباق ${ch.game_title}!`
              : `${ch.challenger_name || 'A classmate'} challenged you to race in ${ch.game_title}!`;
          notify(msg, 'info');
          showBrowserFallbackNotification(brandTitle, msg, dir, brandIcon, `${schoolTagPrefix}arcade`);
        } else if (ch.status === 'active' && ch.challenger_id === currentUser.id) {
          notify(
            lang === 'ar'
              ? `${ch.opponent_name || 'المنافس'} قبل تحدي ${ch.game_title}!`
              : `${ch.opponent_name || 'Opponent'} accepted your ${ch.game_title} Arcade challenge!`,
            'success',
          );
        } else if (
          ch.status === 'completed' &&
          (ch.challenger_id === currentUser.id || ch.opponent_id === currentUser.id)
        ) {
          notify(
            ch.winner_id === currentUser.id
              ? lang === 'ar'
                ? `أنهيت ${ch.game_title} أولاً وفزت بـ 25 نقطة!`
                : `You finished ${ch.game_title} first and won +25 pts!`
              : lang === 'ar'
                ? `${ch.winner_name || 'المنافس'} أنهى ${ch.game_title} أولاً!`
                : `${ch.winner_name || 'Opponent'} finished ${ch.game_title} first!`,
            ch.winner_id === currentUser.id ? 'success' : 'info',
          );
        }
      }
    });
    return () => disconnect();
  }, [currentUser, dir, lang, notify, refreshUnread]);

  useEffect(() => {
    if (!presenceOpen) return;
    setPresenceNowMs(Date.now());
    const id = window.setInterval(() => setPresenceNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [presenceOpen]);

  const handleSignOut = async () => {
    if (hasActiveSession()) {
      try {
        await apiRequest('/api/auth/logout', { method: 'POST', skipRateLimitRetry: true });
      } catch {
        // Proceed with client sign-out cleanup even if network failed
      }
    }
    setViewAsUserId(null);
    setInspectedStaff(null);
    setOwnerSchoolId(null);
    setActiveOwnerSchool(null);
    setSupervisedStaff([]);
    setAuthToken(null);
    setSessionActive(false);
    setCurrentUser(null);
    setClasses([]);
    setYearGroups([]);
    setDepartments([]);
    setUsers([]);
    setSubjects([]);
    setTopics([]);
    setQuestions([]);
    setQuestionAssignments([]);
    setTasks([]);
    setOnlineUsers([]);
    setSchoolRequests([]);
    setOwnerAuditAlerts([]);
    setRestrictedAccounts([]);
    setDemoSchoolPresent(false);
    setDemoCredentials(null);
    setSolvedIds(new Set());
    setUnreadCount(0);
    setMessagesOpen(false);
    setMobileNavOpen(false);
    setPresenceOpen(false);
    setPushOpen(false);
    setAvatarModalOpen(false);
    setActiveReminder(null);
    setSelectedStudentSubjectId('all');
    shownReminderKeysRef.current.clear();
    void loadAuthStatus();
  };

  useEffect(() => {
    if (
      selectedStudentSubjectId !== 'all' &&
      subjects.length > 0 &&
      !subjects.some((s) => s.id === selectedStudentSubjectId)
    ) {
      setSelectedStudentSubjectId('all');
    }
  }, [selectedStudentSubjectId, subjects]);

  const handleAttemptSuccess = (questionId: string, result: AttemptResult) => {
    setSolvedIds((prev) => {
      const next = new Set(prev);
      next.add(questionId);
      return next;
    });
    setCurrentUser((prev) =>
      prev
        ? {
            ...prev,
            score: result.new_score,
            questions_solved: result.questions_solved,
          }
        : prev,
    );
  };

  const handleScoreUpdate = (newScore: number) => {
    setCurrentUser((prev) => (prev ? { ...prev, score: newScore } : prev));
  };

  const handleLinkChild = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !linkChildUsername.trim()) return;
    setLinkingChild(true);
    try {
      const res = await apiRequest<{ user: UserProfile }>(`/api/users/${currentUser.id}/link-child`, {
        method: 'PATCH',
        body: JSON.stringify({ student_username: linkChildUsername.trim() }),
      });
      setCurrentUser(res.user);
      setLinkChildUsername('');
      await loadWorkspaceData(res.user);
      notify(
        lang === 'ar'
          ? 'تم ربط حساب الطالب بملف ولي الأمر.'
          : 'Student account linked to your parent portal.',
        'success',
      );
    } catch (err: any) {
      notify(err.message || (lang === 'ar' ? 'تعذر ربط حساب الطالب.' : 'Could not link student.'), 'error');
    } finally {
      setLinkingChild(false);
    }
  };

  const handleCreateChild = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !newChildFullName.trim() || !newChildUsername.trim() || newChildPassword.length < 6) {
      notify(
        lang === 'ar'
          ? 'أدخل اسم الطالب واسم المستخدم (3 أحرف+) وكلمة المرور (6 أحرف+).'
          : 'Enter child name, username (3+ chars), and password (6+ chars).',
        'error',
      );
      return;
    }
    setCreatingChild(true);
    try {
      const res = await apiRequest<{ user: UserProfile; child: UserProfile }>('/api/parent/create-child', {
        method: 'POST',
        body: JSON.stringify({
          full_name: newChildFullName.trim(),
          username: newChildUsername.trim().toLowerCase(),
          password: newChildPassword,
          gender: newChildGender || null,
        }),
      });
      setCurrentUser(res.user);
      setNewChildFullName('');
      setNewChildUsername('');
      setNewChildPassword('');
      setNewChildGender('');
      setShowCreateChildForm(false);
      await loadWorkspaceData(res.user);
      notify(
        lang === 'ar'
          ? `تم إنشاء حساب الطالب (@${res.child.username}) وربطه بنجاح!`
          : `Created child student login (@${res.child.username}) and linked it!`,
        'success',
      );
    } catch (err: any) {
      notify(err.message || (lang === 'ar' ? 'تعذر إنشاء حساب الطالب.' : 'Could not create child login.'), 'error');
    } finally {
      setCreatingChild(false);
    }
  };

  const handleRedeemPromo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promoCodeInput.trim()) return;
    setRedeemingPromo(true);
    try {
      const res = await apiRequest<{
        user: UserProfile;
        promo: { code: string; duration_type: 'timed' | 'lifetime'; duration_days: number | null; gift_note?: string };
      }>('/api/billing/promo/redeem', {
        method: 'POST',
        body: JSON.stringify({ code: promoCodeInput.trim() }),
      });
      setCurrentUser(res.user);
      setPromoCodeInput('');
      setPromoModalOpen(false);
      await loadWorkspaceData(res.user);
      const durText =
        res.promo.duration_type === 'lifetime'
          ? lang === 'ar'
            ? 'دخول مجاني مدى الحياة'
            : 'lifetime free access'
          : lang === 'ar'
            ? `${res.promo.duration_days || 30} يوماً من الدخول المجاني`
            : `${res.promo.duration_days || 30} days of free access`;
      notify(
        lang === 'ar'
          ? `تم تفعيل كود الهدية ${res.promo.code} (${durText})!`
          : `Gift promo ${res.promo.code} activated (${durText})!`,
        'success',
      );
    } catch (err: any) {
      notify(err.message || (lang === 'ar' ? 'تعذر تفعيل كود الهدية.' : 'Could not redeem gift promo code.'), 'error');
    } finally {
      setRedeemingPromo(false);
    }
  };

  const handleUpdateMyAvatar = async (file: File | null) => {
    if (!file || !currentUser || isReadOnlyStaffView) return;
    setUploadingAvatar(true);
    try {
      const uploaded = await uploadFile(file);
      const res = await apiRequest<{ user: UserProfile }>('/api/profile/avatar', {
        method: 'PATCH',
        body: JSON.stringify({ avatar_url: uploaded.url }),
      });
      setCurrentUser(res.user);
      setAvatarModalOpen(false);
      notify(lang === 'ar' ? 'تم تحديث الصورة الشخصية!' : 'Profile picture updated!', 'success');
      await loadWorkspaceData(res.user);
    } catch (err: any) {
      notify(err.message || (lang === 'ar' ? 'تعذر تحديث الصورة الشخصية.' : 'Could not update profile picture.'), 'error');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleRemoveMyAvatar = async () => {
    if (!currentUser || isReadOnlyStaffView) return;
    setUploadingAvatar(true);
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/profile/avatar', {
        method: 'PATCH',
        body: JSON.stringify({ avatar_url: null }),
      });
      setCurrentUser(res.user);
      setAvatarModalOpen(false);
      notify(lang === 'ar' ? 'تمت إزالة الصورة الشخصية.' : 'Profile picture removed.', 'info');
      await loadWorkspaceData(res.user);
    } catch (err: any) {
      notify(err.message || (lang === 'ar' ? 'تعذر إزالة الصورة الشخصية.' : 'Could not remove profile picture.'), 'error');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const urlSchoolId = useMemo(() => getRequestedSchoolIdFromLocation(), []);

  const urlPortalSchool = useMemo(
    () => (urlSchoolId ? schools.find((s) => s.id === urlSchoolId) || null : null),
    [schools, urlSchoolId],
  );

  const isSchoolAppContext = Boolean(urlSchoolId || urlPortalSchool || activeOwnerSchool);

  const navItems = useMemo(() => {
    if (!effectiveUser) return [];
    const items = getTabsForRole(effectiveUser, departments, subjects, t);
    return isSchoolAppContext ? items.filter((item) => item.id !== 'billing') : items;
  }, [effectiveUser, departments, subjects, lang, isSchoolAppContext]);

  const currentHierarchyLabel = useMemo(
    () => (effectiveUser ? getLocalizedHierarchyLabel(effectiveUser, departments, subjects, lang) : ''),
    [effectiveUser, departments, subjects, lang],
  );

  const pendingMyTasksCount = useMemo(
    () =>
      effectiveUser
        ? tasks.filter((t) => t.assigned_to === effectiveUser.id && t.status !== 'completed').length
        : 0,
    [effectiveUser, tasks],
  );

  const onlineNowCount = useMemo(
    () => onlineUsers.filter((u) => u.online).length,
    [onlineUsers],
  );

  const activeSchool = useMemo(
    () =>
      activeOwnerSchool ||
      (effectiveUser?.school_id ? schools.find((s) => s.id === effectiveUser.school_id) : null) ||
      (effectiveUser?.role === 'parent' && schools.length === 1 ? schools[0] : null),
    [activeOwnerSchool, effectiveUser, schools],
  );

  const brandedPwaSchool = activeSchool || urlPortalSchool || null;
  brandedSchoolRef.current = brandedPwaSchool;
  const activeSchoolTheme = useMemo(
    () => resolveSchoolTheme(brandedPwaSchool),
    [brandedPwaSchool],
  );
  const activeSchoolBgUrl = useMemo(
    () => resolveSafeUploadImageUrl(brandedPwaSchool?.background_url),
    [brandedPwaSchool],
  );

  useEffect(() => {
    applyDocumentSchoolBranding(brandedPwaSchool);
  }, [brandedPwaSchool]);

  const activeNavMeta = navItems.find((n) => n.id === activeTab) || navItems[0];
  const resolvedActiveTab = activeNavMeta?.id || activeTab;

  const groupedNav = useMemo(() => {
    const byId = new Map(navItems.map((item) => [item.id, item]));
    const assigned = new Set<AppTab>();
    const groups = NAV_GROUPS.map((group) => {
      const items = group.tabs
        .map((id) => byId.get(id))
        .filter((item): item is NonNullable<typeof item> => Boolean(item));
      items.forEach((item) => assigned.add(item.id));
      return {
        id: group.id,
        label: lang === 'ar' ? group.labelAr : group.labelEn,
        items,
      };
    }).filter((group) => group.items.length > 0);

    const remaining = navItems.filter((item) => !assigned.has(item.id));
    if (remaining.length > 0) {
      groups.push({
        id: 'community',
        label: lang === 'ar' ? 'المزيد' : 'More',
        items: remaining,
      });
    }
    return groups;
  }, [navItems, lang]);

  const activeGroupId = useMemo(
    () => groupedNav.find((g) => g.items.some((i) => i.id === resolvedActiveTab))?.id || groupedNav[0]?.id || 'management',
    [groupedNav, resolvedActiveTab],
  );

  // Ensure active section's navigation dropdown stays expanded whenever the active tab changes
  useEffect(() => {
    if (!activeGroupId) return;
    setOpenNavGroups((prev) => {
      if (prev[activeGroupId] === true) return prev;
      return { ...prev, [activeGroupId]: true };
    });
  }, [activeGroupId]);

  // Persist desktop sidebar collapsed preference
  useEffect(() => {
    try {
      window.localStorage.setItem('campfire_sidebar_collapsed', sidebarCollapsed ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [sidebarCollapsed]);

  // Close Quick-Jump dropdown on outside click or Escape
  useEffect(() => {
    if (!quickJumpOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (quickJumpRef.current && !quickJumpRef.current.contains(event.target as Node)) {
        setQuickJumpOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setQuickJumpOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [quickJumpOpen]);

  const isNavGroupOpen = (groupId: string) => {
    if (typeof openNavGroups[groupId] === 'boolean') return openNavGroups[groupId];
    return groupedNav.length <= 2 || groupId === activeGroupId;
  };

  const toggleNavGroup = (groupId: string) => {
    setOpenNavGroups((prev) => {
      const current =
        typeof prev[groupId] === 'boolean'
          ? prev[groupId]
          : groupedNav.length <= 2 || groupId === activeGroupId;
      return { ...prev, [groupId]: !current };
    });
  };

  const allNavGroupsOpen = groupedNav.length > 0 && groupedNav.every((g) => isNavGroupOpen(g.id));
  const toggleAllNavGroups = () => {
    const nextState = !allNavGroupsOpen;
    const updated: Record<string, boolean> = {};
    groupedNav.forEach((g) => {
      updated[g.id] = nextState;
    });
    setOpenNavGroups(updated);
  };

  if (booting) {
    const bootSchoolIcon = urlPortalSchool ? getSchoolPwaIconUrl(urlPortalSchool, '192') : null;
    const bootLabel = urlPortalSchool
      ? lang === 'ar'
        ? `جارٍ فتح ${urlPortalSchool.name}...`
        : `Opening ${urlPortalSchool.name}...`
      : urlSchoolId
        ? lang === 'ar'
          ? 'جارٍ التحميل...'
          : 'Loading...'
        : t('loading_workspace', 'Loading...');
    return (
      <div className="min-h-screen math-grid-bg flex items-center justify-center p-6" dir={dir}>
        <div className="bg-white border border-slate-200 rounded-2xl px-8 py-6 shadow-sm text-center">
          {bootSchoolIcon ? (
            <img
              src={bootSchoolIcon}
              alt={urlPortalSchool?.name || ''}
              className="mx-auto mb-3 h-12 w-12 rounded-xl border border-slate-200 bg-white object-contain p-1"
            />
          ) : (
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-teal-600 text-white mb-3">
              <GraduationCap className="h-5 w-5" />
            </div>
          )}
          <p className="text-sm font-semibold text-slate-900">{bootLabel}</p>
        </div>
      </div>
    );
  }

  if (!currentUser || !effectiveUser) {
    return (
      <>
        <AuthScreen
          needsOwnerSetup={needsOwnerSetup}
          schools={schools}
          activeSchool={urlPortalSchool}
          onAuthenticated={handleAuthenticated}
          onNotify={notify}
        />
        <OfflineIndicator />
        <ToastStack toasts={toasts} />
      </>
    );
  }

  const renderMainWorkspace = () => {
    switch (resolvedActiveTab) {
      case 'schools':
      case 'questions':
      case 'teachers':
      case 'classroom':
        return (
          <SchoolAdminOwnerView
            tab={resolvedActiveTab}
            currentUser={effectiveUser}
            schools={schools}
            classes={classes}
            yearGroups={yearGroups}
            departments={departments}
            users={users}
            subjects={subjects}
            topics={topics}
            questions={questions}
            questionAssignments={questionAssignments}
            schoolRequests={schoolRequests}
            ownerAuditAlerts={ownerAuditAlerts}
            restrictedAccounts={restrictedAccounts}
            demoSchoolPresent={demoSchoolPresent}
            demoCredentials={demoCredentials}
            readOnly={isReadOnlyStaffView}
            addOnly={isReadOnlyStaffView}
            activeOwnerSchool={activeOwnerSchool}
            isSchoolPortalApp={isSchoolAppContext}
            onEnterSchool={currentUser?.role === 'owner' && !inspectedStaff ? enterSchoolView : undefined}
            onInspectStaff={enterStaffView}
            onRefresh={() => loadWorkspaceData(effectiveUser)}
            onOpenZoom={(url) => setZoomImageUrl(url)}
            onOpenMeasure={(url, tool, widthCm) => setMeasureModal({ url, tool, widthCm })}
            onOpenInboxWith={(userId) => {
              setMessagesContactId(userId);
              setMessagesOpen(true);
            }}
            onNotify={notify}
          />
        );
      case 'billing':
        return !isSchoolAppContext && effectiveUser.role === 'owner' ? (
          <BillingManagementView
            users={users}
            realtimeTick={realtimeTick}
            onRefresh={() => loadWorkspaceData(effectiveUser)}
            onNotify={notify}
          />
        ) : null;
      case 'games':
        return (
          <GamesGalleryView
            currentUser={effectiveUser}
            onlineUsers={onlineUsers}
            realtimeTick={realtimeTick}
            readOnly={isReadOnlyStaffView}
            onScoreUpdate={handleScoreUpdate}
            onNotify={notify}
          />
        );
      case 'schedule':
        return (
          <ScheduleView
            currentUser={effectiveUser}
            schools={schools}
            activeOwnerSchool={activeOwnerSchool}
            classes={classes}
            departments={departments}
            subjects={subjects}
            users={users}
            selectedSubjectId={effectiveUser.role === 'student' ? selectedStudentSubjectId : undefined}
            onSelectSubjectId={effectiveUser.role === 'student' ? setSelectedStudentSubjectId : undefined}
            realtimeTick={realtimeTick}
            readOnly={isReadOnlyStaffView}
            addOnly={isReadOnlyStaffView}
            onNotify={notify}
          />
        );
      case 'weekly-plans':
        return (
          <WeeklyPlansView
            currentUser={effectiveUser}
            classes={classes}
            yearGroups={yearGroups}
            departments={departments}
            subjects={subjects}
            users={users}
            selectedSubjectId={effectiveUser.role === 'student' ? selectedStudentSubjectId : undefined}
            onSelectSubjectId={effectiveUser.role === 'student' ? setSelectedStudentSubjectId : undefined}
            realtimeTick={realtimeTick}
            readOnly={isReadOnlyStaffView}
            addOnly={isReadOnlyStaffView}
            onNotify={notify}
          />
        );
      case 'tasks':
        return (
          <TasksView
            currentUser={effectiveUser}
            tasks={tasks}
            users={users}
            departments={departments}
            subjects={subjects}
            readOnly={isReadOnlyStaffView}
            addOnly={isReadOnlyStaffView}
            onRefresh={() => loadWorkspaceData(effectiveUser)}
            onNotify={notify}
          />
        );
      case 'homework':
        return (
          <HomeworkView
            currentUser={effectiveUser}
            users={users}
            classes={classes}
            subjects={subjects}
            yearGroups={yearGroups}
            selectedSubjectId={effectiveUser.role === 'student' ? selectedStudentSubjectId : undefined}
            onSelectSubjectId={effectiveUser.role === 'student' ? setSelectedStudentSubjectId : undefined}
            realtimeTick={realtimeTick}
            isReadOnlyView={isReadOnlyStaffView}
          />
        );
      case 'attendance':
        return (
          <AttendanceView
            currentUser={effectiveUser}
            classes={classes}
            yearGroups={yearGroups}
            users={users}
            realtimeTick={realtimeTick}
            readOnly={isReadOnlyStaffView}
            addOnly={isReadOnlyStaffView}
            onNotify={notify}
          />
        );
      case 'materials':
        return (
          <MaterialsLessonsView
            currentUser={effectiveUser}
            classes={classes}
            yearGroups={yearGroups}
            departments={departments}
            subjects={subjects}
            topics={topics}
            users={users}
            selectedSubjectId={effectiveUser.role === 'student' ? selectedStudentSubjectId : undefined}
            onSelectSubjectId={effectiveUser.role === 'student' ? setSelectedStudentSubjectId : undefined}
            realtimeTick={realtimeTick}
            readOnly={isReadOnlyStaffView}
            addOnly={isReadOnlyStaffView}
            onNotify={notify}
          />
        );
      case 'practice':
        return (
          <StudentPracticeView
            currentUser={effectiveUser}
            subjects={subjects}
            topics={topics}
            questions={questions}
            solvedIds={solvedIds}
            selectedSubjectId={effectiveUser.role === 'student' ? selectedStudentSubjectId : undefined}
            onSelectSubjectId={effectiveUser.role === 'student' ? setSelectedStudentSubjectId : undefined}
            onAttemptSuccess={handleAttemptSuccess}
            onOpenMeasure={(url, tool, widthCm) => setMeasureModal({ url, tool, widthCm })}
            onOpenZoom={(url) => setZoomImageUrl(url)}
            onStartSoloCrossword={() => {
              setActiveTab('challenges');
              setSoloCwTrigger((n) => n + 1);
            }}
            onNotify={notify}
          />
        );
      case 'quiz-maker':
        return (
          <QuizMakerView
            currentUser={effectiveUser}
            classes={classes}
            yearGroups={yearGroups}
            departments={departments}
            subjects={subjects}
            topics={topics}
            users={users}
            bankQuestions={questions}
            selectedSubjectId={effectiveUser.role === 'student' ? selectedStudentSubjectId : undefined}
            onSelectSubjectId={effectiveUser.role === 'student' ? setSelectedStudentSubjectId : undefined}
            realtimeTick={realtimeTick}
            readOnly={isReadOnlyStaffView}
            addOnly={isReadOnlyStaffView}
            onOpenZoom={(url) => setZoomImageUrl(url)}
            onNotify={notify}
          />
        );
      case 'challenges':
        return (
          <ChallengesView
            currentUser={effectiveUser}
            users={users}
            subjects={subjects}
            topics={topics}
            questions={questions}
            selectedSubjectId={effectiveUser.role === 'student' ? selectedStudentSubjectId : undefined}
            onSelectSubjectId={effectiveUser.role === 'student' ? setSelectedStudentSubjectId : undefined}
            realtimeTick={realtimeTick}
            onScoreUpdate={handleScoreUpdate}
            onOpenMeasure={(url, tool, widthCm) => setMeasureModal({ url, tool, widthCm })}
            onOpenZoom={(url) => setZoomImageUrl(url)}
            onNotify={notify}
            soloTrigger={soloCwTrigger}
          />
        );
      case 'marks':
      case 'reports':
      case 'parent-progress':
        return (
          <div className="space-y-6">
            {effectiveUser.role === 'parent' && !isReadOnlyStaffView && (
              <div className="space-y-3">
                <CollapsibleSection
                  title={
                    effectiveUser.child_ids && effectiveUser.child_ids.length > 0
                      ? lang === 'ar'
                        ? 'إدارة حسابات الأبناء'
                        : 'Manage Linked Children'
                      : lang === 'ar'
                        ? 'ربط حساب الطالب الخاص بابنك'
                        : 'Link Your Child’s Student Account'
                  }
                  meta={
                    effectiveUser.child_ids && effectiveUser.child_ids.length > 0
                      ? lang === 'ar'
                        ? `${effectiveUser.child_ids.length} مرتبط`
                        : `${effectiveUser.child_ids.length} linked`
                      : undefined
                  }
                  subtitle={
                    lang === 'ar'
                      ? 'أدخل اسم مستخدم الطالب لربطه أو أنشئ حساب طالب جديداً.'
                      : 'Link an existing student username or create a new student login.'
                  }
                  icon={<UserPlus className="h-4 w-4" />}
                  tone="teal"
                  compact
                  defaultOpen={!effectiveUser.child_ids || effectiveUser.child_ids.length === 0}
                >
                  <div className="space-y-3">
                    <form
                      onSubmit={handleLinkChild}
                      className="flex flex-wrap items-center gap-2"
                    >
                      <input
                        type="text"
                        dir="ltr"
                        value={linkChildUsername}
                        onChange={(e) => setLinkChildUsername(e.target.value)}
                        placeholder={lang === 'ar' ? 'اسم مستخدم الطالب' : 'Student username'}
                        className="flex-1 min-w-[min(100%,200px)] rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={linkingChild || !linkChildUsername.trim()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        <UserPlus className="h-4 w-4" />
                        {lang === 'ar' ? 'ربط الطالب' : 'Link Student'}
                      </button>
                      {(effectiveUser.child_ids?.length || 0) < (effectiveUser.subscription_student_limit || 1) && (
                        <button
                          type="button"
                          onClick={() => setShowCreateChildForm((v) => !v)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-3 py-2 text-xs font-bold text-teal-800 hover:bg-teal-100 cursor-pointer whitespace-nowrap"
                        >
                          {showCreateChildForm
                            ? lang === 'ar'
                              ? 'إخفاء نموذج الإنشاء'
                              : 'Hide Create Form'
                            : lang === 'ar'
                              ? 'إنشاء حساب طالب جديد'
                              : 'Create New Child Login'}
                        </button>
                      )}
                    </form>

                    {showCreateChildForm &&
                      (effectiveUser.child_ids?.length || 0) < (effectiveUser.subscription_student_limit || 1) && (
                        <form
                          onSubmit={handleCreateChild}
                          className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
                        >
                          <div className="min-w-0">
                            <label className="block text-xs font-bold text-slate-700 mb-1 break-words">
                              {lang === 'ar' ? 'الاسم الكامل للطالب' : 'Child Full Name'}
                            </label>
                            <input
                              type="text"
                              dir="auto"
                              value={newChildFullName}
                              onChange={(e) => setNewChildFullName(e.target.value)}
                              placeholder={lang === 'ar' ? 'مثال: آدم يوسف' : 'e.g. Adam Youssef'}
                              required
                              className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                            />
                          </div>
                          <div className="min-w-0">
                            <label className="block text-xs font-bold text-slate-700 mb-1 break-words">
                              {lang === 'ar' ? 'اسم مستخدم الطالب الجديد' : 'New Student Username'}
                            </label>
                            <input
                              type="text"
                              dir="ltr"
                              value={newChildUsername}
                              onChange={(e) => setNewChildUsername(e.target.value)}
                              placeholder="e.g. adam_youssef"
                              required
                              className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                            />
                          </div>
                          <div className="min-w-0">
                            <label className="block text-xs font-bold text-slate-700 mb-1 break-words">
                              {lang === 'ar' ? 'كلمة مرور الطالب' : 'Child Password'}
                            </label>
                            <input
                              type="password"
                              dir="ltr"
                              value={newChildPassword}
                              onChange={(e) => setNewChildPassword(e.target.value)}
                              placeholder={lang === 'ar' ? '6 أحرف على الأقل' : 'Min 6 characters'}
                              minLength={6}
                              required
                              className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                            />
                          </div>
                          <div className="min-w-0">
                            <label className="block text-xs font-bold text-slate-700 mb-1 break-words">
                              {lang === 'ar' ? 'جنس الطالب' : 'Child Gender'}
                            </label>
                            <select
                              value={newChildGender}
                              onChange={(e) => setNewChildGender(e.target.value as '' | 'male' | 'female')}
                              className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                            >
                              <option value="">{lang === 'ar' ? 'تحديد تلقائي' : 'Auto-detect'}</option>
                              <option value="male">{lang === 'ar' ? 'ولد / ذكر' : 'Boy / Male'}</option>
                              <option value="female">{lang === 'ar' ? 'بنت / أنثى' : 'Girl / Female'}</option>
                            </select>
                          </div>
                          <button
                            type="submit"
                            disabled={creatingChild}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-sm font-bold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                          >
                            <UserPlus className="h-4 w-4" />
                            {creatingChild
                              ? lang === 'ar'
                                ? 'جاري الإنشاء…'
                                : 'Creating…'
                              : lang === 'ar'
                                ? 'إنشاء وربط الطالب'
                                : 'Create & Link Child'}
                          </button>
                        </form>
                      )}
                  </div>
                </CollapsibleSection>
              </div>
            )}
            <QuizMarksAndReportsView
              mode={resolvedActiveTab}
              currentUser={effectiveUser}
              classes={classes}
              yearGroups={yearGroups}
              departments={departments}
              subjects={subjects}
              topics={topics}
              users={users}
              readOnly={isReadOnlyStaffView}
              addOnly={isReadOnlyStaffView}
              onNotify={notify}
            />
          </div>
        );
      case 'data-analysis':
        return (
          <DataAnalysisView
            currentUser={effectiveUser}
            classes={classes}
            yearGroups={yearGroups}
            departments={departments}
            subjects={subjects}
            users={users}
            bankQuestions={questions}
            realtimeTick={realtimeTick}
            readOnly={isReadOnlyStaffView}
            addOnly={isReadOnlyStaffView}
            onNotify={notify}
          />
        );
      case 'feed':
      case 'certificates':
      case 'leaderboard':
      case 'class-leaderboard':
        return (
          <CommunityViews
            tab={resolvedActiveTab}
            currentUser={effectiveUser}
            classes={classes}
            yearGroups={yearGroups}
            users={users}
            realtimeTick={realtimeTick}
            readOnly={isReadOnlyStaffView}
            addOnly={isReadOnlyStaffView}
            onOpenZoom={(url) => setZoomImageUrl(url)}
            onNotify={notify}
          />
        );
    }
  };

  return (
    <FoldControlsProvider activeKey={resolvedActiveTab}>
    <div dir={dir} className="relative min-h-screen w-full max-w-full overflow-x-clip bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {activeSchoolBgUrl && (
        <div className="pointer-events-none fixed inset-0 z-0">
          <img
            src={activeSchoolBgUrl}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover opacity-[0.13]"
          />
          <div
            className="absolute inset-0"
            style={{
              background: `linear-gradient(160deg, ${activeSchoolTheme.primary}12 0%, rgba(248,250,252,0.82) 55%, ${activeSchoolTheme.secondary}14 100%)`,
            }}
          />
        </div>
      )}

      {/* Desktop Sidebar (Collapsible + Grouped Dropdown Menus) */}
      <aside
        className={`hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 lg:start-0 bg-white/95 backdrop-blur-xs border-e border-slate-200 z-30 transition-[width] duration-200 ${
          sidebarCollapsed ? 'lg:w-[72px]' : 'lg:w-64'
        }`}
      >
        {brandedPwaSchool && (
          <div
            className="h-1.5 w-full shrink-0"
            style={{
              background: `linear-gradient(90deg, ${activeSchoolTheme.primary} 0%, ${activeSchoolTheme.secondary} 75%, ${activeSchoolTheme.accent} 100%)`,
            }}
          />
        )}
        <div
          className={`border-b border-slate-200 flex items-center ${
            sidebarCollapsed ? 'px-3 py-4 justify-center' : 'px-4 py-4 justify-between gap-2.5'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {activeSchool?.logo_url ? (
              <img
                src={activeSchool.logo_url}
                alt={`${activeSchool.name} logo`}
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-xl border border-slate-200 bg-white object-contain p-0.5 shrink-0"
              />
            ) : (
              <img
                src="/icon.svg"
                alt="Campfire icon"
                className="h-9 w-9 rounded-xl border border-slate-200 bg-white object-cover shrink-0"
              />
            )}
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-slate-900 truncate font-['Outfit']">
                  {activeSchool ? activeSchool.name : t('brand_name', 'Campfire')}
                </p>
                <p className="text-[11px] font-medium text-slate-500 truncate">
                  {activeSchool
                    ? activeSchool.district || t('school_ai_hub', 'School & AI Hub')
                    : activeOwnerSchool?.name || effectiveUser.school_name || t('school_ai_hub', 'School & AI Hub')}
                </p>
              </div>
            )}
          </div>
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
              title={lang === 'ar' ? 'طي القائمة الجانبية' : 'Fold sidebar'}
              aria-label={lang === 'ar' ? 'طي القائمة الجانبية' : 'Fold sidebar'}
            >
              <PanelLeftClose className="h-4 w-4 rtl:rotate-180" />
            </button>
          )}
        </div>

        {!sidebarCollapsed && groupedNav.length > 1 && (
          <div className="px-3.5 pt-2.5 pb-1 flex items-center justify-between text-[11px] text-slate-400">
            <span className="font-semibold uppercase tracking-wider">
              {lang === 'ar' ? 'القوائم' : 'Menus'}
            </span>
            <button
              type="button"
              onClick={toggleAllNavGroups}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
            >
              {allNavGroupsOpen
                ? lang === 'ar'
                  ? 'طي الكل'
                  : 'Fold all'
                : lang === 'ar'
                  ? 'توسيع الكل'
                  : 'Unfold all'}
            </button>
          </div>
        )}

        <nav
          className={`flex-1 overflow-y-auto ${sidebarCollapsed ? 'px-2 py-3 space-y-1.5' : 'px-3 py-2 space-y-2'}`}
          aria-label="Workspace navigation"
        >
          {sidebarCollapsed ? (
            navItems.map((item) => {
              const active = resolvedActiveTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  title={item.label}
                  aria-label={item.label}
                  style={active && brandedPwaSchool ? { backgroundColor: activeSchoolTheme.secondary } : undefined}
                  className={`relative w-full flex items-center justify-center p-2.5 rounded-xl transition cursor-pointer ${
                    active
                      ? 'bg-teal-600 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {item.icon}
                  {item.id === 'tasks' && pendingMyTasksCount > 0 && (
                    <span className="absolute top-1 end-1 h-2 w-2 rounded-full bg-amber-500" />
                  )}
                </button>
              );
            })
          ) : (
            groupedNav.map((group) => {
              const groupOpen = isNavGroupOpen(group.id);
              const hasActive = group.items.some((item) => item.id === resolvedActiveTab);
              return (
                <div key={group.id} className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => toggleNavGroup(group.id)}
                    aria-expanded={groupOpen}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider transition cursor-pointer ${
                      hasActive && !groupOpen
                        ? 'text-teal-700 bg-teal-50/70 hover:bg-teal-50'
                        : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100/70'
                    }`}
                  >
                    <span className="truncate flex items-center gap-1.5">
                      <span>{group.label}</span>
                      <span className="text-[10px] font-medium text-slate-400 tabular-nums">
                        ({group.items.length})
                      </span>
                    </span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${
                        groupOpen ? 'rotate-180 text-slate-600' : ''
                      }`}
                    />
                  </button>

                  {groupOpen && (
                    <div className="space-y-0.5 pt-0.5">
                      {group.items.map((item) => {
                        const active = resolvedActiveTab === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setActiveTab(item.id)}
                            style={active && brandedPwaSchool ? { backgroundColor: activeSchoolTheme.secondary } : undefined}
                            className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-[13px] font-semibold transition cursor-pointer ${
                              active
                                ? 'bg-teal-600 text-white shadow-sm'
                                : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                            }`}
                          >
                            <span className="flex items-center gap-2.5 min-w-0">
                              <span className="shrink-0">{item.icon}</span>
                              <span className="truncate">{item.label}</span>
                            </span>
                            {item.id === 'tasks' && pendingMyTasksCount > 0 && (
                              <span
                                className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                                  active ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {pendingMyTasksCount}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </nav>

        {!sidebarCollapsed && currentUser.role === 'owner' && !inspectedStaff && schools.length > 0 && (
          <div className="px-3 py-3 border-t border-slate-200 bg-indigo-50/50 space-y-1.5">
            <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-indigo-900">
              <Building2 className="h-3.5 w-3.5" />
              {t('school_system_scope', 'School System')}
            </label>
            <select
              value={activeOwnerSchool?.id || ''}
              onChange={(e) => {
                const sid = e.target.value;
                if (!sid) {
                  void exitSchoolView();
                } else {
                  const target = schools.find((s) => s.id === sid);
                  if (target) void enterSchoolView(target);
                }
              }}
              className="w-full rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
            >
              <option value="">{t('all_schools_platform', 'All Schools (Platform)')}</option>
              {schools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {!sidebarCollapsed && supervisedStaff.length > 0 && (
          <div className="px-3 py-3 border-t border-slate-200 bg-teal-50/40 space-y-1.5">
            <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-teal-800">
              <Eye className="h-3.5 w-3.5" />
              {t('staff_account_view', 'Staff Account View')}
            </label>
            <select
              value={inspectedStaff?.id || ''}
              onChange={(e) => {
                const sid = e.target.value;
                if (!sid) {
                  exitStaffView();
                } else {
                  const target = supervisedStaff.find((s) => s.id === sid);
                  if (target) enterStaffView(target);
                }
              }}
              className="w-full rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
            >
              <option value="">{t('my_account', 'My Account')} ({currentUser.full_name})</option>
              {supervisedStaff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name} — {getHierarchyLabel(s, departments, subjects)}
                </option>
              ))}
            </select>
          </div>
        )}

        <div
          className={`border-t border-slate-200 bg-slate-50/70 flex items-center ${
            sidebarCollapsed ? 'p-3 justify-center' : 'p-4 justify-between gap-2.5'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <UserAvatar
              name={effectiveUser.full_name}
              avatarUrl={effectiveUser.avatar_url}
              size="sm"
              online={!isReadOnlyStaffView}
            />
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 truncate">{effectiveUser.full_name}</p>
                <p className="text-[11px] text-slate-600 mt-0.5 truncate">
                  {currentHierarchyLabel}
                  {effectiveUser.role === 'student' ? ` · ${effectiveUser.score} ${t('pts', 'pts')}` : ''}
                  {isReadOnlyStaffView ? ` · ${lang === 'ar' ? 'إضافة فقط' : 'Add-Only'}` : ''}
                </p>
              </div>
            )}
          </div>
          {!sidebarCollapsed && !isReadOnlyStaffView && (
            <button
              type="button"
              onClick={() => setAvatarModalOpen(true)}
              title={lang === 'ar' ? 'تغيير الصورة الشخصية' : 'Change profile picture'}
              aria-label={lang === 'ar' ? 'تغيير الصورة الشخصية' : 'Change profile picture'}
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer shrink-0"
            >
              <Camera className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Drawer (Grouped Collapsible Menus) */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full shadow-2xl flex flex-col z-10 border-e border-slate-200">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                {activeSchool?.logo_url ? (
                  <img
                    src={activeSchool.logo_url}
                    alt={`${activeSchool.name} logo`}
                    referrerPolicy="no-referrer"
                    className="h-8 w-8 rounded-lg border border-slate-200 bg-white object-contain p-0.5 shrink-0"
                  />
                ) : (
                  <img
                    src="/icon.svg"
                    alt="Campfire icon"
                    className="h-8 w-8 rounded-lg border border-slate-200 bg-white object-cover shrink-0"
                  />
                )}
                <span className="text-sm font-extrabold text-slate-900 font-['Outfit'] truncate">
                  {activeSchool ? activeSchool.name : t('brand_name', 'Campfire')}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 shrink-0"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {groupedNav.length > 1 && (
              <div className="px-4 pt-2.5 pb-1 flex items-center justify-between text-[11px] text-slate-400">
                <span className="font-semibold uppercase tracking-wider">
                  {lang === 'ar' ? 'القوائم' : 'Menus'}
                </span>
                <button
                  type="button"
                  onClick={toggleAllNavGroups}
                  className="rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                >
                  {allNavGroupsOpen
                    ? lang === 'ar'
                      ? 'طي الكل'
                      : 'Fold all'
                    : lang === 'ar'
                      ? 'توسيع الكل'
                      : 'Unfold all'}
                </button>
              </div>
            )}
            <nav className="flex-1 overflow-y-auto px-3 py-2 space-y-2">
              {groupedNav.map((group) => {
                const groupOpen = isNavGroupOpen(group.id);
                const hasActive = group.items.some((item) => item.id === resolvedActiveTab);
                return (
                  <div key={group.id} className="space-y-0.5">
                    <button
                      type="button"
                      onClick={() => toggleNavGroup(group.id)}
                      aria-expanded={groupOpen}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider transition cursor-pointer ${
                        hasActive && !groupOpen
                          ? 'text-teal-700 bg-teal-50/70'
                          : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100/70'
                      }`}
                    >
                      <span className="truncate flex items-center gap-1.5">
                        <span>{group.label}</span>
                        <span className="text-[10px] font-medium text-slate-400 tabular-nums">
                          ({group.items.length})
                        </span>
                      </span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${
                          groupOpen ? 'rotate-180 text-slate-600' : ''
                        }`}
                      />
                    </button>

                    {groupOpen && (
                      <div className="space-y-0.5 pt-0.5">
                        {group.items.map((item) => {
                          const active = resolvedActiveTab === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => {
                                setActiveTab(item.id);
                                setMobileNavOpen(false);
                              }}
                              style={active && brandedPwaSchool ? { backgroundColor: activeSchoolTheme.secondary } : undefined}
                              className={`w-full min-w-0 flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition cursor-pointer ${
                                active
                                  ? 'bg-teal-600 text-white'
                                  : 'text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              <span className="shrink-0">{item.icon}</span>
                              <span className="min-w-0 flex-1 text-start break-words">{item.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>
            {currentUser.role === 'owner' && !inspectedStaff && schools.length > 0 && (
              <div className="p-3 border-t border-slate-200 bg-indigo-50/50 space-y-1.5">
                <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-indigo-900">
                  <Building2 className="h-3.5 w-3.5" />
                  {t('school_system_scope', 'School System')}
                </label>
                <select
                  value={activeOwnerSchool?.id || ''}
                  onChange={(e) => {
                    const sid = e.target.value;
                    if (!sid) {
                      void exitSchoolView();
                    } else {
                      const target = schools.find((s) => s.id === sid);
                      if (target) void enterSchoolView(target);
                    }
                  }}
                  className="w-full rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                >
                  <option value="">{t('all_schools_platform', 'All Schools (Platform)')}</option>
                  {schools.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {supervisedStaff.length > 0 && (
              <div className="p-3 border-t border-slate-200 bg-teal-50/40 space-y-1.5">
                <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-teal-800">
                  <Eye className="h-3.5 w-3.5" />
                  {t('staff_account_view', 'Staff Account View')}
                </label>
                <select
                  value={inspectedStaff?.id || ''}
                  onChange={(e) => {
                    const sid = e.target.value;
                    if (!sid) {
                      exitStaffView();
                    } else {
                      const target = supervisedStaff.find((s) => s.id === sid);
                      if (target) enterStaffView(target);
                    }
                  }}
                  className="w-full rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                >
                  <option value="">{t('my_account', 'My Account')} ({currentUser.full_name})</option>
                  {supervisedStaff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name} — {getHierarchyLabel(s, departments, subjects)}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="p-3 border-t border-slate-200 bg-slate-50/70 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <UserAvatar
                    name={effectiveUser.full_name}
                    avatarUrl={effectiveUser.avatar_url}
                    size="xs"
                    online={!isReadOnlyStaffView}
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">{effectiveUser.full_name}</p>
                    <p className="text-[11px] text-slate-500 truncate">{currentHierarchyLabel}</p>
                  </div>
                </div>
                {!isReadOnlyStaffView && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileNavOpen(false);
                      setAvatarModalOpen(true);
                    }}
                    title={lang === 'ar' ? 'تغيير الصورة الشخصية' : 'Change profile picture'}
                    aria-label={lang === 'ar' ? 'تغيير الصورة الشخصية' : 'Change profile picture'}
                    className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer shrink-0"
                  >
                    <Camera className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <LanguageSwitcher compact />
                {!isSchoolAppContext &&
                  !isReadOnlyStaffView &&
                  (effectiveUser.role === 'teacher' ||
                    effectiveUser.role === 'parent' ||
                    effectiveUser.role === 'student') && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileNavOpen(false);
                        setPromoModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer whitespace-nowrap"
                    >
                      <Gift className="h-3.5 w-3.5 text-emerald-700" />
                      <span>{lang === 'ar' ? 'كود هدية' : 'Redeem Gift'}</span>
                    </button>
                  )}
              </div>

              <PWAInstallButton fullWidth variant="subtle" school={brandedPwaSchool} />
            </div>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div
        className={`relative z-10 flex-1 min-w-0 max-w-full flex flex-col min-h-screen transition-[padding] duration-200 ${
          sidebarCollapsed ? 'lg:ps-[72px]' : 'lg:ps-64'
        }`}
      >
        {/* 3-Zone Top Bar */}
        <header
          className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-3 sm:px-6 h-14 flex items-center justify-between gap-2 sm:gap-3"
          style={
            brandedPwaSchool
              ? { borderBottomColor: `${activeSchoolTheme.secondary}55`, borderTop: `3px solid ${activeSchoolTheme.primary}` }
              : undefined
          }
        >
          {/* Zone 1: Menu + Quick-Jump Dropdown */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 -ms-2 rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            {sidebarCollapsed && (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                className="hidden lg:inline-flex p-2 -ms-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 cursor-pointer shrink-0"
                title={lang === 'ar' ? 'توسيع القائمة الجانبية' : 'Expand sidebar'}
                aria-label={lang === 'ar' ? 'توسيع القائمة الجانبية' : 'Expand sidebar'}
              >
                <PanelLeftOpen className="h-4 w-4 rtl:rotate-180" />
              </button>
            )}

            <div className="relative min-w-0" ref={quickJumpRef}>
              <button
                type="button"
                onClick={() => setQuickJumpOpen((v) => !v)}
                aria-expanded={quickJumpOpen}
                aria-haspopup="menu"
                className="inline-flex items-center gap-1.5 max-w-full rounded-xl px-2 py-1.5 -ms-1 text-slate-900 hover:bg-slate-100 transition cursor-pointer"
                title={lang === 'ar' ? 'انتقال سريع بين الصفحات' : 'Quick jump between pages'}
              >
                <h1 className="text-base sm:text-lg font-extrabold text-slate-900 truncate font-['Outfit'] min-w-0">
                  {activeNavMeta?.label || t('workspace', 'Workspace')}
                </h1>
                <ChevronDown
                  className={`h-4 w-4 text-slate-400 shrink-0 transition-transform duration-200 ${
                    quickJumpOpen ? 'rotate-180 text-slate-700' : ''
                  }`}
                />
              </button>

              {quickJumpOpen && (
                <div
                  role="menu"
                  className="absolute start-0 mt-2 w-72 max-w-[88vw] max-h-[70vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-xl z-40 space-y-2"
                >
                  {groupedNav.map((group) => (
                    <div key={group.id} className="space-y-0.5">
                      <p className="px-2.5 pt-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        {group.label}
                      </p>
                      {group.items.map((item) => {
                        const active = resolvedActiveTab === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setActiveTab(item.id);
                              setQuickJumpOpen(false);
                            }}
                            className={`w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold transition cursor-pointer ${
                              active
                                ? 'bg-teal-600 text-white'
                                : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <span className="shrink-0">{item.icon}</span>
                              <span className="truncate">{item.label}</span>
                            </span>
                            {item.id === 'tasks' && pendingMyTasksCount > 0 && (
                              <span
                                className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                                  active ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {pendingMyTasksCount}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Zone 2: Inline Context Metadata */}
          <div className="hidden xl:flex items-center text-xs text-slate-600 font-medium tabular-nums truncate min-w-0">
            <span>{effectiveUser.full_name}</span>
            <span className="mx-2 text-slate-300">·</span>
            <span>{currentHierarchyLabel}</span>
            {isReadOnlyStaffView && (
              <>
                <span className="mx-2 text-slate-300">·</span>
                <span className="text-amber-700 font-bold">{t('add_only_staff_view', 'Add-Only Staff View')}</span>
              </>
            )}
            {effectiveUser.role === 'student' && (
              <>
                <span className="mx-2 text-slate-300">·</span>
                <span className="text-teal-700 font-bold">{effectiveUser.score} {t('pts', 'pts')}</span>
                <span className="mx-2 text-slate-300">·</span>
                <span>{effectiveUser.questions_solved} {t('solved', 'solved')}</span>
              </>
            )}
          </div>

          {/* Zone 3: Fold/Unfold All + Language Switcher + Online Presence + Real-time Inbox + Profile Photo + Sign Out */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 relative">
            <FoldAllToolbarButton lang={lang} />
            <LanguageSwitcher compact className="hidden sm:inline-flex" />

            {effectiveUser.role !== 'parent' && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setPresenceOpen((v) => !v);
                    void loadPresence();
                  }}
                  className="inline-flex items-center gap-1 sm:gap-1.5 rounded-xl border border-slate-200 bg-white px-2 sm:px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                >
                  <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
                  <span className="hidden sm:inline">{t('online', 'Online')}</span>
                  <span className="tabular-nums font-bold text-teal-700">{onlineNowCount}</span>
                </button>

                {presenceOpen && (
                  <div className="absolute end-0 mt-2 w-80 max-w-[90vw] rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xl z-40">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-2">
                      <div>
                        <p className="text-xs font-bold text-slate-900">
                          {t('active_online_now', 'Active & Online Now')} ({onlineNowCount})
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {effectiveUser.role === 'student'
                            ? lang === 'ar'
                              ? 'زملاؤك في نفس السنة الدراسية'
                              : 'Students in your Year Group'
                            : effectiveUser.role === 'teacher' && getHierarchyLabel(effectiveUser, departments, subjects) === 'Subject Teacher'
                              ? lang === 'ar'
                                ? 'حالة اتصال طلابك'
                                : 'Your students online status'
                              : lang === 'ar'
                                ? 'المعلمون والمديرون والطلاب المتصلون'
                                : 'Teachers, admins & students online'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPresenceOpen(false)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-100"
                        aria-label="Close online list"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="max-h-64 space-y-1.5 overflow-y-auto">
                      {onlineUsers.length === 0 ? (
                        <p className="py-4 text-center text-xs text-slate-500">
                          {t('no_active_users', 'No active users in your visibility scope yet.')}
                        </p>
                      ) : (
                        onlineUsers.map((u) => (
                          <div
                            key={u.id}
                            className="flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 hover:bg-slate-50"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <UserAvatar
                                name={u.full_name}
                                avatarUrl={u.avatar_url}
                                size="xs"
                                online={u.online}
                              />
                              <div className="min-w-0">
                                <p className="truncate text-xs font-semibold text-slate-900">
                                  {u.full_name}
                                </p>
                                <p className="truncate text-[10px] text-slate-500 capitalize">
                                  {u.staff_title || u.role}
                                  {u.year_group ? ` · ${u.year_group}` : u.class_name ? ` · ${u.class_name}` : ''}
                                </p>
                              </div>
                            </div>
                            <span
                              className={`shrink-0 text-[10px] font-semibold ${
                                u.online ? 'text-emerald-700' : 'text-slate-500'
                              }`}
                            >
                              {u.online
                                ? lang === 'ar' ? 'متصل الآن' : 'Online now'
                                : formatOfflineDuration(u.last_seen_at, u.offline_duration_sec, presenceNowMs)}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {(effectiveUser.role === 'owner' ||
              effectiveUser.role === 'admin' ||
              effectiveUser.role === 'teacher') && (
              <button
                type="button"
                onClick={() => setSeenActivityOpen(true)}
                className="inline-flex items-center gap-1 sm:gap-1.5 rounded-xl border border-slate-200 bg-white px-2 sm:px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                title={
                  lang === 'ar'
                    ? 'معرفة متى شاهد الطلاب أو أولياء الأمور الرسائل أو الدروس أو الاختبارات'
                    : 'See when students or parents viewed messages, materials, questions, or quizzes'
                }
              >
                <Eye className="h-3.5 w-3.5 text-teal-600" />
                <span className="hidden sm:inline">{lang === 'ar' ? 'المشاهدات' : 'Seen'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setMessagesContactId(null);
                setMessagesOpen(true);
              }}
              className="inline-flex items-center gap-1 sm:gap-1.5 rounded-xl border border-slate-200 bg-white px-2 sm:px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <MessageSquare className="h-3.5 w-3.5 text-teal-600" />
              <span className="hidden sm:inline">
                {isReadOnlyStaffView
                  ? lang === 'ar' ? 'بريد الموظف' : 'Staff Inbox'
                  : t('messages', 'Messages')}
              </span>
              {unreadCount > 0 && (
                <span className="ms-0.5 rounded-md bg-teal-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            {!isSchoolAppContext &&
              !isReadOnlyStaffView &&
              (effectiveUser.role === 'teacher' ||
                effectiveUser.role === 'parent' ||
                effectiveUser.role === 'student') && (
                <button
                  type="button"
                  onClick={() => setPromoModalOpen(true)}
                  className="hidden sm:inline-flex items-center gap-1 sm:gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-2 sm:px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer whitespace-nowrap"
                  title={lang === 'ar' ? 'استخدام كود هدية' : 'Redeem Gift Promo Code'}
                >
                  <Gift className="h-3.5 w-3.5 text-emerald-700" />
                  <span className="hidden sm:inline">{lang === 'ar' ? 'كود هدية' : 'Redeem Gift'}</span>
                </button>
              )}

            {!isReadOnlyStaffView && (
              <button
                type="button"
                onClick={() => setAvatarModalOpen(true)}
                className="hidden sm:inline-flex lg:hidden items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 text-slate-700 cursor-pointer"
                aria-label="Profile picture"
              >
                <UserAvatar name={effectiveUser.full_name} avatarUrl={effectiveUser.avatar_url} size="xs" />
              </button>
            )}

            {!isReadOnlyStaffView && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setPushOpen((v) => !v);
                    setPresenceOpen(false);
                    void refreshPushState();
                  }}
                  className={`inline-flex items-center gap-1 sm:gap-1.5 rounded-xl border px-2 sm:px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                    pushSubscribed || pushPermission === 'granted'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                  title={lang === 'ar' ? 'إشعارات الجهاز' : 'Device Push Notifications'}
                >
                  {pushSubscribed ? (
                    <BellRing className="h-3.5 w-3.5 text-emerald-600" />
                  ) : pushPermission === 'denied' ? (
                    <BellOff className="h-3.5 w-3.5 text-rose-500" />
                  ) : (
                    <Bell className="h-3.5 w-3.5 text-teal-600" />
                  )}
                  <span className="hidden md:inline">
                    {lang === 'ar' ? 'إشعارات الجهاز' : 'Device Push'}
                  </span>
                </button>

                {pushOpen && (
                  <div className="absolute end-0 mt-2 w-80 max-w-[90vw] rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xl z-40 space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2 gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 break-words">
                          {lang === 'ar' ? 'إشعارات الجهاز الفورية' : 'Device Push Notifications'}
                        </p>
                        <p className="text-[11px] text-slate-500 break-words">
                          {pushSubscribed
                            ? lang === 'ar'
                              ? 'مفعّلة على هذا الجهاز حتى في الخلفية'
                              : 'Active on this device (background alerts enabled)'
                            : pushPermission === 'granted'
                              ? lang === 'ar'
                                ? 'تنبيهات المتصفح مفعّلة'
                                : 'Browser alerts granted'
                              : pushPermission === 'denied'
                                ? lang === 'ar'
                                  ? 'مرفوضة من إعدادات المتصفح'
                                  : 'Blocked in browser settings'
                                : !pushSupported
                                  ? lang === 'ar'
                                    ? 'غير مدعومة في هذا المتصفح'
                                    : 'Not supported in this browser'
                                  : lang === 'ar'
                                    ? 'غير مفعّلة بعد على هذا الجهاز'
                                    : 'Not enabled on this device yet'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPushOpen(false)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 shrink-0"
                        aria-label={lang === 'ar' ? 'إغلاق لوحة الإشعارات' : 'Close push panel'}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {!pushSubscribed ? (
                        <button
                          type="button"
                          disabled={pushBusy || pushPermission === 'denied' || !pushSupported}
                          onClick={() => void handleEnableDevicePush()}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                        >
                          <BellRing className="h-3.5 w-3.5" />
                          {pushBusy
                            ? lang === 'ar' ? 'جاري التفعيل…' : 'Enabling…'
                            : lang === 'ar' ? 'تفعيل الإشعارات' : 'Enable Push'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={pushBusy}
                          onClick={() => void handleDisableDevicePush()}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                        >
                          <BellOff className="h-3.5 w-3.5" />
                          {lang === 'ar' ? 'إيقاف الإشعارات' : 'Disable Push'}
                        </button>
                      )}
                      {(pushSubscribed || pushPermission === 'granted') && (
                        <button
                          type="button"
                          disabled={pushBusy}
                          onClick={() => void handleSendTestPush()}
                          className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                        >
                          {lang === 'ar' ? 'إرسال تجربة' : 'Test Push'}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            <PWAInstallButton compactOnMobile school={brandedPwaSchool} className="hidden sm:inline-flex" />

            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1 sm:gap-1.5 rounded-xl border border-slate-200 bg-white px-2 sm:px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 cursor-pointer whitespace-nowrap"
              aria-label={t('sign_out', 'Sign Out')}
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('sign_out', 'Sign Out')}</span>
            </button>
          </div>
        </header>

        {/* Main Workspace Canvas */}
        <main className="flex-1 min-w-0 p-3 sm:p-6 max-w-7xl w-full mx-auto space-y-5">
          {activeReminder && (
            <div className="rounded-2xl border border-teal-300 bg-teal-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 min-w-0">
              <div className="flex items-start gap-2.5 flex-1 min-w-[min(100%,220px)]">
                <Bell className="h-4 w-4 text-teal-700 mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs sm:text-sm font-bold text-teal-950 break-words">{activeReminder.title}</p>
                  <p className="text-xs text-teal-800 break-words">{activeReminder.detail}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveReminder(null)}
                className="rounded-lg bg-white border border-teal-200 px-3 py-1 text-xs font-semibold text-teal-900 hover:bg-teal-100 cursor-pointer shrink-0"
              >
                {lang === 'ar' ? 'إغلاق' : 'Dismiss'}
              </button>
            </div>
          )}

          {activeOwnerSchool && !inspectedStaff && currentUser.role === 'owner' && (
            <div className="rounded-2xl border border-indigo-300 bg-indigo-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 min-w-0">
              <div className="flex items-start gap-2.5 flex-1 min-w-[min(100%,220px)]">
                <Building2 className="h-4 w-4 text-indigo-800 mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs sm:text-sm font-bold text-indigo-950 break-words">
                    {lang === 'ar'
                      ? `عرض نظام مدرسة: ${activeOwnerSchool.name} — كيان مستقل`
                      : `Viewing School System: ${activeOwnerSchool.name} — Separate Entity`}
                  </p>
                  <p className="text-xs text-indigo-800 break-words">
                    {lang === 'ar'
                      ? `جميع الطلاب والفصول والواجبات والحضور والدرجات والاختبارات المعروضة هنا تخص ${activeOwnerSchool.name} فقط.`
                      : `Students, classes, homework, attendance, marks, quizzes, and staff shown here belong exclusively to ${activeOwnerSchool.name}.`}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">
                {schools.length > 1 && (
                  <select
                    value={activeOwnerSchool.id}
                    onChange={(e) => {
                      const next = schools.find((s) => s.id === e.target.value);
                      if (next) void enterSchoolView(next);
                    }}
                    className="min-w-0 max-w-full rounded-xl border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
                  >
                    {schools.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => void exitSchoolView()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
                  {lang === 'ar' ? 'العودة إلى كل المدارس' : 'Back to All Schools'}
                </button>
              </div>
            </div>
          )}

          {inspectedStaff && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 min-w-0">
              <div className="flex items-start gap-2.5 flex-1 min-w-[min(100%,220px)]">
                <Eye className="h-4 w-4 text-amber-800 mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs sm:text-sm font-bold text-amber-950 break-words">
                    {lang === 'ar'
                      ? `عرض حساب ${inspectedStaff.full_name} (${currentHierarchyLabel}) — إضافة فقط`
                      : `Viewing ${inspectedStaff.full_name}’s Account (${currentHierarchyLabel}) — Add-Only`}
                  </p>
                  <p className="text-xs text-amber-800 break-words">
                    {lang === 'ar'
                      ? 'يمكنك إضافة طلاب وفصول وأسئلة واختبارات وخطط ودروس ودرجات جديدة هنا. التعديل أو الحذف وإرسال الرسائل معطل.'
                      : 'You can add new students, classes, questions, quizzes, weekly plans, materials, and marks here. Editing existing items, deleting, and sending messages are disabled.'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">
                {supervisedStaff.length > 1 && (
                  <select
                    value={inspectedStaff.id}
                    onChange={(e) => {
                      const next = supervisedStaff.find((s) => s.id === e.target.value);
                      if (next) enterStaffView(next);
                    }}
                    className="min-w-0 max-w-full rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
                  >
                    {supervisedStaff.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name} ({getHierarchyLabel(s, departments, subjects)})
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={exitStaffView}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
                  {t('read_only_exit', 'Exit Staff View')}
                </button>
              </div>
            </div>
          )}
          {!isSchoolAppContext &&
            !isReadOnlyStaffView &&
            effectiveUser.subscription_status === 'pending_payment' &&
            (effectiveUser.role === 'teacher' ||
              effectiveUser.role === 'parent' ||
              effectiveUser.role === 'student') && (
              <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 min-w-0">
                <div className="flex items-start gap-2.5 flex-1 min-w-[min(100%,220px)]">
                  <CreditCard className="h-4 w-4 text-amber-800 mt-0.5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs sm:text-sm font-bold text-amber-950 break-words">
                      {lang === 'ar'
                        ? 'اشتراك إنستاباي بانتظار تأكيد المالك'
                        : 'InstaPay Subscription Pending Owner Verification'}
                    </p>
                    <p className="text-xs text-amber-800 break-words">
                      {lang === 'ar'
                        ? 'تم تسجيل حسابك وسيتم تفعيل جميع الصلاحيات فور مراجعة تحويل إنستاباي — أو يمكنك تفعيل كود هدية الآن.'
                        : 'Your account is registered and will unlock full access once the Owner verifies your InstaPay transfer—or redeem a Gift Promo Code right now.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPromoModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer shrink-0"
                >
                  <Gift className="h-3.5 w-3.5" />
                  {lang === 'ar' ? 'تفعيل كود هدية' : 'Redeem Gift Code'}
                </button>
              </div>
            )}

          {effectiveUser?.role === 'student' &&
            subjects.length > 0 &&
            ['practice', 'quiz-maker', 'homework', 'challenges', 'schedule', 'weekly-plans', 'materials'].includes(
              resolvedActiveTab,
            ) && (
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200/80 bg-white/95 backdrop-blur-xs px-4 py-3 shadow-xs min-w-0">
                <div className="flex flex-wrap items-center gap-3 min-w-0 w-full sm:w-auto">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
                    <BookOpen className="h-4 w-4 text-teal-600" />
                    <label htmlFor="global-student-subject-select" className="whitespace-nowrap">
                      {lang === 'ar' ? 'المواد المسندة لي:' : 'My Assigned Subjects:'}
                    </label>
                  </div>
                  <select
                    id="global-student-subject-select"
                    value={selectedStudentSubjectId}
                    onChange={(e) => setSelectedStudentSubjectId(e.target.value)}
                    className="w-full min-w-0 sm:w-auto sm:min-w-[230px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-900 focus:border-teal-600 focus:outline-none"
                  >
                    <option value="all">
                      {lang === 'ar'
                        ? `كل المواد المسندة (${subjects.length})`
                        : `All Assigned Subjects (${subjects.length})`}
                    </option>
                    {subjects.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.icon} {sub.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
                  <span className="text-xs font-medium text-slate-600 break-words">
                    {selectedStudentSubjectId === 'all'
                      ? lang === 'ar'
                        ? 'عرض المحتوى والتحديات لجميع موادك المسندة.'
                        : 'Viewing all assigned subjects separately or together across Practice, Challenges, Quizzes, Homework & Schedule.'
                      : lang === 'ar'
                        ? `عرض مادة: ${subjects.find((s) => s.id === selectedStudentSubjectId)?.name || ''}`
                        : `Focused on: ${subjects.find((s) => s.id === selectedStudentSubjectId)?.name || ''}`}
                  </span>
                  {selectedStudentSubjectId !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setSelectedStudentSubjectId('all')}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
                    >
                      {lang === 'ar' ? 'عرض كل المواد' : 'View All'}
                    </button>
                  )}
                </div>
              </div>
            )}

          {renderMainWorkspace()}
        </main>
      </div>

      {/* Measuring Tools Modal (Protractor + Calibrated CM Ruler) */}
      {measureModal && (
        <MeasuringToolsModal
          imageUrl={measureModal.url}
          initialTool={measureModal.tool}
          widthInCm={measureModal.widthCm}
          onClose={() => setMeasureModal(null)}
        />
      )}

      {/* Zoom Image Lightbox */}
      {zoomImageUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setZoomImageUrl(null)}
        >
          <div
            className={`relative max-w-4xl w-full bg-white rounded-2xl p-4 shadow-2xl ${
              effectiveUser?.role === 'student' ? 'anti-cheat-protected' : ''
            }`}
            onClick={(e) => e.stopPropagation()}
            onContextMenu={effectiveUser?.role === 'student' ? (e) => e.preventDefault() : undefined}
            onDragStart={effectiveUser?.role === 'student' ? (e) => e.preventDefault() : undefined}
          >
            <button
              type="button"
              onClick={() => setZoomImageUrl(null)}
              className="absolute top-3 right-3 z-10 p-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
              aria-label="Close zoomed image"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="relative overflow-hidden rounded-xl bg-slate-50">
              <img
                src={zoomImageUrl}
                alt="Enlarged diagram"
                draggable={effectiveUser?.role !== 'student'}
                referrerPolicy="no-referrer"
                className="w-full max-h-[80vh] object-contain rounded-xl bg-slate-50 select-none"
              />
              {effectiveUser?.role === 'student' && (
                <ProtectedWatermarkOverlay
                  enabled={true}
                  label={`${effectiveUser.full_name} · ${effectiveUser.id.slice(-6)}`}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Real-time Parent-Teacher-Student Messaging Modal */}
      {messagesOpen && (
        <MessagesModal
          currentUser={effectiveUser}
          initialContactId={messagesContactId}
          realtimeTick={realtimeTick}
          readOnly={isReadOnlyStaffView}
          classes={classes}
          yearGroups={yearGroups}
          subjects={subjects}
          schools={schools}
          users={users}
          onlineUsers={onlineUsers}
          onOpenZoom={(url) => setZoomImageUrl(url)}
          onClose={() => {
            setMessagesOpen(false);
            refreshUnread();
          }}
          onUnreadRefresh={refreshUnread}
          onNotify={notify}
        />
      )}

      {/* Live Student & Parent Seen Activity Monitor (Owner, Admin, Teacher) */}
      {seenActivityOpen &&
        (effectiveUser.role === 'owner' ||
          effectiveUser.role === 'admin' ||
          effectiveUser.role === 'teacher') && (
          <SeenActivityModal
            currentUser={effectiveUser}
            realtimeTick={realtimeTick}
            onClose={() => setSeenActivityOpen(false)}
            onNotify={notify}
          />
        )}

      {/* Profile Picture Personalisation Modal (All Roles) */}
      {avatarModalOpen && !isReadOnlyStaffView && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          onClick={() => setAvatarModalOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {lang === 'ar' ? 'الصورة الشخصية' : 'Profile Picture'}
                </h3>
                <p className="text-xs text-slate-500">
                  {lang === 'ar' ? 'خصّص صورة حسابك على كامب فاير' : 'Personalise your Campfire account'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAvatarModalOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                aria-label={lang === 'ar' ? 'إغلاق نافذة الصورة الشخصية' : 'Close profile picture dialog'}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-col items-center gap-3 py-2">
              <UserAvatar
                name={effectiveUser.full_name}
                avatarUrl={effectiveUser.avatar_url}
                size="xl"
              />
              <p className="text-sm font-bold text-slate-900">{effectiveUser.full_name}</p>
            </div>

            <div className="flex flex-col gap-2">
              <label className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer">
                <Camera className="h-4 w-4" />
                {uploadingAvatar
                  ? lang === 'ar'
                    ? 'جاري رفع الصورة…'
                    : 'Uploading Photo…'
                  : lang === 'ar'
                    ? 'رفع صورة شخصية (PNG/JPG/WEBP)'
                    : 'Upload Profile Photo (PNG/JPG/WEBP)'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  disabled={uploadingAvatar}
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    e.target.value = '';
                    void handleUpdateMyAvatar(file);
                  }}
                />
              </label>
              {effectiveUser.avatar_url && (
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => void handleRemoveMyAvatar()}
                  className="w-full rounded-xl border border-rose-200 px-4 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  {lang === 'ar' ? 'إزالة الصورة الشخصية' : 'Remove Profile Picture'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Gift Promo Code Redemption Modal (Original Platform Only) */}
      {!isSchoolAppContext && promoModalOpen && !isReadOnlyStaffView && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          onClick={() => setPromoModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                  <Gift className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {lang === 'ar' ? 'تفعيل كود هدية' : 'Redeem Gift Promo Code'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {lang === 'ar'
                      ? 'احصل على إعفاء مؤقت أو مدى الحياة من الرسوم كهدية'
                      : 'Unlock timed or lifetime fee removal as a gift'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPromoModalOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                aria-label="Close gift promo modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {effectiveUser.redeemed_promo_code && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                {lang === 'ar' ? 'كود الهدية المفعّل حالياً:' : 'Current gift code applied:'}{' '}
                <span className="font-mono font-bold">{effectiveUser.redeemed_promo_code}</span>
                {effectiveUser.subscription_waived && !effectiveUser.waiver_expires_at
                  ? lang === 'ar' ? ' (إعفاء مدى الحياة)' : ' (Lifetime Fee Waived)'
                  : effectiveUser.waiver_expires_at
                    ? lang === 'ar'
                      ? ` (مجاني حتى ${new Date(effectiveUser.waiver_expires_at).toLocaleDateString()})`
                      : ` (Free until ${new Date(effectiveUser.waiver_expires_at).toLocaleDateString()})`
                    : ''}
              </div>
            )}

            <form onSubmit={handleRedeemPromo} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {lang === 'ar' ? 'أدخل كود الهدية' : 'Enter Gift Promo Code'}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={promoCodeInput}
                  onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
                  placeholder="e.g. GIFT-MATH-2026"
                  required
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 font-mono text-sm uppercase focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPromoModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  {t('cancel', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={redeemingPromo || !promoCodeInput.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  <Gift className="h-3.5 w-3.5" />
                  {redeemingPromo
                    ? lang === 'ar' ? 'جاري التفعيل…' : 'Redeeming…'
                    : lang === 'ar' ? 'تفعيل الكود' : 'Activate Gift Code'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <OfflineIndicator />
      <ToastStack toasts={toasts} />
    </div>
    </FoldControlsProvider>
  );
}

function ToastStack({ toasts }: { toasts: ToastMessage[] }) {
  if (toasts.length === 0) return null;
  return (
    <div
      className="fixed bottom-4 inset-x-3 sm:start-auto sm:end-4 z-50 flex flex-col gap-2 sm:max-w-sm sm:w-full pointer-events-none"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const cls =
          t.tone === 'error'
            ? 'bg-rose-700 text-white border-rose-800'
            : t.tone === 'success'
              ? 'bg-emerald-700 text-white border-emerald-800'
              : 'bg-slate-900 text-white border-slate-800';
        return (
          <div
            key={t.id}
            className={`pointer-events-auto rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-lg break-words ${cls}`}
          >
            {t.text}
          </div>
        );
      })}
    </div>
  );
}
