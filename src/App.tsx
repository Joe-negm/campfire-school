import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Award,
  BarChart3,
  BookOpen,
  Building2,
  Calendar,
  CheckSquare,
  ClipboardCheck,
  Eye,
  FileSpreadsheet,
  FolderOpen,
  Gamepad2,
  GraduationCap,
  Grid3X3,
  Layers,
  LogOut,
  Menu,
  MessageSquare,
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
import { ChallengesView } from './components/ChallengesView';
import { CommunityViews } from './components/CommunityViews';
import { DataAnalysisView } from './components/DataAnalysisView';
import { GamesGalleryView } from './components/GamesGalleryView';
import { MaterialsLessonsView } from './components/MaterialsLessonsView';
import { MeasuringToolsModal } from './components/MeasuringToolsModal';
import { MessagesModal } from './components/MessagesModal';
import { QuizMakerView } from './components/QuizMakerView';
import { QuizMarksAndReportsView } from './components/QuizMarksAndReportsView';
import { ScheduleView } from './components/ScheduleView';
import { SchoolAdminOwnerView } from './components/SchoolAdminOwnerView';
import { StudentPracticeView } from './components/StudentPracticeView';
import {
  apiRequest,
  connectRealtimeSocket,
  getAuthToken,
  setAuthToken,
  setViewAsUserId,
} from './lib/api';
import { getHierarchyLabel, isHeadOfDepartment, isHeadOfSubject } from './lib/hierarchy';
import type {
  AttemptResult,
  Department,
  MathQuestion,
  QuestionAssignment,
  School,
  SchoolClass,
  Subject,
  Topic,
  UserProfile,
  UserRole,
} from './types';

type AppTab =
  | 'practice'
  | 'quiz-maker'
  | 'challenges'
  | 'games'
  | 'materials'
  | 'attendance'
  | 'marks'
  | 'reports'
  | 'data-analysis'
  | 'parent-progress'
  | 'classroom'
  | 'schedule'
  | 'schools'
  | 'questions'
  | 'teachers'
  | 'feed'
  | 'class-leaderboard'
  | 'certificates'
  | 'leaderboard';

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

const ROLE_LABELS: Record<UserRole, string> = {
  owner: 'Platform Owner',
  admin: 'Principal / School Admin',
  teacher: 'Teacher',
  student: 'Student',
  parent: 'Parent / Guardian',
};

