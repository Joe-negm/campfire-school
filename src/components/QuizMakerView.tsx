import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpenCheck,
  CheckCircle2,
  Clock,
  Eye,
  Headphones,
  Image as ImageIcon,
  Layers,
  Plus,
  RotateCcw,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { apiRequest, trackContentView, uploadFile } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { getAccessibleSubjectIds } from '../lib/hierarchy';
import {
  AntiCheatShield,
  ExamFocusCurtain,
  ProtectedWatermarkOverlay,
  useExamFocusMonitor,
} from './AntiCheatShield';
import { FractionMathButtons, MathFormattedText } from './FractionMathButtons';
import {
  isMatchAnswerComplete,
  MatchPairsEditor,
  MatchQuestionPlayer,
} from './MatchQuestionPlayer';
import type {
  AssignmentScope,
  Department,
  MatchPair,
  MathQuestion,
  Quiz,
  QuizIntegrityEventType,
  QuizQuestion,
  QuizSubmission,
  SchoolClass,
  Subject,
  Topic,
  UserProfile,
  YearGroupConfig,
} from '../types';

interface QuizMakerViewProps {
  currentUser: UserProfile;
  classes: SchoolClass[];
  yearGroups?: YearGroupConfig[];
  departments: Department[];
  subjects: Subject[];
  topics: Topic[];
  users: UserProfile[];
  bankQuestions: MathQuestion[];
  selectedSubjectId?: string;
  onSelectSubjectId?: (subjectId: string) => void;
  realtimeTick: number;
  readOnly?: boolean;
  addOnly?: boolean;
  onOpenZoom: (url: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

interface DraftQuizQuestion {
  id: string;
  prompt: string;
  answer_mode: 'mcq' | 'short' | 'explanation' | 'match';
  points: number;
  mcq_options: string[];
  correct_idx: number;
  match_pairs: MatchPair[];
  correct_answer: string;
  standardsText: string;
  image_url: string | null;
  audio_url: string | null;
  audio_name: string | null;
}

function makeEmptyQuestion(mode: 'mcq' | 'short' | 'explanation' | 'match'): DraftQuizQuestion {
  return {
    id: `qq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    prompt: '',
    answer_mode: mode,
    points: mode === 'match' ? 4 : 2,
    mcq_options: ['', '', '', ''],
    correct_idx: 0,
    match_pairs: [
      { left: '', right: '' },
      { left: '', right: '' },
    ],
    correct_answer: '',
    standardsText: '',
    image_url: null,
    audio_url: null,
    audio_name: null,
  };
}

function quizQuestionToDraft(q: QuizQuestion): DraftQuizQuestion {
  const standardsText = Array.isArray(q.standards) ? q.standards.join(', ') : '';
  if (q.answer_mode === 'match') {
    const pairs =
      q.match_pairs && q.match_pairs.length >= 2
        ? q.match_pairs.map((p) => ({ left: p.left, right: p.right }))
        : [
            { left: '', right: '' },
            { left: '', right: '' },
          ];
    return {
      id: q.id,
      prompt: q.prompt,
      answer_mode: 'match',
      points: q.points || 2,
      mcq_options: ['', '', '', ''],
      correct_idx: 0,
      match_pairs: pairs,
      correct_answer: q.correct_answer || '',
      standardsText,
      image_url: q.image_url ?? null,
      audio_url: q.audio_url ?? null,
      audio_name: q.audio_name ?? null,
    };
  }
  if (q.answer_mode === 'mcq') {
    const opts = q.mcq_options && q.mcq_options.length >= 2 ? [...q.mcq_options] : ['', '', '', ''];
    const foundIdx = opts.findIndex(
      (o) => o.trim().toLowerCase() === (q.correct_answer || '').trim().toLowerCase(),
    );
    return {
      id: q.id,
      prompt: q.prompt,
      answer_mode: 'mcq',
      points: q.points || 1,
      mcq_options: opts,
      correct_idx: foundIdx >= 0 ? foundIdx : 0,
      match_pairs: [
        { left: '', right: '' },
        { left: '', right: '' },
      ],
      correct_answer: q.correct_answer || '',
      standardsText,
      image_url: q.image_url ?? null,
      audio_url: q.audio_url ?? null,
      audio_name: q.audio_name ?? null,
    };
  }
  return {
    id: q.id,
    prompt: q.prompt,
    answer_mode: q.answer_mode || 'short',
    points: q.points || 1,
    mcq_options: ['', '', '', ''],
    correct_idx: 0,
    match_pairs: [
      { left: '', right: '' },
      { left: '', right: '' },
    ],
    correct_answer: q.correct_answer || '',
    standardsText,
    image_url: q.image_url ?? null,
    audio_url: q.audio_url ?? null,
    audio_name: q.audio_name ?? null,
  };
}

export const QuizMakerView: React.FC<QuizMakerViewProps> = ({
  currentUser,
  classes,
  yearGroups = [],
  departments,
  subjects,
  topics,
  users,
  bankQuestions,
  selectedSubjectId: propSelectedSubjectId,
  onSelectSubjectId,
  realtimeTick,
  readOnly = false,
  addOnly = false,
  onOpenZoom,
  onNotify,
}) => {
  const { lang, t } = useI18n();
  const canAddQuiz = !readOnly || addOnly;
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [submissions, setSubmissions] = useState<QuizSubmission[]>([]);
  const [loading, setLoading] = useState(true);

  const loadQuizzes = useCallback(async () => {
    try {
      const res = await apiRequest<{ quizzes: Quiz[]; submissions?: QuizSubmission[] }>('/api/quizzes');
      setQuizzes(res.quizzes || []);
      setSubmissions(res.submissions || []);
    } catch (err: any) {
      onNotify(err.message || (lang === 'ar' ? 'تعذر تحميل الاختبارات.' : 'Could not load quizzes.'), 'error');
    } finally {
      setLoading(false);
    }
  }, [lang, onNotify]);

  useEffect(() => {
    loadQuizzes();
  }, [loadQuizzes, realtimeTick]);

  // ==========================================
  // STUDENT QUIZ TAKER & REVIEW WORKSPACE
  // ==========================================
  const [studentFilter, setStudentFilter] = useState<'todo' | 'completed' | 'all'>('todo');
  const [localStudentSubjectFilter, setLocalStudentSubjectFilter] = useState<string>('all');
  const studentSubjectFilter = propSelectedSubjectId ?? localStudentSubjectFilter;
  const setStudentSubjectFilter = (val: string) => {
    setLocalStudentSubjectFilter(val);
    onSelectSubjectId?.(val);
  };
  const [activeTakeQuizId, setActiveTakeQuizId] = useState<string | null>(null);
  const [activeReviewQuizId, setActiveReviewQuizId] = useState<string | null>(null);
  const [studentAnswers, setStudentAnswers] = useState<Record<string, string>>({});
  const [submittingQuiz, setSubmittingQuiz] = useState(false);
  const [confirmBlankSubmit, setConfirmBlankSubmit] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  const studentAnswersRef = useRef<Record<string, string>>({});
  const quizEndTimeRef = useRef<number | null>(null);
  const autoSubmittedRef = useRef(false);

  const activeTakeQuiz = quizzes.find((q) => q.id === activeTakeQuizId) || null;
  const activeReviewQuiz = quizzes.find((q) => q.id === activeReviewQuizId) || null;
  const activeTakeQuizRef = useRef<Quiz | null>(null);
  activeTakeQuizRef.current = activeTakeQuiz;

  useEffect(() => {
    studentAnswersRef.current = studentAnswers;
  }, [studentAnswers]);

  const submitStudentQuiz = useCallback(
    async (quiz: Quiz, isAutoSubmit = false, autoLockReason?: string) => {
      setSubmittingQuiz(true);
      setConfirmBlankSubmit(false);
      quizEndTimeRef.current = null;
      try {
        const res = await apiRequest<{ submission: QuizSubmission }>(`/api/quizzes/${quiz.id}/submit`, {
          method: 'POST',
          body: JSON.stringify({
            answers: studentAnswersRef.current,
            language: lang,
            ...(autoLockReason ? { auto_locked: true, auto_lock_reason: autoLockReason } : {}),
          }),
        });
        onNotify(
          autoLockReason
            ? lang === 'ar'
              ? `تم تسليم الاختبار تلقائياً (${autoLockReason}). الدرجة: ${res.submission.total_score} / ${res.submission.max_mark}`
              : `Quiz auto-submitted (${autoLockReason}). Score: ${res.submission.total_score} / ${res.submission.max_mark}`
            : isAutoSubmit
              ? lang === 'ar'
                ? `انتهى الوقت! تم تسليم الاختبار تلقائياً. الدرجة: ${res.submission.total_score} / ${res.submission.max_mark}`
                : `Time is up! Quiz submitted automatically. Score: ${res.submission.total_score} / ${res.submission.max_mark}`
              : lang === 'ar'
                ? `تم تسليم الاختبار! الدرجة: ${res.submission.total_score} / ${res.submission.max_mark}`
                : `Quiz submitted! Score: ${res.submission.total_score} / ${res.submission.max_mark}`,
          autoLockReason ? 'error' : 'success',
        );
        await loadQuizzes();
        setActiveTakeQuizId(null);
        setActiveReviewQuizId(quiz.id);
        setSecondsLeft(null);
        autoSubmittedRef.current = false;
      } catch (err: any) {
        onNotify(err.message || (lang === 'ar' ? 'تعذر تسليم الاختبار.' : 'Could not submit quiz.'), 'error');
      } finally {
        setSubmittingQuiz(false);
      }
    },
    [lang, loadQuizzes, onNotify],
  );

  const reportQuizIntegrityEvent = useCallback(
    async (eventType: QuizIntegrityEventType, detail?: string) => {
      const target = activeTakeQuizRef.current;
      if (!target || currentUser.role !== 'student') return;
      try {
        return await apiRequest<{ should_auto_submit?: boolean }>(
          `/api/quizzes/${target.id}/integrity-event`,
          {
            method: 'POST',
            body: JSON.stringify({ event_type: eventType, detail }),
          },
        );
      } catch {
        return undefined;
      }
    },
    [currentUser.role],
  );

  const focusMonitor = useExamFocusMonitor({
    active:
      currentUser.role === 'student' &&
      Boolean(activeTakeQuiz) &&
      activeTakeQuiz?.anti_cheat_enabled !== false,
    maxTabSwitches: activeTakeQuiz?.max_tab_switches ?? null,
    onReportEvent: reportQuizIntegrityEvent,
    onAutoSubmit: (reason) => {
      const target = activeTakeQuizRef.current;
      if (target && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void submitStudentQuiz(target, true, reason);
      }
    },
    onWarn: (msg) => onNotify(msg, 'error'),
  });

  useEffect(() => {
    const quizId = activeTakeQuiz?.id;
    const limitMin = activeTakeQuiz?.time_limit_min;
    if (!quizId || !limitMin || limitMin <= 0) {
      return;
    }
    if (!quizEndTimeRef.current) {
      quizEndTimeRef.current = Date.now() + limitMin * 60 * 1000;
    }
    const tick = () => {
      const endMs = quizEndTimeRef.current;
      const targetQuiz = activeTakeQuizRef.current;
      if (!endMs || !targetQuiz || targetQuiz.id !== quizId) return;
      const remaining = Math.max(0, Math.ceil((endMs - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void submitStudentQuiz(targetQuiz, true);
      }
    };
    tick();
    const interval = window.setInterval(tick, 500);
    return () => window.clearInterval(interval);
  }, [activeTakeQuiz?.id, activeTakeQuiz?.time_limit_min, submitStudentQuiz]);

  // ==========================================
  // TEACHER / ADMIN / OWNER QUIZ MAKER STATE
  // ==========================================
  const isLeader = currentUser.role === 'owner' || currentUser.role === 'admin';
  const canAttachAudio = useMemo(() => {
    if (isLeader) return true;
    const accessibleIds = getAccessibleSubjectIds(currentUser, departments, subjects, users);
    return subjects.some(
      (s) =>
        accessibleIds.has(s.id) &&
        (s.id === 'sub-english' ||
          s.id === 'sub-arabic' ||
          /\b(?:english|esl|ela|literacy|listening|phonics|arabic)\b|عرب/i.test(s.name)),
    );
  }, [currentUser, departments, isLeader, subjects, users]);

  const editableTopics = useMemo(() => {
    if (isLeader) return topics;
    const allowedSubIds = getAccessibleSubjectIds(currentUser, departments, subjects, users);
    return topics.filter((t) => allowedSubIds.has(t.subject_id));
  }, [currentUser, departments, isLeader, subjects, topics, users]);

  const schoolStudents = useMemo(() => {
    return users
      .filter((u) => {
        if (u.role !== 'student') return false;
        if (currentUser.role === 'owner') return true;
        return (u.school_id ?? null) === (currentUser.school_id ?? null);
      })
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [currentUser.role, currentUser.school_id, users]);

  const availableYearGroups = useMemo(() => {
    const names = new Set<string>();
    for (const yg of yearGroups) {
      if (yg.name?.trim()) names.add(yg.name.trim());
    }
    for (const c of classes) {
      if (c.year_group?.trim()) names.add(c.year_group.trim());
    }
    for (const st of schoolStudents) {
      if (st.year_group?.trim()) names.add(st.year_group.trim());
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [classes, schoolStudents, yearGroups]);

  const [selectedQuizId, setSelectedQuizId] = useState<string | null>(null);
  const [teacherSubTab, setTeacherSubTab] = useState<'builder' | 'submissions' | 'views'>('builder');
  const [qTitle, setQTitle] = useState('');
  const [qDesc, setQDesc] = useState('');
  const [qDate, setQDate] = useState(new Date().toISOString().slice(0, 10));
  const [qAssignmentScope, setQAssignmentScope] = useState<AssignmentScope>('all');
  const [qClassId, setQClassId] = useState('');
  const [qYearGroup, setQYearGroup] = useState('');
  const [qStudentIds, setQStudentIds] = useState<string[]>([]);
  const [studentPickerSearch, setStudentPickerSearch] = useState('');
  const [qTopicId, setQTopicId] = useState('');
  const [qTimeLimit, setQTimeLimit] = useState('15');
  const [qHasTimer, setQHasTimer] = useState(false);
  const [qAntiCheat, setQAntiCheat] = useState(true);
  const [qMaxTabSwitches, setQMaxTabSwitches] = useState('');
  const [qPublished, setQPublished] = useState(true);
  const [draftQuestions, setDraftQuestions] = useState<DraftQuizQuestion[]>([makeEmptyQuestion('mcq')]);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [savingQuiz, setSavingQuiz] = useState(false);
  const [bankPickerOpen, setBankPickerOpen] = useState(false);
  const [bankSearch, setBankSearch] = useState('');
  const [confirmDeleteQuizId, setConfirmDeleteQuizId] = useState<string | null>(null);

  // Submission review / override state
  const [expandedSubId, setExpandedSubId] = useState<string | null>(null);
  const [overridePoints, setOverridePoints] = useState<Record<string, Record<string, string>>>({});
  const [savingOverrideSubId, setSavingOverrideSubId] = useState<string | null>(null);

  const loadQuizIntoEditor = useCallback((quiz: Quiz | null) => {
    setConfirmDeleteQuizId(null);
    setStudentPickerSearch('');
    if (!quiz) {
      setSelectedQuizId(null);
      setTeacherSubTab('builder');
      setQTitle('');
      setQDesc('');
      setQDate(new Date().toISOString().slice(0, 10));
      setQAssignmentScope('all');
      setQClassId('');
      setQYearGroup('');
      setQStudentIds([]);
      setQTopicId('');
      setQHasTimer(false);
      setQTimeLimit('15');
      setQAntiCheat(true);
      setQMaxTabSwitches('');
      setQPublished(true);
      setDraftQuestions([makeEmptyQuestion('mcq')]);
      return;
    }
    const inferredScope: AssignmentScope =
      quiz.assignment_scope ||
      (quiz.student_ids && quiz.student_ids.length > 0
        ? 'selected'
        : quiz.class_id
          ? 'class'
          : quiz.target_year_group
            ? 'year_group'
            : 'all');
    setSelectedQuizId(quiz.id);
    setQTitle(quiz.title);
    setQDesc(quiz.description || '');
    setQDate(quiz.quiz_date || new Date().toISOString().slice(0, 10));
    setQAssignmentScope(inferredScope);
    setQClassId(quiz.class_id || '');
    setQYearGroup(quiz.target_year_group || '');
    setQStudentIds(Array.isArray(quiz.student_ids) ? quiz.student_ids : []);
    setQTopicId(quiz.topic_id || '');
    const hasTimer = Boolean(quiz.time_limit_min && quiz.time_limit_min > 0);
    setQHasTimer(hasTimer);
    setQTimeLimit(hasTimer ? String(quiz.time_limit_min) : '15');
    setQAntiCheat(quiz.anti_cheat_enabled !== false);
    setQMaxTabSwitches(quiz.max_tab_switches && quiz.max_tab_switches > 0 ? String(quiz.max_tab_switches) : '');
    setQPublished(quiz.published !== false);
    setDraftQuestions(
      quiz.questions && quiz.questions.length > 0
        ? quiz.questions.map(quizQuestionToDraft)
        : [makeEmptyQuestion('mcq')],
    );
  }, []);

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        {lang === 'ar' ? 'جاري تحميل الاختبارات…' : 'Loading quizzes…'}
      </div>
    );
  }

  // ------------------------------------------
  // STUDENT PORTAL
  // ------------------------------------------
  if (currentUser.role === 'student') {
    const subByQuizId = new Map<string, QuizSubmission>();
    for (const s of submissions) {
      subByQuizId.set(s.quiz_id, s);
    }

    if (activeTakeQuiz) {
      const qList = activeTakeQuiz.questions || [];
      const answeredCount = qList.filter((qq) =>
        qq.answer_mode === 'match'
          ? isMatchAnswerComplete(qq.match_left_items, studentAnswers[qq.id])
          : Boolean((studentAnswers[qq.id] || '').trim()),
      ).length;
      const mins = secondsLeft !== null ? Math.floor(secondsLeft / 60) : null;
      const secs = secondsLeft !== null ? secondsLeft % 60 : null;

      const isProtected = activeTakeQuiz.anti_cheat_enabled !== false;
      const watermarkLabel = `${currentUser.full_name} · ${currentUser.id.slice(-6)}`;
      const quizTopic = topics.find((t) => t.id === activeTakeQuiz.topic_id);
      const quizSubject = subjects.find((s) => s.id === quizTopic?.subject_id);
      const isMathQuiz =
        !quizTopic?.subject_id ||
        quizTopic.subject_id === 'sub-math' ||
        /\b(?:math|mathematics|algebra|geometry|fraction|arithmetic|number|index|indices|power|exponent)\b/i.test(
          `${quizSubject?.name || ''} ${quizTopic?.name || ''} ${activeTakeQuiz.title || ''}`,
        );

      return (
        <div className="space-y-5">
          <ExamFocusCurtain
            visible={isProtected && focusMonitor.focusLost}
            tabSwitches={focusMonitor.counts.tabSwitches}
            maxTabSwitches={activeTakeQuiz.max_tab_switches ?? null}
            onResume={focusMonitor.dismissFocusLost}
          />
          <div className="sticky top-14 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-sm backdrop-blur-sm">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => {
                  quizEndTimeRef.current = null;
                  autoSubmittedRef.current = false;
                  focusMonitor.resetMonitor();
                  setActiveTakeQuizId(null);
                  setSecondsLeft(null);
                  setConfirmBlankSubmit(false);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
                {t('exit', 'Exit')}
              </button>
              <div className="min-w-0">
                <h2 dir="auto" className="truncate text-base font-bold text-slate-900">{activeTakeQuiz.title}</h2>
                <p className="text-xs text-slate-500 tabular-nums">
                  {lang === 'ar'
                    ? `تمت الإجابة على ${answeredCount} من ${qList.length} · الإجمالي ${activeTakeQuiz.max_mark} ${t('pts', 'pts')}`
                    : `${answeredCount} of ${qList.length} answered · Total ${activeTakeQuiz.max_mark} pts`}
                  {isProtected && focusMonitor.counts.totalFlags > 0 && (
                    <span className="ms-2 font-bold text-rose-600">
                      · {focusMonitor.counts.totalFlags} {lang === 'ar' ? 'تنبيه نزاهة' : `integrity flag${focusMonitor.counts.totalFlags === 1 ? '' : 's'}`}
                    </span>
                  )}
                </p>
              </div>
            </div>
            {mins !== null && secs !== null && (
              <div
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono-num text-sm font-bold ${
                  (secondsLeft || 0) <= 60
                    ? 'border-rose-300 bg-rose-50 text-rose-700'
                    : 'border-slate-200 bg-slate-50 text-slate-800'
                }`}
              >
                <Clock className="h-4 w-4" />
                {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
              </div>
            )}
          </div>

          <AntiCheatShield
            enabled={isProtected}
            blockPaste={isProtected}
            studentWatermark={watermarkLabel}
            badgeLabel={
              activeTakeQuiz.max_tab_switches
                ? lang === 'ar'
                  ? `قفل الاختبار مفعل — النسخ واللصق معطل · يتم التسليم تلقائياً بعد ${activeTakeQuiz.max_tab_switches} تبديلات`
                  : `Exam Lock Active — Copy/paste disabled · Auto-submits after ${activeTakeQuiz.max_tab_switches} tab switches`
                : lang === 'ar'
                  ? 'قفل الاختبار مفعل — النسخ واللصق وتبديل النوافذ مراقب'
                  : 'Exam Lock Active — Copy, right-click, print, tab-switch & external paste monitored'
            }
            onViolation={focusMonitor.recordViolation}
          >
          {activeTakeQuiz.description && (
            <div dir="auto" className="rounded-xl border border-teal-200 bg-teal-50/50 px-4 py-3 text-sm text-teal-950">
              {activeTakeQuiz.description}
            </div>
          )}

          <div className="space-y-4">
            {qList.map((qq, idx) => {
              const currentAns = studentAnswers[qq.id] || '';
              return (
                <div key={qq.id} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="font-bold text-slate-700">
                      {lang === 'ar' ? `السؤال ${idx + 1} من ${qList.length}` : `Question ${idx + 1} of ${qList.length}`}
                    </span>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                      {qq.answer_mode === 'match'
                        ? lang === 'ar' ? 'توصيل أزواج' : 'Match Pairs'
                        : qq.answer_mode === 'mcq'
                          ? lang === 'ar' ? 'اختيار من متعدد' : 'Multiple Choice'
                          : qq.answer_mode === 'explanation'
                            ? lang === 'ar' ? 'إجابة مقالية (تقييم المعنى بالذكاء الاصطناعي)' : 'Explanation (AI Meaning Check)'
                            : lang === 'ar' ? 'إجابة قصيرة' : 'Short Answer'}{' '}
                      · {qq.points} {t('pts', 'pts')}
                    </span>
                  </div>

                  <p dir="auto" className="whitespace-pre-line text-base font-bold text-slate-900">
                    <MathFormattedText text={qq.prompt} />
                  </p>

                  {qq.image_url && (
                    <button
                      type="button"
                      onClick={() => onOpenZoom(qq.image_url!)}
                      className="relative block overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2 hover:bg-slate-100 cursor-zoom-in"
                    >
                      <img
                        src={qq.image_url}
                        alt={`Question ${idx + 1} visual`}
                        draggable={false}
                        referrerPolicy="no-referrer"
                        className="max-h-60 rounded object-contain select-none"
                      />
                      <ProtectedWatermarkOverlay enabled={isProtected} label={watermarkLabel} />
                    </button>
                  )}

                  {qq.audio_url && (
                    <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3">
                      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-teal-900">
                        <Headphones className="h-4 w-4 text-teal-700" />
                        <span>{qq.audio_name || 'Listening Audio'}</span>
                      </div>
                      <audio controls preload="metadata" src={qq.audio_url} className="h-9 w-full" />
                    </div>
                  )}

                  {qq.answer_mode === 'match' &&
                  qq.match_left_items &&
                  qq.match_left_items.length > 0 &&
                  qq.match_right_items &&
                  qq.match_right_items.length > 0 ? (
                    <MatchQuestionPlayer
                      leftItems={qq.match_left_items}
                      rightItems={qq.match_right_items}
                      valueJson={currentAns}
                      disabled={submittingQuiz}
                      onChange={(nextJson) =>
                        setStudentAnswers((prev) => ({ ...prev, [qq.id]: nextJson }))
                      }
                    />
                  ) : qq.answer_mode === 'mcq' && qq.mcq_options && qq.mcq_options.length > 0 ? (
                    <div className="space-y-2 pt-1">
                      {qq.mcq_options.map((opt, oIdx) => {
                        const selected = currentAns === opt;
                        return (
                          <button
                            key={oIdx}
                            type="button"
                            disabled={submittingQuiz}
                            onClick={() =>
                              setStudentAnswers((prev) => ({ ...prev, [qq.id]: opt }))
                            }
                            className={`w-full flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-start text-sm transition cursor-pointer ${
                              selected
                                ? 'border-blue-600 bg-blue-50 font-semibold text-blue-950'
                                : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                            }`}
                          >
                            <span
                              className={`inline-flex h-6 w-6 items-center justify-center rounded-full border text-xs font-bold shrink-0 ${
                                selected
                                  ? 'border-blue-600 bg-blue-600 text-white'
                                  : 'border-slate-300 text-slate-600'
                              }`}
                            >
                              {String.fromCharCode(65 + oIdx)}
                            </span>
                            <span dir="auto">
                              <MathFormattedText text={opt} />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : qq.answer_mode === 'explanation' ? (
                    <div className="space-y-1 pt-1">
                      <p className="text-xs font-medium text-teal-800">
                        {lang === 'ar'
                          ? 'اكتب بأسلوبك — يتحقق الذكاء الاصطناعي من صحة المعنى.'
                          : 'Write in your own words — AI checks that your meaning matches.'}
                      </p>
                      <textarea
                        rows={3}
                        dir="auto"
                        disabled={submittingQuiz}
                        value={currentAns}
                        onChange={(e) =>
                          setStudentAnswers((prev) => ({ ...prev, [qq.id]: e.target.value }))
                        }
                        placeholder={lang === 'ar' ? 'اكتب إجابتك أو شرحك هنا…' : 'Type your explanation…'}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                  ) : (
                    <div>
                      <input
                        type="text"
                        dir="auto"
                        disabled={submittingQuiz}
                        value={currentAns}
                        onChange={(e) =>
                          setStudentAnswers((prev) => ({ ...prev, [qq.id]: e.target.value }))
                        }
                        placeholder={t('type_answer_placeholder', 'Type your answer…')}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                      />
                      {(isMathQuiz ||
                        /\b(?:fraction|mixed|power|index|indices|simplify|evaluate)\b|[\^\/]/i.test(
                          qq.prompt || '',
                        )) && (
                        <FractionMathButtons
                          value={currentAns}
                          onChange={(next) =>
                            setStudentAnswers((prev) => ({ ...prev, [qq.id]: next }))
                          }
                          disabled={submittingQuiz}
                          compact
                        />
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-600">
              {answeredCount < qList.length
                ? lang === 'ar'
                  ? `متبقٍ ${qList.length - answeredCount} سؤال لم تتم الإجابة عنه.`
                  : `${qList.length - answeredCount} question(s) still unanswered.`
                : lang === 'ar'
                  ? 'تمت الإجابة عن جميع الأسئلة — جاهز للتسليم!'
                  : 'All questions answered — ready to submit!'}
            </p>
            {confirmBlankSubmit ? (
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-amber-800">
                  {lang === 'ar' ? 'هل تريد التسليم مع وجود أسئلة فارغة؟' : 'Submit with unanswered questions?'}
                </span>
                <button
                  type="button"
                  onClick={() => setConfirmBlankSubmit(false)}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  {lang === 'ar' ? 'متابعة المراجعة' : 'Keep Checking'}
                </button>
                <button
                  type="button"
                  disabled={submittingQuiz}
                  onClick={() => submitStudentQuiz(activeTakeQuiz)}
                  className="rounded-lg bg-blue-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  {submittingQuiz ? t('ai_grading', 'Grading…') : lang === 'ar' ? 'تسليم على كل حال' : 'Submit Anyway'}
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={submittingQuiz}
                onClick={() => {
                  if (answeredCount < qList.length) {
                    setConfirmBlankSubmit(true);
                  } else {
                    submitStudentQuiz(activeTakeQuiz);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-4 w-4" />
                {submittingQuiz
                  ? t('ai_grading', 'Grading Quiz…')
                  : lang === 'ar' ? 'تسليم الاختبار' : 'Submit Quiz'}
              </button>
            )}
          </div>
          </AntiCheatShield>
        </div>
      );
    }

    if (activeReviewQuiz) {
      const sub = subByQuizId.get(activeReviewQuiz.id);
      const pct = sub && sub.max_mark > 0 ? Math.round((sub.total_score / sub.max_mark) * 100) : 0;
      const reviewProtected = activeReviewQuiz.anti_cheat_enabled !== false;
      return (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setActiveReviewQuizId(null)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
              {lang === 'ar' ? 'العودة إلى الاختبارات' : 'Back to Quizzes'}
            </button>
            {sub && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-bold text-emerald-900 tabular-nums">
                {lang === 'ar' ? 'الدرجة:' : 'Score:'} {sub.total_score} / {sub.max_mark} ({pct}%)
              </div>
            )}
          </div>

          <AntiCheatShield
            enabled={reviewProtected}
            blockPaste={false}
            studentWatermark={`${currentUser.full_name} · ${currentUser.id.slice(-6)}`}
            badgeLabel={lang === 'ar'
              ? 'حماية المراجعة — نسخ أو طباعة أسئلة الاختبار معطّل'
              : 'Review Protection — Copying or printing quiz questions is disabled'}
          >
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 dir="auto" className="text-xl font-bold text-slate-900 break-words">{activeReviewQuiz.title}</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {activeReviewQuiz.teacher_name
                ? lang === 'ar' ? `بواسطة ${activeReviewQuiz.teacher_name} · ` : `By ${activeReviewQuiz.teacher_name} · `
                : ''}
              {sub
                ? lang === 'ar'
                  ? `تم التسليم ${new Date(sub.submitted_at).toLocaleString()}`
                  : `Submitted ${new Date(sub.submitted_at).toLocaleString()}`
                : ''}
            </p>
          </div>

          <div className="space-y-3">
            {(activeReviewQuiz.questions || []).map((qq, idx) => {
              const ans = sub?.answers.find((a) => a.question_id === qq.id);
              const isCorrect = Boolean(ans?.is_correct);
              return (
                <div
                  key={qq.id}
                  className={`rounded-2xl border bg-white p-5 space-y-2 ${
                    isCorrect ? 'border-emerald-300' : 'border-rose-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-slate-700">
                      {lang === 'ar' ? `السؤال ${idx + 1}` : `Question ${idx + 1}`}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 font-bold tabular-nums ${
                        isCorrect ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {isCorrect ? (
                        <CheckCircle2 className="h-4 w-4" />
                      ) : (
                        <XCircle className="h-4 w-4" />
                      )}
                      {ans?.points_awarded ?? 0} / {qq.points} {t('pts', 'pts')}
                    </span>
                  </div>
                  <p dir="auto" className="text-sm font-bold text-slate-900 break-words">{qq.prompt}</p>
                  {qq.audio_url && (
                    <audio controls preload="metadata" src={qq.audio_url} className="h-8 w-full" />
                  )}
                  <div className="rounded-lg bg-slate-50 p-3 text-xs space-y-1">
                    <p className="break-words">
                      <strong className="text-slate-700">{lang === 'ar' ? 'إجابتك:' : 'Your Answer:'}</strong>{' '}
                      <span dir="auto" className={isCorrect ? 'text-emerald-800 font-semibold' : 'text-rose-800 font-semibold'}>
                        {ans?.answer || (lang === 'ar' ? 'لم تُقدّم إجابة' : 'No answer submitted')}
                      </span>
                    </p>
                    {ans?.correct_answer && (
                      <p className="break-words">
                        <strong className="text-slate-700">{lang === 'ar' ? 'الإجابة النموذجية:' : 'Expected Answer:'}</strong>{' '}
                        <span dir="auto" className="text-slate-800">{ans.correct_answer}</span>
                      </p>
                    )}
                    {ans?.ai_feedback && (
                      <p dir="auto" className="text-teal-800 break-words">
                        <strong>{lang === 'ar' ? 'الملاحظات:' : 'Feedback:'}</strong> {ans.ai_feedback}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          </AntiCheatShield>
        </div>
      );
    }

    const quizzesForSubject = quizzes.filter((qz) => {
      if (studentSubjectFilter === 'all') return true;
      const topicSubId = qz.topic_id ? topics.find((t) => t.id === qz.topic_id)?.subject_id : undefined;
      return topicSubId === studentSubjectFilter;
    });
    const todoQuizzes = quizzesForSubject.filter((q) => !subByQuizId.has(q.id));
    const completedQuizzes = quizzesForSubject.filter((q) => subByQuizId.has(q.id));
    const visibleList =
      studentFilter === 'todo'
        ? todoQuizzes
        : studentFilter === 'completed'
          ? completedQuizzes
          : quizzesForSubject;

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 min-w-0">
          <div className="flex-1 min-w-[min(100%,240px)]">
            <h2 className="text-2xl font-bold text-slate-900 break-words">
              {lang === 'ar' ? 'الاختبارات الإلكترونية' : 'Online Quizzes'}
            </h2>
            <p className="mt-0.5 text-sm text-slate-600 break-words">
              {lang === 'ar'
                ? 'اختر مادة لعرض وإكمال الاختبارات المعينة لصفك الدراسي.'
                : 'Choose a subject to view and complete quizzes assigned for your year group.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={studentSubjectFilter}
              onChange={(e) => setStudentSubjectFilter(e.target.value)}
              aria-label="Filter quizzes by subject"
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
            >
              <option value="all">
                {lang === 'ar' ? `جميع المواد (${quizzes.length})` : `All Subjects (${quizzes.length})`}
              </option>
              {subjects.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.icon} {sub.name}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
              {(
                [
                  { id: 'todo', label: lang === 'ar' ? `قيد الانتظار (${todoQuizzes.length})` : `To Do (${todoQuizzes.length})` },
                  { id: 'completed', label: lang === 'ar' ? `مكتملة (${completedQuizzes.length})` : `Completed (${completedQuizzes.length})` },
                  { id: 'all', label: lang === 'ar' ? `الكل (${quizzesForSubject.length})` : `All (${quizzesForSubject.length})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStudentFilter(f.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                    studentFilter === f.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {visibleList.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
            {studentFilter === 'todo'
              ? lang === 'ar' ? 'لا توجد اختبارات معلقة لهذه المادة حالياً.' : 'No pending quizzes for this subject right now.'
              : lang === 'ar' ? 'لم يتم العثور على اختبارات لهذه المادة بعد.' : 'No quizzes found for this subject yet.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {visibleList.map((qz) => {
              const sub = subByQuizId.get(qz.id);
              const qCount = qz.questions?.length || 0;
              const pct = sub && sub.max_mark > 0 ? Math.round((sub.total_score / sub.max_mark) * 100) : null;
              return (
                <div
                  key={qz.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4 min-w-0"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <span>
                        {qz.teacher_name || (lang === 'ar' ? 'المعلم' : 'Teacher')}
                        {qz.topic_name ? ` · ${qz.topic_name}` : ''}
                      </span>
                      {sub ? (
                        <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-bold text-emerald-700 tabular-nums">
                          {sub.total_score}/{sub.max_mark} ({pct}%)
                        </span>
                      ) : qz.time_limit_min ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">
                          <Clock className="h-3 w-3" />{' '}
                          {lang === 'ar' ? `مؤقت ${qz.time_limit_min} د` : `${qz.time_limit_min} min timer`}
                        </span>
                      ) : (
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-600">
                          {lang === 'ar' ? 'بدون وقت محدد' : 'Untimed'}
                        </span>
                      )}
                    </div>
                    <h3 dir="auto" className="mt-1.5 text-lg font-bold text-slate-900 break-words">{qz.title}</h3>
                    {qz.description && (
                      <p dir="auto" className="mt-1 text-xs text-slate-600 line-clamp-2 break-words">{qz.description}</p>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500 tabular-nums">
                      <span>
                        {lang === 'ar'
                          ? `${qCount} سؤال · ${qz.max_mark} درجة · موعد التسليم ${qz.quiz_date}`
                          : `${qCount} Question${qCount === 1 ? '' : 's'} · ${qz.max_mark} pts · Due ${qz.quiz_date}`}
                      </span>
                      {qz.anti_cheat_enabled !== false && (
                        <span className="inline-flex items-center gap-1 rounded bg-teal-50 px-1.5 py-0.5 text-[11px] font-semibold text-teal-800">
                          <ShieldCheck className="h-3 w-3" /> {lang === 'ar' ? 'قفل النزاهة مفعل' : 'Anti-AI Lock'}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-end border-t border-slate-100 pt-3">
                    {sub ? (
                      <button
                        type="button"
                        onClick={() => {
                          trackContentView('quiz', qz.id);
                          setActiveReviewQuizId(qz.id);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                      >
                        <BookOpenCheck className="h-4 w-4 text-emerald-600" />
                        {lang === 'ar' ? 'مراجعة الإجابات' : 'Review Answers'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          trackContentView('quiz', qz.id);
                          const fresh: Record<string, string> = {};
                          studentAnswersRef.current = fresh;
                          setStudentAnswers(fresh);
                          setConfirmBlankSubmit(false);
                          autoSubmittedRef.current = false;
                          focusMonitor.resetMonitor();
                          if (qz.time_limit_min && qz.time_limit_min > 0) {
                            quizEndTimeRef.current = Date.now() + qz.time_limit_min * 60 * 1000;
                            setSecondsLeft(qz.time_limit_min * 60);
                          } else {
                            quizEndTimeRef.current = null;
                            setSecondsLeft(null);
                          }
                          setActiveTakeQuizId(qz.id);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
                      >
                        {lang === 'ar' ? 'بدء الاختبار' : 'Start Quiz'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ------------------------------------------
  // TEACHER / ADMIN / OWNER QUIZ MAKER WORKSPACE
  // ------------------------------------------
  const selectedQuiz = quizzes.find((q) => q.id === selectedQuizId) || null;
  const canEditQuiz = selectedQuiz
    ? !readOnly && (isLeader || selectedQuiz.teacher_id === currentUser.id)
    : canAddQuiz;

  const totalDraftPoints = Math.round(
    draftQuestions.reduce((sum, q) => sum + Math.max(0.5, Number(q.points) || 1), 0) * 10,
  ) / 10;

  const handleQuestionUpload = async (
    qIdx: number,
    kind: 'image' | 'audio',
    file: File | null,
  ) => {
    if (!file) return;
    const key = `${qIdx}-${kind}`;
    setUploadingKey(key);
    try {
      const uploaded = await uploadFile(file);
      setDraftQuestions((prev) =>
        prev.map((item, i) => {
          if (i !== qIdx) return item;
          if (kind === 'image') {
            return { ...item, image_url: uploaded.url };
          }
          return {
            ...item,
            audio_url: uploaded.url,
            audio_name: uploaded.originalName || file.name,
          };
        }),
      );
      onNotify(
        kind === 'image'
          ? lang === 'ar' ? 'تم إرفاق الصورة بالسؤال.' : 'Image attached to question.'
          : lang === 'ar' ? 'تم إرفاق ملف الاستماع الصوتي.' : 'Listening audio attached.',
        'success',
      );
    } catch (err: any) {
      onNotify(err.message || (lang === 'ar' ? 'فشل رفع الملف.' : 'Upload failed.'), 'error');
    } finally {
      setUploadingKey(null);
    }
  };

  const handleImportFromBank = (bq: MathQuestion) => {
    const mode: 'mcq' | 'short' | 'explanation' | 'match' =
      bq.answer_mode === 'match'
        ? 'match'
        : bq.answer_mode === 'mcq'
          ? 'mcq'
          : bq.answer_mode === 'explanation'
            ? 'explanation'
            : 'short';
    const opts =
      mode === 'mcq' && bq.mcq_options && bq.mcq_options.length >= 2
        ? [...bq.mcq_options]
        : ['', '', '', ''];
    const pairs: MatchPair[] =
      mode === 'match' && bq.match_pairs && bq.match_pairs.length >= 2
        ? bq.match_pairs.map((p) => ({ left: p.left, right: p.right }))
        : [
            { left: '', right: '' },
            { left: '', right: '' },
          ];
    const correctChoice = bq.answer_groups?.[0]?.values?.[0] || '';
    const cIdx =
      mode === 'mcq'
        ? Math.max(
            0,
            opts.findIndex((o) => o.trim().toLowerCase() === correctChoice.trim().toLowerCase()),
          )
        : 0;
    const shortVal = (bq.answer_groups || [])
      .map((g) => (g.values || []).join(', '))
      .filter(Boolean)
      .join(', ');
    const slotPromptLines =
      mode === 'short' || mode === 'explanation'
        ? (bq.slot_prompts || [])
            .map((sp, sIdx) =>
              sp?.trim()
                ? `${(bq.slot_prompts?.length || 0) > 1 ? `${sIdx + 1}. ` : ''}${sp.trim()}`
                : '',
            )
            .filter(Boolean)
        : [];
    const importedPrompt =
      slotPromptLines.length > 0 ? `${bq.title}\n${slotPromptLines.join('\n')}` : bq.title;

    setDraftQuestions((prev) => [
      ...prev,
      {
        id: `qq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        prompt: importedPrompt,
        answer_mode: mode,
        points: bq.points || 2,
        mcq_options: opts,
        correct_idx: cIdx,
        match_pairs: pairs,
        correct_answer:
          mode === 'match'
            ? pairs.map((p) => `${p.left} -> ${p.right}`).join('; ')
            : mode === 'mcq'
              ? opts[cIdx] || ''
              : shortVal,
        standardsText: Array.isArray(bq.standards) ? bq.standards.join(', ') : '',
        image_url: bq.image_url || null,
        audio_url: bq.audio_url || null,
        audio_name: bq.audio_name || null,
      },
    ]);
    setBankPickerOpen(false);
    onNotify(
      lang === 'ar' ? `تمت إضافة "${bq.title}" إلى الاختبار!` : `Added "${bq.title}" to your quiz!`,
      'success',
    );
  };

  const handleSaveQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qTitle.trim()) {
      onNotify(lang === 'ar' ? 'أدخل عنوان الاختبار أولاً.' : 'Enter a quiz title first.', 'error');
      return;
    }
    if (draftQuestions.length === 0) {
      onNotify(lang === 'ar' ? 'أضف سؤالاً واحداً على الأقل إلى الاختبار.' : 'Add at least 1 question to the quiz.', 'error');
      return;
    }

    const formattedQuestions: QuizQuestion[] = [];
    for (let i = 0; i < draftQuestions.length; i++) {
      const dq = draftQuestions[i];
      if (!dq.prompt.trim()) {
        onNotify(lang === 'ar' ? `السؤال رقم ${i + 1} يحتاج إلى نص.` : `Question #${i + 1} needs question text.`, 'error');
        return;
      }
      const parsedStandards = Array.from(
        new Set(
          (dq.standardsText || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        ),
      );
      if (dq.answer_mode === 'match') {
        const cleanedPairs: MatchPair[] = [];
        const seenLeft = new Set<string>();
        for (const p of dq.match_pairs) {
          const left = p.left.trim();
          const right = p.right.trim();
          if (!left && !right) continue;
          if (!left || !right) {
            onNotify(
              lang === 'ar'
                ? `السؤال #${i + 1}: كل صف مطابقة يحتاج إلى طرف أيمن وأيسر.`
                : `Question #${i + 1}: every matching row needs both a left prompt and right match.`,
              'error',
            );
            return;
          }
          if (seenLeft.has(left.toLowerCase())) {
            onNotify(
              lang === 'ar'
                ? `السؤال #${i + 1}: تكرار في العنصر "${left}".`
                : `Question #${i + 1}: duplicate left prompt "${left}".`,
              'error',
            );
            return;
          }
          seenLeft.add(left.toLowerCase());
          cleanedPairs.push({ left, right });
        }
        if (cleanedPairs.length < 2) {
          onNotify(
            lang === 'ar'
              ? `السؤال #${i + 1} (توصيل) يتطلب زوجين مكتملين على الأقل.`
              : `Question #${i + 1} (Match) requires at least 2 complete pairs.`,
            'error',
          );
          return;
        }
        formattedQuestions.push({
          id: dq.id,
          prompt: dq.prompt.trim(),
          answer_mode: 'match',
          points: Math.max(0.5, Number(dq.points) || 1),
          match_pairs: cleanedPairs,
          correct_answer: cleanedPairs.map((p) => `${p.left} -> ${p.right}`).join('; '),
          ...(parsedStandards.length > 0 ? { standards: parsedStandards } : {}),
          image_url: dq.image_url,
          audio_url: dq.audio_url,
          audio_name: dq.audio_name,
        });
      } else if (dq.answer_mode === 'mcq') {
        const cleanOpts = Array.from(new Set(dq.mcq_options.map((o) => o.trim()).filter(Boolean)));
        const chosen = (dq.mcq_options[dq.correct_idx] || '').trim();
        if (cleanOpts.length < 2) {
          onNotify(
            lang === 'ar'
              ? `السؤال #${i + 1} (اختيار من متعدد) يحتاج خيارين مختلفين على الأقل.`
              : `Question #${i + 1} (MCQ) needs at least 2 distinct options.`,
            'error',
          );
          return;
        }
        if (!chosen || !cleanOpts.some((o) => o.toLowerCase() === chosen.toLowerCase())) {
          onNotify(
            lang === 'ar'
              ? `السؤال #${i + 1}: حدد خياراً غير فارغ كإجابة صحيحة.`
              : `Question #${i + 1}: mark a non-empty option as the correct answer.`,
            'error',
          );
          return;
        }
        formattedQuestions.push({
          id: dq.id,
          prompt: dq.prompt.trim(),
          answer_mode: 'mcq',
          points: Math.max(0.5, Number(dq.points) || 1),
          mcq_options: cleanOpts,
          correct_answer: chosen,
          ...(parsedStandards.length > 0 ? { standards: parsedStandards } : {}),
          image_url: dq.image_url,
          audio_url: dq.audio_url,
          audio_name: dq.audio_name,
        });
      } else {
        if (!dq.correct_answer.trim()) {
          onNotify(
            dq.answer_mode === 'explanation'
              ? lang === 'ar' ? `السؤال #${i + 1}: أدخل نموذج الشرح المطلوب.` : `Question #${i + 1}: enter a model explanation meaning.`
              : lang === 'ar' ? `السؤال #${i + 1}: أدخل الإجابة المقبولة.` : `Question #${i + 1}: enter the accepted answer.`,
            'error',
          );
          return;
        }
        formattedQuestions.push({
          id: dq.id,
          prompt: dq.prompt.trim(),
          answer_mode: dq.answer_mode,
          points: Math.max(0.5, Number(dq.points) || 1),
          correct_answer: dq.correct_answer.trim(),
          ...(parsedStandards.length > 0 ? { standards: parsedStandards } : {}),
          image_url: dq.image_url,
          audio_url: dq.audio_url,
          audio_name: dq.audio_name,
        });
      }
    }

    let resolvedTimeLimit: number | null = null;
    if (qHasTimer) {
      const parsedMin = Number(qTimeLimit);
      if (!Number.isFinite(parsedMin) || parsedMin < 1 || parsedMin > 180) {
        onNotify(lang === 'ar' ? 'أدخل مدة الاختبار بين 1 و 180 دقيقة.' : 'Enter a quiz timer between 1 and 180 minutes.', 'error');
        return;
      }
      resolvedTimeLimit = Math.round(parsedMin);
    }

    if (qAssignmentScope === 'class' && !qClassId) {
      onNotify(lang === 'ar' ? 'اختر الفصل المستهدف لهذا الاختبار.' : 'Select a target class for this quiz.', 'error');
      return;
    }
    if (qAssignmentScope === 'year_group' && !qYearGroup) {
      onNotify(lang === 'ar' ? 'اختر الصف الدراسي المستهدف لهذا الاختبار.' : 'Select a target year group for this quiz.', 'error');
      return;
    }
    if (qAssignmentScope === 'selected' && qStudentIds.length === 0) {
      onNotify(lang === 'ar' ? 'اختر طالباً واحداً على الأقل لهذا الاختبار.' : 'Select at least 1 student for this quiz.', 'error');
      return;
    }

    setSavingQuiz(true);
    try {
      const payload = {
        title: qTitle.trim(),
        description: qDesc.trim(),
        quiz_date: qDate,
        assignment_scope: qAssignmentScope,
        class_id: qAssignmentScope === 'class' ? qClassId || null : null,
        target_year_group: qAssignmentScope === 'year_group' ? qYearGroup || null : null,
        student_ids: qAssignmentScope === 'selected' ? qStudentIds : [],
        topic_id: qTopicId || null,
        time_limit_min: resolvedTimeLimit,
        anti_cheat_enabled: qAntiCheat,
        max_tab_switches: qAntiCheat && qMaxTabSwitches ? Number(qMaxTabSwitches) : null,
        published: qPublished,
        questions: formattedQuestions,
      };
      if (selectedQuiz) {
        await apiRequest<{ quiz: Quiz }>(`/api/quizzes/${selectedQuiz.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onNotify(lang === 'ar' ? 'تم تحديث الاختبار ومزامنته!' : 'Quiz updated and synced!', 'success');
      } else {
        const res = await apiRequest<{ quiz: Quiz }>('/api/quizzes', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setSelectedQuizId(res.quiz.id);
        onNotify(
          qPublished
            ? lang === 'ar' ? 'تم إنشاء الاختبار ونشره للطلاب!' : 'Quiz created and published to students!'
            : lang === 'ar' ? 'تم حفظ الاختبار كمسودة.' : 'Quiz saved as draft.',
          'success',
        );
      }
      await loadQuizzes();
    } catch (err: any) {
      onNotify(err.message || (lang === 'ar' ? 'تعذر حفظ الاختبار.' : 'Could not save quiz.'), 'error');
    } finally {
      setSavingQuiz(false);
    }
  };

  const handleDeleteQuiz = async (quizId: string) => {
    try {
      await apiRequest(`/api/quizzes/${quizId}`, { method: 'DELETE' });
      onNotify(lang === 'ar' ? 'تم حذف الاختبار.' : 'Quiz deleted.', 'info');
      loadQuizIntoEditor(null);
      await loadQuizzes();
    } catch (err: any) {
      onNotify(err.message || (lang === 'ar' ? 'تعذر حذف الاختبار.' : 'Could not delete quiz.'), 'error');
    }
  };

  const selectedQuizSubmissions = selectedQuiz
    ? submissions.filter((s) => s.quiz_id === selectedQuiz.id)
    : [];

  const handleSaveSubmissionOverride = async (sub: QuizSubmission) => {
    if (!selectedQuiz) return;
    setSavingOverrideSubId(sub.id);
    try {
      const draftMap = overridePoints[sub.id] || {};
      const updates = sub.answers.map((a) => ({
        question_id: a.question_id,
        points_awarded:
          draftMap[a.question_id] !== undefined ? Number(draftMap[a.question_id]) : a.points_awarded,
      }));
      await apiRequest(`/api/quizzes/${selectedQuiz.id}/submissions/${sub.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ answers: updates }),
      });
      onNotify(
        lang === 'ar' ? 'تم تحديث درجة الطالب ومزامنتها مع دفتر الدرجات!' : 'Student quiz grade updated and synced to gradebook!',
        'success',
      );
      await loadQuizzes();
    } catch (err: any) {
      onNotify(err.message || (lang === 'ar' ? 'تعذر تحديث الدرجة.' : 'Could not update grade.'), 'error');
    } finally {
      setSavingOverrideSubId(null);
    }
  };

  const handleResetSubmission = async (sub: QuizSubmission) => {
    if (!selectedQuiz) return;
    try {
      await apiRequest(`/api/quizzes/${selectedQuiz.id}/submissions/${sub.id}`, {
        method: 'DELETE',
      });
      onNotify(
        lang === 'ar'
          ? `يمكن لـ ${sub.student_name || 'الطالب'} إعادة الاختبار الآن.`
          : `${sub.student_name || 'Student'} can now retake this quiz.`,
        'info',
      );
      setExpandedSubId(null);
      await loadQuizzes();
    } catch (err: any) {
      onNotify(err.message || (lang === 'ar' ? 'تعذر إعادة ضبط التسليم.' : 'Could not reset submission.'), 'error');
    }
  };

  const filteredBankQuestions = bankQuestions.filter(
    (bq) =>
      !bankSearch.trim() ||
      bq.title.toLowerCase().includes(bankSearch.trim().toLowerCase()),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 min-w-0">
        <div className="flex-1 min-w-[min(100%,240px)]">
          <h2 className="text-2xl font-bold text-slate-900 break-words">
            {lang === 'ar' ? 'صانع الاختبارات والتقييمات الإلكترونية' : 'Quiz Maker & Online Assessments'}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600 break-words">
            {lang === 'ar'
              ? 'أنشئ اختبارات بأسئلة اختيار من متعدد أو إجابة قصيرة أو توصيل أو شرح بالذكاء الاصطناعي. تتم مزامنة درجات الطلاب تلقائياً مع الدرجات والتقارير.'
              : 'Create quizzes with Multiple Choice (MCQ), Short Answer, and AI Explanation questions. Student scores sync automatically to Marks & Reports.'}
          </p>
        </div>
        {canAddQuiz && (
          <button
            type="button"
            onClick={() => loadQuizIntoEditor(null)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer shrink-0"
          >
            <Plus className="h-4 w-4" />
            {lang === 'ar' ? 'اختبار تفاعلي جديد' : 'New Interactive Quiz'}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Quiz List */}
        <div className="space-y-3 min-w-0 lg:col-span-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">
              {lang === 'ar' ? `الاختبارات (${quizzes.length})` : `Quizzes (${quizzes.length})`}
            </h3>
            {quizzes.length === 0 ? (
              <p className="text-xs text-slate-500">
                {lang === 'ar'
                  ? 'لا توجد اختبارات منشأة بعد. أنشئ أول اختبار اختيار من متعدد أو متنوع من اليسار.'
                  : 'No quizzes created yet. Build your first MCQ or mixed quiz on the right.'}
              </p>
            ) : (
              <div className="space-y-2 max-h-[70vh] overflow-y-auto">
                {quizzes.map((qz) => {
                  const isSel = qz.id === selectedQuizId;
                  const qCount = qz.questions?.length || 0;
                  const subCount = submissions.filter((s) => s.quiz_id === qz.id).length;
                  return (
                    <button
                      key={qz.id}
                      type="button"
                      onClick={() => {
                        loadQuizIntoEditor(qz);
                        setTeacherSubTab('builder');
                      }}
                      className={`w-full rounded-xl border p-3 text-start transition cursor-pointer ${
                        isSel
                          ? 'border-teal-600 bg-teal-50/70'
                          : 'border-slate-200 bg-white hover:border-teal-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p dir="auto" className="text-sm font-bold text-slate-900 break-words min-w-0">{qz.title}</p>
                        <span
                          className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                            qCount === 0
                              ? 'bg-slate-100 text-slate-600'
                              : qz.published
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {qCount === 0
                            ? lang === 'ar' ? 'دفتر الدرجات' : 'Gradebook'
                            : qz.published
                              ? lang === 'ar' ? 'منشور' : 'Published'
                              : lang === 'ar' ? 'مسودة' : 'Draft'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500 tabular-nums">
                        {qCount > 0 ? (lang === 'ar' ? `${qCount} سؤال · ` : `${qCount} Qs · `) : ''}
                        {qz.max_mark} {lang === 'ar' ? 'نقطة' : 'pts'} · {qz.quiz_date}
                        {qCount > 0
                          ? qz.time_limit_min
                            ? lang === 'ar' ? ` · ⏱ ${qz.time_limit_min} د` : ` · ⏱ ${qz.time_limit_min}m`
                            : lang === 'ar' ? ' · بدون وقت' : ' · Untimed'
                          : ''}
                        {subCount > 0 ? (lang === 'ar' ? ` · ${subCount} تسليم` : ` · ${subCount} submitted`) : ''}
                        {lang === 'ar' ? ` · ${qz.seen_by?.length || 0} مشاهدة` : ` · ${qz.seen_by?.length || 0} seen`}
                      </p>
                      {qz.target_label && (
                        <p className="mt-1 text-[11px] font-semibold text-teal-800">
                          {lang === 'ar' ? 'المُكلّف:' : 'Assigned:'} {qz.target_label}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Quiz Builder / Submissions */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 min-w-0 lg:col-span-8 space-y-5">
          {selectedQuiz && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setTeacherSubTab('builder')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                    teacherSubTab === 'builder'
                      ? 'bg-teal-600 text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {lang === 'ar' ? 'تعديل أسئلة الاختبار' : 'Edit Quiz Questions'}
                </button>
                <button
                  type="button"
                  onClick={() => setTeacherSubTab('submissions')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                    teacherSubTab === 'submissions'
                      ? 'bg-teal-600 text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {lang === 'ar'
                    ? `تسليمات الطلاب (${selectedQuizSubmissions.length})`
                    : `Student Submissions (${selectedQuizSubmissions.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => setTeacherSubTab('views')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                    teacherSubTab === 'views'
                      ? 'bg-teal-600 text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  {lang === 'ar'
                    ? `المشاهدون (${selectedQuiz.seen_by?.length || 0})`
                    : `Seen By (${selectedQuiz.seen_by?.length || 0})`}
                </button>
              </div>
              {!readOnly && canEditQuiz && (
                <div>
                  {confirmDeleteQuizId === selectedQuiz.id ? (
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-rose-700">
                        {lang === 'ar' ? 'حذف هذا الاختبار؟' : 'Delete this quiz?'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteQuizId(null)}
                        className="rounded border border-slate-200 px-2 py-1 text-slate-600 cursor-pointer"
                      >
                        {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteQuiz(selectedQuiz.id)}
                        className="rounded bg-rose-600 px-2.5 py-1 font-semibold text-white cursor-pointer"
                      >
                        {lang === 'ar' ? 'تأكيد الحذف' : 'Confirm Delete'}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteQuizId(selectedQuiz.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {lang === 'ar' ? 'حذف الاختبار' : 'Delete Quiz'}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {selectedQuiz && teacherSubTab === 'submissions' ? (
            <div className="space-y-4">
              {selectedQuizSubmissions.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">
                  {lang === 'ar'
                    ? 'لم يقم أي طالب بتسليم هذا الاختبار إلكترونياً بعد.'
                    : 'No students have submitted this quiz online yet.'}
                </p>
              ) : (
                selectedQuizSubmissions.map((sub) => {
                  const isExp = expandedSubId === sub.id;
                  const pct = sub.max_mark > 0 ? Math.round((sub.total_score / sub.max_mark) * 100) : 0;
                  const integ = sub.integrity_summary;
                  const flagCount = integ?.total_flags || 0;
                  return (
                    <div key={sub.id} className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-bold text-slate-900">
                              {sub.student_name || (lang === 'ar' ? 'طالب' : 'Student')}
                            </p>
                            {integ?.auto_locked ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-800">
                                <ShieldAlert className="h-3 w-3" />{' '}
                                {lang === 'ar'
                                  ? `إغلاق تلقائي (${integ.tab_switches} تبديل تبويب)`
                                  : `Auto-Locked (${integ.tab_switches} tab switches)`}
                              </span>
                            ) : flagCount > 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                                <ShieldAlert className="h-3 w-3" />{' '}
                                {lang === 'ar'
                                  ? `${flagCount} تنبيه نزاهة`
                                  : `${flagCount} Integrity Flag${flagCount === 1 ? '' : 's'}`}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                                <ShieldCheck className="h-3 w-3" /> {lang === 'ar' ? 'موثق ونظيف' : 'Verified Clean'}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500">
                            {lang === 'ar' ? 'تم التسليم' : 'Submitted'} {new Date(sub.submitted_at).toLocaleString()}
                            {integ && flagCount > 0 && (
                              <span className="ms-2 text-amber-800 font-medium">
                                {lang === 'ar'
                                  ? `(${integ.tab_switches} تبديل تبويب · ${integ.copy_attempts} نسخ · ${integ.paste_attempts} لصق · ${integ.shortcut_attempts + integ.right_clicks} اختصار/قائمة)`
                                  : `(${integ.tab_switches} tab switch · ${integ.copy_attempts} copy · ${integ.paste_attempts} paste · ${integ.shortcut_attempts + integ.right_clicks} shortcut/menu)`}
                              </span>
                            )}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-lg bg-white border border-slate-200 px-3 py-1 font-mono-num text-xs font-bold text-teal-800">
                            {sub.total_score} / {sub.max_mark} ({pct}%)
                          </span>
                          <button
                            type="button"
                            onClick={() => setExpandedSubId(isExp ? null : sub.id)}
                            className="rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            {isExp
                              ? lang === 'ar' ? 'إخفاء التفاصيل' : 'Hide Details'
                              : lang === 'ar' ? 'مراجعة وتصحيح' : 'Review & Grade'}
                          </button>
                        </div>
                      </div>

                      {isExp && (
                        <div className="space-y-2.5 border-t border-slate-200 pt-3">
                          {integ && integ.events.length > 0 && (
                            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs space-y-1">
                              <p className="font-bold text-amber-950 flex items-center gap-1.5">
                                <ShieldAlert className="h-3.5 w-3.5 text-amber-700" />
                                {lang === 'ar'
                                  ? `سجل نشاط النزاهة المسجل (${integ.events.length})`
                                  : `Recorded Integrity Activity (${integ.events.length})`}
                              </p>
                              <div className="max-h-28 overflow-y-auto space-y-0.5 text-[11px] text-amber-900">
                                {integ.events.map((ev, eIdx) => (
                                  <p key={eIdx}>
                                    • <strong>{ev.type.replace(/_/g, ' ')}</strong>
                                    {ev.detail ? ` — ${ev.detail}` : ''} ({new Date(ev.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })})
                                  </p>
                                ))}
                              </div>
                            </div>
                          )}
                          {(selectedQuiz.questions || []).map((qq, idx) => {
                            const ans = sub.answers.find((a) => a.question_id === qq.id);
                            const ptsVal =
                              overridePoints[sub.id]?.[qq.id] !== undefined
                                ? overridePoints[sub.id][qq.id]
                                : String(ans?.points_awarded ?? 0);
                            return (
                              <div key={qq.id} className="rounded-lg border border-slate-200 bg-white p-3 text-xs space-y-1.5 min-w-0">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span dir="auto" className="font-bold text-slate-800 break-words">
                                    {lang === 'ar' ? `س${idx + 1}:` : `Q${idx + 1}:`} {qq.prompt}
                                  </span>
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-slate-500">{lang === 'ar' ? 'النقاط:' : 'Points:'}</span>
                                    <input
                                      type="number"
                                      min={0}
                                      max={qq.points}
                                      step={0.5}
                                      disabled={!canEditQuiz}
                                      value={ptsVal}
                                      onChange={(e) =>
                                        setOverridePoints((prev) => ({
                                          ...prev,
                                          [sub.id]: {
                                            ...(prev[sub.id] || {}),
                                            [qq.id]: e.target.value,
                                          },
                                        }))
                                      }
                                      className="w-16 rounded border border-slate-300 px-2 py-0.5 text-center font-mono-num"
                                    />
                                    <span className="text-slate-500">/ {qq.points}</span>
                                  </div>
                                </div>
                                <p dir="auto" className="break-words">
                                  <strong>{lang === 'ar' ? 'إجابة الطالب:' : 'Student Answer:'}</strong>{' '}
                                  <span className={ans?.is_correct ? 'text-emerald-700 font-semibold' : 'text-rose-700 font-semibold'}>
                                    {ans?.answer || (lang === 'ar' ? 'لا توجد إجابة' : 'No answer')}
                                  </span>
                                </p>
                                <p dir="auto" className="break-words">
                                  <strong>{lang === 'ar' ? 'الإجابة الصحيحة / النموذجية:' : 'Correct / Model Answer:'}</strong> {qq.correct_answer}
                                </p>
                                {ans?.ai_feedback && (
                                  <p dir="auto" className="text-teal-800 break-words">
                                    <strong>{lang === 'ar' ? 'ملاحظات الذكاء الاصطناعي:' : 'AI Feedback:'}</strong> {ans.ai_feedback}
                                  </p>
                                )}
                              </div>
                            );
                          })}

                          {canEditQuiz && (
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => handleResetSubmission(sub)}
                                className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                {lang === 'ar' ? 'إعادة ضبط المحاولة (السماح بالإعادة)' : 'Reset Attempt (Allow Retake)'}
                              </button>
                              <button
                                type="button"
                                disabled={savingOverrideSubId === sub.id}
                                onClick={() => handleSaveSubmissionOverride(sub)}
                                className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                              >
                                <Save className="h-3.5 w-3.5" />
                                {savingOverrideSubId === sub.id
                                  ? lang === 'ar' ? 'جاري الحفظ…' : 'Saving…'
                                  : lang === 'ar' ? 'حفظ تعديلات الدرجات' : 'Save Grade Adjustments'}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          ) : selectedQuiz && teacherSubTab === 'views' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-slate-900">
                    {lang === 'ar' ? 'الطلاب وأولياء الأمور الذين شاهدوا هذا الاختبار' : 'Students & Parents Who Viewed This Quiz'}
                  </h4>
                  <p className="text-xs text-slate-500 break-words">
                    {lang === 'ar'
                      ? 'يُسجّل تلقائياً عند فتح الطالب للاختبار أو مراجعته أو تسليمه، أو عند عرضه بواسطة ولي الأمر.'
                      : 'Recorded automatically when a student opens, reviews, or submits this quiz, or when a parent views it in Child Progress.'}
                  </p>
                </div>
                <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700 tabular-nums shrink-0">
                  {lang === 'ar' ? `${selectedQuiz.seen_by?.length || 0} إجمالي` : `${selectedQuiz.seen_by?.length || 0} total`}
                </span>
              </div>
              {!selectedQuiz.seen_by || selectedQuiz.seen_by.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">
                  {lang === 'ar'
                    ? 'لم تُسجل مشاهدات للطلاب أو أولياء الأمور لهذا الاختبار بعد.'
                    : 'No student or parent views recorded for this quiz yet.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {selectedQuiz.seen_by.map((v) => (
                    <div
                      key={v.viewer_id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-bold text-slate-900 truncate">{v.viewer_name}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                            v.viewer_role === 'parent'
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {v.viewer_role === 'parent'
                            ? lang === 'ar' ? 'ولي أمر' : 'parent'
                            : lang === 'ar' ? 'طالب' : v.viewer_role}
                        </span>
                        {v.view_count > 1 && (
                          <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 tabular-nums">
                            {lang === 'ar' ? `فُتح ${v.view_count}×` : `${v.view_count}× opened`}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 text-[11px] text-slate-500 tabular-nums">
                        <span>
                          {lang === 'ar' ? 'الأولى:' : 'First:'} {new Date(v.first_seen_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <span>
                          {lang === 'ar' ? 'الأخيرة:' : 'Last:'} {new Date(v.last_seen_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleSaveQuiz} className="space-y-5">
              {selectedQuiz && readOnly && addOnly && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900 break-words">
                  {lang === 'ar'
                    ? 'أسئلة وإعدادات الاختبار الحالي مقفلة في وضع الإضافة فقط. اضغط «اختبار تفاعلي جديد» أعلاه لإنشاء اختبار جديد.'
                    : 'Existing quiz questions and settings are locked in Add-Only mode. Click “New Interactive Quiz” above to create a new quiz.'}
                </div>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'عنوان الاختبار' : 'Quiz Title'}
                  </label>
                  <input
                    type="text"
                    dir="auto"
                    required
                    disabled={!canEditQuiz}
                    placeholder={lang === 'ar' ? 'مثال: اختبار الوحدة 3 في القواعد والاستماع' : 'e.g. Unit 3 English Listening & Grammar Quiz'}
                    value={qTitle}
                    onChange={(e) => setQTitle(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'تعليمات للطلاب (اختياري)' : 'Instructions for Students (Optional)'}
                  </label>
                  <input
                    type="text"
                    dir="auto"
                    disabled={!canEditQuiz}
                    placeholder={lang === 'ar' ? 'مثال: استمع جيداً للمقاطع الصوتية واختر الإجابة الصحيحة.' : 'e.g. Listen carefully to audio tracks and choose the best answer.'}
                    value={qDesc}
                    onChange={(e) => setQDesc(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'تاريخ الاختبار' : 'Quiz Date'}
                  </label>
                  <input
                    type="date"
                    required
                    disabled={!canEditQuiz}
                    value={qDate}
                    onChange={(e) => setQDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'مؤقت الاختبار' : 'Quiz Timer'}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!canEditQuiz}
                      onClick={() => setQHasTimer(false)}
                      className={`flex-1 rounded-xl border px-3 py-2 text-xs font-semibold transition cursor-pointer disabled:opacity-60 ${
                        !qHasTimer
                          ? 'border-teal-600 bg-teal-50 text-teal-900'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {lang === 'ar' ? 'بدون حد زمني' : 'No Time Limit'}
                    </button>
                    <button
                      type="button"
                      disabled={!canEditQuiz}
                      onClick={() => {
                        setQHasTimer(true);
                        if (!qTimeLimit || Number(qTimeLimit) <= 0) setQTimeLimit('15');
                      }}
                      className={`flex-1 inline-flex items-center justify-center gap-1 rounded-xl border px-3 py-2 text-xs font-semibold transition cursor-pointer disabled:opacity-60 ${
                        qHasTimer
                          ? 'border-amber-600 bg-amber-50 text-amber-950'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Clock className="h-3.5 w-3.5" />
                      {lang === 'ar' ? 'اختبار مؤقت' : 'Timed Quiz'}
                    </button>
                  </div>
                </div>
                {qHasTimer && (
                  <div className="sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50/50 p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-amber-950">
                        {lang === 'ar' ? 'تحديد مدة العد التنازلي (بالدقائق)' : 'Set Countdown Duration (minutes)'}
                      </span>
                      <span className="text-[11px] text-amber-800">
                        {lang === 'ar' ? 'يتم التسليم تلقائياً عند وصول العداد إلى 00:00' : 'Auto-submits when the countdown reaches 00:00'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {[5, 10, 15, 20, 30, 45, 60].map((preset) => {
                        const activePreset = Number(qTimeLimit) === preset;
                        return (
                          <button
                            key={preset}
                            type="button"
                            disabled={!canEditQuiz}
                            onClick={() => setQTimeLimit(String(preset))}
                            className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition cursor-pointer disabled:opacity-60 ${
                              activePreset
                                ? 'border-amber-600 bg-amber-600 text-white'
                                : 'border-amber-200 bg-white text-amber-900 hover:bg-amber-100'
                            }`}
                          >
                            {lang === 'ar' ? `${preset} د` : `${preset} min`}
                          </button>
                        );
                      })}
                      <div className="flex items-center gap-1.5 ms-auto">
                        <span className="text-xs font-medium text-slate-700">
                          {lang === 'ar' ? 'مخصص:' : 'Custom:'}
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={180}
                          disabled={!canEditQuiz}
                          value={qTimeLimit}
                          onChange={(e) => setQTimeLimit(e.target.value)}
                          className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-center font-mono-num text-xs disabled:bg-slate-50"
                        />
                        <span className="text-xs text-slate-600">{lang === 'ar' ? 'دقيقة' : 'min'}</span>
                      </div>
                    </div>
                  </div>
                )}
                <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="block text-xs font-semibold text-slate-800">
                      {lang === 'ar' ? 'توجيه الاختبار إلى' : 'Assign Quiz To'}
                    </label>
                    <span className="text-[11px] font-medium text-slate-500">
                      {lang === 'ar'
                        ? 'اختر كل الطلاب أو فصل معين أو مرحلة دراسية أو طلاب محددين'
                        : 'Choose All Students, Class, Year Group, or individual Students'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {(
                      [
                        { id: 'all', label: lang === 'ar' ? 'كل الطلاب' : 'All Students' },
                        { id: 'class', label: lang === 'ar' ? 'فصل محدد' : 'Specific Class' },
                        { id: 'year_group', label: lang === 'ar' ? 'مرحلة دراسية' : 'Year Group' },
                        { id: 'selected', label: lang === 'ar' ? 'طلاب محددون' : 'Selected Students' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={!canEditQuiz}
                        onClick={() => setQAssignmentScope(opt.id)}
                        className={`rounded-xl border px-2.5 py-2 text-xs font-semibold transition cursor-pointer disabled:opacity-60 ${
                          qAssignmentScope === opt.id
                            ? 'border-teal-600 bg-teal-600 text-white'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {qAssignmentScope === 'class' && (
                    <div>
                      <select
                        disabled={!canEditQuiz}
                        value={qClassId}
                        onChange={(e) => setQClassId(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-50"
                      >
                        <option value="">{lang === 'ar' ? 'اختر الفصل…' : 'Select Class…'}</option>
                        {classes.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                            {c.year_group ? ` (${c.year_group})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {qAssignmentScope === 'year_group' && (
                    <div>
                      <select
                        disabled={!canEditQuiz}
                        value={qYearGroup}
                        onChange={(e) => setQYearGroup(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-50"
                      >
                        <option value="">{lang === 'ar' ? 'اختر المرحلة الدراسية…' : 'Select Year Group…'}</option>
                        {availableYearGroups.map((yg) => (
                          <option key={yg} value={yg}>
                            {yg}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {qAssignmentScope === 'selected' && (
                    <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <input
                          type="search"
                          disabled={!canEditQuiz}
                          placeholder={lang === 'ar' ? 'ابحث عن طالب بالاسم أو الفصل أو المرحلة…' : 'Search student by name, class, or year…'}
                          value={studentPickerSearch}
                          onChange={(e) => setStudentPickerSearch(e.target.value)}
                          className="flex-1 min-w-[180px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-semibold text-teal-800">
                            {lang === 'ar' ? `${qStudentIds.length} محدد` : `${qStudentIds.length} selected`}
                          </span>
                          {canEditQuiz && schoolStudents.length > 0 && (
                            <>
                              <button
                                type="button"
                                onClick={() => setQStudentIds(schoolStudents.map((s) => s.id))}
                                className="rounded border border-slate-200 px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                {lang === 'ar' ? 'تحديد الكل' : 'Select All'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setQStudentIds([])}
                                className="rounded border border-slate-200 px-2 py-1 font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                              >
                                {lang === 'ar' ? 'مسح' : 'Clear'}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="grid max-h-44 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
                        {schoolStudents
                          .filter((st) => {
                            const needle = studentPickerSearch.trim().toLowerCase();
                            if (!needle) return true;
                            const clsName = classes.find((c) => c.id === st.class_id)?.name || '';
                            return (
                              st.full_name.toLowerCase().includes(needle) ||
                              (st.username || '').toLowerCase().includes(needle) ||
                              clsName.toLowerCase().includes(needle) ||
                              (st.year_group || '').toLowerCase().includes(needle)
                            );
                          })
                          .map((st) => {
                            const checked = qStudentIds.includes(st.id);
                            const cls = classes.find((c) => c.id === st.class_id);
                            const yg = st.year_group || cls?.year_group || '';
                            return (
                              <label
                                key={st.id}
                                className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer transition ${
                                  checked
                                    ? 'border-teal-500 bg-teal-50 text-teal-950'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  disabled={!canEditQuiz}
                                  checked={checked}
                                  onChange={() =>
                                    setQStudentIds((prev) =>
                                      checked ? prev.filter((id) => id !== st.id) : [...prev, st.id],
                                    )
                                  }
                                  className="h-3.5 w-3.5 accent-teal-600"
                                />
                                <div className="min-w-0 flex-1">
                                  <p className="truncate font-semibold">{st.full_name}</p>
                                  {(cls?.name || yg) && (
                                    <p className="truncate text-[10px] text-slate-500">
                                      {[cls?.name, yg].filter(Boolean).join(' · ')}
                                    </p>
                                  )}
                                </div>
                              </label>
                            );
                          })}
                        {schoolStudents.length === 0 && (
                          <p className="col-span-2 py-3 text-center text-xs text-slate-500">
                            {lang === 'ar' ? 'لا يوجد طلاب مسجلون في هذه المدرسة بعد.' : 'No students registered in this school yet.'}
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'المادة والموضوع' : 'Subject & Topic'}
                  </label>
                  <select
                    disabled={!canEditQuiz}
                    value={qTopicId}
                    onChange={(e) => setQTopicId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                  >
                    <option value="">{lang === 'ar' ? 'عام / كل المواضيع' : 'General / All Topics'}</option>
                    {editableTopics.map((t) => {
                      const sub = subjects.find((s) => s.id === t.subject_id);
                      return (
                        <option key={t.id} value={t.id}>
                          {sub ? `${sub.name} — ${t.name}` : t.name}
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canEditQuiz}
                      checked={qPublished}
                      onChange={(e) => setQPublished(e.target.checked)}
                      className="h-4 w-4 accent-teal-600"
                    />
                    <span>
                      {lang === 'ar' ? 'منشور (متاح للطلاب لأدائه إلكترونياً)' : 'Published (visible for students to take online)'}
                    </span>
                  </label>
                  <span className="font-mono-num font-bold text-teal-800">
                    {lang === 'ar'
                      ? `${draftQuestions.length} سؤال · الإجمالي ${totalDraftPoints} نقطة`
                      : `${draftQuestions.length} Question${draftQuestions.length === 1 ? '' : 's'} · Total ${totalDraftPoints} pts`}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-2.5">
                  <label className="inline-flex items-center gap-2 font-semibold text-teal-950 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canEditQuiz}
                      checked={qAntiCheat}
                      onChange={(e) => setQAntiCheat(e.target.checked)}
                      className="h-4 w-4 accent-teal-600"
                    />
                    <ShieldCheck className="h-4 w-4 text-teal-700 shrink-0" />
                    <span className="break-words">
                      {lang === 'ar'
                        ? 'قفل الاختبار ضد الغش (يمنع النسخ واللصق والنقر الأيمن والطباعة ويخفي الأسئلة عند تبديل التبويب)'
                        : 'Anti-AI Exam Lock (blocks copy, paste, right-click, print & hides questions on tab switch)'}
                    </span>
                  </label>

                  {qAntiCheat && (
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-700">
                        {lang === 'ar' ? 'إجراء تبديل التبويب:' : 'Tab-Switch Action:'}
                      </span>
                      <select
                        disabled={!canEditQuiz}
                        value={qMaxTabSwitches}
                        onChange={(e) => setQMaxTabSwitches(e.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800"
                      >
                        <option value="">{lang === 'ar' ? 'تسجيل وإشعار المعلم فقط' : 'Log & Flag Teacher Only'}</option>
                        <option value="2">{lang === 'ar' ? 'تسليم تلقائي بعد تبديلين' : 'Auto-Submit after 2 switches'}</option>
                        <option value="3">{lang === 'ar' ? 'تسليم تلقائي بعد 3 تبديلات' : 'Auto-Submit after 3 switches'}</option>
                        <option value="5">{lang === 'ar' ? 'تسليم تلقائي بعد 5 تبديلات' : 'Auto-Submit after 5 switches'}</option>
                      </select>
                    </div>
                  )}
                </div>
              </div>

              {/* Quiz Questions List */}
              <div className="space-y-4">
                {draftQuestions.map((dq, idx) => (
                  <div
                    key={dq.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex h-6 items-center rounded-md bg-slate-900 px-2 text-xs font-bold text-white">
                          {lang === 'ar' ? `س${idx + 1}` : `Q${idx + 1}`}
                        </span>
                        <select
                          disabled={!canEditQuiz}
                          value={dq.answer_mode}
                          onChange={(e) => {
                            const nextMode = e.target.value as 'mcq' | 'short' | 'explanation' | 'match';
                            setDraftQuestions((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, answer_mode: nextMode } : item,
                              ),
                            );
                          }}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
                        >
                          <option value="mcq">{lang === 'ar' ? 'اختيار من متعدد (MCQ)' : 'Multiple Choice (MCQ)'}</option>
                          <option value="short">{lang === 'ar' ? 'إجابة قصيرة / رقم' : 'Short Answer / Number'}</option>
                          <option value="match">{lang === 'ar' ? 'توصيل الأزواج' : 'Match Pairs'}</option>
                          <option value="explanation">{lang === 'ar' ? 'شرح (تقييم الذكاء الاصطناعي للمعنى)' : 'Explanation (AI Meaning Check)'}</option>
                        </select>
                        <label className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700">
                          <span>{lang === 'ar' ? 'النقاط:' : 'Pts:'}</span>
                          <input
                            type="number"
                            min={0.5}
                            step={0.5}
                            disabled={!canEditQuiz}
                            value={dq.points}
                            onChange={(e) =>
                              setDraftQuestions((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, points: Number(e.target.value) || 1 } : item,
                                ),
                              )
                            }
                            className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-center font-mono-num text-xs"
                          />
                        </label>
                      </div>

                      {canEditQuiz && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() =>
                              setDraftQuestions((prev) => {
                                const copy = [...prev];
                                [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
                                return copy;
                              })
                            }
                            className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                            title={lang === 'ar' ? 'نقل لأعلى' : 'Move up'}
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === draftQuestions.length - 1}
                            onClick={() =>
                              setDraftQuestions((prev) => {
                                const copy = [...prev];
                                [copy[idx + 1], copy[idx]] = [copy[idx], copy[idx + 1]];
                                return copy;
                              })
                            }
                            className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                            title={lang === 'ar' ? 'نقل لأسفل' : 'Move down'}
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          {draftQuestions.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setDraftQuestions((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="rounded border border-rose-200 bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                            >
                              {lang === 'ar' ? 'حذف' : 'Remove'}
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <textarea
                      rows={2}
                      dir="auto"
                      required
                      disabled={!canEditQuiz}
                      placeholder={lang === 'ar' ? `اكتب نص السؤال #${idx + 1}…` : `Write question #${idx + 1} prompt…`}
                      value={dq.prompt}
                      onChange={(e) =>
                        setDraftQuestions((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, prompt: e.target.value } : item)),
                        )
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                    {canEditQuiz && (
                      <FractionMathButtons
                        value={dq.prompt}
                        onChange={(next) =>
                          setDraftQuestions((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, prompt: next } : item)),
                          )
                        }
                        compact
                      />
                    )}

                    {/* Optional Image & English Listening Audio Attachments */}
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      {canEditQuiz && (
                        <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                          <ImageIcon className="h-3.5 w-3.5 text-blue-600" />
                          <span>
                            {uploadingKey === `${idx}-image`
                              ? lang === 'ar' ? 'جاري الرفع…' : 'Uploading…'
                              : dq.image_url
                                ? lang === 'ar' ? 'تغيير الصورة' : 'Change Image'
                                : lang === 'ar' ? 'إضافة صورة' : 'Add Image'}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => handleQuestionUpload(idx, 'image', e.target.files?.[0] || null)}
                          />
                        </label>
                      )}
                      {canEditQuiz && canAttachAudio && (
                        <label className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1.5 font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer">
                          <Headphones className="h-3.5 w-3.5" />
                          <span>
                            {uploadingKey === `${idx}-audio`
                              ? lang === 'ar' ? 'جاري الرفع…' : 'Uploading…'
                              : dq.audio_url
                                ? lang === 'ar' ? 'تغيير الصوت' : 'Change Audio'
                                : lang === 'ar' ? 'إضافة صوت استماع' : 'Add Listening Audio'}
                          </span>
                          <input
                            type="file"
                            accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.webm,.opus"
                            className="hidden"
                            onChange={(e) => handleQuestionUpload(idx, 'audio', e.target.files?.[0] || null)}
                          />
                        </label>
                      )}
                    </div>

                    {(dq.image_url || dq.audio_url) && (
                      <div className="flex flex-wrap items-center gap-3">
                        {dq.image_url && (
                          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-1.5">
                            <img
                              src={dq.image_url}
                              alt={lang === 'ar' ? 'مرفق السؤال' : 'Question attachment'}
                              onClick={() => onOpenZoom(dq.image_url!)}
                              className="h-14 w-14 cursor-zoom-in rounded object-contain bg-slate-50"
                            />
                            {canEditQuiz && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDraftQuestions((prev) =>
                                    prev.map((item, i) => (i === idx ? { ...item, image_url: null } : item)),
                                  )
                                }
                                className="text-[11px] font-semibold text-rose-600 hover:underline px-1 cursor-pointer"
                              >
                                {lang === 'ar' ? 'حذف' : 'Remove'}
                              </button>
                            )}
                          </div>
                        )}
                        {dq.audio_url && (
                          <div className="flex w-full min-w-0 flex-1 sm:w-auto sm:min-w-[220px] items-center gap-2 rounded-lg border border-teal-200 bg-white p-2">
                            <audio controls preload="metadata" src={dq.audio_url} className="h-8 w-full" />
                            {canEditQuiz && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDraftQuestions((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, audio_url: null, audio_name: null } : item,
                                    ),
                                  )
                                }
                                className="text-[11px] font-semibold text-rose-600 hover:underline shrink-0 cursor-pointer"
                              >
                                {lang === 'ar' ? 'حذف' : 'Remove'}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Answer Editor by Question Type */}
                    {dq.answer_mode === 'match' ? (
                      <MatchPairsEditor
                        compact
                        disabled={!canEditQuiz}
                        pairs={dq.match_pairs}
                        onChange={(nextPairs) =>
                          setDraftQuestions((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, match_pairs: nextPairs } : item,
                            ),
                          )
                        }
                      />
                    ) : dq.answer_mode === 'mcq' ? (
                      <div className="space-y-2 rounded-xl border border-indigo-200 bg-white p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-indigo-950">
                            {lang === 'ar'
                              ? 'الاختيارات (حدّد الدائرة للإجابة الصحيحة)'
                              : 'Choices (select circle for the correct answer)'}
                          </span>
                          {canEditQuiz && dq.mcq_options.length < 6 && (
                            <button
                              type="button"
                              onClick={() =>
                                setDraftQuestions((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, mcq_options: [...item.mcq_options, ''] } : item,
                                  ),
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                            >
                              <Plus className="h-3 w-3" /> {lang === 'ar' ? 'إضافة خيار' : 'Add Choice'}
                            </button>
                          )}
                        </div>
                        <div className="space-y-1.5">
                          {dq.mcq_options.map((opt, oIdx) => {
                            const isCorrect = dq.correct_idx === oIdx;
                            return (
                              <div key={oIdx} className="flex items-center gap-2">
                                <input
                                  type="radio"
                                  name={`quiz-mcq-${dq.id}`}
                                  disabled={!canEditQuiz}
                                  checked={isCorrect}
                                  onChange={() =>
                                    setDraftQuestions((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, correct_idx: oIdx } : item,
                                      ),
                                    )
                                  }
                                  className="h-4 w-4 accent-indigo-600 cursor-pointer shrink-0"
                                />
                                <span className="w-5 text-xs font-bold text-slate-500">
                                  {String.fromCharCode(65 + oIdx)}.
                                </span>
                                <input
                                  type="text"
                                  dir="auto"
                                  disabled={!canEditQuiz}
                                  placeholder={lang === 'ar' ? `الخيار ${String.fromCharCode(65 + oIdx)}` : `Choice ${String.fromCharCode(65 + oIdx)}`}
                                  value={opt}
                                  onChange={(e) =>
                                    setDraftQuestions((prev) =>
                                      prev.map((item, i) => {
                                        if (i !== idx) return item;
                                        const nextOpts = [...item.mcq_options];
                                        nextOpts[oIdx] = e.target.value;
                                        return { ...item, mcq_options: nextOpts };
                                      }),
                                    )
                                  }
                                  className={`flex-1 min-w-0 rounded-lg border px-2.5 py-1.5 text-sm focus:outline-none ${
                                    isCorrect ? 'border-indigo-500 bg-indigo-50/40' : 'border-slate-300'
                                  }`}
                                />
                                {canEditQuiz && dq.mcq_options.length > 2 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDraftQuestions((prev) =>
                                        prev.map((item, i) => {
                                          if (i !== idx) return item;
                                          const nextOpts = item.mcq_options.filter((_, oi) => oi !== oIdx);
                                          const nextCorrect =
                                            item.correct_idx === oIdx
                                              ? 0
                                              : item.correct_idx > oIdx
                                                ? item.correct_idx - 1
                                                : item.correct_idx;
                                          return {
                                            ...item,
                                            mcq_options: nextOpts,
                                            correct_idx: nextCorrect,
                                          };
                                        }),
                                      )
                                    }
                                    className="text-xs font-semibold text-rose-600 hover:underline px-1 cursor-pointer"
                                  >
                                    {lang === 'ar' ? 'حذف' : 'Remove'}
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : dq.answer_mode === 'explanation' ? (
                      <div className="space-y-1.5 rounded-xl border border-teal-200 bg-white p-3">
                        <label className="block text-xs font-semibold text-teal-950">
                          {lang === 'ar'
                            ? 'الشرح النموذجي / المعنى الأساسي (يصحح الذكاء الاصطناعي حسب المعنى)'
                            : 'Model Explanation / Key Meaning (AI grades by meaning)'}
                        </label>
                        <textarea
                          rows={2}
                          dir="auto"
                          disabled={!canEditQuiz}
                          placeholder={lang === 'ar' ? 'مثال: تحوّل النباتات ضوء الشمس والماء وثاني أكسيد الكربون إلى سكر وأكسجين.' : 'e.g. Plants convert sunlight, water, and carbon dioxide into sugar and oxygen.'}
                          value={dq.correct_answer}
                          onChange={(e) =>
                            setDraftQuestions((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, correct_answer: e.target.value } : item,
                              ),
                            )
                          }
                          className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
                        />
                      </div>
                    ) : (
                      <div className="space-y-1 rounded-xl border border-blue-200 bg-white p-3">
                        <label className="block text-xs font-semibold text-blue-950">
                          {lang === 'ar'
                            ? 'الإجابات المقبولة (مفصولة بفاصلة مثل: 9, تسعة)'
                            : 'Accepted Answer(s) (comma-separated aliases, e.g. 9, nine)'}
                        </label>
                        <input
                          type="text"
                          dir="auto"
                          disabled={!canEditQuiz}
                          placeholder={lang === 'ar' ? 'مثال: 60, 60°, ستون' : 'e.g. 60, 60°, sixty'}
                          value={dq.correct_answer}
                          onChange={(e) =>
                            setDraftQuestions((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, correct_answer: e.target.value } : item,
                              ),
                            )
                          }
                          className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-blue-600 focus:outline-none"
                        />
                        {canEditQuiz && (
                          <FractionMathButtons
                            value={dq.correct_answer}
                            onChange={(next) =>
                              setDraftQuestions((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, correct_answer: next } : item,
                                ),
                              )
                            }
                            commaSeparatedMode
                            compact
                          />
                        )}
                      </div>
                    )}

                    <div className="pt-1">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {lang === 'ar'
                          ? 'المعايير (اختياري — معيار أو أكثر مفصولاً بفاصلة مثل 5.NF.A.1, RL.5.2)'
                          : 'Standards (Optional — 1 or more, comma-separated, e.g. 5.NF.A.1, RL.5.2)'}
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        disabled={!canEditQuiz}
                        placeholder="e.g. 5.NF.A.1, MP.2"
                        value={dq.standardsText}
                        onChange={(e) =>
                          setDraftQuestions((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, standardsText: e.target.value } : item,
                            ),
                          )
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                  </div>
                ))}
              </div>

              {canEditQuiz && (
                <div className="space-y-3 border-t border-slate-200 pt-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDraftQuestions((prev) => [...prev, makeEmptyQuestion('mcq')])}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-900 hover:bg-indigo-100 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {lang === 'ar' ? 'إضافة سؤال اختيار من متعدد' : 'Add MCQ Question'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDraftQuestions((prev) => [...prev, makeEmptyQuestion('short')])}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-900 hover:bg-blue-100 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {lang === 'ar' ? 'إضافة إجابة قصيرة' : 'Add Short Answer'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDraftQuestions((prev) => [...prev, makeEmptyQuestion('match')])}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-900 hover:bg-indigo-100 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {lang === 'ar' ? 'إضافة سؤال توصيل' : 'Add Match Question'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDraftQuestions((prev) => [...prev, makeEmptyQuestion('explanation')])
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-900 hover:bg-teal-100 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {lang === 'ar' ? 'إضافة سؤال شرح (ذكاء اصطناعي)' : 'Add Explanation (AI)'}
                    </button>
                    {bankQuestions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setBankPickerOpen((v) => !v)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                      >
                        <Layers className="h-3.5 w-3.5 text-slate-600" />
                        {lang === 'ar' ? 'إضافة من بنك الأسئلة' : 'Add from Question Bank'}
                      </button>
                    )}
                  </div>

                  {bankPickerOpen && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <input
                          type="search"
                          placeholder={lang === 'ar' ? 'ابحث في بنك الأسئلة…' : 'Search question bank…'}
                          value={bankSearch}
                          onChange={(e) => setBankSearch(e.target.value)}
                          className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => setBankPickerOpen(false)}
                          className="text-xs font-semibold text-slate-600 hover:underline cursor-pointer"
                        >
                          {lang === 'ar' ? 'إغلاق' : 'Close'}
                        </button>
                      </div>
                      <div className="max-h-48 space-y-1.5 overflow-y-auto">
                        {filteredBankQuestions.slice(0, 25).map((bq) => (
                          <button
                            key={bq.id}
                            type="button"
                            onClick={() => handleImportFromBank(bq)}
                            className="w-full flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-start text-xs hover:border-teal-400 cursor-pointer"
                          >
                            <span dir="auto" className="truncate font-semibold text-slate-900">{bq.title}</span>
                            <span className="shrink-0 text-[11px] font-semibold text-teal-700">
                              {bq.answer_mode === 'match'
                                ? lang === 'ar' ? 'توصيل' : 'Match'
                                : bq.answer_mode === 'mcq'
                                  ? lang === 'ar' ? 'اختيار' : 'MCQ'
                                  : bq.answer_mode === 'explanation'
                                    ? lang === 'ar' ? 'شرح' : 'Explanation'
                                    : lang === 'ar' ? 'قصير' : 'Short'}{' '}
                              · +{bq.points} {lang === 'ar' ? 'نقطة' : 'pts'}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      disabled={savingQuiz}
                      className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-6 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                    >
                      <Save className="h-4 w-4" />
                      {savingQuiz
                        ? lang === 'ar' ? 'جاري حفظ الاختبار…' : 'Saving Quiz…'
                        : selectedQuiz
                          ? lang === 'ar' ? 'حفظ تعديلات الاختبار' : 'Save Quiz Changes'
                          : qPublished
                            ? lang === 'ar' ? 'إنشاء ونشر الاختبار' : 'Create & Publish Quiz'
                            : lang === 'ar' ? 'حفظ مسودة الاختبار' : 'Save Quiz Draft'}
                    </button>
                  </div>
                </div>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
