import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calculator,
  ClipboardList,
  Download,
  FileSpreadsheet,
  NotebookPen,
  Printer,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiRequest, trackContentViewsBatch } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { exportJsonToExcel } from '../lib/ranking';
import { CollapsibleSection } from './CollapsibleSection';
import type {
  AssignmentScope,
  Department,
  Quiz,
  QuizMark,
  SchoolClass,
  StudentDiagnosticRow,
  StudentEvaluation,
  StudentFullReport,
  StudentNote,
  Subject,
  Topic,
  UserProfile,
  YearGroupConfig,
} from '../types';

interface QuizMarksAndReportsViewProps {
  mode: 'marks' | 'reports' | 'parent-progress';
  currentUser: UserProfile;
  classes: SchoolClass[];
  yearGroups?: YearGroupConfig[];
  departments?: Department[];
  subjects?: Subject[];
  topics: Topic[];
  users: UserProfile[];
  readOnly?: boolean;
  addOnly?: boolean;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const RPT = {
  minAttempts: 3,
  strong: 80,
  mid: 50,
  watchAcc: 65,
  quizLow: 50,
  quizWatch: 60,
  evalLow: 55,
  evalWatch: 70,
  inactiveDays: 14,
};

const PRESET_CRITERIA = ['Behavior', 'Participation', 'Homework', 'Effort', 'Teamwork'];
const PRESET_CRITERIA_AR: Record<string, string> = {
  Behavior: 'السلوك',
  Participation: 'المشاركة',
  Homework: 'الواجب المنزلي',
  Effort: 'المجهود',
  Teamwork: 'العمل الجماعي',
};
const NOTE_CATEGORIES = ['General', 'Behavior', 'Participation', 'Academic', 'Parent Follow-Up'];
const NOTE_CATEGORIES_AR: Record<string, string> = {
  General: 'عام',
  Behavior: 'السلوك',
  Participation: 'المشاركة',
  Academic: 'أكاديمي',
  'Parent Follow-Up': 'متابعة ولي الأمر',
};

function getCriterionLabel(name: string, lang: 'en' | 'ar'): string {
  return lang === 'ar' ? PRESET_CRITERIA_AR[name] || name : name;
}

function getNoteCategoryLabel(cat: string, lang: 'en' | 'ar'): string {
  return lang === 'ar' ? NOTE_CATEGORIES_AR[cat] || cat : cat;
}

function daysSince(iso: string | null): number | null {
  if (!iso) return null;
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
}

function classifyStudent(r: StudentDiagnosticRow, lang: 'en' | 'ar' = 'en') {
  const acc = r.attempts > 0 ? (r.correct_attempts / r.attempts) * 100 : null;
  const days = daysSince(r.last_active);
  const enough = r.attempts >= RPT.minAttempts;
  if (
    (r.quiz_avg_pct !== null && r.quiz_avg_pct < RPT.quizLow) ||
    (r.evaluation_avg_pct !== null && r.evaluation_avg_pct < RPT.evalLow) ||
    (enough && acc !== null && acc < RPT.mid)
  ) {
    return {
      key: 'support',
      label: lang === 'ar' ? 'يحتاج دعماً' : 'Needs support',
      tone: 'bg-rose-50 text-rose-800 border-rose-200',
    };
  }
  if (
    (r.attempts === 0 || days === null || days > RPT.inactiveDays) &&
    r.quiz_count === 0 &&
    r.evaluation_avg_pct === null
  ) {
    return {
      key: 'inactive',
      label: lang === 'ar' ? 'غير نشط' : 'Inactive',
      tone: 'bg-slate-100 text-slate-700 border-slate-200',
    };
  }
  if (
    (enough && acc !== null && acc < RPT.watchAcc) ||
    (r.quiz_avg_pct !== null && r.quiz_avg_pct < RPT.quizWatch) ||
    (r.evaluation_avg_pct !== null && r.evaluation_avg_pct < RPT.evalWatch)
  ) {
    return {
      key: 'watch',
      label: lang === 'ar' ? 'يحتاج متابعة' : 'Keep an eye',
      tone: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }
  return {
    key: 'ok',
    label: lang === 'ar' ? 'على المسار الصحيح' : 'On track',
    tone: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  };
}

function buildDiagnosis(
  rep: StudentFullReport,
  lang: 'en' | 'ar' = 'en',
): Array<{ tone: 'good' | 'bad' | 'warn' | 'info'; text: string }> {
  const out: Array<{ tone: 'good' | 'bad' | 'warn' | 'info'; text: string }> = [];
  const attempts = rep.totals.attempts;
  const acc = attempts > 0 ? (rep.totals.correct / attempts) * 100 : null;
  const days = daysSince(rep.totals.last_active);
  const isAr = lang === 'ar';

  if (!attempts) {
    out.push({
      tone: 'warn',
      text: isAr
        ? 'لم يجب عن أسئلة التدريب الإلكتروني بعد.'
        : 'Has not answered online practice questions yet.',
    });
  } else if (days !== null && days > RPT.inactiveDays) {
    out.push({
      tone: 'warn',
      text: isAr
        ? `غير نشط منذ ${days} يوماً في أسئلة التدريب.`
        : `Inactive for ${days} days on practice questions.`,
    });
  }

  if (acc !== null && attempts >= RPT.minAttempts) {
    out.push({
      tone: acc >= RPT.strong ? 'good' : acc >= RPT.mid ? 'info' : 'bad',
      text: isAr
        ? `الدقة الإجمالية للتدريب الإلكتروني ${Math.round(acc)}% عبر ${attempts} محاولات.`
        : `Overall online accuracy is ${Math.round(acc)}% across ${attempts} attempts.`,
    });
  }

  const strong = rep.topics.filter((t) => t.attempts >= RPT.minAttempts && (t.correct / t.attempts) * 100 >= RPT.strong);
  const weak = rep.topics.filter((t) => t.attempts >= RPT.minAttempts && (t.correct / t.attempts) * 100 < RPT.mid);
  if (strong.length) {
    out.push({
      tone: 'good',
      text: isAr
        ? `نقاط القوة: ${strong.map((x) => `${x.name} (${Math.round((x.correct / x.attempts) * 100)}%)`).join('، ')}.`
        : `Strengths: ${strong.map((x) => `${x.name} (${Math.round((x.correct / x.attempts) * 100)}%)`).join(', ')}.`,
    });
  }
  if (weak.length) {
    out.push({
      tone: 'bad',
      text: isAr
        ? `يحتاج مساعدة في: ${weak.map((x) => `${x.name} (${Math.round((x.correct / x.attempts) * 100)}%)`).join('، ')}.`
        : `Needs help with: ${weak.map((x) => `${x.name} (${Math.round((x.correct / x.attempts) * 100)}%)`).join(', ')}.`,
    });
  }

  if (rep.attendance.rate !== null) {
    out.push({
      tone: rep.attendance.rate >= 90 ? 'good' : rep.attendance.rate >= 75 ? 'info' : 'warn',
      text: isAr
        ? `نسبة الحضور ${Math.round(rep.attendance.rate)}% (${rep.attendance.present} حضور، ${rep.attendance.late} تأخير، ${rep.attendance.absent} غياب).`
        : `Attendance rate is ${Math.round(rep.attendance.rate)}% (${rep.attendance.present} present, ${rep.attendance.late} late, ${rep.attendance.absent} absent).`,
    });
  }

  if (rep.quizzes.length) {
    const qAvg = rep.quizzes.reduce((s, q) => s + q.pct, 0) / rep.quizzes.length;
    out.push({
      tone: qAvg >= RPT.quizWatch ? 'good' : qAvg >= RPT.quizLow ? 'info' : 'bad',
      text: isAr
        ? `متوسط الاختبارات ${Math.round(qAvg)}% عبر ${rep.quizzes.length} اختبار(ات).`
        : `Quiz average is ${Math.round(qAvg)}% across ${rep.quizzes.length} quiz(zes).`,
    });
  }

  if (rep.evaluation_summary.avg_pct !== null && rep.evaluation_summary.by_criterion.length > 0) {
    const breakdown = rep.evaluation_summary.by_criterion
      .map((c) => `${getCriterionLabel(c.criterion, lang)}: ${Math.round(c.avg_pct)}%`)
      .join(' · ');
    out.push({
      tone:
        rep.evaluation_summary.avg_pct >= RPT.evalWatch
          ? 'good'
          : rep.evaluation_summary.avg_pct >= RPT.evalLow
            ? 'info'
            : 'bad',
      text: isAr
        ? `متوسط السلوك والمعايير ${Math.round(rep.evaluation_summary.avg_pct)}% (${breakdown}).`
        : `Behavior & criteria average is ${Math.round(rep.evaluation_summary.avg_pct)}% (${breakdown}).`,
    });
  }

  if (rep.notes.length > 0) {
    const latest = rep.notes[0];
    out.push({
      tone: latest.category === 'Behavior' ? 'warn' : 'info',
      text: isAr
        ? `تم تسجيل ${rep.notes.length} ملاحظة مؤرخة — الأحدث بتاريخ ${latest.date} (${getNoteCategoryLabel(latest.category, lang)}): "${latest.note}"`
        : `${rep.notes.length} dated teacher note(s) recorded — latest on ${latest.date} (${latest.category}): "${latest.note}"`,
    });
  }

  return out;
}

function roundToOne(val: number): number {
  return Math.round(val * 10) / 10;
}

export const QuizMarksAndReportsView: React.FC<QuizMarksAndReportsViewProps> = ({
  mode,
  currentUser,
  classes,
  yearGroups = [],
  topics,
  users,
  readOnly = false,
  addOnly = false,
  onNotify,
}) => {
  const { lang } = useI18n();
  const canAdd = !readOnly || addOnly;
  const isLeader = currentUser.role === 'owner' || currentUser.role === 'admin';
  // Teacher Marks Sub-tabs
  const [marksTab, setMarksTab] = useState<'quizzes' | 'criteria' | 'notes'>('quizzes');

  // Quiz Marks State
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [marks, setMarks] = useState<QuizMark[]>([]);
  const [selectedQuizId, setSelectedQuizId] = useState<string | null>(null);
  const [draftMarks, setDraftMarks] = useState<Record<string, { mark: string; note: string; ai_feedback?: string }>>({});
  const [quizEqOutOf, setQuizEqOutOf] = useState<string>('');

  // Combined Equivalent Calculator State
  const [calcTargetOutOf, setCalcTargetOutOf] = useState<number>(100);
  const [calcYearGroup, setCalcYearGroup] = useState<string>('');
  const [calcClassId, setCalcClassId] = useState<string>('');
  const [calcQuizIds, setCalcQuizIds] = useState<string[]>([]);
  const [calcCriteriaNames, setCalcCriteriaNames] = useState<string[]>([]);

  // Create Quiz Form
  const [qTitle, setQTitle] = useState('');
  const [qDate, setQDate] = useState(new Date().toISOString().slice(0, 10));
  const [qMax, setQMax] = useState(20);
  const [qAssignScope, setQAssignScope] = useState<AssignmentScope>('all');
  const [qClassId, setQClassId] = useState('');
  const [qYearGroup, setQYearGroup] = useState('');
  const [qStudentIds, setQStudentIds] = useState<string[]>([]);
  const [qTopicId, setQTopicId] = useState('');

  // AI Quiz Grader Modal
  const [aiGradeStudentId, setAiGradeStudentId] = useState<string | null>(null);
  const [aiWorkText, setAiWorkText] = useState('');
  const [aiRubric, setAiRubric] = useState('');
  const [aiGrading, setAiGrading] = useState(false);

  // Behavior, Participation & Custom Criteria Marks State
  const [evaluations, setEvaluations] = useState<StudentEvaluation[]>([]);
  const [evalCriterionChoice, setEvalCriterionChoice] = useState<string>('Behavior');
  const [evalCustomCriterion, setEvalCustomCriterion] = useState<string>('');
  const [evalDate, setEvalDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [evalMaxScore, setEvalMaxScore] = useState<number>(10);
  const [evalYearGroup, setEvalYearGroup] = useState<string>('');
  const [evalClassId, setEvalClassId] = useState<string>('');
  const [evalDrafts, setEvalDrafts] = useState<Record<string, { score: string; note: string }>>({});
  const [evalFilterStudentId, setEvalFilterStudentId] = useState<string>('all');
  const [savingEvals, setSavingEvals] = useState(false);

  // Dated Student Notes State
  const [studentNotes, setStudentNotes] = useState<StudentNote[]>([]);
  const [noteStudentId, setNoteStudentId] = useState<string>('');
  const [noteDate, setNoteDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [noteCategory, setNoteCategory] = useState<string>('General');
  const [noteBody, setNoteBody] = useState<string>('');
  const [noteFilterStudentId, setNoteFilterStudentId] = useState<string>('all');
  const [savingNote, setSavingNote] = useState(false);

  // Reports State
  const [diagRows, setDiagRows] = useState<StudentDiagnosticRow[]>([]);
  const [diagTopics, setDiagTopics] = useState<
    Array<{ topic_id: string; topic_name: string; icon: string; attempts: number; correct_attempts: number; students_attempted: number }>
  >([]);
  const [reportYearGroup, setReportYearGroup] = useState<string>('all');
  const [reportClassId, setReportClassId] = useState<string>('all');
  const [reportSearch, setReportSearch] = useState('');
  const [activeReport, setActiveReport] = useState<StudentFullReport | null>(null);
  const [reportEqOutOf, setReportEqOutOf] = useState<string>('');
  const [aiComment, setAiComment] = useState<{
    summary: string;
    parentTip: string;
    cached?: boolean;
    cached_at?: string;
  } | null>(null);
  const [aiCommentLoading, setAiCommentLoading] = useState(false);

  const reportAiCacheKey = (studentId: string, l: string) => `campfire_ai_report_v1:${studentId}:${l}`;

  const readLocalAiComment = useCallback(
    (studentId: string, l: string): { summary: string; parentTip: string; cached?: boolean; cached_at?: string } | null => {
      try {
        const raw = localStorage.getItem(reportAiCacheKey(studentId, l));
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { summary?: string; parentTip?: string; cached_at?: string };
        if (!parsed?.summary) return null;
        return {
          summary: String(parsed.summary),
          parentTip: String(parsed.parentTip || ''),
          cached: true,
          cached_at: parsed.cached_at,
        };
      } catch {
        return null;
      }
    },
    [],
  );

  const writeLocalAiComment = useCallback(
    (studentId: string, l: string, comment: { summary: string; parentTip: string; cached_at?: string }) => {
      try {
        localStorage.setItem(
          reportAiCacheKey(studentId, l),
          JSON.stringify({
            summary: comment.summary,
            parentTip: comment.parentTip,
            cached_at: comment.cached_at || new Date().toISOString(),
          }),
        );
      } catch {
        // Ignore storage quota errors
      }
    },
    [],
  );

  const students = useMemo(() => users.filter((u) => u.role === 'student'), [users]);

  const getStudentYearGroup = useCallback(
    (st: UserProfile) => {
      if (st.year_group?.trim()) return st.year_group.trim();
      if (st.class_id) {
        const cls = classes.find((c) => c.id === st.class_id);
        if (cls?.year_group?.trim()) return cls.year_group.trim();
      }
      return '';
    },
    [classes],
  );

  const yearGroupOptions = useMemo(() => {
    const names = new Set<string>();
    for (const yg of yearGroups) {
      if (yg.name?.trim()) names.add(yg.name.trim());
    }
    for (const c of classes) {
      if (c.year_group?.trim()) names.add(c.year_group.trim());
    }
    for (const st of students) {
      const yg = getStudentYearGroup(st);
      if (yg) names.add(yg);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [classes, getStudentYearGroup, students, yearGroups]);

  const loadQuizzesAndExtras = useCallback(async () => {
    try {
      const [quizRes, evalRes, noteRes] = await Promise.all([
        apiRequest<{ quizzes: Quiz[]; marks: QuizMark[] }>('/api/quizzes'),
        apiRequest<{ evaluations: StudentEvaluation[] }>('/api/student-evaluations'),
        apiRequest<{ notes: StudentNote[] }>('/api/student-notes'),
      ]);
      const loadedQuizzes = quizRes.quizzes || [];
      setQuizzes(loadedQuizzes);
      setMarks(quizRes.marks || []);
      setEvaluations(evalRes.evaluations || []);
      setStudentNotes(noteRes.notes || []);
      if (loadedQuizzes.length && !selectedQuizId) {
        setSelectedQuizId(loadedQuizzes[0].id);
      }
      setCalcQuizIds((prev) =>
        prev.length > 0 ? prev.filter((id) => loadedQuizzes.some((q) => q.id === id)) : loadedQuizzes.map((q) => q.id),
      );
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  }, [onNotify, selectedQuizId]);

  const loadDiagnostics = useCallback(async () => {
    try {
      const res = await apiRequest<{ students: StudentDiagnosticRow[]; topics: any[] }>(
        '/api/reports/class-diagnostics',
      );
      setDiagRows(res.students || []);
      setDiagTopics(res.topics || []);
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  }, [onNotify]);

  const openStudentReport = useCallback(
    async (studentId: string) => {
      try {
        const res = await apiRequest<{ report: StudentFullReport }>(`/api/reports/student/${studentId}`);
        setActiveReport(res.report);
        if (currentUser.role === 'parent' && res.report?.quizzes?.length) {
          trackContentViewsBatch(
            res.report.quizzes.map((q) => ({ content_type: 'quiz' as const, content_id: q.id })),
          );
        }
      } catch (err: any) {
        onNotify(err.message, 'error');
      }
    },
    [currentUser.role, onNotify],
  );

  useEffect(() => {
    const studentId = activeReport?.student?.id;
    if (!studentId) {
      setAiComment(null);
      return;
    }
    let cancelled = false;
    const localHit = readLocalAiComment(studentId, lang);
    setAiComment(localHit);
    apiRequest<{ comment: { summary: string; parentTip: string; cached?: boolean; cached_at?: string } | null }>(
      `/api/ai/report-comment/cached/${studentId}?language=${encodeURIComponent(lang)}`,
    )
      .then((cacheRes) => {
        if (cancelled) return;
        if (cacheRes?.comment?.summary) {
          const remoteTs = cacheRes.comment.cached_at ? Date.parse(cacheRes.comment.cached_at) : 0;
          const localTs = localHit?.cached_at ? Date.parse(localHit.cached_at) : 0;
          if (!localHit || remoteTs >= localTs) {
            setAiComment(cacheRes.comment);
            writeLocalAiComment(studentId, lang, cacheRes.comment);
          }
        }
      })
      .catch(() => {
        // Keep local cache if server lookup fails
      });
    return () => {
      cancelled = true;
    };
  }, [activeReport?.student?.id, lang, readLocalAiComment, writeLocalAiComment]);

  useEffect(() => {
    if (mode === 'marks') loadQuizzesAndExtras();
    if (mode === 'reports') loadDiagnostics();
    if (mode === 'parent-progress') {
      const targetId =
        currentUser.role === 'student' ? currentUser.id : currentUser.child_ids?.[0];
      if (targetId) openStudentReport(targetId);
    }
  }, [currentUser, loadDiagnostics, loadQuizzesAndExtras, mode, openStudentReport]);

  useEffect(() => {
    if (!noteStudentId && students.length > 0) {
      setNoteStudentId(students[0].id);
    }
  }, [noteStudentId, students]);

  useEffect(() => {
    if (!selectedQuizId) return;
    const next: Record<string, { mark: string; note: string; ai_feedback?: string }> = {};
    marks
      .filter((m) => m.quiz_id === selectedQuizId)
      .forEach((m) => {
        next[m.student_id] = {
          mark: m.mark !== null && m.mark !== undefined ? String(m.mark) : '',
          note: m.note || '',
          ai_feedback: m.ai_feedback || undefined,
        };
      });
    setDraftMarks(next);
  }, [marks, selectedQuizId]);

  const activeCriterionName =
    evalCriterionChoice === '__custom__' ? evalCustomCriterion.trim() : evalCriterionChoice;

  useEffect(() => {
    if (!activeCriterionName) return;
    const next: Record<string, { score: string; note: string }> = {};
    evaluations
      .filter(
        (ev) =>
          ev.criterion.toLowerCase() === activeCriterionName.toLowerCase() && ev.date === evalDate,
      )
      .forEach((ev) => {
        next[ev.student_id] = {
          score: String(ev.score),
          note: ev.note || '',
        };
      });
    setEvalDrafts(next);
  }, [activeCriterionName, evalDate, evaluations]);

  const availableCriteriaNames = useMemo(() => {
    const names = new Set<string>(PRESET_CRITERIA);
    for (const ev of evaluations) {
      if (ev.criterion.trim()) names.add(ev.criterion.trim());
    }
    return Array.from(names);
  }, [evaluations]);

  const recordedCriteriaNames = useMemo(() => {
    return Array.from(new Set(evaluations.map((ev) => ev.criterion.trim()).filter(Boolean)));
  }, [evaluations]);

  const handleCreateQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (qAssignScope === 'class' && !qClassId) {
      onNotify(lang === 'ar' ? 'اختر فصلاً لهذا الاختبار.' : 'Select a class for this quiz.', 'error');
      return;
    }
    if (qAssignScope === 'year_group' && !qYearGroup) {
      onNotify(lang === 'ar' ? 'اختر صفاً دراسياً لهذا الاختبار.' : 'Select a year group for this quiz.', 'error');
      return;
    }
    if (qAssignScope === 'selected' && qStudentIds.length === 0) {
      onNotify(lang === 'ar' ? 'اختر طالباً واحداً على الأقل لهذا الاختبار.' : 'Select at least one student for this quiz.', 'error');
      return;
    }
    try {
      const res = await apiRequest<{ quiz: Quiz }>('/api/quizzes', {
        method: 'POST',
        body: JSON.stringify({
          title: qTitle,
          quiz_date: qDate,
          max_mark: qMax,
          assignment_scope: qAssignScope,
          class_id: qAssignScope === 'class' ? qClassId || null : null,
          target_year_group: qAssignScope === 'year_group' ? qYearGroup || null : null,
          student_ids: qAssignScope === 'selected' ? qStudentIds : [],
          topic_id: qTopicId || null,
        }),
      });
      setQTitle('');
      setQStudentIds([]);
      setSelectedQuizId(res.quiz.id);
      onNotify(
        lang === 'ar'
          ? 'تم إنشاء الاختبار! أدخل درجات الطلاب في الجدول.'
          : 'Quiz created! Enter student marks on the right.',
        'success',
      );
      await loadQuizzesAndExtras();
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const handleDeleteQuiz = async (id: string) => {
    await apiRequest(`/api/quizzes/${id}`, { method: 'DELETE' });
    setSelectedQuizId(null);
    onNotify(lang === 'ar' ? 'تم حذف الاختبار.' : 'Quiz deleted.', 'info');
    await loadQuizzesAndExtras();
  };

  const selectedQuiz = quizzes.find((q) => q.id === selectedQuizId) || null;
  const canEditSelectedQuiz =
    !readOnly && Boolean(selectedQuiz && (isLeader || selectedQuiz.teacher_id === currentUser.id));
  const canAddMarksOnQuiz = canAdd && Boolean(selectedQuiz);
  const savedMarkStudentIds = useMemo(
    () =>
      new Set(
        marks
          .filter((m) => m.quiz_id === selectedQuizId && m.mark !== null && m.mark !== undefined)
          .map((m) => m.student_id),
      ),
    [marks, selectedQuizId],
  );
  const savedEvalStudentIds = useMemo(
    () =>
      new Set(
        evaluations
          .filter(
            (ev) =>
              activeCriterionName &&
              ev.criterion.toLowerCase() === activeCriterionName.toLowerCase() &&
              ev.date === evalDate,
          )
          .map((ev) => ev.student_id),
      ),
    [activeCriterionName, evalDate, evaluations],
  );
  const quizStudents = selectedQuiz
    ? selectedQuiz.assignment_scope === 'selected' && selectedQuiz.student_ids?.length
      ? students.filter((s) => selectedQuiz.student_ids?.includes(s.id))
      : selectedQuiz.class_id
        ? students.filter((s) => s.class_id === selectedQuiz.class_id)
        : selectedQuiz.target_year_group
          ? students.filter((s) => getStudentYearGroup(s) === selectedQuiz.target_year_group)
          : students
    : [];

  const handleSaveMarks = async () => {
    if (!selectedQuiz) return;
    const targetStudents =
      readOnly && addOnly
        ? quizStudents.filter((s) => {
            if (savedMarkStudentIds.has(s.id)) return false;
            const d = draftMarks[s.id];
            return Boolean((d?.mark ?? '') !== '' || (d?.note ?? '').trim() !== '');
          })
        : quizStudents;
    if (readOnly && addOnly && targetStudents.length === 0) {
      onNotify(
        lang === 'ar'
          ? 'أدخل درجة واحدة على الأقل لطالب غير مقيم أولاً.'
          : 'Enter at least one mark for an unmarked student first.',
        'info',
      );
      return;
    }
    const payload = targetStudents.map((s) => ({
      student_id: s.id,
      mark: draftMarks[s.id]?.mark ?? '',
      note: draftMarks[s.id]?.note ?? '',
      ai_feedback: draftMarks[s.id]?.ai_feedback,
    }));
    try {
      await apiRequest(`/api/quizzes/${selectedQuiz.id}/marks`, {
        method: 'POST',
        body: JSON.stringify({ marks: payload }),
      });
      onNotify(
        lang === 'ar'
          ? `تم حفظ الدرجات لـ ${payload.length} طالب(ة).`
          : `Saved marks for ${payload.length} student(s).`,
        'success',
      );
      await loadQuizzesAndExtras();
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const handleAiGradeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedQuiz || !aiGradeStudentId) return;
    setAiGrading(true);
    try {
      const res = await apiRequest<{ score: number; feedback: string }>('/api/ai/grade', {
        method: 'POST',
        body: JSON.stringify({
          title: selectedQuiz.title,
          max_score: selectedQuiz.max_mark,
          student_work: aiWorkText,
          rubric: aiRubric || undefined,
          language: lang,
        }),
      });
      setDraftMarks((prev) => ({
        ...prev,
        [aiGradeStudentId]: {
          mark: String(res.score),
          note: prev[aiGradeStudentId]?.note || (lang === 'ar' ? 'تصحيح بالذكاء الاصطناعي' : 'AI graded'),
          ai_feedback: res.feedback,
        },
      }));
      onNotify(
        lang === 'ar'
          ? `اقترح الذكاء الاصطناعي ${res.score}/${selectedQuiz.max_mark}. اضغط حفظ الدرجات للتأكيد.`
          : `AI suggested ${res.score}/${selectedQuiz.max_mark}. Click Save Marks to persist.`,
        'success',
      );
      setAiGradeStudentId(null);
      setAiWorkText('');
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setAiGrading(false);
    }
  };

  const handleSaveEvaluations = async () => {
    if (!activeCriterionName) {
      onNotify(lang === 'ar' ? 'أدخل اسم المعيار أو المتغير أولاً.' : 'Enter a variable / criterion name first.', 'error');
      return;
    }
    if (!(evalMaxScore > 0)) {
      onNotify(lang === 'ar' ? 'الدرجة العظمى يجب أن تكون أكبر من صفر.' : 'Max mark must be greater than zero.', 'error');
      return;
    }
    const targetStudents = students.filter((s) => {
      if (evalYearGroup && getStudentYearGroup(s) !== evalYearGroup) return false;
      if (evalClassId && s.class_id !== evalClassId) return false;
      if (readOnly && addOnly && savedEvalStudentIds.has(s.id)) return false;
      return true;
    });
    const entries = targetStudents
      .filter((s) => evalDrafts[s.id]?.score !== undefined && evalDrafts[s.id]?.score !== '')
      .map((s) => ({
        student_id: s.id,
        criterion: activeCriterionName,
        score: Number(evalDrafts[s.id].score),
        max_score: evalMaxScore,
        date: evalDate,
        note: evalDrafts[s.id]?.note || '',
      }));

    if (entries.length === 0) {
      onNotify(
        readOnly && addOnly
          ? lang === 'ar' ? 'أدخل درجة جديدة لطالب غير مقيم على الأقل.' : 'Enter at least one new mark for an unmarked student.'
          : lang === 'ar' ? 'أدخل درجة طالب واحدة على الأقل للحفظ.' : 'Enter at least one student mark to save.',
        'error',
      );
      return;
    }
    setSavingEvals(true);
    try {
      await apiRequest('/api/student-evaluations', {
        method: 'POST',
        body: JSON.stringify({ entries }),
      });
      onNotify(
        lang === 'ar'
          ? `تم حفظ درجات ${getCriterionLabel(activeCriterionName, lang)} لـ ${entries.length} طالب(ة).`
          : `Saved ${activeCriterionName} marks for ${entries.length} student(s).`,
        'success',
      );
      await loadQuizzesAndExtras();
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setSavingEvals(false);
    }
  };

  const handleCreateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteStudentId || !noteBody.trim()) return;
    setSavingNote(true);
    try {
      await apiRequest('/api/student-notes', {
        method: 'POST',
        body: JSON.stringify({
          student_id: noteStudentId,
          date: noteDate,
          category: noteCategory,
          note: noteBody.trim(),
        }),
      });
      setNoteBody('');
      onNotify(
        lang === 'ar'
          ? 'تم حفظ الملاحظة المؤرخة وإدراجها في تقارير الطالب.'
          : 'Dated student note saved and included in student reports.',
        'success',
      );
      await loadQuizzesAndExtras();
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setSavingNote(false);
    }
  };

  const handleGenerateAiComment = async () => {
    if (!activeReport) return;
    const studentId = activeReport.student.id;
    setAiCommentLoading(true);
    try {
      const res = await apiRequest<{
        summary: string;
        parentTip: string;
        cached?: boolean;
        cached_at?: string;
      }>('/api/ai/report-comment', {
        method: 'POST',
        body: JSON.stringify({ student_id: studentId, language: lang }),
      });
      setAiComment(res);
      writeLocalAiComment(studentId, lang, res);
    } catch (err: any) {
      const fallback = readLocalAiComment(studentId, lang);
      if (fallback) {
        setAiComment(fallback);
      } else {
        onNotify(err.message, 'error');
      }
    } finally {
      setAiCommentLoading(false);
    }
  };

  // --- QUIZ MARKS, EQUIVALENT CALCULATOR, CRITERIA & DATED NOTES VIEW ---
  if (mode === 'marks') {
    const validVals = quizStudents
      .map((s) => draftMarks[s.id]?.mark)
      .filter((v) => v !== undefined && v !== '' && Number(v) >= 0 && Number(v) <= (selectedQuiz?.max_mark || 0))
      .map(Number);
    const avg = validVals.length ? validVals.reduce((a, b) => a + b, 0) / validVals.length : null;
    const eqTarget = quizEqOutOf && Number(quizEqOutOf) > 0 ? Number(quizEqOutOf) : null;

    // Combined Equivalent Calculator rows
    const calcStudents = students.filter((s) => {
      if (calcYearGroup && getStudentYearGroup(s) !== calcYearGroup) return false;
      if (calcClassId && s.class_id !== calcClassId) return false;
      return true;
    });
    const calcRows = calcStudents.map((s) => {
      const pcts: number[] = [];
      let rawSum = 0;
      let rawMax = 0;

      for (const qId of calcQuizIds) {
        const qz = quizzes.find((x) => x.id === qId);
        const mk = marks.find((m) => m.quiz_id === qId && m.student_id === s.id);
        if (qz && mk && mk.mark !== null && mk.mark !== undefined) {
          pcts.push((Number(mk.mark) / qz.max_mark) * 100);
          rawSum += Number(mk.mark);
          rawMax += qz.max_mark;
        }
      }

      for (const crit of calcCriteriaNames) {
        const matching = evaluations.filter(
          (ev) => ev.student_id === s.id && ev.criterion.toLowerCase() === crit.toLowerCase() && ev.max_score > 0,
        );
        if (matching.length > 0) {
          const avgCritPct =
            matching.reduce((acc, ev) => acc + (ev.score / ev.max_score) * 100, 0) / matching.length;
          pcts.push(avgCritPct);
          const latest = matching[0];
          rawSum += latest.score;
          rawMax += latest.max_score;
        }
      }

      const avgPct = pcts.length > 0 ? pcts.reduce((a, b) => a + b, 0) / pcts.length : null;
      const eqMark = avgPct !== null && calcTargetOutOf > 0 ? roundToOne((avgPct / 100) * calcTargetOutOf) : null;
      return {
        student: s,
        itemsCount: pcts.length,
        rawSum: roundToOne(rawSum),
        rawMax: roundToOne(rawMax),
        avgPct,
        eqMark,
      };
    });

    const evalTargetStudents = students.filter((s) => {
      if (evalYearGroup && getStudentYearGroup(s) !== evalYearGroup) return false;
      if (evalClassId && s.class_id !== evalClassId) return false;
      return true;
    });
    const filteredEvaluations =
      evalFilterStudentId === 'all'
        ? evaluations
        : evaluations.filter((ev) => ev.student_id === evalFilterStudentId);
    const filteredNotes =
      noteFilterStudentId === 'all'
        ? studentNotes
        : studentNotes.filter((n) => n.student_id === noteFilterStudentId);

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 min-w-0">
          <div className="flex-1 min-w-[min(100%,240px)]">
            <h2 className="text-2xl font-bold text-slate-900 break-words">
              {lang === 'ar' ? 'الدرجات والمعايير وملاحظات الطلاب' : 'Marks, Criteria & Student Notes'}
            </h2>
            <p className="mt-0.5 text-sm text-slate-600 break-words">
              {lang === 'ar'
                ? 'سجّل درجات الاختبارات، احسب الدرجات المكافئة، قيّم السلوك والمشاركة أو المتغيرات المخصصة، واحفظ ملاحظات الطلاب المؤرخة للتقارير.'
                : 'Record quiz marks, calculate equivalent scores, grade behavior/participation or custom variables, and save dated student notes for reports.'}
            </p>
          </div>
          {quizzes.length > 0 && marksTab === 'quizzes' && (
            <button
              type="button"
              onClick={() => {
                const rows = students.map((s) => {
                  const row: Record<string, unknown> = {
                    [lang === 'ar' ? 'الطالب' : 'Student']: s.full_name,
                    [lang === 'ar' ? 'اسم المستخدم' : 'Username']: s.username || '',
                  };
                  quizzes.forEach((qz) => {
                    const m = marks.find((x) => x.quiz_id === qz.id && x.student_id === s.id);
                    row[`${qz.title} (/${qz.max_mark})`] = m?.mark ?? '';
                  });
                  return row;
                });
                exportJsonToExcel(rows, 'All Quiz Marks', `all-quiz-marks-${new Date().toISOString().slice(0, 10)}.xlsx`);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
            >
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
              {lang === 'ar' ? 'تصدير كل الدرجات' : 'Export All Marks'}
            </button>
          )}
        </div>

        {/* Sub-tab Switcher */}
        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          <button
            type="button"
            onClick={() => setMarksTab('quizzes')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              marksTab === 'quizzes'
                ? 'bg-teal-600 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Calculator className="h-3.5 w-3.5" />
            {lang === 'ar' ? 'الاختبارات والدرجات المكافئة' : 'Quizzes & Equivalent Marks'}
          </button>
          <button
            type="button"
            onClick={() => setMarksTab('criteria')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              marksTab === 'criteria'
                ? 'bg-teal-600 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <ClipboardList className="h-3.5 w-3.5" />
            {lang === 'ar'
              ? `السلوك والمشاركة والمتغيرات المخصصة (${evaluations.length})`
              : `Behavior, Participation & Custom Variables (${evaluations.length})`}
          </button>
          <button
            type="button"
            onClick={() => setMarksTab('notes')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              marksTab === 'notes'
                ? 'bg-teal-600 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <NotebookPen className="h-3.5 w-3.5" />
            {lang === 'ar' ? `ملاحظات الطلاب المؤرخة (${studentNotes.length})` : `Dated Student Notes (${studentNotes.length})`}
          </button>
        </div>

        {marksTab === 'quizzes' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-5 min-w-0 lg:col-span-4">
                {canAdd && (
                  <form onSubmit={handleCreateQuiz} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                    <h3 className="text-base font-bold text-slate-900">
                      {lang === 'ar' ? 'إنشاء اختبار جديد' : 'Create New Quiz'}
                    </h3>
                    <input
                      type="text"
                      dir="auto"
                      required
                      placeholder={lang === 'ar' ? 'عنوان الاختبار (مثال: اختبار وحدة الزوايا)' : 'Quiz title (e.g. Angles Unit Test)'}
                      value={qTitle}
                      onChange={(e) => setQTitle(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <div className="grid grid-cols-2 gap-3">
                      <input
                        type="date"
                        required
                        value={qDate}
                        onChange={(e) => setQDate(e.target.value)}
                        className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                      <input
                        type="number"
                        min={1}
                        step={0.5}
                        required
                        value={qMax}
                        onChange={(e) => setQMax(Number(e.target.value))}
                        className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                      <p className="text-[11px] font-semibold text-slate-700">
                        {lang === 'ar' ? 'تعيين الاختبار إلى' : 'Assign Quiz To'}
                      </p>
                      <div className="grid grid-cols-2 gap-1">
                        {(
                          [
                            { id: 'all', label: lang === 'ar' ? 'كل الطلاب' : 'All Students' },
                            { id: 'class', label: lang === 'ar' ? 'فصل' : 'Class' },
                            { id: 'year_group', label: lang === 'ar' ? 'صف دراسي' : 'Year Group' },
                            { id: 'selected', label: lang === 'ar' ? 'طلاب محددين' : 'Students' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setQAssignScope(opt.id)}
                            className={`rounded-md border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                              qAssignScope === opt.id
                                ? 'border-blue-700 bg-blue-700 text-white'
                                : 'border-slate-300 bg-white text-slate-700'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      {qAssignScope === 'class' && (
                        <select
                          value={qClassId}
                          onChange={(e) => setQClassId(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        >
                          <option value="">{lang === 'ar' ? 'اختر الفصل…' : 'Select Class…'}</option>
                          {classes.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      )}
                      {qAssignScope === 'year_group' && (
                        <select
                          value={qYearGroup}
                          onChange={(e) => setQYearGroup(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        >
                          <option value="">{lang === 'ar' ? 'اختر الصف الدراسي…' : 'Select Year Group…'}</option>
                          {yearGroupOptions.map((yg) => (
                            <option key={yg} value={yg}>
                              {yg}
                            </option>
                          ))}
                        </select>
                      )}
                      {qAssignScope === 'selected' && (
                        <div className="max-h-32 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 space-y-1">
                          {students.map((st) => {
                            const checked = qStudentIds.includes(st.id);
                            return (
                              <label key={st.id} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setQStudentIds((prev) =>
                                      checked ? prev.filter((id) => id !== st.id) : [...prev, st.id],
                                    )
                                  }
                                />
                                <span className="truncate">{st.full_name}</span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <select
                      value={qTopicId}
                      onChange={(e) => setQTopicId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="">{lang === 'ar' ? 'بدون موضوع محدد' : 'No Specific Topic'}</option>
                      {topics.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 cursor-pointer"
                    >
                      {lang === 'ar' ? 'إنشاء الاختبار' : 'Create Quiz'}
                    </button>
                  </form>
                )}

                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <h3 className="mb-3 text-sm font-bold text-slate-900">
                    {readOnly
                      ? addOnly
                        ? lang === 'ar' ? 'اختبارات المعلمين (إضافة فقط)' : 'Staff Quizzes (Add-Only)'
                        : lang === 'ar' ? 'اختبارات المعلمين (للقراءة فقط)' : 'Staff Quizzes (Read-Only)'
                      : lang === 'ar' ? 'اختباراتي' : 'My Quizzes'}
                  </h3>
                  {quizzes.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      {lang === 'ar' ? 'لم يتم إنشاء اختبارات بعد.' : 'No quizzes created yet.'}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {quizzes.map((qz) => (
                        <button
                          key={qz.id}
                          type="button"
                          onClick={() => setSelectedQuizId(qz.id)}
                          className={`w-full rounded-xl border p-3 text-start transition-colors cursor-pointer ${
                            qz.id === selectedQuizId
                              ? 'border-blue-600 bg-blue-50'
                              : 'border-slate-200 bg-white hover:border-blue-300'
                          }`}
                        >
                          <p dir="auto" className="text-sm font-bold text-slate-900 break-words">{qz.title}</p>
                          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                            {qz.quiz_date} · {lang === 'ar' ? `من ${qz.max_mark}` : `Out of ${qz.max_mark}`}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 min-w-0 lg:col-span-8">
                {!selectedQuiz ? (
                  <p className="py-12 text-center text-sm text-slate-500">
                    {lang === 'ar' ? 'أنشئ أو اختر اختباراً لإدخال الدرجات.' : 'Create or select a quiz to enter marks.'}
                  </p>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 min-w-0">
                      <div className="flex-1 min-w-[min(100%,240px)]">
                        <h3 dir="auto" className="text-lg font-bold text-slate-900 break-words">{selectedQuiz.title}</h3>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {selectedQuiz.quiz_date} · {lang === 'ar' ? `من ${selectedQuiz.max_mark}` : `Out of ${selectedQuiz.max_mark}`}
                          {avg !== null && (lang === 'ar'
                            ? ` · متوسط الفصل ${Math.round((avg / selectedQuiz.max_mark) * 100)}%`
                            : ` · Class Avg ${Math.round((avg / selectedQuiz.max_mark) * 100)}%`)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700">
                          <span>{lang === 'ar' ? 'الدرجة المكافئة /' : 'Equivalent /'}</span>
                          <input
                            type="number"
                            min={1}
                            step={1}
                            placeholder={lang === 'ar' ? 'معطل' : 'Off'}
                            value={quizEqOutOf}
                            onChange={(e) => setQuizEqOutOf(e.target.value)}
                            className="w-16 rounded border border-slate-300 bg-white px-2 py-0.5 text-center font-mono-num text-xs"
                          />
                        </label>
                        {canAddMarksOnQuiz && (
                          <button
                            type="button"
                            onClick={handleSaveMarks}
                            className="rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                          >
                            {readOnly && addOnly
                              ? lang === 'ar' ? 'إضافة درجات جديدة' : 'Add New Marks'
                              : lang === 'ar' ? 'حفظ الدرجات' : 'Save Marks'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const rows = quizStudents.map((s) => {
                              const m = draftMarks[s.id]?.mark;
                              const num = m !== '' && m !== undefined ? Number(m) : null;
                              const pct = num !== null ? Math.round((num / selectedQuiz.max_mark) * 100) : '';
                              const eq =
                                num !== null && eqTarget
                                  ? roundToOne((num / selectedQuiz.max_mark) * eqTarget)
                                  : undefined;
                              return {
                                [lang === 'ar' ? 'الطالب' : 'Student']: s.full_name,
                                [lang === 'ar' ? 'الدرجة' : 'Mark']: m ?? '',
                                [lang === 'ar' ? 'من' : 'Out of']: selectedQuiz.max_mark,
                                '%': pct,
                                ...(eqTarget ? { [`${lang === 'ar' ? 'المكافئة' : 'Equivalent'} (/${eqTarget})`]: eq ?? '' } : {}),
                                [lang === 'ar' ? 'ملاحظة' : 'Note']: draftMarks[s.id]?.note || '',
                              };
                            });
                            exportJsonToExcel(rows, 'Marks', `marks-${selectedQuiz.title}.xlsx`);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" /> {lang === 'ar' ? 'إكسل' : 'Excel'}
                        </button>
                        {canEditSelectedQuiz && (
                          <button
                            type="button"
                            onClick={() => handleDeleteQuiz(selectedQuiz.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> {lang === 'ar' ? 'حذف' : 'Delete'}
                          </button>
                        )}
                      </div>
                    </div>

                    {quizStudents.length === 0 ? (
                      <p className="py-8 text-center text-sm text-slate-500">
                        {lang === 'ar' ? 'لا يوجد طلاب في هذا الفصل بعد.' : 'No students in this class yet.'}
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[640px] border-collapse text-start text-sm">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                              <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'الطالب' : 'Student'}</th>
                              <th className="px-3 py-2 whitespace-nowrap">
                                {lang === 'ar' ? `الدرجة /${selectedQuiz.max_mark}` : `Mark /${selectedQuiz.max_mark}`}
                              </th>
                              <th className="px-3 py-2 whitespace-nowrap">%</th>
                              {eqTarget && (
                                <th className="px-3 py-2 whitespace-nowrap">
                                  {lang === 'ar' ? `المكافئة /${eqTarget}` : `Equivalent /${eqTarget}`}
                                </th>
                              )}
                              <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'ملاحظة' : 'Note'}</th>
                              {canAddMarksOnQuiz && (
                                <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'تصحيح AI' : 'AI Grade'}</th>
                              )}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {quizStudents.map((s) => {
                              const d = draftMarks[s.id] || { mark: '', note: '' };
                              const n = Number(d.mark);
                              const valid = d.mark !== '' && n >= 0 && n <= selectedQuiz.max_mark;
                              const eqVal = valid && eqTarget ? roundToOne((n / selectedQuiz.max_mark) * eqTarget) : null;
                              const canEditStudentMark =
                                canEditSelectedQuiz || (readOnly && addOnly && !savedMarkStudentIds.has(s.id));
                              return (
                                <tr key={s.id}>
                                  <td className="px-3 py-2.5 font-medium text-slate-900">{s.full_name}</td>
                                  <td className="px-3 py-2.5">
                                    <input
                                      type="number"
                                      min={0}
                                      max={selectedQuiz.max_mark}
                                      step={0.5}
                                      disabled={!canEditStudentMark}
                                      value={d.mark}
                                      onChange={(e) =>
                                        setDraftMarks((prev) => ({
                                          ...prev,
                                          [s.id]: { ...d, mark: e.target.value },
                                        }))
                                      }
                                      className="w-24 rounded-lg border border-slate-300 px-2.5 py-1.5 text-center font-mono-num text-sm disabled:bg-slate-50"
                                    />
                                  </td>
                                  <td className="px-3 py-2.5 font-mono-num text-xs font-semibold text-slate-700">
                                    {valid ? `${Math.round((n / selectedQuiz.max_mark) * 100)}%` : '—'}
                                  </td>
                                  {eqTarget && (
                                    <td className="px-3 py-2.5 font-mono-num text-xs font-bold text-teal-700">
                                      {eqVal !== null ? `${eqVal} / ${eqTarget}` : '—'}
                                    </td>
                                  )}
                                  <td className="px-3 py-2.5">
                                    <input
                                      type="text"
                                      dir="auto"
                                      placeholder={canEditStudentMark ? (lang === 'ar' ? 'ملاحظة اختيارية' : 'Optional note') : '—'}
                                      disabled={!canEditStudentMark}
                                      value={d.note}
                                      onChange={(e) =>
                                        setDraftMarks((prev) => ({
                                          ...prev,
                                          [s.id]: { ...d, note: e.target.value },
                                        }))
                                      }
                                      className="w-full min-w-[140px] rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                                    />
                                  </td>
                                  {canAddMarksOnQuiz && (
                                    <td className="px-3 py-2.5">
                                      {canEditStudentMark ? (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setAiGradeStudentId(s.id);
                                            setAiWorkText('');
                                          }}
                                          className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer"
                                        >
                                          <Sparkles className="h-3.5 w-3.5" />
                                          {lang === 'ar' ? 'تصحيح AI' : 'AI Grade'}
                                        </button>
                                      ) : (
                                        <span className="text-[11px] font-medium text-slate-400">
                                          {lang === 'ar' ? 'مقفول' : 'Locked'}
                                        </span>
                                      )}
                                    </td>
                                  )}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Equivalent Marks Calculator for Combined Quizzes & Assessments */}
            <CollapsibleSection
              title={
                lang === 'ar'
                  ? 'حاسبة الدرجات المكافئة (الاختبارات وتقييمات المعايير)'
                  : 'Equivalent Marks Calculator (Quizzes & Criteria Assessments)'
              }
              subtitle={
                lang === 'ar'
                  ? 'اجمع أي اختبارات وتقييمات مخصصة وحوّلها إلى درجة مكافئة من أي مجموع مستهدف.'
                  : 'Combine quizzes & custom criteria marks and scale them to any target total.'
              }
              icon={<Calculator className="h-4 w-4" />}
              tone="teal"
              compact
              defaultOpen={false}
              bodyClassName="space-y-4"
            >
              <div className="flex flex-wrap items-center justify-end gap-2">
                  {yearGroupOptions.length > 0 && (
                    <select
                      value={calcYearGroup}
                      onChange={(e) => {
                        setCalcYearGroup(e.target.value);
                        setCalcClassId('');
                      }}
                      aria-label="Filter calculator by Year Group"
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold"
                    >
                      <option value="">{lang === 'ar' ? 'كل الصفوف الدراسية' : 'All Year Groups'}</option>
                      {yearGroupOptions.map((yg) => (
                        <option key={yg} value={yg}>
                          {yg}
                        </option>
                      ))}
                    </select>
                  )}
                  <select
                    value={calcClassId}
                    onChange={(e) => setCalcClassId(e.target.value)}
                    aria-label="Filter calculator by Class"
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value="">{lang === 'ar' ? 'كل الفصول' : 'All Classes'}</option>
                    {classes
                      .filter((c) => !calcYearGroup || (c.year_group || '').trim() === calcYearGroup)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                  <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700">
                    <span>{lang === 'ar' ? 'التحويل من:' : 'Scale Out Of:'}</span>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={calcTargetOutOf}
                      onChange={(e) => setCalcTargetOutOf(Math.max(1, Number(e.target.value) || 100))}
                      className="w-16 rounded border border-slate-300 bg-white px-2 py-0.5 text-center font-mono-num text-xs"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const rows = calcRows.map((r) => ({
                        [lang === 'ar' ? 'الطالب' : 'Student']: r.student.full_name,
                        [lang === 'ar' ? 'التقييمات المشمولة' : 'Assessments Included']: r.itemsCount,
                        [lang === 'ar' ? 'المجموع الخام' : 'Raw Total']: r.rawMax > 0 ? `${r.rawSum}/${r.rawMax}` : '',
                        [lang === 'ar' ? 'المتوسط المجمع %' : 'Combined Avg %']: r.avgPct !== null ? Math.round(r.avgPct) : '',
                        [`${lang === 'ar' ? 'المكافئة' : 'Equivalent'} (/${calcTargetOutOf})`]: r.eqMark ?? '',
                      }));
                      exportJsonToExcel(
                        rows,
                        'Equivalent Marks',
                        `equivalent-marks-out-of-${calcTargetOutOf}.xlsx`,
                      );
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" /> {lang === 'ar' ? 'تصدير إكسل' : 'Export Excel'}
                  </button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <p className="mb-2 text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'تضمين الاختبارات' : 'Include Quizzes'}
                  </p>
                  {quizzes.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      {lang === 'ar' ? 'لم يتم إنشاء اختبارات بعد.' : 'No quizzes created yet.'}
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-3">
                      {quizzes.map((qz) => {
                        const checked = calcQuizIds.includes(qz.id);
                        return (
                          <label key={qz.id} className="inline-flex items-center gap-1.5 text-xs text-slate-800 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setCalcQuizIds((prev) =>
                                  checked ? prev.filter((id) => id !== qz.id) : [...prev, qz.id],
                                )
                              }
                            />
                            <span dir="auto">
                              {qz.title} (/{qz.max_mark})
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <p className="mb-2 text-xs font-semibold text-slate-700">
                    {lang === 'ar'
                      ? 'تضمين السلوك / المشاركة / المعايير المخصصة'
                      : 'Include Behavior / Participation / Custom Criteria'}
                  </p>
                  {recordedCriteriaNames.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      {lang === 'ar'
                        ? 'سجّل درجات المعايير في تبويب السلوك والمتغيرات المخصصة لتضمينها هنا.'
                        : 'Record criteria marks in the Behavior & Custom Variables tab to include them here.'}
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-3">
                      {recordedCriteriaNames.map((crit) => {
                        const checked = calcCriteriaNames.includes(crit);
                        return (
                          <label key={crit} className="inline-flex items-center gap-1.5 text-xs text-slate-800 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setCalcCriteriaNames((prev) =>
                                  checked ? prev.filter((c) => c !== crit) : [...prev, crit],
                                )
                              }
                            />
                            <span>{getCriterionLabel(crit, lang)}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] border-collapse text-start text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'الطالب' : 'Student'}</th>
                      <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'العناصر المسجلة' : 'Items Recorded'}</th>
                      <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'المجموع الخام' : 'Raw Sum'}</th>
                      <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'النسبة المجمعة %' : 'Combined %'}</th>
                      <th className="px-3 py-2 whitespace-nowrap">
                        {lang === 'ar' ? `المكافئة /${calcTargetOutOf}` : `Equivalent /${calcTargetOutOf}`}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {calcRows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-3 py-6 text-center text-xs text-slate-500">
                          {lang === 'ar' ? 'لا يوجد طلاب في هذا الاختيار.' : 'No students found for this selection.'}
                        </td>
                      </tr>
                    ) : (
                      calcRows.map((r) => (
                        <tr key={r.student.id}>
                          <td className="px-3 py-2 font-medium text-slate-900">{r.student.full_name}</td>
                          <td className="px-3 py-2 font-mono-num text-xs text-slate-600">{r.itemsCount}</td>
                          <td className="px-3 py-2 font-mono-num text-xs text-slate-600">
                            {r.rawMax > 0 ? `${r.rawSum} / ${r.rawMax}` : '—'}
                          </td>
                          <td className="px-3 py-2 font-mono-num text-xs font-semibold text-slate-700">
                            {r.avgPct !== null ? `${Math.round(r.avgPct)}%` : '—'}
                          </td>
                          <td className="px-3 py-2 font-mono-num text-sm font-bold text-teal-700">
                            {r.eqMark !== null ? `${r.eqMark} / ${calcTargetOutOf}` : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </CollapsibleSection>
          </div>
        )}

        {marksTab === 'criteria' && (
          <div className="space-y-6">
            {canAdd && (
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 min-w-0">
                <div className="flex-1 min-w-[min(100%,240px)]">
                  <h3 className="text-base font-bold text-slate-900 break-words">
                    {lang === 'ar'
                      ? 'تسجيل درجات السلوك والمشاركة والمتغيرات المخصصة'
                      : 'Record Behavior, Participation & Custom Variable Marks'}
                  </h3>
                  <p className="text-xs text-slate-500 break-words">
                    {lang === 'ar'
                      ? 'اختر متغيراً جاهزاً أو حدد معياراً مخصصاً. تدخل جميع الدرجات تلقائياً في تشخيص الطالب وتقاريره.'
                      : 'Choose a preset variable or define your own custom criterion. All saved marks automatically factor into student diagnostics and reports.'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={savingEvals}
                  onClick={handleSaveEvaluations}
                  className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {savingEvals
                    ? lang === 'ar' ? 'جاري الحفظ…' : 'Saving…'
                    : lang === 'ar' ? 'حفظ درجات المعايير' : 'Save Criteria Marks'}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'المتغير / المعيار' : 'Variable / Criterion'}
                  </label>
                  <select
                    value={evalCriterionChoice}
                    onChange={(e) => setEvalCriterionChoice(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {availableCriteriaNames.map((name) => (
                      <option key={name} value={name}>
                        {getCriterionLabel(name, lang)}
                      </option>
                    ))}
                    <option value="__custom__">{lang === 'ar' ? '+ متغير مخصص…' : '+ Custom Variable…'}</option>
                  </select>
                </div>

                {evalCriterionChoice === '__custom__' && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {lang === 'ar' ? 'اسم المتغير المخصص' : 'Custom Variable Name'}
                    </label>
                    <input
                      type="text"
                      dir="auto"
                      placeholder={lang === 'ar' ? 'مثال: السلامة المخبرية، العرض التقديمي' : 'e.g. Lab Safety, Presentation'}
                      value={evalCustomCriterion}
                      onChange={(e) => setEvalCustomCriterion(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'التاريخ' : 'Date'}
                  </label>
                  <input
                    type="date"
                    value={evalDate}
                    onChange={(e) => setEvalDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'الدرجة العظمى' : 'Max Mark'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    step={0.5}
                    value={evalMaxScore}
                    onChange={(e) => setEvalMaxScore(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num"
                  />
                </div>

                {yearGroupOptions.length > 0 && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {lang === 'ar' ? 'تصفية الصف الدراسي' : 'Filter Year Group'}
                    </label>
                    <select
                      value={evalYearGroup}
                      onChange={(e) => {
                        setEvalYearGroup(e.target.value);
                        setEvalClassId('');
                      }}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="">{lang === 'ar' ? 'كل الصفوف الدراسية' : 'All Year Groups'}</option>
                      {yearGroupOptions.map((yg) => (
                        <option key={yg} value={yg}>
                          {yg}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'تصفية الفصل' : 'Filter Class'}
                  </label>
                  <select
                    value={evalClassId}
                    onChange={(e) => setEvalClassId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">{lang === 'ar' ? 'كل الفصول' : 'All Classes'}</option>
                    {classes
                      .filter((c) => !evalYearGroup || (c.year_group || '').trim() === evalYearGroup)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] border-collapse text-start text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'الطالب' : 'Student'}</th>
                      <th className="px-3 py-2 whitespace-nowrap">
                        {activeCriterionName ? getCriterionLabel(activeCriterionName, lang) : (lang === 'ar' ? 'المعيار' : 'Criterion')} /{evalMaxScore}
                      </th>
                      <th className="px-3 py-2 whitespace-nowrap">%</th>
                      <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'ملاحظة' : 'Note'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {evalTargetStudents.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-6 text-center text-xs text-slate-500">
                          {lang === 'ar' ? 'لم يتم العثور على طلاب.' : 'No students found.'}
                        </td>
                      </tr>
                    ) : (
                      evalTargetStudents.map((s) => {
                        const d = evalDrafts[s.id] || { score: '', note: '' };
                        const n = Number(d.score);
                        const valid = d.score !== '' && n >= 0 && n <= evalMaxScore;
                        const evalLocked = readOnly && addOnly && savedEvalStudentIds.has(s.id);
                        return (
                          <tr key={s.id}>
                            <td className="px-3 py-2.5 font-medium text-slate-900">{s.full_name}</td>
                            <td className="px-3 py-2.5">
                              <input
                                type="number"
                                min={0}
                                max={evalMaxScore}
                                step={0.5}
                                disabled={evalLocked}
                                value={d.score}
                                onChange={(e) =>
                                  setEvalDrafts((prev) => ({
                                    ...prev,
                                    [s.id]: { ...d, score: e.target.value },
                                  }))
                                }
                                className="w-24 rounded-lg border border-slate-300 px-2.5 py-1.5 text-center font-mono-num text-sm disabled:bg-slate-50"
                              />
                            </td>
                            <td className="px-3 py-2.5 font-mono-num text-xs font-semibold text-slate-700">
                              {valid && evalMaxScore > 0 ? `${Math.round((n / evalMaxScore) * 100)}%` : '—'}
                            </td>
                            <td className="px-3 py-2.5">
                              <input
                                type="text"
                                dir="auto"
                                disabled={evalLocked}
                                placeholder={lang === 'ar' ? 'ملاحظة أو سياق' : 'Observation or context'}
                                value={d.note}
                                onChange={(e) =>
                                  setEvalDrafts((prev) => ({
                                    ...prev,
                                    [s.id]: { ...d, note: e.target.value },
                                  }))
                                }
                                className="w-full min-w-[160px] rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                              />
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              </div>
            )}

            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold text-slate-900">
                  {lang === 'ar' ? 'سجل درجات المعايير المحفوظة' : 'Saved Criteria Marks History'}
                </h3>
                <select
                  value={evalFilterStudentId}
                  onChange={(e) => setEvalFilterStudentId(e.target.value)}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                >
                  <option value="all">{lang === 'ar' ? 'كل الطلاب' : 'All Students'}</option>
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name}
                    </option>
                  ))}
                </select>
              </div>
              {filteredEvaluations.length === 0 ? (
                <p className="text-xs text-slate-500">
                  {lang === 'ar'
                    ? 'لم يتم تسجيل درجات للسلوك أو المعايير المخصصة بعد.'
                    : 'No behavior or custom criteria marks recorded yet.'}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] border-collapse text-start text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                        <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'التاريخ' : 'Date'}</th>
                        <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'الطالب' : 'Student'}</th>
                        <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'المتغير' : 'Variable'}</th>
                        <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'الدرجة' : 'Score'}</th>
                        <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'ملاحظة' : 'Note'}</th>
                        <th className="px-3 py-2"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredEvaluations.map((ev) => {
                        const studentName = students.find((s) => s.id === ev.student_id)?.full_name || (lang === 'ar' ? 'طالب' : 'Student');
                        return (
                          <tr key={ev.id}>
                            <td className="px-3 py-2 font-mono-num text-slate-500">{ev.date}</td>
                            <td className="px-3 py-2 font-semibold text-slate-900">{studentName}</td>
                            <td className="px-3 py-2 font-medium text-teal-800">{getCriterionLabel(ev.criterion, lang)}</td>
                            <td className="px-3 py-2 font-mono-num font-bold">
                              {ev.score}/{ev.max_score} ({Math.round((ev.score / ev.max_score) * 100)}%)
                            </td>
                            <td dir="auto" className="px-3 py-2 text-slate-600">{ev.note || '—'}</td>
                            <td className="px-3 py-2 text-end">
                              {!readOnly && (isLeader || ev.teacher_id === currentUser.id) && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await apiRequest(`/api/student-evaluations/${ev.id}`, { method: 'DELETE' });
                                    onNotify(lang === 'ar' ? 'تم حذف التقييم.' : 'Entry removed.', 'info');
                                    await loadQuizzesAndExtras();
                                  }}
                                  className="font-semibold text-rose-600 hover:underline cursor-pointer"
                                >
                                  {lang === 'ar' ? 'حذف' : 'Delete'}
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {marksTab === 'notes' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {canAdd && (
              <form
                onSubmit={handleCreateNote}
                className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 min-w-0 lg:col-span-5"
              >
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900 break-words">
                    {lang === 'ar' ? 'كتابة ملاحظة طالب مؤرخة' : 'Write Dated Student Note'}
                  </h3>
                  <p className="text-xs text-slate-500 break-words">
                    {lang === 'ar'
                      ? 'تُحفظ الملاحظات حسب التاريخ وتُدرج تلقائياً في تقارير الطالب وملخصات الذكاء الاصطناعي.'
                      : 'Notes are saved by date and automatically considered in student report cards and AI summaries.'}
                  </p>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'الطالب' : 'Student'}
                  </label>
                  <select
                    required
                    value={noteStudentId}
                    onChange={(e) => setNoteStudentId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">{lang === 'ar' ? 'اختر طالباً…' : 'Select student…'}</option>
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name} ({s.username || (lang === 'ar' ? 'بانتظار الدخول' : 'pending login')})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {lang === 'ar' ? 'التاريخ' : 'Date'}
                    </label>
                    <input
                      type="date"
                      required
                      value={noteDate}
                      onChange={(e) => setNoteDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {lang === 'ar' ? 'التصنيف' : 'Category'}
                    </label>
                    <select
                      value={noteCategory}
                      onChange={(e) => setNoteCategory(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      {NOTE_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {getNoteCategoryLabel(cat, lang)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'ملاحظة المعلم' : 'Teacher Note'}
                  </label>
                  <textarea
                    rows={4}
                    dir="auto"
                    required
                    placeholder={lang === 'ar'
                      ? 'اكتب ملاحظات عن أداء الفصل أو التركيز أو السلوك أو متابعة ولي الأمر…'
                      : 'Write observations about classwork, focus, behavior, or parent follow-up…'}
                    value={noteBody}
                    onChange={(e) => setNoteBody(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingNote}
                  className="w-full rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                >
                  {savingNote
                    ? lang === 'ar' ? 'جاري حفظ الملاحظة…' : 'Saving Note…'
                    : lang === 'ar' ? 'حفظ الملاحظة بالتاريخ' : 'Save Note by Date'}
                </button>
              </form>
            )}

            <div className={`rounded-xl border border-slate-200 bg-white p-4 sm:p-5 min-w-0 space-y-4 ${canAdd ? 'lg:col-span-7' : 'lg:col-span-12'}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold text-slate-900">
                  {lang === 'ar' ? `ملاحظات الطلاب المحفوظة (${filteredNotes.length})` : `Saved Student Notes (${filteredNotes.length})`}
                </h3>
                <select
                  value={noteFilterStudentId}
                  onChange={(e) => setNoteFilterStudentId(e.target.value)}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                >
                  <option value="all">{lang === 'ar' ? 'كل الطلاب' : 'All Students'}</option>
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name}
                    </option>
                  ))}
                </select>
              </div>
              {filteredNotes.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  {lang === 'ar' ? 'لا توجد ملاحظات مؤرخة محفوظة بعد.' : 'No dated notes saved yet.'}
                </p>
              ) : (
                <div className="space-y-3 max-h-[520px] overflow-y-auto">
                  {filteredNotes.map((n) => {
                    const stName = students.find((s) => s.id === n.student_id)?.full_name || (lang === 'ar' ? 'طالب' : 'Student');
                    return (
                      <div key={n.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-bold text-slate-900 tabular-nums">
                            {stName} · {n.date} · <span className="text-teal-700">{getNoteCategoryLabel(n.category, lang)}</span>
                          </p>
                          {!readOnly && (isLeader || n.teacher_id === currentUser.id) && (
                            <button
                              type="button"
                              onClick={async () => {
                                await apiRequest(`/api/student-notes/${n.id}`, { method: 'DELETE' });
                                onNotify(lang === 'ar' ? 'تم حذف الملاحظة.' : 'Note deleted.', 'info');
                                await loadQuizzesAndExtras();
                              }}
                              className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                            >
                              {lang === 'ar' ? 'حذف' : 'Delete'}
                            </button>
                          )}
                        </div>
                        <p dir="auto" className="text-sm text-slate-700 break-words">{n.note}</p>
                        {n.teacher_name && (
                          <p className="text-[11px] text-slate-400">
                            {lang === 'ar' ? `سُجلت بواسطة ${n.teacher_name}` : `Recorded by ${n.teacher_name}`}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* AI Grading Modal */}
        {aiGradeStudentId && selectedQuiz && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
            <form
              onSubmit={handleAiGradeSubmit}
              className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-6 shadow-2xl"
            >
              <h3 className="text-lg font-bold text-slate-900 break-words">
                {lang === 'ar' ? 'التصحيح الذكي حسب المعيار' : 'AI Rubric Grading'} — {students.find((s) => s.id === aiGradeStudentId)?.full_name}
              </h3>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {lang === 'ar' ? 'معيار التصحيح / الحل النموذجي (اختياري)' : 'Rubric / Expected Solution (optional)'}
                </label>
                <input
                  type="text"
                  dir="auto"
                  placeholder={lang === 'ar' ? 'مثال: الدرجة الكاملة عند توضيح خطوات الحل' : 'e.g. Full marks for showing 180 - (55 + 65) = 60'}
                  value={aiRubric}
                  onChange={(e) => setAiRubric(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {lang === 'ar' ? 'إجابة الطالب المكتوبة / خطوات الحل' : "Student's Written Response / Workings"}
                </label>
                <textarea
                  rows={4}
                  dir="auto"
                  required
                  placeholder={lang === 'ar' ? 'الصق أو اكتب إجابة الطالب هنا…' : "Paste or type the student's solution…"}
                  value={aiWorkText}
                  onChange={(e) => setAiWorkText(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAiGradeStudentId(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={aiGrading}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  {aiGrading
                    ? lang === 'ar' ? 'جاري التصحيح بالذكاء الاصطناعي…' : 'Grading with AI…'
                    : lang === 'ar' ? `تقدير الدرجة من ${selectedQuiz.max_mark}` : `Grade out of ${selectedQuiz.max_mark}`}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // --- FULL PRINTABLE REPORT CARD (Teacher detail OR Parent/Student view) ---
  if (activeReport || mode === 'parent-progress') {
    const linkedChildren =
      currentUser.role === 'parent'
        ? users.filter((u) => currentUser.child_ids?.includes(u.id))
        : [];

    if (!activeReport) {
      return (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
          <h2 className="text-xl font-bold text-slate-900">
            {lang === 'ar' ? 'تقرير التقدم والدرجات للطالب' : 'Student Progress & Grade Report'}
          </h2>
          <p className="mt-2 text-sm text-slate-600 break-words">
            {currentUser.role === 'parent'
              ? lang === 'ar'
                ? 'لا يوجد طالب مرتبط بحساب ولي الأمر بعد. اطلب من معلم ابنك ربط اسم المستخدم الخاص به.'
                : 'No student linked to your parent account yet. Ask your child’s teacher to link their username or use your profile.'
              : lang === 'ar'
                ? 'جاري تحميل التقرير…'
                : 'Loading your report…'}
          </p>
        </div>
      );
    }

    const acc =
      activeReport.totals.attempts > 0
        ? Math.round((activeReport.totals.correct / activeReport.totals.attempts) * 100)
        : null;
    const quizAvg =
      activeReport.quizzes.length > 0
        ? Math.round(activeReport.quizzes.reduce((s, q) => s + q.pct, 0) / activeReport.quizzes.length)
        : null;
    const evalAvg =
      activeReport.evaluation_summary?.avg_pct !== null && activeReport.evaluation_summary?.avg_pct !== undefined
        ? Math.round(activeReport.evaluation_summary.avg_pct)
        : null;
    const diagnosis = buildDiagnosis(activeReport, lang);
    const maxWk = Math.max(1, ...activeReport.weekly.map((w) => w.attempts));
    const rptEqTarget = reportEqOutOf && Number(reportEqOutOf) > 0 ? Number(reportEqOutOf) : null;

    return (
      <div id="student-report-panel" className="space-y-6">
        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {mode === 'reports' && (
              <button
                type="button"
                onClick={() => setActiveReport(null)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
                {lang === 'ar' ? 'العودة لكل الطلاب' : 'Back to All Students'}
              </button>
            )}
            {linkedChildren.length > 1 && (
              <select
                value={activeReport.student.id}
                onChange={(e) => openStudentReport(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
              >
                {linkedChildren.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.full_name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {canAdd && (
              <button
                type="button"
                disabled={aiCommentLoading}
                onClick={handleGenerateAiComment}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {aiCommentLoading
                  ? lang === 'ar' ? 'جاري كتابة التقرير…' : 'Writing Report Summary…'
                  : lang === 'ar' ? 'توليد تقييم الذكاء الاصطناعي' : 'Generate AI Report Narrative'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                document.body.classList.add('print-report');
                window.print();
                setTimeout(() => document.body.classList.remove('print-report'), 500);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              {lang === 'ar' ? 'طباعة / حفظ PDF' : 'Print / Save PDF'}
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <p className="text-xs font-semibold text-blue-700">
                {lang === 'ar' ? 'تقرير التقدم والدرجات التلقائي' : 'Automated Progress & Grade Report'}
              </p>
              <h2 dir="auto" className="mt-0.5 text-2xl font-bold text-slate-900">{activeReport.student.full_name}</h2>
              <p className="text-xs text-slate-500">
                {activeReport.student.username} · {activeReport.student.class_name || (lang === 'ar' ? 'فصل عام' : 'General Class')} ·{' '}
                {activeReport.student.school_name || (lang === 'ar' ? 'المدرسة' : 'School')}
              </p>
            </div>
            <div className="text-end text-xs text-slate-500">
              {lang === 'ar' ? 'تاريخ التقرير' : 'Report Date'}
              <p className="font-semibold text-slate-900">{new Date().toLocaleDateString()}</p>
            </div>
          </div>

          {/* 6 KPI Summary */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-xl bg-slate-50 p-3 text-center">
              <p className="font-mono-num text-xl font-bold text-slate-900">
                {acc !== null ? `${acc}%` : '—'}
              </p>
              <p className="text-xs text-slate-500">{lang === 'ar' ? 'الدقة الإلكترونية' : 'Online Accuracy'}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 text-center">
              <p className="font-mono-num text-xl font-bold text-slate-900">
                {activeReport.totals.distinct_solved}/{activeReport.totals.distinct_attempted}
              </p>
              <p className="text-xs text-slate-500">{lang === 'ar' ? 'الأسئلة المحلولة' : 'Questions Solved'}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 text-center">
              <p className="font-mono-num text-xl font-bold text-blue-700">
                {quizAvg !== null ? `${quizAvg}%` : '—'}
              </p>
              <p className="text-xs text-slate-500">{lang === 'ar' ? 'متوسط الاختبارات' : 'Quiz Average'}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 text-center">
              <p className="font-mono-num text-xl font-bold text-teal-700">
                {evalAvg !== null ? `${evalAvg}%` : '—'}
              </p>
              <p className="text-xs text-slate-500">{lang === 'ar' ? 'السلوك والمعايير' : 'Behavior & Criteria'}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 text-center">
              <p className="font-mono-num text-xl font-bold text-emerald-700">
                {activeReport.attendance.rate !== null ? `${Math.round(activeReport.attendance.rate)}%` : '—'}
              </p>
              <p className="text-xs text-slate-500">{lang === 'ar' ? 'نسبة الحضور' : 'Attendance Rate'}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 text-center">
              <p className="font-mono-num text-xl font-bold text-amber-600">{activeReport.student.score}</p>
              <p className="text-xs text-slate-500">{lang === 'ar' ? 'نقاط الساحة' : 'Arena Points'}</p>
            </div>
          </div>

          {aiComment && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-blue-900 break-words">
                  {lang === 'ar' ? 'التقييم السردي المخصص بالذكاء الاصطناعي' : 'AI Personalized Teacher Narrative'}
                </p>
                {aiComment.cached && (
                  <span className="text-[11px] font-medium text-slate-500">
                    {lang === 'ar' ? 'آخر تقييم محفوظ' : 'Last saved reply'}
                    {aiComment.cached_at ? ` · ${new Date(aiComment.cached_at).toLocaleDateString()}` : ''}
                  </span>
                )}
              </div>
              <p dir="auto" className="text-sm leading-relaxed text-slate-800 break-words">{aiComment.summary}</p>
              <p dir="auto" className="text-xs text-slate-600 break-words">
                <strong>{lang === 'ar' ? 'نصيحة للمنزل:' : 'Home Tip:'}</strong> {aiComment.parentTip}
              </p>
            </div>
          )}

          {/* Automated Diagnosis */}
          <div className="min-w-0">
            <h3 className="mb-2 text-base font-bold text-slate-900">
              {lang === 'ar' ? 'ملخص التشخيص' : 'Diagnostic Summary'}
            </h3>
            <div className="space-y-2">
              {diagnosis.map((d, i) => (
                <div
                  key={i}
                  className={`rounded-lg border px-3.5 py-2.5 text-sm break-words ${
                    d.tone === 'good'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : d.tone === 'bad'
                        ? 'border-rose-200 bg-rose-50 text-rose-900'
                        : d.tone === 'warn'
                          ? 'border-amber-200 bg-amber-50 text-amber-900'
                          : 'border-blue-200 bg-blue-50 text-blue-900'
                  }`}
                >
                  {d.text}
                </div>
              ))}
            </div>
          </div>

          {/* 8-Week Activity */}
          <div>
            <h3 className="mb-2 text-base font-bold text-slate-900">
              {lang === 'ar' ? 'نشاط التدريب خلال 8 أسابيع' : '8-Week Practice Activity'}
            </h3>
            <div dir="ltr" className="flex h-28 items-end gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
              {activeReport.weekly.map((w) => {
                const h = Math.max(8, Math.round((w.attempts / maxWk) * 72));
                const corrPct = w.attempts > 0 ? Math.round((w.correct / w.attempts) * 100) : 0;
                return (
                  <div key={w.week} className="flex flex-1 flex-col items-center gap-1 text-[11px] text-slate-500">
                    <span className="font-mono-num">{w.attempts}</span>
                    <div
                      className="flex w-full max-w-[40px] items-end overflow-hidden rounded-t bg-rose-200"
                      style={{ height: `${h}px` }}
                    >
                      <div className="w-full bg-emerald-500" style={{ height: `${corrPct}%` }} />
                    </div>
                    <span>{w.week.slice(5)}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* By Topic */}
          <div>
            <h3 className="mb-2 text-base font-bold text-slate-900">
              {lang === 'ar' ? 'التفصيل حسب الموضوع' : 'Topic Breakdown'}
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] border-collapse text-start text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'الموضوع' : 'Topic'}</th>
                    <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'المحاولات' : 'Attempts'}</th>
                    <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'الدقة' : 'Accuracy'}</th>
                    <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'المحلول' : 'Solved'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeReport.topics.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-3 py-4 text-xs text-slate-500">
                        {lang === 'ar' ? 'لا توجد محاولات في المواضيع بعد.' : 'No topic attempts yet.'}
                      </td>
                    </tr>
                  ) : (
                    activeReport.topics.map((t) => (
                      <tr key={t.id}>
                        <td className="px-3 py-2 font-medium">
                          {t.icon} {t.name}
                        </td>
                        <td className="px-3 py-2 font-mono-num">{t.attempts}</td>
                        <td className="px-3 py-2 font-mono-num font-semibold">
                          {Math.round((t.correct / t.attempts) * 100)}%
                        </td>
                        <td className="px-3 py-2 font-mono-num">
                          {t.distinct_solved}/{t.distinct_attempted}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Quiz Marks with Equivalent Scaling */}
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900">
                {lang === 'ar' ? 'درجات الاختبارات المسجلة' : 'Recorded Quiz Marks'}
              </h3>
              <label className="no-print inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700">
                <span>{lang === 'ar' ? 'عرض المعادل من /' : 'Show Equivalent /'}</span>
                <select
                  value={reportEqOutOf}
                  onChange={(e) => setReportEqOutOf(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-2 py-0.5 text-xs"
                >
                  <option value="">{lang === 'ar' ? 'الأصلي فقط' : 'Original Only'}</option>
                  <option value="10">10</option>
                  <option value="20">20</option>
                  <option value="50">50</option>
                  <option value="100">100</option>
                </select>
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] border-collapse text-start text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'الاختبار' : 'Quiz'}</th>
                    <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'التاريخ' : 'Date'}</th>
                    <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'الدرجة' : 'Mark'}</th>
                    <th className="px-3 py-2 whitespace-nowrap">%</th>
                    {rptEqTarget && (
                      <th className="px-3 py-2 whitespace-nowrap">
                        {lang === 'ar' ? `المعادل /${rptEqTarget}` : `Equivalent /${rptEqTarget}`}
                      </th>
                    )}
                    <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'متوسط الفصل' : 'Class Avg'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeReport.quizzes.length === 0 ? (
                    <tr>
                      <td colSpan={rptEqTarget ? 6 : 5} className="px-3 py-4 text-xs text-slate-500">
                        {lang === 'ar' ? 'لا توجد درجات اختبارات مسجلة بعد.' : 'No quiz marks recorded yet.'}
                      </td>
                    </tr>
                  ) : (
                    activeReport.quizzes.map((q) => (
                      <tr key={q.id}>
                        <td dir="auto" className="px-3 py-2 font-medium">{q.title}</td>
                        <td className="px-3 py-2 text-xs text-slate-500 tabular-nums">{q.quiz_date}</td>
                        <td className="px-3 py-2 font-mono-num">
                          {q.mark}/{q.max_mark}
                        </td>
                        <td className="px-3 py-2 font-mono-num font-bold">{Math.round(q.pct)}%</td>
                        {rptEqTarget && (
                          <td className="px-3 py-2 font-mono-num font-bold text-teal-700">
                            {roundToOne((q.pct / 100) * rptEqTarget)} / {rptEqTarget}
                          </td>
                        )}
                        <td className="px-3 py-2 font-mono-num text-slate-600">
                          {q.class_avg_pct !== null ? `${Math.round(q.class_avg_pct)}%` : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Behavior, Participation & Custom Criteria Marks */}
          <div>
            <h3 className="mb-2 text-base font-bold text-slate-900">
              {lang === 'ar' ? 'السلوك والمشاركة ومعايير المعلم' : 'Behavior, Participation & Teacher Criteria'}
            </h3>
            {(!activeReport.evaluation_summary || activeReport.evaluation_summary.by_criterion.length === 0) ? (
              <p className="text-xs text-slate-500">
                {lang === 'ar'
                  ? 'لا توجد درجات سلوك أو مشاركة أو معايير خاصة مسجلة بعد.'
                  : 'No behavior, participation, or custom criteria marks recorded yet.'}
              </p>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {activeReport.evaluation_summary.by_criterion.map((c) => (
                    <div key={c.criterion} className="rounded-xl border border-slate-200 bg-slate-50 p-3 min-w-0">
                      <p className="text-xs font-semibold text-slate-600 break-words">
                        {getCriterionLabel(c.criterion, lang)}
                      </p>
                      <p className="mt-1 font-mono-num text-lg font-bold text-teal-700">
                        {Math.round(c.avg_pct)}%
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {lang === 'ar'
                          ? `الأحدث ${c.latest_score}/${c.latest_max} · ${c.count} تقييم`
                          : `Latest ${c.latest_score}/${c.latest_max} · ${c.count} entry(s)`}
                      </p>
                    </div>
                  ))}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] border-collapse text-start text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                        <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'التاريخ' : 'Date'}</th>
                        <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'المعيار' : 'Variable'}</th>
                        <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'الدرجة' : 'Score'}</th>
                        <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'ملاحظة المعلم' : 'Teacher Note'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeReport.evaluations.map((ev) => (
                        <tr key={ev.id}>
                          <td className="px-3 py-2 font-mono-num text-slate-500">{ev.date}</td>
                          <td className="px-3 py-2 font-semibold text-slate-900">
                            {getCriterionLabel(ev.criterion, lang)}
                          </td>
                          <td className="px-3 py-2 font-mono-num font-bold text-teal-700">
                            {ev.score}/{ev.max_score} ({Math.round(ev.pct)}%)
                          </td>
                          <td dir="auto" className="px-3 py-2 text-slate-600 break-words">{ev.note || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* Dated Teacher Notes */}
          <div>
            <h3 className="mb-2 text-base font-bold text-slate-900">
              {lang === 'ar' ? 'ملاحظات المعلم المؤرخة' : 'Dated Teacher Notes'}
            </h3>
            {(!activeReport.notes || activeReport.notes.length === 0) ? (
              <p className="text-xs text-slate-500">
                {lang === 'ar' ? 'لا توجد ملاحظات مؤرخة مسجلة بعد.' : 'No dated teacher notes recorded yet.'}
              </p>
            ) : (
              <div className="space-y-2">
                {activeReport.notes.map((n) => (
                  <div key={n.id} className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm min-w-0">
                    <p className="text-xs font-bold text-slate-700 tabular-nums">
                      {n.date} · {getNoteCategoryLabel(n.category, lang)}
                      {n.teacher_name ? ` · ${n.teacher_name}` : ''}
                    </p>
                    <p dir="auto" className="mt-0.5 text-slate-800 break-words">{n.note}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- TEACHER / ADMIN REPORTS OVERVIEW ---
  const baseRows = diagRows.filter((r) => {
    const stu = students.find((s) => s.id === r.student_id);
    if (reportYearGroup !== 'all') {
      const yg = stu ? getStudentYearGroup(stu) : '';
      if (yg !== reportYearGroup) return false;
    }
    if (reportClassId !== 'all') {
      const clsId = stu?.class_id || classes.find((c) => c.name === r.class_name)?.id;
      if (clsId !== reportClassId) return false;
    }
    return true;
  });

  const filteredRows = baseRows.filter(
    (r) =>
      !reportSearch.trim() ||
      r.full_name.toLowerCase().includes(reportSearch.trim().toLowerCase()) ||
      (r.username || '').toLowerCase().includes(reportSearch.trim().toLowerCase()),
  );
  const totalAttempts = baseRows.reduce((s, r) => s + r.attempts, 0);
  const totalCorrect = baseRows.reduce((s, r) => s + r.correct_attempts, 0);
  const quizRows = baseRows.filter((r) => r.quiz_avg_pct !== null);
  const supportCount = baseRows.filter((r) => classifyStudent(r, lang).key === 'support').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 min-w-0">
        <div className="flex-1 min-w-[min(100%,240px)]">
          <h2 className="text-2xl font-bold text-slate-900 break-words">
            {lang === 'ar' ? 'التقارير والتشخيصات التلقائية' : 'Automated Reports & Diagnostics'}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600 break-words">
            {lang === 'ar'
              ? 'تابع دقة الفصل والحضور ومتوسط الاختبارات ودرجات السلوك والمعايير وملاحظات المعلم المؤرخة في كل بطاقة تقرير.'
              : 'Track class accuracy, attendance, quiz averages, behavior & criteria marks, and dated teacher notes on every report card.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            const rows = filteredRows.map((r) => ({
              [lang === 'ar' ? 'الطالب' : 'Student']: r.full_name,
              [lang === 'ar' ? 'اسم المستخدم' : 'Username']: r.username || '',
              [lang === 'ar' ? 'الفصل' : 'Class']: r.class_name || '',
              [lang === 'ar' ? 'المحاولات' : 'Attempts']: r.attempts,
              [lang === 'ar' ? 'نسبة الدقة' : 'Accuracy %']: r.attempts ? Math.round((r.correct_attempts / r.attempts) * 100) : '',
              [lang === 'ar' ? 'متوسط الاختبارات %' : 'Quiz Avg %']: r.quiz_avg_pct !== null ? Math.round(r.quiz_avg_pct) : '',
              [lang === 'ar' ? 'متوسط المعايير %' : 'Criteria Avg %']: r.evaluation_avg_pct !== null ? Math.round(r.evaluation_avg_pct) : '',
              [lang === 'ar' ? 'نسبة الحضور %' : 'Attendance %']: r.attendance_rate !== null ? Math.round(r.attendance_rate) : '',
              [lang === 'ar' ? 'ملاحظات المعلم' : 'Teacher Notes']: r.notes_count || 0,
              [lang === 'ar' ? 'الحالة' : 'Status']: classifyStudent(r, lang).label,
            }));
            exportJsonToExcel(
              rows,
              lang === 'ar' ? 'التشخيصات' : 'Diagnostics',
              `class-diagnostics-${new Date().toISOString().slice(0, 10)}.xlsx`,
            );
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
        >
          <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
          {lang === 'ar' ? 'تصدير Excel' : 'Export Excel'}
        </button>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">{lang === 'ar' ? 'الطلاب' : 'Students'}</p>
          <p className="mt-1 font-mono-num text-2xl font-bold text-slate-900">{baseRows.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">{lang === 'ar' ? 'الدقة الإلكترونية' : 'Online Accuracy'}</p>
          <p className="mt-1 font-mono-num text-2xl font-bold text-blue-700">
            {totalAttempts ? `${Math.round((totalCorrect / totalAttempts) * 100)}%` : '—'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">{lang === 'ar' ? 'متوسط الاختبارات' : 'Quiz Average'}</p>
          <p className="mt-1 font-mono-num text-2xl font-bold text-amber-600">
            {quizRows.length
              ? `${Math.round(quizRows.reduce((s, r) => s + (r.quiz_avg_pct || 0), 0) / quizRows.length)}%`
              : '—'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">{lang === 'ar' ? 'يحتاجون لدعم' : 'Need Support'}</p>
          <p className="mt-1 font-mono-num text-2xl font-bold text-rose-600">{supportCount}</p>
        </div>
      </div>

      {/* Topic Accuracy Bars */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="mb-3 text-base font-bold text-slate-900">
          {lang === 'ar' ? 'أداء الفصل حسب الموضوع' : 'Class Performance by Topic'}
        </h3>
        {diagTopics.length === 0 ? (
          <p className="text-sm text-slate-500">
            {lang === 'ar' ? 'لا توجد محاولات مسجلة في المواضيع بعد.' : 'No topic attempts recorded yet.'}
          </p>
        ) : (
          <div className="space-y-3">
            {diagTopics.map((t) => {
              const pct = Math.round((t.correct_attempts / t.attempts) * 100);
              return (
                <div key={t.topic_id} className="grid grid-cols-1 items-center gap-3 sm:grid-cols-12">
                  <span className="text-sm font-semibold text-slate-800 sm:col-span-4 break-words">
                    {t.icon} {t.topic_name}
                  </span>
                  <div dir="ltr" className="h-2.5 overflow-hidden rounded-full bg-slate-200 sm:col-span-5">
                    <div
                      className={`h-full rounded-full ${
                        pct >= 80 ? 'bg-emerald-500' : pct >= 50 ? 'bg-amber-500' : 'bg-rose-500'
                      }`}
                      style={{ width: `${Math.max(4, pct)}%` }}
                    />
                  </div>
                  <span className="font-mono-num text-xs text-slate-600 sm:col-span-3 sm:text-end">
                    {lang === 'ar'
                      ? `${pct}% · ${t.attempts} محاولة · ${t.students_attempted} طالب`
                      : `${pct}% · ${t.attempts} tries · ${t.students_attempted} students`}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Students Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 min-w-0">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-bold text-slate-900">
            {lang === 'ar' ? 'تشخيصات الطلاب' : 'Student Diagnostics'}
          </h3>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {yearGroupOptions.length > 0 && (
              <select
                value={reportYearGroup}
                onChange={(e) => {
                  setReportYearGroup(e.target.value);
                  setReportClassId('all');
                }}
                aria-label={lang === 'ar' ? 'تصفية التقارير حسب المرحلة' : 'Filter reports by Year Group'}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
              >
                <option value="all">{lang === 'ar' ? 'كل المراحل الدراسية' : 'All Year Groups'}</option>
                {yearGroupOptions.map((yg) => (
                  <option key={yg} value={yg}>
                    {yg}
                  </option>
                ))}
              </select>
            )}
            <select
              value={reportClassId}
              onChange={(e) => setReportClassId(e.target.value)}
              aria-label={lang === 'ar' ? 'تصفية التقارير حسب الفصل' : 'Filter reports by Class'}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
            >
              <option value="all">{lang === 'ar' ? 'كل الفصول' : 'All Classes'}</option>
              {classes
                .filter((c) => reportYearGroup === 'all' || (c.year_group || '').trim() === reportYearGroup)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
            <input
              type="search"
              placeholder={lang === 'ar' ? 'ابحث عن طالب…' : 'Search student…'}
              value={reportSearch}
              onChange={(e) => setReportSearch(e.target.value)}
              className="flex-1 min-w-[140px] sm:w-52 rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-start text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'الطالب' : 'Student'}</th>
                <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'الفصل' : 'Class'}</th>
                <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'الدقة' : 'Accuracy'}</th>
                <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'متوسط الاختبار' : 'Quiz Avg'}</th>
                <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'متوسط المعايير' : 'Criteria Avg'}</th>
                <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'الحضور' : 'Attendance'}</th>
                <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'الملاحظات' : 'Notes'}</th>
                <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-3 py-6 text-center text-sm text-slate-500">
                    {lang === 'ar' ? 'لم يتم العثور على طلاب.' : 'No students found.'}
                  </td>
                </tr>
              ) : (
                filteredRows.map((r) => {
                  const st = classifyStudent(r, lang);
                  const acc = r.attempts ? Math.round((r.correct_attempts / r.attempts) * 100) : null;
                  return (
                    <tr key={r.student_id} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5 font-medium text-slate-900">
                        {r.full_name}
                        <span className="ms-2 text-xs text-slate-400" dir="ltr">{r.username}</span>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-600">{r.class_name || '—'}</td>
                      <td className="px-3 py-2.5 font-mono-num">{acc !== null ? `${acc}%` : '—'}</td>
                      <td className="px-3 py-2.5 font-mono-num">
                        {r.quiz_avg_pct !== null ? `${Math.round(r.quiz_avg_pct)}%` : '—'}
                      </td>
                      <td className="px-3 py-2.5 font-mono-num text-teal-700">
                        {r.evaluation_avg_pct !== null ? `${Math.round(r.evaluation_avg_pct)}%` : '—'}
                      </td>
                      <td className="px-3 py-2.5 font-mono-num">
                        {r.attendance_rate !== null ? `${Math.round(r.attendance_rate)}%` : '—'}
                      </td>
                      <td className="px-3 py-2.5 font-mono-num text-xs text-slate-600">
                        {r.notes_count || 0}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={`inline-block rounded-md border px-2 py-0.5 text-xs font-semibold ${st.tone}`}>
                          {st.label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-end">
                        <button
                          type="button"
                          onClick={() => openStudentReport(r.student_id)}
                          className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50 cursor-pointer"
                        >
                          {lang === 'ar' ? 'فتح التقرير' : 'Open Report'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
