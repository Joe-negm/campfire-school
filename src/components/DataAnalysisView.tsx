import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Check,
  Download,
  FileSpreadsheet,
  Filter,
  Layers,
  Plus,
  Save,
  Search,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { apiRequest } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { getAccessibleSubjectIds } from '../lib/hierarchy';
import { exportJsonToExcel } from '../lib/ranking';
import {
  CURRICULUM_STANDARDS_CATALOG,
  type CurriculumBoard,
  findCatalogStandard,
} from '../lib/standardsCatalog';
import type {
  Department,
  MathQuestion,
  Quiz,
  QuizSubmission,
  SchoolClass,
  StandardsAssessment,
  StandardsAssessmentCatalogItem,
  StandardsAssessmentPaper,
  StandardsAssessmentQuestion,
  Subject,
  UserProfile,
  YearGroupConfig,
} from '../types';

interface DataAnalysisViewProps {
  currentUser: UserProfile;
  classes: SchoolClass[];
  yearGroups?: YearGroupConfig[];
  departments: Department[];
  subjects: Subject[];
  users: UserProfile[];
  bankQuestions: MathQuestion[];
  realtimeTick: number;
  readOnly?: boolean;
  addOnly?: boolean;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

interface DraftQuestionRow {
  id: string;
  label: string;
  prompt: string;
  max_mark: number;
  paper_id: string;
  standards: string[];
  dropdownChoice: string;
}

function makeEmptyAnalysisQuestion(index: number, defaultPaperId = 'paper-1'): DraftQuestionRow {
  return {
    id: `saq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label: `Q${index + 1}`,
    prompt: '',
    max_mark: 5,
    paper_id: defaultPaperId,
    standards: [],
    dropdownChoice: '',
  };
}

function getMasteryLabel(pct: number, ar = false): { label: string; barCls: string; textCls: string } {
  if (pct >= 80) {
    return { label: ar ? 'متمكن' : 'Mastered', barCls: 'bg-emerald-600', textCls: 'text-emerald-700' };
  }
  if (pct >= 60) {
    return { label: ar ? 'قيد التطور' : 'Developing', barCls: 'bg-amber-500', textCls: 'text-amber-700' };
  }
  return { label: ar ? 'يحتاج دعماً' : 'Needs Support', barCls: 'bg-rose-600', textCls: 'text-rose-700' };
}

export const DataAnalysisView: React.FC<DataAnalysisViewProps> = ({
  currentUser,
  classes,
  yearGroups = [],
  departments,
  subjects,
  users,
  bankQuestions,
  realtimeTick,
  readOnly = false,
  addOnly = false,
  onNotify,
}) => {
  const { lang } = useI18n();
  const ar = lang === 'ar';
  const canAdd = !readOnly || addOnly;
  const [assessments, setAssessments] = useState<StandardsAssessment[]>([]);
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [submissions, setSubmissions] = useState<QuizSubmission[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [subView, setSubView] = useState<'analytics' | 'entry'>('analytics');

  // Editor state
  const [title, setTitle] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [classId, setClassId] = useState('');
  const [assessmentDate, setAssessmentDate] = useState(new Date().toISOString().slice(0, 10));
  const [sourceQuizId, setSourceQuizId] = useState<string | null>(null);

  // Papers & Separate Standards Pool
  const [papers, setPapers] = useState<StandardsAssessmentPaper[]>([{ id: 'paper-1', name: 'Paper 1' }]);
  const [newPaperTitle, setNewPaperTitle] = useState('');
  const [standardsPool, setStandardsPool] = useState<StandardsAssessmentCatalogItem[]>([]);
  const [customStdCode, setCustomStdCode] = useState('');
  const [customStdBoard, setCustomStdBoard] = useState<'Cambridge' | 'Edexcel' | 'Custom'>('Cambridge');
  const [customStdMeaning, setCustomStdMeaning] = useState('');

  const [questions, setQuestions] = useState<DraftQuestionRow[]>([
    makeEmptyAnalysisQuestion(0, 'paper-1'),
    makeEmptyAnalysisQuestion(1, 'paper-1'),
  ]);
  const [scores, setScores] = useState<Record<string, Record<string, string>>>({});
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [quizImportOpen, setQuizImportOpen] = useState(false);

  // Cambridge & Edexcel Standards Reference Modal
  const [referenceOpen, setReferenceOpen] = useState(false);
  const [refBoardFilter, setRefBoardFilter] = useState<'all' | CurriculumBoard>('all');
  const [refSubjectFilter, setRefSubjectFilter] = useState<string>('all');
  const [refSearch, setRefSearch] = useState('');

  // Filters & sorting in Analytics + Entry
  const [selectedStandards, setSelectedStandards] = useState<string[]>([]);
  const [entryStandardFilter, setEntryStandardFilter] = useState<string>('all');
  const [sidebarStandardFilter, setSidebarStandardFilter] = useState<string>('all');
  const [filterPaperId, setFilterPaperId] = useState<string>('all');
  const [filterYearGroup, setFilterYearGroup] = useState('all');
  const [filterClassId, setFilterClassId] = useState('all');
  const [studentSearch, setStudentSearch] = useState('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc' | 'name'>('desc');

  const isLeader = currentUser.role === 'owner' || currentUser.role === 'admin';

  const editableSubjects = useMemo(() => {
    if (isLeader) return subjects;
    const allowed = getAccessibleSubjectIds(currentUser, departments, subjects, users);
    return subjects.filter((s) => allowed.has(s.id));
  }, [currentUser, departments, isLeader, subjects, users]);

  const accessibleStudents = useMemo(() => {
    return users
      .filter((u) => {
        if (u.role !== 'student') return false;
        if (currentUser.role === 'owner') return true;
        return (u.school_id ?? null) === (currentUser.school_id ?? null);
      })
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [currentUser, users]);

  const loadData = useCallback(async () => {
    try {
      const [saRes, qzRes] = await Promise.all([
        apiRequest<{ assessments: StandardsAssessment[] }>('/api/standards-assessments'),
        apiRequest<{ quizzes: Quiz[]; submissions?: QuizSubmission[] }>('/api/quizzes'),
      ]);
      const list = saRes.assessments || [];
      setAssessments(list);
      setQuizzes(qzRes.quizzes || []);
      setSubmissions(qzRes.submissions || []);
      return list;
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر تحميل سجلات تحليل البيانات.' : 'Could not load data analysis records.'), 'error');
      return [] as StandardsAssessment[];
    } finally {
      setLoading(false);
    }
  }, [ar, onNotify]);

  const populateFromAssessment = useCallback((a: StandardsAssessment | null) => {
    setConfirmDeleteId(null);
    setSelectedStandards([]);
    setEntryStandardFilter('all');
    setFilterPaperId('all');
    if (!a) {
      setSelectedId(null);
      setTitle('');
      setSubjectId('');
      setClassId('');
      setAssessmentDate(new Date().toISOString().slice(0, 10));
      setSourceQuizId(null);
      setPapers([{ id: 'paper-1', name: 'Paper 1' }]);
      setStandardsPool([]);
      setQuestions([makeEmptyAnalysisQuestion(0, 'paper-1'), makeEmptyAnalysisQuestion(1, 'paper-1')]);
      setScores({});
      setSubView('entry');
      return;
    }
    setSelectedId(a.id);
    setTitle(a.title);
    setSubjectId(a.subject_id || '');
    setClassId(a.class_id || '');
    setAssessmentDate(a.assessment_date || new Date().toISOString().slice(0, 10));
    setSourceQuizId(a.source_quiz_id || null);
    setFilterClassId(a.class_id || 'all');

    const loadedPapers: StandardsAssessmentPaper[] =
      a.papers && a.papers.length > 0
        ? a.papers.map((p, idx) => ({ id: p.id, name: p.name || `Paper ${idx + 1}` }))
        : [{ id: 'paper-1', name: 'Paper 1' }];
    setPapers(loadedPapers);
    const defaultPaper = loadedPapers[0].id;

    // Build standardsPool from saved standards_catalog + any standards referenced in questions
    const poolMap = new Map<string, StandardsAssessmentCatalogItem>();
    for (const item of a.standards_catalog || []) {
      const key = item.code.trim().toLowerCase();
      if (key) {
        poolMap.set(key, {
          code: item.code.trim(),
          board: item.board,
          meaning: item.meaning,
        });
      }
    }
    for (const q of a.questions || []) {
      for (const s of q.standards || []) {
        const clean = s.trim();
        if (!clean) continue;
        const key = clean.toLowerCase();
        if (!poolMap.has(key)) {
          const cat = findCatalogStandard(clean);
          poolMap.set(key, {
            code: clean,
            board: cat?.board,
            meaning: cat?.meaning,
          });
        }
      }
    }
    setStandardsPool(Array.from(poolMap.values()));

    setQuestions(
      a.questions.map((q) => ({
        id: q.id,
        label: q.label,
        prompt: q.prompt || '',
        max_mark: q.max_mark,
        paper_id: q.paper_id && loadedPapers.some((p) => p.id === q.paper_id) ? q.paper_id : defaultPaper,
        standards: [...(q.standards || [])],
        dropdownChoice: '',
      })),
    );
    const stringScores: Record<string, Record<string, string>> = {};
    for (const [sid, qMap] of Object.entries(a.scores || {})) {
      stringScores[sid] = {};
      for (const [qid, val] of Object.entries(qMap || {})) {
        stringScores[sid][qid] = val === null || val === undefined ? '' : String(val);
      }
    }
    setScores(stringScores);
  }, []);

  useEffect(() => {
    let mounted = true;
    loadData().then((list) => {
      if (!mounted) return;
      if (list.length > 0 && !selectedId) {
        populateFromAssessment(list[0]);
        setSubView('analytics');
      }
    });
    return () => {
      mounted = false;
    };
  }, [loadData, populateFromAssessment, realtimeTick]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedAssessment = assessments.find((a) => a.id === selectedId) || null;
  const canEdit = selectedAssessment
    ? !readOnly && (isLeader || selectedAssessment.teacher_id === currentUser.id)
    : canAdd;

  // Quick lookup for a standard's board & meaning (checks saved pool first, then built-in Cambridge/Edexcel catalog)
  const getStandardMeta = useCallback(
    (code: string): StandardsAssessmentCatalogItem => {
      const clean = code.trim();
      const inPool = standardsPool.find((s) => s.code.toLowerCase() === clean.toLowerCase());
      const inCat = findCatalogStandard(clean);
      return {
        code: clean,
        board: inPool?.board || inCat?.board,
        meaning: inPool?.meaning || inCat?.meaning,
      };
    },
    [standardsPool],
  );

  // Add a standard to the assessment's separate Standards Pool
  const addStandardToPool = useCallback(
    (codeRaw: string, board?: 'Cambridge' | 'Edexcel' | 'Custom', meaning?: string) => {
      const clean = codeRaw.trim();
      if (!clean) return;
      const cat = findCatalogStandard(clean);
      setStandardsPool((prev) => {
        const existingIdx = prev.findIndex((x) => x.code.toLowerCase() === clean.toLowerCase());
        const nextEntry: StandardsAssessmentCatalogItem = {
          code: existingIdx >= 0 ? prev[existingIdx].code : clean,
          board: board || prev[existingIdx]?.board || cat?.board,
          meaning: meaning?.trim() || prev[existingIdx]?.meaning || cat?.meaning,
        };
        if (existingIdx >= 0) {
          return prev.map((x, idx) => (idx === existingIdx ? nextEntry : x));
        }
        return [...prev, nextEntry];
      });
    },
    [],
  );

  const removeStandardFromPool = (code: string) => {
    setStandardsPool((prev) => prev.filter((s) => s.code.toLowerCase() !== code.toLowerCase()));
    setQuestions((prev) =>
      prev.map((q) => ({
        ...q,
        standards: q.standards.filter((s) => s.toLowerCase() !== code.toLowerCase()),
      })),
    );
  };

  const handleAddCustomStandardToPool = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const parts = customStdCode
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) {
      onNotify(ar ? 'أدخل رمز معيار (مثال: CAM-M-6Nf.03 أو EDX-MA-N2).' : 'Enter a standard code (e.g. CAM-M-6Nf.03 or EDX-MA-N2).', 'error');
      return;
    }
    for (const part of parts) {
      addStandardToPool(part, customStdBoard, customStdMeaning);
    }
    setCustomStdCode('');
    setCustomStdMeaning('');
    onNotify(
      ar ? `تمت إضافة ${parts.length} معيار إلى القائمة المنسدلة.` : `Added ${parts.length} standard(s) to the dropdown list.`,
      'success',
    );
  };

  // Papers management
  const handleAddPaper = () => {
    const label = newPaperTitle.trim() || (ar ? `الورقة ${papers.length + 1}` : `Paper ${papers.length + 1}`);
    const id = `paper-${papers.length + 1}-${Date.now().toString(36).slice(-4)}`;
    setPapers((prev) => [...prev, { id, name: label }]);
    setNewPaperTitle('');
    onNotify(
      ar
        ? `تمت إضافة ${label}. يمكنك ربط أي سؤال بـ ${label} من القائمة المنسدلة الخاصة به.`
        : `Added ${label}. Assign any question to ${label} using its paper dropdown.`,
      'success',
    );
  };

  const handleRenamePaper = (paperId: string, nextTitle: string) => {
    setPapers((prev) => prev.map((p) => (p.id === paperId ? { ...p, name: nextTitle } : p)));
  };

  const handleRemovePaper = (paperId: string) => {
    if (papers.length <= 1) return;
    const remaining = papers.filter((p) => p.id !== paperId);
    const fallbackId = remaining[0].id;
    setPapers(remaining);
    setQuestions((prev) =>
      prev.map((q) => (q.paper_id === paperId ? { ...q, paper_id: fallbackId } : q)),
    );
    if (filterPaperId === paperId) setFilterPaperId('all');
  };

  // Existing standards from bank / other assessments
  const schoolExistingStandards = useMemo(() => {
    const set = new Set<string>();
    for (const a of assessments) {
      for (const q of a.questions) {
        for (const s of q.standards || []) set.add(s);
      }
    }
    for (const bq of bankQuestions) {
      for (const s of bq.standards || []) set.add(s);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [assessments, bankQuestions]);

  // All unique standards across active questions & pool
  const activeAssessmentStandards = useMemo(() => {
    const ordered: string[] = [];
    const seen = new Set<string>();
    for (const q of questions) {
      if (filterPaperId !== 'all' && q.paper_id !== filterPaperId) continue;
      for (const s of q.standards) {
        const clean = s.trim();
        if (clean && !seen.has(clean)) {
          seen.add(clean);
          ordered.push(clean);
        }
      }
    }
    return ordered;
  }, [filterPaperId, questions]);

  const effectiveSelectedStandards = useMemo(
    () => selectedStandards.filter((s) => activeAssessmentStandards.includes(s)),
    [activeAssessmentStandards, selectedStandards],
  );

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
    for (const st of accessibleStudents) {
      const yg = getStudentYearGroup(st);
      if (yg) names.add(yg);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [accessibleStudents, classes, getStudentYearGroup, yearGroups]);

  // Students shown in mark entry and analytics
  const visibleStudents = useMemo(() => {
    const needle = studentSearch.trim().toLowerCase();
    return accessibleStudents.filter((st) => {
      if (filterYearGroup !== 'all' && getStudentYearGroup(st) !== filterYearGroup) return false;
      const targetClass = filterClassId !== 'all' ? filterClassId : classId || 'all';
      if (targetClass !== 'all' && st.class_id !== targetClass) return false;
      if (needle && !st.full_name.toLowerCase().includes(needle) && !(st.username || '').toLowerCase().includes(needle)) {
        return false;
      }
      return true;
    });
  }, [accessibleStudents, classId, filterClassId, filterYearGroup, getStudentYearGroup, studentSearch]);

  const attachStandardFromDropdown = (qIdx: number, stdCode: string) => {
    const clean = stdCode.trim();
    if (!clean) return;
    setQuestions((prev) =>
      prev.map((q, idx) => {
        if (idx !== qIdx) return q;
        if (q.standards.some((s) => s.toLowerCase() === clean.toLowerCase())) {
          return { ...q, dropdownChoice: '' };
        }
        return {
          ...q,
          standards: [...q.standards, clean],
          dropdownChoice: '',
        };
      }),
    );
  };

  const handleImportQuiz = (quiz: Quiz) => {
    const qList = quiz.questions || [];
    if (qList.length === 0) {
      onNotify(ar ? 'لا يحتوي هذا الاختبار على أسئلة تفاعلية بعد.' : 'That quiz has no interactive questions yet.', 'error');
      return;
    }
    setSelectedId(null);
    setSourceQuizId(quiz.id);
    setTitle(ar ? `${quiz.title} — تحليل المعايير` : `${quiz.title} — Standards Analysis`);
    setClassId(quiz.class_id || '');
    setFilterClassId(quiz.class_id || 'all');
    setAssessmentDate(quiz.quiz_date || new Date().toISOString().slice(0, 10));
    setPapers([{ id: 'paper-1', name: ar ? 'الورقة 1' : 'Paper 1' }]);

    const poolMap = new Map<string, StandardsAssessmentCatalogItem>();
    const importedQuestions: DraftQuestionRow[] = qList.map((qq, idx) => {
      const stds = qq.standards && qq.standards.length > 0 ? [...qq.standards] : ['Standard 1'];
      for (const s of stds) {
        if (!poolMap.has(s.toLowerCase())) {
          const cat = findCatalogStandard(s);
          poolMap.set(s.toLowerCase(), { code: s, board: cat?.board, meaning: cat?.meaning });
        }
      }
      return {
        id: qq.id,
        label: `Q${idx + 1}`,
        prompt: qq.prompt,
        max_mark: qq.points || 1,
        paper_id: 'paper-1',
        standards: stds,
        dropdownChoice: '',
      };
    });
    setStandardsPool(Array.from(poolMap.values()));
    setQuestions(importedQuestions);

    const importedScores: Record<string, Record<string, string>> = {};
    for (const sub of submissions.filter((s) => s.quiz_id === quiz.id)) {
      const row: Record<string, string> = {};
      for (const ans of sub.answers || []) {
        row[ans.question_id] = String(ans.points_awarded);
      }
      importedScores[sub.student_id] = row;
    }
    setScores(importedScores);
    setQuizImportOpen(false);
    setSubView('entry');
    onNotify(
      ar
        ? `تم استيراد ${importedQuestions.length} سؤال من «${quiz.title}». راجع المعايير والدرجات ثم احفظ!`
        : `Imported ${importedQuestions.length} question(s) from "${quiz.title}". Review standards & marks, then save!`,
      'success',
    );
  };

  const handleSaveAssessment = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!title.trim()) {
      onNotify(ar ? 'أدخل عنوان التقييم أولاً.' : 'Enter an assessment title first.', 'error');
      return;
    }
    if (questions.length === 0) {
      onNotify(ar ? 'أضف سؤالاً واحداً على الأقل.' : 'Add at least 1 question.', 'error');
      return;
    }

    const cleanPapers: StandardsAssessmentPaper[] = papers.map((p, idx) => ({
      id: p.id,
      name: p.name.trim() || `Paper ${idx + 1}`,
    }));

    const cleanQuestions: StandardsAssessmentQuestion[] = [];
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (q.standards.length === 0) {
        onNotify(
          ar
            ? `${q.label || `Q${i + 1}`} يحتاج إلى اختيار معيار واحد على الأقل من القائمة.`
            : `${q.label || `Q${i + 1}`} needs at least 1 standard selected from the dropdown.`,
          'error',
        );
        return;
      }
      cleanQuestions.push({
        id: q.id,
        label: q.label.trim() || `Q${i + 1}`,
        ...(q.prompt.trim() ? { prompt: q.prompt.trim() } : {}),
        max_mark: Math.max(0.5, Number(q.max_mark) || 1),
        paper_id: cleanPapers.some((p) => p.id === q.paper_id) ? q.paper_id : cleanPapers[0].id,
        standards: q.standards,
      });
    }

    const numericScores: Record<string, Record<string, number | null>> = {};
    for (const [sid, row] of Object.entries(scores)) {
      const cleanRow: Record<string, number | null> = {};
      for (const q of cleanQuestions) {
        const raw = (row[q.id] ?? '').trim();
        if (raw === '') {
          cleanRow[q.id] = null;
        } else {
          const num = Number(raw);
          if (Number.isFinite(num)) {
            cleanRow[q.id] = Math.round(Math.max(0, Math.min(q.max_mark, num)) * 100) / 100;
          }
        }
      }
      if (Object.values(cleanRow).some((v) => v !== null)) {
        numericScores[sid] = cleanRow;
      }
    }

    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        subject_id: subjectId || null,
        class_id: classId || null,
        assessment_date: assessmentDate,
        source_quiz_id: sourceQuizId,
        papers: cleanPapers,
        standards_catalog: standardsPool,
        questions: cleanQuestions,
        scores: numericScores,
      };
      if (selectedAssessment) {
        const res = await apiRequest<{ assessment: StandardsAssessment }>(
          `/api/standards-assessments/${selectedAssessment.id}`,
          {
            method: 'PUT',
            body: JSON.stringify(payload),
          },
        );
        await loadData();
        populateFromAssessment(res.assessment);
        onNotify(ar ? 'تم حفظ أوراق التقييم والمعايير والدرجات!' : 'Assessment papers, standards, and marks saved!', 'success');
      } else {
        const res = await apiRequest<{ assessment: StandardsAssessment }>('/api/standards-assessments', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        await loadData();
        populateFromAssessment(res.assessment);
        onNotify(ar ? 'تم حفظ التقييم! يمكنك عرض المتوسطات والرسوم البيانية في أي وقت.' : 'Assessment saved! View averages & bar charts anytime.', 'success');
      }
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر حفظ التقييم.' : 'Could not save assessment.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  // ==========================================
  // ANALYTICS COMPUTATIONS (PER PAPER, PER STANDARD, PER STUDENT, AVERAGES)
  // ==========================================
  const paperFilteredQuestions = useMemo(() => {
    if (filterPaperId === 'all') return questions;
    return questions.filter((q) => q.paper_id === filterPaperId);
  }, [filterPaperId, questions]);

  const filteredQuestions = useMemo(() => {
    if (effectiveSelectedStandards.length === 0) return paperFilteredQuestions;
    return paperFilteredQuestions.filter((q) => q.standards.some((s) => effectiveSelectedStandards.includes(s)));
  }, [effectiveSelectedStandards, paperFilteredQuestions]);

  // Per-Paper Averages
  const perPaperAnalytics = useMemo(() => {
    return papers.map((paper) => {
      const pQs = questions.filter((q) => q.paper_id === paper.id);
      const maxMark = pQs.reduce((s, q) => s + (Number(q.max_mark) || 0), 0);
      let assessedCount = 0;
      let earnedSum = 0;
      let possibleSum = 0;

      for (const st of visibleStudents) {
        const row = scores[st.id] || {};
        let hasAny = false;
        let stEarned = 0;
        let stPossible = 0;
        for (const q of pQs) {
          const raw = (row[q.id] ?? '').trim();
          if (raw !== '') {
            const num = Number(raw);
            if (Number.isFinite(num)) {
              hasAny = true;
              stEarned += Math.max(0, Math.min(q.max_mark, num));
              stPossible += q.max_mark;
            }
          }
        }
        if (hasAny && stPossible > 0) {
          assessedCount += 1;
          earnedSum += stEarned;
          possibleSum += stPossible;
        }
      }

      return {
        paper,
        questionCount: pQs.length,
        maxMark: Math.round(maxMark * 10) / 10,
        assessedCount,
        avgMark: assessedCount > 0 ? Math.round((earnedSum / assessedCount) * 10) / 10 : null,
        avgPct: possibleSum > 0 ? Math.round((earnedSum / possibleSum) * 1000) / 10 : null,
      };
    });
  }, [papers, questions, scores, visibleStudents]);

  // Per-Standard Analytics (respecting Paper filter)
  const perStandardAnalytics = useMemo(() => {
    return activeAssessmentStandards.map((std) => {
      const matchingQs = paperFilteredQuestions.filter((q) => q.standards.includes(std));
      const totalPossible = matchingQs.reduce((sum, q) => sum + (Number(q.max_mark) || 0), 0);

      let assessedCount = 0;
      let earnedSum = 0;
      let possibleSum = 0;
      let masteredCount = 0;

      for (const st of visibleStudents) {
        const row = scores[st.id] || {};
        let hasAny = false;
        let stEarned = 0;
        let stPossible = 0;
        for (const q of matchingQs) {
          const raw = (row[q.id] ?? '').trim();
          if (raw !== '') {
            const num = Number(raw);
            if (Number.isFinite(num)) {
              hasAny = true;
              stEarned += Math.max(0, Math.min(q.max_mark, num));
              stPossible += q.max_mark;
            }
          }
        }
        if (hasAny && stPossible > 0) {
          assessedCount += 1;
          earnedSum += stEarned;
          possibleSum += stPossible;
          if ((stEarned / stPossible) * 100 >= 80) {
            masteredCount += 1;
          }
        }
      }

      const avgPct = possibleSum > 0 ? Math.round((earnedSum / possibleSum) * 1000) / 10 : null;
      const avgMark = assessedCount > 0 ? Math.round((earnedSum / assessedCount) * 10) / 10 : null;
      return {
        standard: std,
        meta: getStandardMeta(std),
        questionCount: matchingQs.length,
        totalPossible: Math.round(totalPossible * 10) / 10,
        assessedCount,
        avgPct,
        avgMark,
        masteredCount,
      };
    });
  }, [activeAssessmentStandards, getStandardMeta, paperFilteredQuestions, scores, visibleStudents]);

  // Per-Student Analytics (including Filtered %, Overall %, Per-Paper %, & Per-Standard %)
  const studentAnalysisRows = useMemo(() => {
    const rows = visibleStudents.map((st) => {
      const row = scores[st.id] || {};
      let filteredEarned = 0;
      let filteredPossible = 0;
      let hasFilteredData = false;

      for (const q of filteredQuestions) {
        const raw = (row[q.id] ?? '').trim();
        if (raw !== '') {
          const num = Number(raw);
          if (Number.isFinite(num)) {
            hasFilteredData = true;
            filteredEarned += Math.max(0, Math.min(q.max_mark, num));
            filteredPossible += q.max_mark;
          }
        }
      }

      const byPaper: Record<string, { earned: number; possible: number; pct: number | null }> = {};
      for (const paper of papers) {
        const pQs = questions.filter((q) => q.paper_id === paper.id);
        let pe = 0;
        let pp = 0;
        let hasP = false;
        for (const q of pQs) {
          const raw = (row[q.id] ?? '').trim();
          if (raw !== '') {
            const num = Number(raw);
            if (Number.isFinite(num)) {
              hasP = true;
              pe += Math.max(0, Math.min(q.max_mark, num));
              pp += q.max_mark;
            }
          }
        }
        byPaper[paper.id] = {
          earned: Math.round(pe * 100) / 100,
          possible: Math.round(pp * 100) / 100,
          pct: hasP && pp > 0 ? Math.round((pe / pp) * 1000) / 10 : null,
        };
      }

      const byStandard: Record<string, { earned: number; possible: number; pct: number | null }> = {};
      for (const std of activeAssessmentStandards) {
        const qsForStd = paperFilteredQuestions.filter((q) => q.standards.includes(std));
        let e = 0;
        let p = 0;
        let hasStd = false;
        for (const q of qsForStd) {
          const raw = (row[q.id] ?? '').trim();
          if (raw !== '') {
            const num = Number(raw);
            if (Number.isFinite(num)) {
              hasStd = true;
              e += Math.max(0, Math.min(q.max_mark, num));
              p += q.max_mark;
            }
          }
        }
        byStandard[std] = {
          earned: Math.round(e * 100) / 100,
          possible: Math.round(p * 100) / 100,
          pct: hasStd && p > 0 ? Math.round((e / p) * 1000) / 10 : null,
        };
      }

      const filteredPct =
        hasFilteredData && filteredPossible > 0
          ? Math.round((filteredEarned / filteredPossible) * 1000) / 10
          : null;

      return {
        student: st,
        hasFilteredData,
        filteredEarned: Math.round(filteredEarned * 100) / 100,
        filteredPossible: Math.round(filteredPossible * 100) / 100,
        filteredPct,
        byPaper,
        byStandard,
      };
    });

    return rows.sort((a, b) => {
      if (sortOrder === 'name') {
        return a.student.full_name.localeCompare(b.student.full_name);
      }
      const ap = a.filteredPct ?? -1;
      const bp = b.filteredPct ?? -1;
      return sortOrder === 'desc' ? bp - ap : ap - bp;
    });
  }, [
    activeAssessmentStandards,
    filteredQuestions,
    paperFilteredQuestions,
    papers,
    questions,
    scores,
    sortOrder,
    visibleStudents,
  ]);

  const summaryKpis = useMemo(() => {
    const scoredRows = studentAnalysisRows.filter((r) => r.hasFilteredData && r.filteredPct !== null);
    const avgPct =
      scoredRows.length > 0
        ? Math.round((scoredRows.reduce((s, r) => s + (r.filteredPct || 0), 0) / scoredRows.length) * 10) / 10
        : null;
    const avgMark =
      scoredRows.length > 0
        ? Math.round((scoredRows.reduce((s, r) => s + r.filteredEarned, 0) / scoredRows.length) * 10) / 10
        : null;
    const avgPossible =
      scoredRows.length > 0
        ? Math.round((scoredRows.reduce((s, r) => s + r.filteredPossible, 0) / scoredRows.length) * 10) / 10
        : null;
    const mastered = scoredRows.filter((r) => (r.filteredPct || 0) >= 80).length;
    const masteryRate = scoredRows.length > 0 ? Math.round((mastered / scoredRows.length) * 100) : null;
    return {
      assessedStudents: scoredRows.length,
      totalStudents: visibleStudents.length,
      standardsCount: activeAssessmentStandards.length,
      avgPct,
      avgMark,
      avgPossible,
      masteryRate,
    };
  }, [activeAssessmentStandards.length, studentAnalysisRows, visibleStudents.length]);

  const catalogSubjects = useMemo(() => {
    const set = new Set<string>();
    CURRICULUM_STANDARDS_CATALOG.forEach((s) => set.add(s.subject));
    return Array.from(set).sort();
  }, []);

  const filteredCatalog = useMemo(() => {
    const q = refSearch.trim().toLowerCase();
    return CURRICULUM_STANDARDS_CATALOG.filter((entry) => {
      if (refBoardFilter !== 'all' && entry.board !== refBoardFilter) return false;
      if (refSubjectFilter !== 'all' && entry.subject !== refSubjectFilter) return false;
      if (
        q &&
        !entry.code.toLowerCase().includes(q) &&
        !entry.meaning.toLowerCase().includes(q) &&
        !entry.stage.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [refBoardFilter, refSearch, refSubjectFilter]);

  const toggleStandardFilter = (std: string) => {
    setSelectedStandards((prev) =>
      prev.includes(std) ? prev.filter((x) => x !== std) : [...prev, std],
    );
  };

  const handleExportExcel = () => {
    if (studentAnalysisRows.length === 0) {
      onNotify(ar ? 'لا توجد بيانات طلاب للتصدير.' : 'No student data to export.', 'error');
      return;
    }
    const rows = studentAnalysisRows.map((r) => {
      const obj: Record<string, unknown> = {
        [ar ? 'الطالب' : 'Student']: r.student.full_name,
        [ar ? 'الفصل' : 'Class']: classes.find((c) => c.id === r.student.class_id)?.name || '—',
        [ar ? 'الدرجة المصفاة' : 'Filtered Earned']: r.hasFilteredData ? r.filteredEarned : '—',
        [ar ? 'الدرجة العظمى المصفاة' : 'Filtered Max']: r.hasFilteredData ? r.filteredPossible : '—',
        [ar ? 'المتوسط المصفى %' : 'Filtered Average %']: r.filteredPct !== null ? `${r.filteredPct}%` : '—',
      };
      if (papers.length > 1) {
        for (const p of papers) {
          const pd = r.byPaper[p.id];
          obj[`${p.name} (%)`] = pd && pd.pct !== null ? `${pd.earned}/${pd.possible} (${pd.pct}%)` : '—';
        }
      }
      for (const std of activeAssessmentStandards) {
        const d = r.byStandard[std];
        obj[`${std} (${ar ? 'الدرجة' : 'Mark'})`] = d && d.pct !== null ? `${d.earned}/${d.possible}` : '—';
        obj[`${std} (%)`] = d && d.pct !== null ? `${d.pct}%` : '—';
      }
      return obj;
    });
    exportJsonToExcel(
      rows,
      ar ? 'تحليل المعايير' : 'Standards Analysis',
      `standards-analysis-${(title || 'assessment').replace(/[^a-zA-Z0-9]/g, '-')}.xlsx`,
    );
    onNotify(ar ? 'تم تصدير تحليل Excel!' : 'Excel analysis exported!', 'success');
  };

  const handleExportPdf = () => {
    if (studentAnalysisRows.length === 0) {
      onNotify(ar ? 'لا توجد بيانات طلاب للتصدير.' : 'No student data to export.', 'error');
      return;
    }
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(15, 41, 66);
    doc.text(title || 'Standards Data Analysis Report', 14, 18);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(71, 85, 105);
    const filterLabel =
      effectiveSelectedStandards.length > 0
        ? effectiveSelectedStandards.join(', ')
        : 'All Standards';
    const avgSummary = summaryKpis.avgPct !== null ? ` · Overall Class Avg: ${summaryKpis.avgPct}%` : '';
    doc.text(`Date: ${assessmentDate} · Filter: ${filterLabel}${avgSummary}`, 14, 25);

    const head = [
      'Student',
      'Total Mark',
      'Average %',
      ...(papers.length > 1 ? papers.map((p) => p.name) : []),
      ...activeAssessmentStandards.map((s) => `${s}`),
    ];
    const body = studentAnalysisRows.map((r) => [
      r.student.full_name,
      r.hasFilteredData ? `${r.filteredEarned} / ${r.filteredPossible}` : '—',
      r.filteredPct !== null ? `${r.filteredPct}%` : '—',
      ...(papers.length > 1
        ? papers.map((p) => {
            const pd = r.byPaper[p.id];
            return pd && pd.pct !== null ? `${pd.earned}/${pd.possible} (${pd.pct}%)` : '—';
          })
        : []),
      ...activeAssessmentStandards.map((std) => {
        const d = r.byStandard[std];
        return d && d.pct !== null ? `${d.earned}/${d.possible} (${d.pct}%)` : '—';
      }),
    ]);

    autoTable(doc, {
      startY: 31,
      head: [head],
      body,
      theme: 'grid',
      headStyles: { fillColor: [13, 148, 136], textColor: 255, fontStyle: 'bold' },
      styles: { fontSize: 8.5, cellPadding: 2 },
    });
    doc.save(`standards-analysis-${(title || 'assessment').replace(/[^a-zA-Z0-9]/g, '-')}.pdf`);
    onNotify(ar ? 'تم تنزيل تقرير PDF!' : 'PDF report downloaded!', 'success');
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        {ar ? 'جارٍ تحميل تحليل بيانات المعايير…' : 'Loading standards data analysis…'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 min-w-0">
        <div className="flex-1 min-w-[min(100%,240px)]">
          <h2 className="text-2xl font-bold text-slate-900 font-['Outfit'] break-words">
            {ar ? 'تحليل البيانات وإتقان المعايير' : 'Data Analysis & Standards Mastery'}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600 break-words">
            {ar
              ? 'أنشئ معايير المناهج (كامبريدج، إيدكسل، أو مخصصة)، وادعم الاختبارات متعددة الأوراق، واحسب المتوسطات واستعرض الرسوم البيانية.'
              : 'Build separate curriculum standards (Cambridge, Edexcel, or custom), support multi-paper exams, calculate averages, and inspect bar charts.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setReferenceOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <BookOpen className="h-3.5 w-3.5 text-amber-600" />
            {ar ? 'مرجع معايير كامبريدج وإيدكسل' : 'Cambridge & Edexcel Standards Reference'}
          </button>

          {canAdd && (
            <>
              {quizzes.some((q) => (q.questions?.length || 0) > 0) && (
                <button
                  type="button"
                  onClick={() => setQuizImportOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                >
                  <Layers className="h-3.5 w-3.5 text-teal-600" />
                  {ar ? 'استيراد من اختبار' : 'Import from Quiz'}
                </button>
              )}
              <button
                type="button"
                onClick={() => populateFromAssessment(null)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                {ar ? 'تقييم تحليل جديد' : 'New Analysis Assessment'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Optional Import Quiz Picker */}
      {quizImportOpen && canAdd && (
        <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-teal-950">
              {ar ? 'استيراد الأسئلة ودرجات الطلاب من اختبار حالي' : 'Import Questions & Student Scores from an Existing Quiz'}
            </h3>
            <button
              type="button"
              onClick={() => setQuizImportOpen(false)}
              className="text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              {ar ? 'إغلاق' : 'Close'}
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {quizzes
              .filter((q) => (q.questions?.length || 0) > 0)
              .map((qz) => (
                <button
                  key={qz.id}
                  type="button"
                  onClick={() => handleImportQuiz(qz)}
                  className="rounded-xl border border-slate-200 bg-white p-3 text-start hover:border-teal-500 transition cursor-pointer"
                >
                  <p dir="auto" className="text-xs font-bold text-slate-900 truncate">{qz.title}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                    {qz.questions?.length || 0} {ar ? 'سؤال' : 'questions'} · {qz.max_mark} {ar ? 'درجة' : 'pts'} · {qz.quiz_date}
                  </p>
                </button>
              ))}
          </div>
        </div>
      )}

      {/* Main Split: Assessments Sidebar + Active Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Saved Assessments Sidebar */}
        <aside className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 min-w-0 lg:col-span-3 h-fit">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              {ar ? `التقييمات المحفوظة (${assessments.length})` : `Saved Assessments (${assessments.length})`}
            </h3>
          </div>
          {schoolExistingStandards.length > 0 && assessments.length > 0 && (
            <select
              value={sidebarStandardFilter}
              onChange={(e) => setSidebarStandardFilter(e.target.value)}
              aria-label={ar ? 'تصفية التقييمات المحفوظة حسب المعيار' : 'Filter saved assessments by standard'}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700"
            >
              <option value="all">{ar ? `كل المعايير (${assessments.length})` : `All Standards (${assessments.length})`}</option>
              {schoolExistingStandards.map((std) => (
                <option key={std} value={std}>
                  {ar ? `تصفية: ${std}` : `Filter: ${std}`}
                </option>
              ))}
            </select>
          )}
          {assessments.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 p-4 text-xs text-slate-500">
              {ar ? 'لا توجد تقييمات محفوظة بعد. أنشئ واحداً على اليسار أو استورد اختباراً حالياً.' : 'No saved assessments yet. Build one on the right or import an existing quiz.'}
            </p>
          ) : (
            <div className="space-y-2 max-h-[65vh] overflow-y-auto">
              {assessments
                .filter((a) =>
                  sidebarStandardFilter === 'all'
                    ? true
                    : (a.questions || []).some((q) => (q.standards || []).includes(sidebarStandardFilter)),
                )
                .map((a) => {
                const active = a.id === selectedId;
                const stdSet = new Set(a.questions.flatMap((q) => q.standards || []));
                const paperCount = a.papers?.length || 1;
                return (
                  <div
                    key={a.id}
                    className={`rounded-xl border p-3 transition ${
                      active ? 'border-teal-600 bg-teal-50/70' : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => populateFromAssessment(a)}
                      className="w-full text-start cursor-pointer"
                    >
                      <p dir="auto" className="text-xs font-bold text-slate-900 truncate">{a.title}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                        {ar
                          ? `${paperCount} ورقة · ${a.questions.length} سؤال · ${stdSet.size} معيار · ${a.assessment_date}`
                          : `${paperCount} Paper${paperCount === 1 ? '' : 's'} · ${a.questions.length} Qs · ${stdSet.size} Std${stdSet.size === 1 ? '' : 's'} · ${a.assessment_date}`}
                      </p>
                      {a.class_name && (
                        <p className="mt-0.5 text-[11px] text-slate-400 truncate">{a.class_name}</p>
                      )}
                    </button>
                    {!readOnly && (isLeader || a.teacher_id === currentUser.id) && (
                      <div className="mt-2 flex justify-end border-t border-slate-100 pt-1.5">
                        {confirmDeleteId === a.id ? (
                          <div className="flex items-center gap-2 text-[11px]">
                            <button
                              type="button"
                              onClick={async () => {
                                await apiRequest(`/api/standards-assessments/${a.id}`, {
                                  method: 'DELETE',
                                });
                                setConfirmDeleteId(null);
                                const remaining = await loadData();
                                if (selectedId === a.id) {
                                  populateFromAssessment(remaining[0] || null);
                                }
                                onNotify(ar ? 'تم حذف التقييم.' : 'Assessment deleted.', 'info');
                              }}
                              className="font-bold text-rose-600 hover:underline cursor-pointer"
                            >
                              {ar ? 'تأكيد الحذف' : 'Confirm Delete'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-slate-500 hover:underline cursor-pointer"
                            >
                              {ar ? 'إلغاء' : 'Cancel'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(a.id)}
                            className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" /> {ar ? 'حذف' : 'Delete'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </aside>

        {/* Active Assessment Workspace */}
        <section className="space-y-5 min-w-0 lg:col-span-9">
          {/* Sub-view Switcher & Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setSubView('analytics')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                  subView === 'analytics'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5 text-teal-600" />
                {ar ? 'الرسوم البيانية والمتوسطات والتصفية' : 'Charts, Averages & Filter'}
              </button>
              <button
                type="button"
                onClick={() => setSubView('entry')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                  subView === 'entry'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Table2 className="h-3.5 w-3.5 text-teal-600" />
                {ar ? 'الأوراق والمعايير والدرجات' : 'Papers, Standards & Marks'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {subView === 'analytics' && (
                <>
                  <button
                    type="button"
                    onClick={handleExportExcel}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                    {ar ? 'تصدير Excel' : 'Export Excel'}
                  </button>
                  <button
                    type="button"
                    onClick={handleExportPdf}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5 text-teal-600" />
                    {ar ? 'تصدير PDF' : 'Export PDF'}
                  </button>
                </>
              )}
              {canEdit && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSaveAssessment()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving
                    ? (ar ? 'جارٍ الحفظ…' : 'Saving…')
                    : selectedAssessment
                      ? (ar ? 'حفظ التغييرات' : 'Save Changes')
                      : (ar ? 'حفظ التقييم' : 'Save Assessment')}
                </button>
              )}
            </div>
          </div>

          {subView === 'entry' ? (
            /* ==========================================
               SUB-VIEW 1: DETAILS, PAPERS, SEPARATE STANDARDS POOL, QUESTIONS & MARKS
               ========================================== */
            <div className="space-y-5">
              {selectedAssessment && readOnly && addOnly && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900">
                  {ar
                    ? 'لا يمكن تعديل تقييمات التحليل الحالية أو حذفها في وضع الإضافة فقط. انقر على "تقييم تحليل جديد" أو "استيراد من اختبار" أعلاه لإضافة تقييم جديد.'
                    : 'Existing analysis assessments cannot be edited or deleted in Add-Only mode. Click “New Analysis Assessment” or “Import from Quiz” above to add a new one.'}
                </div>
              )}
              {/* 1. Assessment Details + Papers */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
                <h3 className="text-base font-bold text-slate-900">
                  {ar ? '١. تفاصيل التقييم والأوراق' : '1. Assessment Details & Papers'}
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {ar ? 'عنوان التقييم' : 'Assessment Title'}
                    </label>
                    <input
                      type="text"
                      dir="auto"
                      disabled={!canEdit}
                      placeholder={ar ? 'مثال: اختبار تجريبي كامبريدج — الفصل الثاني' : 'e.g. Cambridge Checkpoint Mock — Term 2'}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {ar ? 'المادة' : 'Subject'}
                    </label>
                    <select
                      disabled={!canEdit}
                      value={subjectId}
                      onChange={(e) => setSubjectId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                    >
                      <option value="">{ar ? 'الكل / عام' : 'All / General'}</option>
                      {editableSubjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.icon} {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {ar ? 'التاريخ' : 'Date'}
                    </label>
                    <input
                      type="date"
                      disabled={!canEdit}
                      value={assessmentDate}
                      onChange={(e) => setAssessmentDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-12 items-end">
                  <div className="sm:col-span-4">
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {ar ? 'الفصل المستهدف' : 'Target Class'}
                    </label>
                    <select
                      disabled={!canEdit}
                      value={classId}
                      onChange={(e) => {
                        setClassId(e.target.value);
                        setFilterClassId(e.target.value || 'all');
                      }}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                    >
                      <option value="">{ar ? 'كل طلابي' : 'All My Students'}</option>
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Multi-Paper Manager */}
                  <div className="sm:col-span-8 space-y-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      {ar
                        ? `أوراق التقييم (${papers.length}) — أضف ورقة 1، ورقة 2، إلخ.`
                        : `Assessment Papers (${papers.length}) — add Paper 1, Paper 2, etc.`}
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      {papers.map((paper, idx) => (
                        <div
                          key={paper.id}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5"
                        >
                          <input
                            type="text"
                            dir="auto"
                            disabled={!canEdit}
                            value={paper.name}
                            onChange={(e) => handleRenamePaper(paper.id, e.target.value)}
                            aria-label={ar ? `عنوان الورقة ${idx + 1}` : `Paper ${idx + 1} title`}
                            className="w-24 bg-transparent text-xs font-semibold text-slate-800 focus:outline-none"
                          />
                          {canEdit && papers.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemovePaper(paper.id)}
                              className="text-slate-400 hover:text-rose-600 cursor-pointer"
                              aria-label={ar ? `إزالة ${paper.name}` : `Remove ${paper.name}`}
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))}

                      {canEdit && (
                        <div className="inline-flex items-center gap-1.5">
                          <input
                            type="text"
                            dir="auto"
                            placeholder={ar ? `ورقة ${papers.length + 1}` : `Paper ${papers.length + 1}`}
                            value={newPaperTitle}
                            onChange={(e) => setNewPaperTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddPaper();
                              }
                            }}
                            className="w-28 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={handleAddPaper}
                            className="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer whitespace-nowrap"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            {ar ? 'إضافة ورقة' : 'Add Paper'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* 2. Separate Standards Pool */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-slate-900">
                      {ar ? `٢. قائمة معايير المنهج (${standardsPool.length})` : `2. Curriculum Standards List (${standardsPool.length})`}
                    </h3>
                    <p className="text-xs text-slate-500 break-words">
                      {ar
                        ? 'أضف جميع المعايير لهذا التقييم هنا أولاً — لتظهر في القائمة المنسدلة بجانب كل سؤال أدناه.'
                        : 'Add all standards for this assessment here first — they appear in the dropdown beside every question below.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReferenceOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer whitespace-nowrap"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    {ar ? 'تصفح معاني معايير كامبريدج وإدكسل' : 'Browse Cambridge & Edexcel Meanings'}
                  </button>
                </div>

                {canEdit && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 items-end rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="sm:col-span-3">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {ar ? 'رمز المعيار' : 'Standard Code'}
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        placeholder="e.g. CAM-M-6Nf.03"
                        value={customStdCode}
                        onChange={(e) => setCustomStdCode(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {ar ? 'المنهج' : 'Board'}
                      </label>
                      <select
                        value={customStdBoard}
                        onChange={(e) => setCustomStdBoard(e.target.value as 'Cambridge' | 'Edexcel' | 'Custom')}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="Cambridge">{ar ? 'كامبريدج' : 'Cambridge'}</option>
                        <option value="Edexcel">{ar ? 'إدكسل' : 'Edexcel'}</option>
                        <option value="Custom">{ar ? 'مخصص' : 'Custom'}</option>
                      </select>
                    </div>
                    <div className="sm:col-span-5">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {ar ? 'المعنى / الوصف (اختياري)' : 'Meaning / Description (Optional)'}
                      </label>
                      <input
                        type="text"
                        dir="auto"
                        placeholder={ar ? 'اشرح ما يقيسه هذا المعيار' : 'Explain what this standard assesses'}
                        value={customStdMeaning}
                        onChange={(e) => setCustomStdMeaning(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCustomStandardToPool();
                          }
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <button
                        type="button"
                        onClick={() => handleAddCustomStandardToPool()}
                        className="w-full rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                      >
                        {ar ? '+ إضافة معيار' : '+ Add Standard'}
                      </button>
                    </div>
                  </div>
                )}

                {schoolExistingStandards.length > 0 && canEdit && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                    <span className="font-semibold text-slate-700 me-1">
                      {ar ? 'المستخدمة سابقاً في المدرسة:' : 'Previously used in school:'}
                    </span>
                    {schoolExistingStandards.slice(0, 12).map((code) => {
                      const inPool = standardsPool.some((x) => x.code.toLowerCase() === code.toLowerCase());
                      return (
                        <button
                          key={code}
                          type="button"
                          onClick={() => addStandardToPool(code)}
                          disabled={inPool}
                          className={`rounded-md border px-2 py-0.5 font-medium transition cursor-pointer ${
                            inPool
                              ? 'border-teal-200 bg-teal-50 text-teal-700'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-teal-400'
                          }`}
                        >
                          {inPool ? `✓ ${code}` : `+ ${code}`}
                        </button>
                      );
                    })}
                  </div>
                )}

                {standardsPool.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                    {ar
                      ? 'لم تُضف معايير بعد. استخدم النموذج أعلاه أو انقر على "تصفح معاني معايير كامبريدج وإدكسل".'
                      : 'No standards added yet. Use the form above or click “Browse Cambridge & Edexcel Meanings”.'}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {standardsPool.map((item) => (
                      <div
                        key={item.code}
                        className="flex items-start justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                            <span dir="ltr">{item.code}</span>
                            {item.board && (
                              <>
                                <span aria-hidden="true" className="text-slate-300">·</span>
                                <span className="font-medium text-teal-700">{item.board}</span>
                              </>
                            )}
                          </div>
                          {item.meaning && (
                            <p dir="auto" className="mt-0.5 text-[11px] text-slate-600 leading-snug break-words">{item.meaning}</p>
                          )}
                        </div>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => removeStandardFromPool(item.code)}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                            aria-label={ar ? `إزالة ${item.code}` : `Remove ${item.code}`}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 3. Questions + Paper & Standards Dropdowns */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-slate-900">
                      {ar
                        ? `٣. الأسئلة، تعيين الأوراق، وقائمة المعايير (${questions.length})`
                        : `3. Questions, Paper Assignment & Standards Dropdown (${questions.length})`}
                    </h3>
                    <p className="text-xs text-slate-500 break-words">
                      {ar
                        ? 'خصص كل سؤال لورقة واختر معياراً أو أكثر من القائمة المنسدلة بجانب السؤال.'
                        : 'Assign each question to a paper and pick 1 or more standards from the dropdown beside the question.'}
                    </p>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() =>
                        setQuestions((prev) => [
                          ...prev,
                          makeEmptyAnalysisQuestion(prev.length, papers[0]?.id || 'paper-1'),
                        ])
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {ar ? 'إضافة سؤال' : 'Add Question'}
                    </button>
                  )}
                </div>

                <div className="space-y-3">
                  {questions.map((q, qIdx) => (
                    <div
                      key={q.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
                    >
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 items-end">
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                            {ar ? 'رقم السؤال' : 'Question #'}
                          </label>
                          <input
                            type="text"
                            dir="auto"
                            disabled={!canEdit}
                            value={q.label}
                            onChange={(e) =>
                              setQuestions((prev) =>
                                prev.map((item, i) => (i === qIdx ? { ...item, label: e.target.value } : item)),
                              )
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                            {ar ? 'الورقة' : 'Paper'}
                          </label>
                          <select
                            disabled={!canEdit}
                            value={q.paper_id}
                            onChange={(e) =>
                              setQuestions((prev) =>
                                prev.map((item, i) => (i === qIdx ? { ...item, paper_id: e.target.value } : item)),
                              )
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                          >
                            {papers.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-5">
                          <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                            {ar ? 'موضوع / ملاحظة السؤال (اختياري)' : 'Question Topic / Note (Optional)'}
                          </label>
                          <input
                            type="text"
                            dir="auto"
                            disabled={!canEdit}
                            placeholder={ar ? 'مثال: حل مسألة كسور متعددة الخطوات' : 'e.g. Solve multi-step fraction problem'}
                            value={q.prompt}
                            onChange={(e) =>
                              setQuestions((prev) =>
                                prev.map((item, i) => (i === qIdx ? { ...item, prompt: e.target.value } : item)),
                              )
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                            {ar ? 'الدرجة القصوى' : 'Max Mark'}
                          </label>
                          <input
                            type="number"
                            min={0.5}
                            step={0.5}
                            disabled={!canEdit}
                            value={q.max_mark}
                            onChange={(e) =>
                              setQuestions((prev) =>
                                prev.map((item, i) =>
                                  i === qIdx ? { ...item, max_mark: Math.max(0.5, Number(e.target.value) || 1) } : item,
                                ),
                              )
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums font-semibold"
                          />
                        </div>

                        <div className="sm:col-span-1 flex justify-end">
                          {canEdit && questions.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setQuestions((prev) => prev.filter((_, i) => i !== qIdx))}
                              className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                              aria-label={ar ? 'حذف السؤال' : 'Remove question'}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Standard Dropdown beside each question + Attached Standards */}
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        {canEdit && (
                          <div className="min-w-[240px]">
                            <select
                              value={q.dropdownChoice}
                              onChange={(e) => attachStandardFromDropdown(qIdx, e.target.value)}
                              aria-label={ar ? `اختر معياراً للسؤال ${q.label}` : `Select standard for ${q.label}`}
                              className="w-full rounded-lg border border-teal-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-teal-600 focus:outline-none"
                            >
                              <option value="">
                                {standardsPool.length === 0
                                  ? (ar ? 'أضف المعايير في القسم ٢ أولاً…' : 'Add standards in Section 2 first…')
                                  : (ar ? '+ اختر معياراً من القائمة…' : '+ Select standard from pool…')}
                              </option>
                              {standardsPool.map((sp) => (
                                <option
                                  key={sp.code}
                                  value={sp.code}
                                  disabled={q.standards.some((s) => s.toLowerCase() === sp.code.toLowerCase())}
                                >
                                  {sp.code}
                                  {sp.meaning ? ` — ${sp.meaning.slice(0, 48)}${sp.meaning.length > 48 ? '…' : ''}` : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-1.5 flex-1">
                          {q.standards.length === 0 ? (
                            <span className="text-xs font-medium text-amber-700">
                              {ar ? 'اختر معياراً واحداً أو أكثر من القائمة' : 'Select 1 or more standards from the dropdown'}
                            </span>
                          ) : (
                            q.standards.map((std) => {
                              const meta = getStandardMeta(std);
                              return (
                                <span
                                  key={std}
                                  title={meta.meaning || std}
                                  className="inline-flex items-center gap-1.5 rounded-md border border-teal-300 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-900"
                                >
                                  <span dir="ltr">{std}</span>
                                  {canEdit && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setQuestions((prev) =>
                                          prev.map((item, i) =>
                                            i === qIdx
                                              ? { ...item, standards: item.standards.filter((s) => s !== std) }
                                              : item,
                                          ),
                                        )
                                      }
                                      className="text-teal-700 hover:text-rose-600 cursor-pointer"
                                      aria-label={ar ? `إزالة ${std}` : `Remove ${std}`}
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  )}
                                </span>
                              );
                            })
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 4. Student Marks Matrix */}
              {(() => {
                const matrixQuestions =
                  entryStandardFilter === 'all'
                    ? questions
                    : questions.filter((q) => q.standards.includes(entryStandardFilter));
                const entryStdOptions = Array.from(
                  new Set(questions.flatMap((q) => q.standards).map((s) => s.trim()).filter(Boolean)),
                );
                return (
              <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-slate-900">
                      {ar
                        ? `٤. درجات الطلاب لكل سؤال (${visibleStudents.length} طالب)`
                        : `4. Student Marks per Question (${visibleStudents.length} students)`}
                    </h3>
                    <p className="text-xs text-slate-500 break-words">
                      {ar
                        ? 'أدخل درجة كل طالب لكل سؤال أو صفِّ حسب المعيار لعرض وتصحيح الأسئلة المطابقة.'
                        : 'Enter each student’s mark per question or filter by standard to view/grade matching questions.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                    {entryStdOptions.length > 0 && (
                      <select
                        value={entryStandardFilter}
                        onChange={(e) => setEntryStandardFilter(e.target.value)}
                        aria-label={ar ? 'تصفية جدول الدرجات حسب المعيار' : 'Filter marks matrix by standard'}
                        className="rounded-lg border border-teal-300 bg-teal-50/60 px-2.5 py-1.5 text-xs font-semibold text-teal-900"
                      >
                        <option value="all">
                          {ar ? `كل المعايير (${questions.length} سؤال)` : `All Standards (${questions.length} Qs)`}
                        </option>
                        {entryStdOptions.map((std) => (
                          <option key={std} value={std}>
                            {ar ? `المعيار: ${std}` : `Standard: ${std}`}
                          </option>
                        ))}
                      </select>
                    )}
                    {yearGroupOptions.length > 0 && (
                      <select
                        value={filterYearGroup}
                        onChange={(e) => {
                          setFilterYearGroup(e.target.value);
                          setFilterClassId('all');
                        }}
                        aria-label={ar ? 'تصفية حسب المرحلة الدراسية' : 'Filter by Year Group'}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      >
                        <option value="all">{ar ? 'كل المراحل الدراسية' : 'All Year Groups'}</option>
                        {yearGroupOptions.map((yg) => (
                          <option key={yg} value={yg}>
                            {yg}
                          </option>
                        ))}
                      </select>
                    )}
                    <select
                      value={filterClassId}
                      onChange={(e) => setFilterClassId(e.target.value)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    >
                      <option value="all">{ar ? 'كل الفصول' : 'All Classes'}</option>
                      {classes
                        .filter((c) => filterYearGroup === 'all' || (c.year_group || '').trim() === filterYearGroup)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                    </select>
                    <input
                      type="search"
                      placeholder={ar ? 'تصفية طالب…' : 'Filter student…'}
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs flex-1 min-w-0 sm:flex-initial sm:min-w-[140px]"
                    />
                  </div>
                </div>

                {visibleStudents.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                    {ar ? 'لا يوجد طلاب يطابقون تصفية الفصل هذه.' : 'No students match this class filter.'}
                  </p>
                ) : matrixQuestions.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                    {ar ? `لا توجد أسئلة تطابق المعيار "${entryStandardFilter}".` : `No questions match standard “${entryStandardFilter}”.`}
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[540px] border-collapse text-start text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                          <th className="px-3 py-2.5 font-bold sticky start-0 bg-slate-50 z-10 min-w-[140px] whitespace-nowrap">
                            {ar ? 'الطالب' : 'Student'}
                          </th>
                          {matrixQuestions.map((q) => {
                            const pTitle = papers.find((p) => p.id === q.paper_id)?.name;
                            return (
                              <th key={q.id} className="px-3 py-2.5 font-bold min-w-[115px]">
                                <div>
                                  {q.label} <span className="font-normal text-slate-500">(/{q.max_mark})</span>
                                </div>
                                {papers.length > 1 && pTitle && (
                                  <div className="text-[10px] font-semibold text-amber-700 truncate">{pTitle}</div>
                                )}
                                <div className="text-[10px] font-medium text-teal-700 truncate max-w-[120px]">
                                  {q.standards.join(', ') || (ar ? 'بلا معيار' : 'No standard')}
                                </div>
                              </th>
                            );
                          })}
                          <th className="px-3 py-2.5 font-bold text-end whitespace-nowrap">
                            {entryStandardFilter === 'all'
                              ? (ar ? 'المجموع والمتوسط %' : 'Total & Avg %')
                              : (ar ? `نسبة ${entryStandardFilter}` : `${entryStandardFilter} Total %`)}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {visibleStudents.map((st) => {
                          const row = scores[st.id] || {};
                          let totalEarned = 0;
                          let totalPossible = 0;
                          for (const q of matrixQuestions) {
                            const val = (row[q.id] ?? '').trim();
                            if (val !== '' && Number.isFinite(Number(val))) {
                              totalEarned += Math.max(0, Math.min(q.max_mark, Number(val)));
                              totalPossible += q.max_mark;
                            }
                          }
                          const pct =
                            totalPossible > 0 ? Math.round((totalEarned / totalPossible) * 1000) / 10 : null;
                          return (
                            <tr key={st.id} className="hover:bg-slate-50">
                              <td className="px-3 py-2 font-semibold text-slate-900 sticky start-0 bg-white">
                                <span dir="auto">{st.full_name}</span>
                              </td>
                              {matrixQuestions.map((q) => (
                                <td key={q.id} className="px-3 py-2">
                                  <input
                                    type="number"
                                    min={0}
                                    max={q.max_mark}
                                    step="0.5"
                                    disabled={!canEdit}
                                    placeholder="—"
                                    value={row[q.id] ?? ''}
                                    onChange={(e) => {
                                      const v = e.target.value;
                                      setScores((prev) => ({
                                        ...prev,
                                        [st.id]: { ...(prev[st.id] || {}), [q.id]: v },
                                      }));
                                    }}
                                    className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1 text-center tabular-nums text-xs focus:border-teal-600 focus:outline-none disabled:bg-slate-50"
                                  />
                                </td>
                              ))}
                              <td className="px-3 py-2 text-end tabular-nums font-bold text-teal-800 whitespace-nowrap">
                                {pct !== null
                                  ? `${Math.round(totalEarned * 10) / 10}/${Math.round(totalPossible * 10) / 10} (${pct}%)`
                                  : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {canEdit && (
                  <div className="flex justify-end border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSaveAssessment()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {saving
                        ? (ar ? 'جارٍ الحفظ…' : 'Saving…')
                        : (ar ? 'حفظ وحساب المتوسطات' : 'Save & Calculate Averages')}
                    </button>
                  </div>
                )}
              </div>
                );
              })()}
            </div>
          ) : (
            /* ==========================================
               SUB-VIEW 2: STANDARDS & PAPER FILTERS, AVERAGES, BAR CHARTS & BREAKDOWN
               ========================================== */
            <div className="space-y-5">
              {/* Filter Controls */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                    <Filter className="h-3.5 w-3.5 text-teal-600" />
                    <span>{ar ? 'تصفية حسب الورقة والمعيار (أو المعايير)' : 'Filter by Paper & Standard(s)'}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                    {activeAssessmentStandards.length > 0 && (
                      <select
                        value={
                          effectiveSelectedStandards.length === 0
                            ? 'all'
                            : effectiveSelectedStandards.length === 1
                              ? effectiveSelectedStandards[0]
                              : '__multi__'
                        }
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v === 'all') {
                            setSelectedStandards([]);
                          } else if (v !== '__multi__') {
                            setSelectedStandards([v]);
                          }
                        }}
                        aria-label={ar ? 'تصفية التحليلات حسب المعيار' : 'Filter analytics by standard'}
                        className="rounded-lg border border-teal-300 bg-teal-50/70 px-2.5 py-1.5 text-xs font-semibold text-teal-900"
                      >
                        <option value="all">
                          {ar
                            ? `كل المعايير (${activeAssessmentStandards.length})`
                            : `All Standards (${activeAssessmentStandards.length})`}
                        </option>
                        {effectiveSelectedStandards.length > 1 && (
                          <option value="__multi__">
                            {ar
                              ? `تم تحديد ${effectiveSelectedStandards.length} معايير`
                              : `${effectiveSelectedStandards.length} Standards Selected`}
                          </option>
                        )}
                        {activeAssessmentStandards.map((std) => {
                          const meta = getStandardMeta(std);
                          return (
                            <option key={std} value={std}>
                              {std}
                              {meta.meaning ? ` — ${meta.meaning.slice(0, 36)}` : ''}
                            </option>
                          );
                        })}
                      </select>
                    )}
                    {yearGroupOptions.length > 0 && (
                      <select
                        value={filterYearGroup}
                        onChange={(e) => {
                          setFilterYearGroup(e.target.value);
                          setFilterClassId('all');
                        }}
                        aria-label={ar ? 'تصفية حسب المرحلة الدراسية' : 'Filter by Year Group'}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      >
                        <option value="all">{ar ? 'كل المراحل الدراسية' : 'All Year Groups'}</option>
                        {yearGroupOptions.map((yg) => (
                          <option key={yg} value={yg}>
                            {yg}
                          </option>
                        ))}
                      </select>
                    )}
                    <select
                      value={filterClassId}
                      onChange={(e) => setFilterClassId(e.target.value)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    >
                      <option value="all">{ar ? 'كل الفصول' : 'All Classes'}</option>
                      {classes
                        .filter((c) => filterYearGroup === 'all' || (c.year_group || '').trim() === filterYearGroup)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                    </select>
                    <div className="relative flex-1 min-w-0 sm:flex-initial sm:min-w-[140px]">
                      <Search className="pointer-events-none absolute start-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="search"
                        placeholder={ar ? 'ابحث عن طالب…' : 'Search student…'}
                        value={studentSearch}
                        onChange={(e) => setStudentSearch(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 py-1.5 ps-8 pe-2.5 text-xs"
                      />
                    </div>
                    <select
                      value={sortOrder}
                      onChange={(e) => setSortOrder(e.target.value as 'desc' | 'asc' | 'name')}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    >
                      <option value="desc">{ar ? 'الأعلى نسبة % أولاً' : 'Highest % First'}</option>
                      <option value="asc">{ar ? 'الأقل نسبة % أولاً' : 'Lowest % First'}</option>
                      <option value="name">{ar ? 'اسم الطالب أ–ي' : 'Student Name A–Z'}</option>
                    </select>
                  </div>
                </div>

                {/* Paper Filter Segmented Control */}
                {papers.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5">
                    <span className="text-[11px] font-semibold text-slate-500 me-1">
                      {ar ? 'الورقة:' : 'Paper:'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setFilterPaperId('all')}
                      className={`rounded-lg px-3 py-1 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        filterPaperId === 'all'
                          ? 'bg-amber-600 text-white'
                          : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {ar ? `كل الأوراق (${papers.length})` : `All Papers (${papers.length})`}
                    </button>
                    {papers.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setFilterPaperId(p.id)}
                        className={`rounded-lg px-3 py-1 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                          filterPaperId === p.id
                            ? 'bg-amber-600 text-white'
                            : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {p.name}
                      </button>
                    ))}
                  </div>
                )}

                {activeAssessmentStandards.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    {ar
                      ? 'لم تُوسم معايير بعد. انتقل إلى "الأوراق والمعايير والدرجات" لاختيار المعايير.'
                      : 'No standards tagged yet. Switch to “Papers, Standards & Marks” to select standards.'}
                  </p>
                ) : (
                  <div className="space-y-2 border-t border-slate-100 pt-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-slate-500 me-1">
                        {ar ? 'تحديد متعدد للمعايير:' : 'Multi-Select Standards:'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedStandards([])}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                          effectiveSelectedStandards.length === 0
                            ? 'bg-teal-600 text-white'
                            : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {ar
                          ? `كل المعايير (${activeAssessmentStandards.length})`
                          : `All Standards (${activeAssessmentStandards.length})`}
                      </button>
                      {activeAssessmentStandards.map((std) => {
                        const active = effectiveSelectedStandards.includes(std);
                        const meta = getStandardMeta(std);
                        return (
                          <button
                            key={std}
                            type="button"
                            title={meta.meaning || std}
                            onClick={() => toggleStandardFilter(std)}
                            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                              active
                                ? 'bg-slate-900 text-white'
                                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {std}
                          </button>
                        );
                      })}
                    </div>
                    {effectiveSelectedStandards.length > 0 && (
                      <div className="rounded-lg border border-teal-200 bg-teal-50/60 px-3 py-2 text-xs text-teal-950 flex flex-wrap items-center justify-between gap-2">
                        <span>
                          {ar ? (
                            <>
                              عرض الدرجات والمتوسطات للمعايير{' '}
                              <strong dir="ltr">{effectiveSelectedStandards.join(', ')}</strong> ({filteredQuestions.length}{' '}
                              سؤال).
                            </>
                          ) : (
                            <>
                              Showing marks &amp; averages for{' '}
                              <strong>{effectiveSelectedStandards.join(', ')}</strong> ({filteredQuestions.length}{' '}
                              question{filteredQuestions.length === 1 ? '' : 's'}).
                            </>
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedStandards([])}
                          className="font-semibold text-teal-700 hover:underline cursor-pointer"
                        >
                          {ar ? 'مسح التصفية' : 'Clear Filter'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 4-Card Summary & Calculated Averages Strip */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-semibold text-slate-500">
                    {ar ? 'الطلاب المُقيَّمون' : 'Assessed Students'}
                  </p>
                  <p className="mt-1 tabular-nums text-2xl font-bold text-slate-900">
                    {summaryKpis.assessedStudents}{' '}
                    <span className="text-sm font-medium text-slate-400">/ {summaryKpis.totalStudents}</span>
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-semibold text-slate-500">
                    {ar ? 'متوسط الدرجة المحسوب' : 'Calculated Average Score'}
                  </p>
                  <p className="mt-1 tabular-nums text-2xl font-bold text-slate-900">
                    {summaryKpis.avgMark !== null && summaryKpis.avgPossible !== null
                      ? `${summaryKpis.avgMark} / ${summaryKpis.avgPossible}`
                      : '—'}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-semibold text-slate-500">
                    {effectiveSelectedStandards.length > 0
                      ? (ar ? 'نسبة المتوسط المصفاة %' : 'Filtered Average %')
                      : (ar ? 'المتوسط العام %' : 'Overall Average %')}
                  </p>
                  <p className="mt-1 tabular-nums text-2xl font-bold text-teal-700">
                    {summaryKpis.avgPct !== null ? `${summaryKpis.avgPct}%` : '—'}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-semibold text-slate-500">
                    {ar ? 'معدل الإتقان (≥ 80%)' : 'Mastery Rate (≥ 80%)'}
                  </p>
                  <p className="mt-1 tabular-nums text-2xl font-bold text-emerald-700">
                    {summaryKpis.masteryRate !== null ? `${summaryKpis.masteryRate}%` : '—'}
                  </p>
                </div>
              </div>

              {/* Multi-Paper Averages Bar (whenever >= 2 papers exist) */}
              {papers.length > 1 && (
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    {ar ? 'المتوسط حسب ورقة التقييم' : 'Average by Assessment Paper'}
                  </h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {perPaperAnalytics.map((pa) => (
                      <div
                        key={pa.paper.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <p dir="auto" className="text-xs font-bold text-slate-900 truncate">{pa.paper.name}</p>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            {ar
                              ? `${pa.questionCount} أسئلة · العظمى ${pa.maxMark}`
                              : `${pa.questionCount} Qs · max ${pa.maxMark}`}
                          </p>
                        </div>
                        <div className="text-end tabular-nums shrink-0">
                          <p className="text-base font-bold text-teal-700">
                            {pa.avgPct !== null ? `${pa.avgPct}%` : '—'}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {pa.avgMark !== null
                              ? (ar ? `متوسط ${pa.avgMark}/${pa.maxMark}` : `avg ${pa.avgMark}/${pa.maxMark}`)
                              : (ar ? 'بلا درجات' : 'No marks')}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Bar Chart 1: Class Average % by Standard */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-slate-900">
                      {ar ? 'الرسم البياني: متوسط الفصل حسب المعيار (%)' : 'Bar Chart: Class Average by Standard (%)'}
                    </h3>
                    <p className="text-xs text-slate-500 break-words">
                      {ar
                        ? 'انقر على أي عمود معيار لتصفية درجات الطلاب أدناه. يشير الخط المتقطع إلى إتقان 80%.'
                        : 'Click any standard bar to filter student marks below. Dashed line marks 80% mastery.'}
                    </p>
                  </div>
                  {effectiveSelectedStandards.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedStandards([])}
                      className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                    >
                      {ar ? 'عرض كل المعايير' : 'Show All Standards'}
                    </button>
                  )}
                </div>

                {perStandardAnalytics.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">
                    {ar
                      ? 'أضف معايير ودرجات طلاب لعرض الرسم البياني لإتقان المعايير.'
                      : 'Add standards and student marks to see the standard mastery bar chart.'}
                  </p>
                ) : (
                  <div dir="ltr" className="relative pt-4">
                    <div className="relative h-64 border-b border-l border-slate-300 pl-10 pr-2 flex items-end gap-4 overflow-x-auto">
                      {[25, 50, 75, 80, 100].map((mark) => (
                        <div
                          key={mark}
                          style={{ bottom: `${mark}%` }}
                          className={`pointer-events-none absolute left-0 right-0 flex items-center ${
                            mark === 80 ? 'border-t border-dashed border-emerald-500/80' : 'border-t border-slate-100'
                          }`}
                        >
                          <span
                            className={`-mt-2.5 w-9 text-right pr-1.5 text-[10px] tabular-nums ${
                              mark === 80 ? 'font-bold text-emerald-700' : 'text-slate-400'
                            }`}
                          >
                            {mark}%
                          </span>
                        </div>
                      ))}

                      {perStandardAnalytics.map((item) => {
                        const pct = item.avgPct ?? 0;
                        const isSelected = effectiveSelectedStandards.includes(item.standard);
                        const tier = getMasteryLabel(pct, ar);
                        return (
                          <button
                            key={item.standard}
                            type="button"
                            onClick={() => toggleStandardFilter(item.standard)}
                            className="group relative z-10 flex h-full min-w-[84px] flex-1 flex-col items-center justify-end cursor-pointer focus:outline-none"
                            title={`${item.standard}${item.meta.meaning ? `: ${item.meta.meaning}` : ''} (${
                              item.avgPct !== null ? `${item.avgPct}%` : (ar ? 'لا توجد درجات بعد' : 'No scores yet')
                            })`}
                          >
                            <span className="mb-1 text-[11px] font-bold tabular-nums text-slate-800">
                              {item.avgPct !== null ? `${item.avgPct}%` : '—'}
                            </span>
                            <div
                              style={{ height: `${Math.max(item.avgPct !== null ? 4 : 2, pct)}%` }}
                              className={`w-12 max-w-full rounded-t-lg transition-opacity ${
                                item.avgPct === null ? 'bg-slate-200' : tier.barCls
                              } ${
                                effectiveSelectedStandards.length > 0 && !isSelected
                                  ? 'opacity-40 group-hover:opacity-75'
                                  : 'opacity-95 group-hover:opacity-100'
                              } ${isSelected ? 'ring-2 ring-slate-900 ring-offset-1' : ''}`}
                            />
                          </button>
                        );
                      })}
                    </div>

                    <div className="pl-10 pr-2 pt-2 flex gap-4 overflow-x-auto">
                      {perStandardAnalytics.map((item) => {
                        const isSelected = effectiveSelectedStandards.includes(item.standard);
                        return (
                          <div key={item.standard} className="min-w-[84px] flex-1 text-center">
                            <p
                              className={`truncate text-xs font-bold ${
                                isSelected ? 'text-teal-700' : 'text-slate-800'
                              }`}
                              title={item.meta.meaning || item.standard}
                            >
                              {item.standard}
                            </p>
                            <p className="text-[10px] text-slate-500 tabular-nums">
                              {ar
                                ? `${item.questionCount} س · متوسط ${item.avgMark !== null ? `${item.avgMark}/${item.totalPossible}` : '—'}`
                                : `${item.questionCount} Q · avg ${item.avgMark !== null ? `${item.avgMark}/${item.totalPossible}` : '—'}`}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Bar Chart 2: Student Marks in Filtered Standard(s) */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-slate-900">
                      {ar ? 'الرسم البياني: أداء الطلاب ' : 'Bar Chart: Student Performance '}
                      {effectiveSelectedStandards.length > 0
                        ? (ar ? `في ${effectiveSelectedStandards.join(', ')}` : `in ${effectiveSelectedStandards.join(', ')}`)
                        : (ar ? '(جميع المعايير معاً)' : '(All Standards Combined)')}
                    </h3>
                    <p className="text-xs text-slate-500 break-words">
                      {ar
                        ? `يعرض درجة كل طالب ونسبة الإتقان مقارنة بمتوسط الفصل (${summaryKpis.avgPct !== null ? `${summaryKpis.avgPct}%` : '—'}).`
                        : `Displays each student’s mark and percentage mastery alongside the class average (${summaryKpis.avgPct !== null ? `${summaryKpis.avgPct}%` : '—'}).`}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold">
                    <span className="text-emerald-700">{ar ? 'متقن (≥80%)' : 'Mastered (≥80%)'}</span>
                    <span className="text-amber-700">{ar ? 'في طور النمو (60–79%)' : 'Developing (60–79%)'}</span>
                    <span className="text-rose-700">{ar ? 'يحتاج دعماً (<60%)' : 'Needs Support (<60%)'}</span>
                  </div>
                </div>

                {studentAnalysisRows.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">
                    {ar ? 'لا يوجد طلاب يطابقون التصفية الحالية.' : 'No students match the current filter.'}
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {studentAnalysisRows.map((row) => {
                      const pct = row.filteredPct ?? 0;
                      const tier = getMasteryLabel(pct, ar);
                      return (
                        <div key={row.student.id} className="grid grid-cols-12 items-center gap-3">
                          <div dir="auto" className="col-span-4 sm:col-span-3 truncate text-xs font-semibold text-slate-900">
                            {row.student.full_name}
                          </div>
                          <div className="col-span-5 sm:col-span-6">
                            <div className="h-6 w-full overflow-hidden rounded-md bg-slate-100">
                              {row.hasFilteredData && (
                                <div
                                  style={{ width: `${Math.max(2, Math.min(100, pct))}%` }}
                                  className={`h-full rounded-md ${tier.barCls}`}
                                />
                              )}
                            </div>
                          </div>
                          <div className="col-span-3 text-end text-xs tabular-nums">
                            {row.hasFilteredData && row.filteredPct !== null ? (
                              <span>
                                <strong className="text-slate-900">
                                  {row.filteredEarned}/{row.filteredPossible}
                                </strong>{' '}
                                <span className={`font-bold ${tier.textCls}`}>
                                  ({row.filteredPct}% · {tier.label})
                                </span>
                              </span>
                            ) : (
                              <span className="text-slate-400">{ar ? 'بلا درجات' : 'No marks'}</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Complete Student × Paper × Standard Breakdown Table with Calculated Averages Row */}
              {(() => {
                const displayedStandards =
                  effectiveSelectedStandards.length > 0
                    ? activeAssessmentStandards.filter((s) => effectiveSelectedStandards.includes(s))
                    : activeAssessmentStandards;
                const displayedStandardAnalytics = perStandardAnalytics.filter((sa) =>
                  displayedStandards.includes(sa.standard),
                );
                return (
              <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-slate-900">
                      {ar
                        ? `درجات الطلاب ومتوسطات الفصل حسب المعيار${papers.length > 1 ? ' والورقة' : ''}`
                        : `Student Marks & Class Averages by Standard${papers.length > 1 ? ' and Paper' : ''}`}
                    </h3>
                    <p className="text-xs text-slate-500 break-words">
                      {ar
                        ? 'انقر على عنوان أي عمود معيار لتبديل التصفية، أو استخدم قائمة تصفية المعايير أعلاه.'
                        : 'Click any standard column header to toggle filtering, or use the Standard Filter dropdown above.'}
                    </p>
                  </div>
                  {effectiveSelectedStandards.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedStandards([])}
                      className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                    >
                      {ar
                        ? `عرض جميع المعايير (${activeAssessmentStandards.length})`
                        : `Show All ${activeAssessmentStandards.length} Standards`}
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] border-collapse text-start text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                        <th className="px-3 py-2.5 font-bold whitespace-nowrap">{ar ? 'الطالب' : 'Student'}</th>
                        <th className="px-3 py-2.5 font-bold whitespace-nowrap">
                          {effectiveSelectedStandards.length > 0
                            ? (ar ? 'المجموع المصفى' : 'Filtered Total')
                            : (ar ? 'المجموع الكلي' : 'Overall Total')}
                        </th>
                        {papers.length > 1 &&
                          papers.map((p) => (
                            <th key={p.id} className="px-3 py-2.5 font-bold text-amber-800 whitespace-nowrap">
                              {p.name}
                            </th>
                          ))}
                        {displayedStandards.map((std) => {
                          const active = effectiveSelectedStandards.includes(std);
                          const meta = getStandardMeta(std);
                          return (
                            <th key={std} className="px-3 py-2.5 font-bold whitespace-nowrap">
                              <button
                                type="button"
                                title={meta.meaning || std}
                                onClick={() => toggleStandardFilter(std)}
                                className={`hover:underline cursor-pointer ${
                                  active ? 'text-teal-700 underline' : 'text-slate-700'
                                }`}
                              >
                                {std}
                              </button>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {/* Class Average Summary Row */}
                      <tr className="bg-teal-50/70 font-bold text-teal-950 border-b border-teal-200">
                        <td className="px-3 py-2.5">{ar ? 'متوسط الفصل' : 'Class Average'}</td>
                        <td className="px-3 py-2.5 tabular-nums">
                          {summaryKpis.avgPct !== null
                            ? `${summaryKpis.avgMark}/${summaryKpis.avgPossible} (${summaryKpis.avgPct}%)`
                            : '—'}
                        </td>
                        {papers.length > 1 &&
                          perPaperAnalytics.map((pa) => (
                            <td key={pa.paper.id} className="px-3 py-2.5 tabular-nums text-amber-800">
                              {pa.avgPct !== null ? `${pa.avgMark}/${pa.maxMark} (${pa.avgPct}%)` : '—'}
                            </td>
                          ))}
                        {displayedStandardAnalytics.map((sa) => (
                          <td key={sa.standard} className="px-3 py-2.5 tabular-nums">
                            {sa.avgPct !== null ? `${sa.avgMark}/${sa.totalPossible} (${sa.avgPct}%)` : '—'}
                          </td>
                        ))}
                      </tr>

                      {studentAnalysisRows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={
                              2 +
                              (papers.length > 1 ? papers.length : 0) +
                              displayedStandards.length
                            }
                            className="px-3 py-8 text-center text-slate-500"
                          >
                            {ar ? 'لم تُسجل درجات طلاب بعد.' : 'No student marks recorded yet.'}
                          </td>
                        </tr>
                      ) : (
                        studentAnalysisRows.map((row) => (
                          <tr key={row.student.id} className="hover:bg-slate-50">
                            <td className="px-3 py-2.5 font-semibold text-slate-900">
                              <span dir="auto">{row.student.full_name}</span>
                            </td>
                            <td className="px-3 py-2.5 tabular-nums font-bold text-slate-900">
                              {row.hasFilteredData && row.filteredPct !== null
                                ? `${row.filteredEarned}/${row.filteredPossible} (${row.filteredPct}%)`
                                : '—'}
                            </td>
                            {papers.length > 1 &&
                              papers.map((p) => {
                                const pd = row.byPaper[p.id];
                                return (
                                  <td key={p.id} className="px-3 py-2.5 tabular-nums text-slate-700 whitespace-nowrap">
                                    {pd && pd.pct !== null ? `${pd.earned}/${pd.possible} (${pd.pct}%)` : '—'}
                                  </td>
                                );
                              })}
                            {displayedStandards.map((std) => {
                              const cell = row.byStandard[std];
                              if (!cell || cell.pct === null) {
                                return (
                                  <td key={std} className="px-3 py-2.5 tabular-nums text-slate-400">
                                    —
                                  </td>
                                );
                              }
                              const tier = getMasteryLabel(cell.pct, ar);
                              return (
                                <td key={std} className={`px-3 py-2.5 tabular-nums font-semibold whitespace-nowrap ${tier.textCls}`}>
                                  {cell.earned}/{cell.possible} ({cell.pct}%)
                                </td>
                              );
                            })}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
                );
              })()}
            </div>
          )}
        </section>
      </div>

      {/* ==========================================
          CAMBRIDGE & EDEXCEL STANDARDS REFERENCE MODAL
          ========================================== */}
      {referenceOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={ar ? 'مرجع معايير كامبريدج وإدكسل' : 'Cambridge and Edexcel Standards Reference'}
        >
          <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div className="min-w-0">
                <h3 className="text-lg font-bold text-slate-900 font-['Outfit']">
                  {ar ? 'مرجع معايير كامبريدج وإدكسل' : 'Cambridge & Edexcel Standards Reference'}
                </h3>
                <p className="text-xs text-slate-500 break-words">
                  {ar
                    ? 'اقرأ ما يقيسه كل معيار منهجي وأضف المعايير مباشرة إلى قائمة هذا التقييم.'
                    : 'Read what each curriculum standard assesses and add standards directly into this assessment’s dropdown list.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReferenceOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer shrink-0"
                aria-label={ar ? 'إغلاق مرجع المعايير' : 'Close standards reference'}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Filters */}
            <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3">
              <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
                {(['all', 'Cambridge', 'Edexcel'] as const).map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setRefBoardFilter(b)}
                    className={`rounded-md px-3 py-1 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                      refBoardFilter === b
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {b === 'all'
                      ? (ar ? 'جميع المناهج' : 'All Boards')
                      : b === 'Cambridge'
                        ? (ar ? 'كامبريدج' : 'Cambridge')
                        : (ar ? 'إدكسل' : 'Edexcel')}
                  </button>
                ))}
              </div>

              <select
                value={refSubjectFilter}
                onChange={(e) => setRefSubjectFilter(e.target.value)}
                aria-label={ar ? 'تصفية المعايير حسب المادة' : 'Filter standards by subject'}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
              >
                <option value="all">{ar ? 'جميع المواد' : 'All Subjects'}</option>
                {catalogSubjects.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </select>

              <div className="relative w-full min-w-0 flex-1 sm:w-auto sm:min-w-[200px]">
                <Search className="pointer-events-none absolute start-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="search"
                  placeholder={ar ? 'ابحث بالرمز أو المرحلة أو المعنى…' : 'Search code, stage, or meaning…'}
                  value={refSearch}
                  onChange={(e) => setRefSearch(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white py-1.5 ps-8 pe-3 text-xs"
                />
              </div>
            </div>

            {/* Catalog List */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-5 space-y-1">
              {filteredCatalog.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">
                  {ar ? 'لم يتم العثور على معايير تطابق بحثك.' : 'No matching standards found for your search filter.'}
                </p>
              ) : (
                filteredCatalog.map((item) => {
                  const isAdded = standardsPool.some(
                    (sp) => sp.code.toLowerCase() === item.code.toLowerCase(),
                  );
                  return (
                    <div
                      key={item.code}
                      className="flex flex-wrap items-center justify-between gap-4 py-3 first:pt-0 min-w-0"
                    >
                      <div className="flex-1 min-w-[min(100%,220px)]">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span dir="ltr" className="font-bold text-slate-900">{item.code}</span>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="font-semibold text-teal-700">{item.board}</span>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="text-slate-600">{item.subject}</span>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="text-slate-500">{item.stage}</span>
                        </div>
                        <p dir="auto" className="mt-1 text-xs text-slate-700 leading-relaxed break-words">{item.meaning}</p>
                      </div>

                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => {
                            if (isAdded) {
                              removeStandardFromPool(item.code);
                            } else {
                              addStandardToPool(item.code, item.board, item.meaning);
                            }
                          }}
                          className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                            isAdded
                              ? 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200'
                              : 'bg-teal-600 text-white hover:bg-teal-700'
                          }`}
                        >
                          {isAdded ? (
                            <>
                              <Check className="h-3.5 w-3.5" />
                              {ar ? 'مُضاف' : 'Added'}
                            </>
                          ) : (
                            <>
                              <Plus className="h-3.5 w-3.5" />
                              {ar ? 'إضافة إلى التقييم' : 'Add to Assessment'}
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs text-slate-600">
              <span>
                {ar
                  ? `${standardsPool.length} معيار حالياً في قائمة هذا التقييم`
                  : `${standardsPool.length} standard(s) currently in your assessment dropdown`}
              </span>
              <button
                type="button"
                onClick={() => setReferenceOpen(false)}
                className="rounded-lg bg-slate-900 px-4 py-1.5 font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                {ar ? 'تم' : 'Done'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