function getTabsForRole(
  user: UserProfile,
  departments: Department[],
  subjects: Subject[],
): NavItem[] {
  const isHoD = isHeadOfDepartment(user, departments);
  const isHoS = isHeadOfSubject(user, subjects);
  switch (user.role) {
    case 'owner':
      return [
        { id: 'schools', label: 'Schools', icon: <Building2 className="h-4 w-4" /> },
        { id: 'questions', label: 'Subjects & Bank', icon: <Layers className="h-4 w-4" /> },
        { id: 'quiz-maker', label: 'Quiz Maker', icon: <CheckSquare className="h-4 w-4" /> },
        { id: 'teachers', label: 'Leadership & Staff', icon: <ShieldCheck className="h-4 w-4" /> },
        { id: 'classroom', label: 'Classes & Roster', icon: <Users className="h-4 w-4" /> },
        { id: 'schedule', label: 'School Schedule', icon: <Calendar className="h-4 w-4" /> },
        { id: 'attendance', label: 'Attendance', icon: <ClipboardCheck className="h-4 w-4" /> },
        { id: 'materials', label: 'Materials & Live', icon: <FolderOpen className="h-4 w-4" /> },
        { id: 'marks', label: 'Marks & Notes', icon: <FileSpreadsheet className="h-4 w-4" /> },
        { id: 'reports', label: 'Reports & AI', icon: <BarChart3 className="h-4 w-4" /> },
        { id: 'data-analysis', label: 'Data Analysis', icon: <TrendingUp className="h-4 w-4" /> },
        { id: 'games', label: 'HTML Games', icon: <Gamepad2 className="h-4 w-4" /> },
        { id: 'feed', label: 'Campfire Feed', icon: <Sparkles className="h-4 w-4" /> },
        { id: 'certificates', label: 'Certificates', icon: <Award className="h-4 w-4" /> },
        { id: 'leaderboard', label: 'Leaderboard', icon: <Trophy className="h-4 w-4" /> },
      ];
    case 'admin':
      return [
        { id: 'classroom', label: 'School Roster', icon: <Users className="h-4 w-4" /> },
        { id: 'teachers', label: 'Leadership & Staff', icon: <ShieldCheck className="h-4 w-4" /> },
        { id: 'questions', label: 'Subjects & Bank', icon: <Layers className="h-4 w-4" /> },
        { id: 'quiz-maker', label: 'Quiz Maker', icon: <CheckSquare className="h-4 w-4" /> },
        { id: 'schedule', label: 'School Schedule', icon: <Calendar className="h-4 w-4" /> },
        { id: 'attendance', label: 'Attendance', icon: <ClipboardCheck className="h-4 w-4" /> },
        { id: 'materials', label: 'Materials & Live', icon: <FolderOpen className="h-4 w-4" /> },
        { id: 'marks', label: 'Marks & Notes', icon: <FileSpreadsheet className="h-4 w-4" /> },
        { id: 'reports', label: 'Reports & AI', icon: <BarChart3 className="h-4 w-4" /> },
        { id: 'data-analysis', label: 'Data Analysis', icon: <TrendingUp className="h-4 w-4" /> },
        { id: 'feed', label: 'Campfire Feed', icon: <Sparkles className="h-4 w-4" /> },
        { id: 'certificates', label: 'Certificates', icon: <Award className="h-4 w-4" /> },
        { id: 'leaderboard', label: 'Leaderboard', icon: <Trophy className="h-4 w-4" /> },
      ];
    case 'teacher':
      return [
        { id: 'classroom', label: 'My Classroom', icon: <Users className="h-4 w-4" /> },
        ...(isHoD || isHoS
          ? [
              {
                id: 'teachers' as AppTab,
                label: isHoD ? 'Department Staff' : 'Subject Staff',
                icon: <ShieldCheck className="h-4 w-4" />,
              },
            ]
          : []),
        { id: 'questions', label: 'Topics & Bank', icon: <Layers className="h-4 w-4" /> },
        { id: 'quiz-maker', label: 'Quiz Maker', icon: <CheckSquare className="h-4 w-4" /> },
        { id: 'schedule', label: 'School Schedule', icon: <Calendar className="h-4 w-4" /> },
        { id: 'attendance', label: 'Attendance', icon: <ClipboardCheck className="h-4 w-4" /> },
        { id: 'materials', label: 'Materials & Live', icon: <FolderOpen className="h-4 w-4" /> },
        { id: 'marks', label: 'Marks & Notes', icon: <FileSpreadsheet className="h-4 w-4" /> },
        { id: 'reports', label: 'Reports & AI', icon: <BarChart3 className="h-4 w-4" /> },
        { id: 'data-analysis', label: 'Data Analysis', icon: <TrendingUp className="h-4 w-4" /> },
        { id: 'feed', label: 'Campfire Feed', icon: <Sparkles className="h-4 w-4" /> },
        { id: 'certificates', label: 'Certificates', icon: <Award className="h-4 w-4" /> },
        { id: 'leaderboard', label: 'Leaderboard', icon: <Trophy className="h-4 w-4" /> },
      ];
    case 'student':
      return [
        { id: 'practice', label: 'Practice Arena', icon: <BookOpen className="h-4 w-4" /> },
        { id: 'quiz-maker', label: 'Quizzes', icon: <CheckSquare className="h-4 w-4" /> },
        { id: 'challenges', label: '1v1 & Crossword', icon: <Swords className="h-4 w-4" /> },
        { id: 'games', label: 'Game Arcade', icon: <Gamepad2 className="h-4 w-4" /> },
        { id: 'schedule', label: 'School Schedule', icon: <Calendar className="h-4 w-4" /> },
        { id: 'materials', label: 'Lessons & Files', icon: <FolderOpen className="h-4 w-4" /> },
        { id: 'attendance', label: 'Attendance', icon: <ClipboardCheck className="h-4 w-4" /> },
        { id: 'parent-progress', label: 'My Progress', icon: <BarChart3 className="h-4 w-4" /> },
        { id: 'feed', label: 'Campfire Feed', icon: <Sparkles className="h-4 w-4" /> },
        { id: 'class-leaderboard', label: 'Class Ranks', icon: <Grid3X3 className="h-4 w-4" /> },
        { id: 'certificates', label: 'Certificates', icon: <Award className="h-4 w-4" /> },
        { id: 'leaderboard', label: 'Global Ranks', icon: <Trophy className="h-4 w-4" /> },
      ];
    case 'parent':
      return [
        { id: 'parent-progress', label: 'Child Progress', icon: <BarChart3 className="h-4 w-4" /> },
        { id: 'schedule', label: 'School Schedule', icon: <Calendar className="h-4 w-4" /> },
        { id: 'attendance', label: 'Attendance', icon: <ClipboardCheck className="h-4 w-4" /> },
        { id: 'materials', label: 'Materials & Live', icon: <FolderOpen className="h-4 w-4" /> },
        { id: 'feed', label: 'Campfire Feed', icon: <Sparkles className="h-4 w-4" /> },
        { id: 'certificates', label: 'Certificates', icon: <Award className="h-4 w-4" /> },
        { id: 'leaderboard', label: 'Leaderboard', icon: <Trophy className="h-4 w-4" /> },
      ];
  }
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [needsOwnerSetup, setNeedsOwnerSetup] = useState(false);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [inspectedStaff, setInspectedStaff] = useState<UserProfile | null>(null);
  const [supervisedStaff, setSupervisedStaff] = useState<UserProfile[]>([]);
  const [activeTab, setActiveTab] = useState<AppTab>('practice');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [schools, setSchools] = useState<School[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [questions, setQuestions] = useState<MathQuestion[]>([]);
  const [questionAssignments, setQuestionAssignments] = useState<QuestionAssignment[]>([]);
  const [solvedIds, setSolvedIds] = useState<Set<string>>(new Set());
  const [unreadCount, setUnreadCount] = useState(0);
  const [realtimeTick, setRealtimeTick] = useState(0);
  const [soloCwTrigger, setSoloCwTrigger] = useState(0);

  const effectiveUser = inspectedStaff || currentUser;
  const isReadOnlyStaffView = Boolean(inspectedStaff);

  const [linkChildUsername, setLinkChildUsername] = useState('');
  const [linkingChild, setLinkingChild] = useState(false);

  const [measureModal, setMeasureModal] = useState<{
    url: string;
    tool: 'protractor' | 'ruler';
    widthCm?: number | null;
  } | null>(null);
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);
  const [messagesOpen, setMessagesOpen] = useState(false);
  const [messagesContactId, setMessagesContactId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastIdRef = useRef(1);

  const notify = useCallback((text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const loadAuthStatus = useCallback(async () => {
    try {
      const status = await apiRequest<{ needsOwnerSetup: boolean; schools: School[] }>('/api/auth/status');
      setNeedsOwnerSetup(Boolean(status.needsOwnerSetup));
      setSchools(status.schools || []);
    } catch {
      // Ignore transient startup error
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    loadAuthStatus();
  }, [loadAuthStatus]);

  const refreshUnread = useCallback(async () => {
    if (!getAuthToken()) return;
    try {
      const res = await apiRequest<{ count: number }>('/api/messages/unread');
      setUnreadCount(res.count || 0);
    } catch {
      // Ignore
    }
  }, []);

  const loadWorkspaceData = useCallback(
    async (userObj?: UserProfile | null) => {
      const targetUser = userObj || effectiveUser;
      if (!targetUser || !getAuthToken()) return;
      try {
        const [schRes, clsRes, deptRes, usrRes, subRes, topRes, qRes, unreadRes, assignRes, supRes] =
          await Promise.all([
            apiRequest<{ schools: School[] }>('/api/schools'),
            apiRequest<{ classes: SchoolClass[] }>('/api/classes'),
            apiRequest<{ departments: Department[] }>('/api/departments'),
            apiRequest<{ users: UserProfile[] }>('/api/users'),
            apiRequest<{ subjects: Subject[] }>('/api/subjects'),
            apiRequest<{ topics: Topic[] }>('/api/topics'),
            apiRequest<{ questions: MathQuestion[] }>('/api/questions'),
            apiRequest<{ count: number }>('/api/messages/unread'),
            targetUser.role === 'teacher'
              ? apiRequest<{ assignments: QuestionAssignment[] }>('/api/question-assignments')
              : Promise.resolve({ assignments: [] as QuestionAssignment[] }),
            apiRequest<{ staff: UserProfile[] }>('/api/hierarchy/staff').catch(() => ({
              staff: [] as UserProfile[],
            })),
          ]);
        setSchools(schRes.schools || []);
        setClasses(clsRes.classes || []);
        setDepartments(deptRes.departments || []);
        setUsers(usrRes.users || []);
        setSubjects(subRes.subjects || []);
        setTopics(topRes.topics || []);
        setQuestions(qRes.questions || []);
        setUnreadCount(unreadRes.count || 0);
        setQuestionAssignments(assignRes.assignments || []);
        setSupervisedStaff(supRes.staff || []);

        if (targetUser.role === 'student') {
          const attRes = await apiRequest<{ solvedQuestionIds: string[] }>('/api/attempts/mine');
          setSolvedIds(new Set(attRes.solvedQuestionIds || []));
        }
      } catch (err: any) {
        notify(err.message || 'Could not refresh workspace data.', 'error');
      }
    },
    [effectiveUser, notify],
  );

  const handleAuthenticated = useCallback(
    async (user: UserProfile) => {
      setViewAsUserId(null);
      setInspectedStaff(null);
      setCurrentUser(user);
      setNeedsOwnerSetup(false);
      const roleTabs = getTabsForRole(user, departments, subjects);
      setActiveTab(roleTabs[0].id);
      await loadWorkspaceData(user);
    },
    [departments, loadWorkspaceData, subjects],
  );

  const enterStaffView = useCallback(
    async (staff: UserProfile) => {
      setViewAsUserId(staff.id);
      setInspectedStaff(staff);
      setMessagesOpen(false);
      setMobileNavOpen(false);
      const staffTabs = getTabsForRole(staff, departments, subjects);
      if (!staffTabs.some((t) => t.id === activeTab)) {
        setActiveTab(staffTabs[0]?.id || 'classroom');
      }
      await loadWorkspaceData(staff);
      notify(`Viewing ${staff.full_name}’s account in read-only mode.`, 'info');
    },
    [activeTab, departments, loadWorkspaceData, notify, subjects],
  );

  const exitStaffView = useCallback(async () => {
    setViewAsUserId(null);
    setInspectedStaff(null);
    setMessagesOpen(false);
    setMobileNavOpen(false);
    if (currentUser) {
      const ownTabs = getTabsForRole(currentUser, departments, subjects);
      if (!ownTabs.some((t) => t.id === activeTab)) {
        setActiveTab(ownTabs[0]?.id || 'classroom');
      }
      await loadWorkspaceData(currentUser);
      notify('Returned to your account.', 'info');
    }
  }, [activeTab, currentUser, departments, loadWorkspaceData, notify, subjects]);

  const loadWorkspaceDataRef = useRef(loadWorkspaceData);
  useEffect(() => {
    loadWorkspaceDataRef.current = loadWorkspaceData;
  }, [loadWorkspaceData]);

  useEffect(() => {
    if (!currentUser || !getAuthToken()) return;
    const disconnect = connectRealtimeSocket((ev) => {
      setRealtimeTick((n) => n + 1);
      if (ev.type === 'questions:updated') {
        loadWorkspaceDataRef.current();
        if (currentUser.role === 'student') {
          notify('Practice questions updated by your teacher.', 'info');
        }
      } else if (ev.type === 'message:new') {
        refreshUnread();
        if (ev.payload?.recipient_id === currentUser.id) {
          notify(`New message from ${ev.payload.sender_name || 'school contact'}`, 'info');
        }
      } else if (ev.type === 'attendance:updated') {
        if (currentUser.role === 'parent' || currentUser.role === 'student') {
          notify('Attendance updated in real time.', 'info');
        }
      } else if (ev.type === 'lesson:created') {
        notify(`New live lesson scheduled: ${ev.payload?.title || 'Lesson'}`, 'info');
      } else if (ev.type === 'material:created') {
        notify(`New course material added: ${ev.payload?.title || 'Material'}`, 'info');
      } else if (ev.type === 'games:updated' && ev.payload?.game?.title) {
        notify(`New HTML game deployed: ${ev.payload.game.title}`, 'info');
      } else if (ev.type === 'quizzes:updated') {
        if (currentUser.role === 'student') {
          notify('Quizzes updated by your teacher.', 'info');
        }
      }
    });
    return () => disconnect();
  }, [currentUser, notify, refreshUnread]);

  const handleSignOut = () => {
    setViewAsUserId(null);
    setInspectedStaff(null);
    setSupervisedStaff([]);
    setAuthToken(null);
    setCurrentUser(null);
    setClasses([]);
    setDepartments([]);
    setUsers([]);
    setSubjects([]);
    setTopics([]);
    setQuestions([]);
    setQuestionAssignments([]);
    setSolvedIds(new Set());
    setUnreadCount(0);
    setMessagesOpen(false);
    setMobileNavOpen(false);
    loadAuthStatus();
  };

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
      notify('Student account linked to your parent portal.', 'success');
    } catch (err: any) {
      notify(err.message || 'Could not link student.', 'error');
    } finally {
      setLinkingChild(false);
    }
  };

  const navItems = useMemo(
    () => (effectiveUser ? getTabsForRole(effectiveUser, departments, subjects) : []),
    [effectiveUser, departments, subjects],
  );

  const currentHierarchyLabel = useMemo(
    () => (effectiveUser ? getHierarchyLabel(effectiveUser, departments, subjects) : ''),
    [effectiveUser, departments, subjects],
  );

  const activeNavMeta = navItems.find((n) => n.id === activeTab) || navItems[0];
  const resolvedActiveTab = activeNavMeta?.id || activeTab;

  if (booting) {
    return (
      <div className="min-h-screen math-grid-bg flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl px-8 py-6 shadow-sm text-center">
          <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-teal-600 text-white mb-3">
            <GraduationCap className="h-5 w-5" />
          </div>
          <p className="text-sm font-semibold text-slate-900">Loading Campfire...</p>
        </div>
      </div>
    );
  }

  if (!currentUser || !effectiveUser) {
    return (
      <>
        <AuthScreen
          needsOwnerSetup={needsOwnerSetup}
          onAuthenticated={handleAuthenticated}
          onNotify={notify}
        />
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
            departments={departments}
            users={users}
            subjects={subjects}
            topics={topics}
            questions={questions}
            questionAssignments={questionAssignments}
            readOnly={isReadOnlyStaffView}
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
      case 'games':
        return (
          <GamesGalleryView
            currentUser={effectiveUser}
            realtimeTick={realtimeTick}
            readOnly={isReadOnlyStaffView}
            onNotify={notify}
          />
        );
      case 'schedule':
        return (
          <ScheduleView
            currentUser={effectiveUser}
            classes={classes}
            departments={departments}
            subjects={subjects}
            users={users}
            realtimeTick={realtimeTick}
            readOnly={isReadOnlyStaffView}
            onNotify={notify}
          />
        );
      case 'attendance':
        return (
          <AttendanceView
            currentUser={effectiveUser}
            classes={classes}
            users={users}
            realtimeTick={realtimeTick}
            readOnly={isReadOnlyStaffView}
            onNotify={notify}
          />
        );
      case 'materials':
        return (
          <MaterialsLessonsView
            currentUser={effectiveUser}
            classes={classes}
            departments={departments}
            subjects={subjects}
            topics={topics}
            users={users}
            realtimeTick={realtimeTick}
            readOnly={isReadOnlyStaffView}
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
            departments={departments}
            subjects={subjects}
            topics={topics}
            users={users}
            bankQuestions={questions}
            realtimeTick={realtimeTick}
            readOnly={isReadOnlyStaffView}
            onOpenZoom={(url) => setZoomImageUrl(url)}
            onNotify={notify}
          />
        );
      case 'challenges':
        return (
          <ChallengesView
            currentUser={effectiveUser}
            users={users}
            questions={questions}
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
              <form
                onSubmit={handleLinkChild}
                className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-end gap-3 justify-between"
              >
                <div className="space-y-1">
                  <p className="text-sm font-bold text-slate-900">
                    {effectiveUser.child_ids && effectiveUser.child_ids.length > 0
                      ? `Linked Students (${effectiveUser.child_ids.length})`
                      : 'Link Your Child’s Student Account'}
                  </p>
                  <p className="text-xs text-slate-600">
                    Enter your child’s student username (try <span className="font-mono font-semibold text-slate-800">maya5</span> or <span className="font-mono font-semibold text-slate-800">liam5</span>) to view progress, attendance, and report cards.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="text"
                    value={linkChildUsername}
                    onChange={(e) => setLinkChildUsername(e.target.value)}
                    placeholder="Student username"
                    className="rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={linkingChild || !linkChildUsername.trim()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <UserPlus className="h-4 w-4" />
                    Link Student
                  </button>
                </div>
              </form>
            )}
            <QuizMarksAndReportsView
              mode={resolvedActiveTab}
              currentUser={effectiveUser}
              classes={classes}
              departments={departments}
              subjects={subjects}
              topics={topics}
              users={users}
              readOnly={isReadOnlyStaffView}
              onNotify={notify}
            />
          </div>
        );
      case 'data-analysis':
        return (
          <DataAnalysisView
            currentUser={effectiveUser}
            classes={classes}
            departments={departments}
            subjects={subjects}
            users={users}
            bankQuestions={questions}
            realtimeTick={realtimeTick}
            readOnly={isReadOnlyStaffView}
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
            users={users}
            realtimeTick={realtimeTick}
            readOnly={isReadOnlyStaffView}
            onOpenZoom={(url) => setZoomImageUrl(url)}
            onNotify={notify}
          />
        );
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="px-5 py-5 border-b border-slate-200 flex items-center gap-3">
          <div className="h-9 w-9 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
            <GraduationCap className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-extrabold text-slate-900 truncate font-['Outfit']">
              Campfire
            </p>
            <p className="text-[11px] font-medium text-slate-500 truncate">
              {effectiveUser.school_name || 'School & AI Hub'}
            </p>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Workspace navigation">
          {navItems.map((item) => {
            const active = resolvedActiveTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition cursor-pointer ${
                  active
                    ? 'bg-teal-600 text-white shadow-sm'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {supervisedStaff.length > 0 && (
          <div className="px-3 py-3 border-t border-slate-200 bg-teal-50/40 space-y-1.5">
            <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-teal-800">
              <Eye className="h-3.5 w-3.5" />
              Staff Account View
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
              <option value="">My Account ({currentUser.full_name})</option>
              {supervisedStaff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name} — {getHierarchyLabel(s, departments, subjects)}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="p-4 border-t border-slate-200 bg-slate-50/70">
          <p className="text-xs font-bold text-slate-900 truncate">{effectiveUser.full_name}</p>
          <p className="text-[11px] text-slate-600 mt-0.5 truncate">
            {currentHierarchyLabel}
            {effectiveUser.role === 'student' ? ` · ${effectiveUser.score} pts` : ''}
            {isReadOnlyStaffView ? ' · Read-Only' : ''}
          </p>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full shadow-2xl flex flex-col z-10">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-teal-600 text-white flex items-center justify-center">
                  <GraduationCap className="h-4 w-4" />
                </div>
                <span className="text-sm font-extrabold text-slate-900 font-['Outfit']">
                  Campfire
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
              {navItems.map((item) => {
                const active = resolvedActiveTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition cursor-pointer ${
                      active
                        ? 'bg-teal-600 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            {supervisedStaff.length > 0 && (
              <div className="p-3 border-t border-slate-200 bg-teal-50/40 space-y-1.5">
                <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-teal-800">
                  <Eye className="h-3.5 w-3.5" />
                  Staff Account View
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
                  <option value="">My Account ({currentUser.full_name})</option>
                  {supervisedStaff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name} — {getHierarchyLabel(s, departments, subjects)}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen">
        {/* 3-Zone Top Bar */}
        <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          {/* Zone 1: Menu + Active Section */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="text-base sm:text-lg font-extrabold text-slate-900 truncate font-['Outfit']">
              {activeNavMeta?.label || 'Workspace'}
            </h1>
          </div>

          {/* Zone 2: Inline Context Metadata */}
          <div className="hidden md:flex items-center text-xs text-slate-600 font-medium tabular-nums truncate">
            <span>{effectiveUser.full_name}</span>
            <span className="mx-2 text-slate-300">·</span>
            <span>{currentHierarchyLabel}</span>
            {isReadOnlyStaffView && (
              <>
                <span className="mx-2 text-slate-300">·</span>
                <span className="text-amber-700 font-bold">Read-Only Staff View</span>
              </>
            )}
            {effectiveUser.role === 'student' && (
              <>
                <span className="mx-2 text-slate-300">·</span>
                <span className="text-teal-700 font-bold">{effectiveUser.score} pts</span>
                <span className="mx-2 text-slate-300">·</span>
                <span>{effectiveUser.questions_solved} solved</span>
              </>
            )}
          </div>

          {/* Zone 3: Real-time Inbox + Sign Out */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setMessagesContactId(null);
                setMessagesOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <MessageSquare className="h-3.5 w-3.5 text-teal-600" />
              <span className="hidden sm:inline">
                {isReadOnlyStaffView ? 'Staff Inbox' : 'Messages'}
              </span>
              {unreadCount > 0 && (
                <span className="ml-0.5 rounded-md bg-teal-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </header>

        {/* Main Workspace Canvas */}
        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-5">
          {inspectedStaff && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <Eye className="h-4 w-4 text-amber-800 mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-amber-950 truncate">
                    Viewing {inspectedStaff.full_name}’s Account ({currentHierarchyLabel}) — Read-Only
                  </p>
                  <p className="text-xs text-amber-800">
                    Full access to view everything inside this staff member’s account. Editing, deleting, and sending messages are disabled.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {supervisedStaff.length > 1 && (
                  <select
                    value={inspectedStaff.id}
                    onChange={(e) => {
                      const next = supervisedStaff.find((s) => s.id === e.target.value);
                      if (next) enterStaffView(next);
                    }}
                    className="rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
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
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Exit Staff View
                </button>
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
            className="relative max-w-4xl w-full bg-white rounded-2xl p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setZoomImageUrl(null)}
              className="absolute top-3 right-3 p-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
              aria-label="Close zoomed image"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={zoomImageUrl}
              alt="Enlarged diagram"
              referrerPolicy="no-referrer"
              className="w-full max-h-[80vh] object-contain rounded-xl bg-slate-50"
            />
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
          onOpenZoom={(url) => setZoomImageUrl(url)}
          onClose={() => {
            setMessagesOpen(false);
            refreshUnread();
          }}
          onUnreadRefresh={refreshUnread}
          onNotify={notify}
        />
      )}

      <ToastStack toasts={toasts} />
    </div>
  );
}

function ToastStack({ toasts }: { toasts: ToastMessage[] }) {
  if (toasts.length === 0) return null;
  return (
    <div
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0"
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
            className={`pointer-events-auto rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-lg ${cls}`}
          >
            {t.text}
          </div>
        );
      })}
    </div>
  );
}
