import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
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
import { getAccessibleSubjectIds } from '../lib/hierarchy';
import { exportJsonToExcel } from '../lib/ranking';
import type {
  Department,
  MathQuestion,
  Quiz,
  QuizSubmission,
  SchoolClass,
  StandardsAssessment,
  StandardsAssessmentQuestion,
  Subject,
  UserProfile,
} from '../types';

interface DataAnalysisViewProps {
  currentUser: UserProfile;
  classes: SchoolClass[];
  departments: Department[];
  subjects: Subject[];
  users: UserProfile[];
  bankQuestions: MathQuestion[];
  realtimeTick: number;
  readOnly?: boolean;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

interface DraftQuestionRow {
  id: string;
  label: string;
  prompt: string;
  max_mark: number;
  standards: string[];
  pendingStandard: string;
}

function makeEmptyAnalysisQuestion(index: number): DraftQuestionRow {
  return {
    id: `saq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label: `Q${index + 1}`,
    prompt: '',
    max_mark: 5,
    standards: [],
    pendingStandard: '',
  };
}

function getMasteryLabel(pct: number): { label: string; barCls: string; textCls: string } {
  if (pct >= 80) {
    return { label: 'Mastered', barCls: 'bg-emerald-600', textCls: 'text-emerald-700' };
  }
  if (pct >= 60) {
    return { label: 'Developing', barCls: 'bg-amber-500', textCls: 'text-amber-700' };
  }
  return { label: 'Needs Support', barCls: 'bg-rose-600', textCls: 'text-rose-700' };
}

export const DataAnalysisView: React.FC<DataAnalysisViewProps> = ({
  currentUser,
  classes,
  departments,
  subjects,
  users,
  bankQuestions,
  realtimeTick,
  readOnly = false,
  onNotify,
}) => {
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
  const [questions, setQuestions] = useState<DraftQuestionRow[]>([
    makeEmptyAnalysisQuestion(0),
    makeEmptyAnalysisQuestion(1),
  ]);
  const [scores, setScores] = useState<Record<string, Record<string, string>>>({});
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [quizImportOpen, setQuizImportOpen] = useState(false);

  // Filters & sorting in Analytics + Entry
  const [selectedStandards, setSelectedStandards] = useState<string[]>([]);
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
        if (currentUser.school_id && u.school_id && u.school_id !== currentUser.school_id) return false;
        return true;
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
      onNotify(err.message || 'Could not load data analysis records.', 'error');
      return [] as StandardsAssessment[];
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  const populateFromAssessment = useCallback((a: StandardsAssessment | null) => {
    setConfirmDeleteId(null);
    setSelectedStandards([]);
    if (!a) {
      setSelectedId(null);
      setTitle('');
      setSubjectId('');
      setClassId('');
      setAssessmentDate(new Date().toISOString().slice(0, 10));
      setSourceQuizId(null);
      setQuestions([makeEmptyAnalysisQuestion(0), makeEmptyAnalysisQuestion(1)]);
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
    setQuestions(
      a.questions.map((q) => ({
        id: q.id,
        label: q.label,
        prompt: q.prompt || '',
        max_mark: q.max_mark,
        standards: [...(q.standards || [])],
        pendingStandard: '',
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
  const canEdit =
    !readOnly && (!selectedAssessment || isLeader || selectedAssessment.teacher_id === currentUser.id);

  // Suggested standard tags collected from existing assessments + question bank
  const suggestedStandards = useMemo(() => {
    const set = new Set<string>();
    for (const q of questions) {
      for (const s of q.standards) set.add(s);
    }
    for (const a of assessments) {
      for (const q of a.questions) {
        for (const s of q.standards || []) set.add(s);
      }
    }
    for (const bq of bankQuestions) {
      for (const s of bq.standards || []) set.add(s);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [assessments, bankQuestions, questions]);

  // All unique standards in the currently open assessment
  const activeAssessmentStandards = useMemo(() => {
    const ordered: string[] = [];
    const seen = new Set<string>();
    for (const q of questions) {
      for (const s of q.standards) {
        const clean = s.trim();
        if (clean && !seen.has(clean)) {
          seen.add(clean);
          ordered.push(clean);
        }
      }
    }
    return ordered;
  }, [questions]);

  const effectiveSelectedStandards = useMemo(
    () => selectedStandards.filter((s) => activeAssessmentStandards.includes(s)),
    [activeAssessmentStandards, selectedStandards],
  );

  // Students shown in mark entry and analytics (scoped by class filter & search)
  const visibleStudents = useMemo(() => {
    const needle = studentSearch.trim().toLowerCase();
    return accessibleStudents.filter((st) => {
      const targetClass = filterClassId !== 'all' ? filterClassId : classId || 'all';
      if (targetClass !== 'all' && st.class_id !== targetClass) return false;
      if (needle && !st.full_name.toLowerCase().includes(needle) && !(st.username || '').toLowerCase().includes(needle)) {
        return false;
      }
      return true;
    });
  }, [accessibleStudents, classId, filterClassId, studentSearch]);

  const handleAddStandardToQuestion = (qIdx: number, rawInput?: string) => {
    setQuestions((prev) =>
      prev.map((q, idx) => {
        if (idx !== qIdx) return q;
        const source = rawInput !== undefined ? rawInput : q.pendingStandard;
        const additions = source
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        if (additions.length === 0) return q;
        const nextStds = [...q.standards];
        for (const add of additions) {
          if (!nextStds.some((existing) => existing.toLowerCase() === add.toLowerCase())) {
            nextStds.push(add);
          }
        }
        return {
          ...q,
          standards: nextStds,
          pendingStandard: rawInput !== undefined ? q.pendingStandard : '',
        };
      }),
    );
  };

  const handleImportQuiz = (quiz: Quiz) => {
    const qList = quiz.questions || [];
    if (qList.length === 0) {
      onNotify('That quiz has no interactive questions yet.', 'error');
      return;
    }
    setSelectedId(null);
    setSourceQuizId(quiz.id);
    setTitle(`${quiz.title} — Standards Analysis`);
    setClassId(quiz.class_id || '');
    setFilterClassId(quiz.class_id || 'all');
    setAssessmentDate(quiz.quiz_date || new Date().toISOString().slice(0, 10));

    const importedQuestions: DraftQuestionRow[] = qList.map((qq, idx) => ({
      id: qq.id,
      label: `Q${idx + 1}`,
      prompt: qq.prompt,
      max_mark: qq.points || 1,
      standards: qq.standards && qq.standards.length > 0 ? [...qq.standards] : ['Standard 1'],
      pendingStandard: '',
    }));
    setQuestions(importedQuestions);

    // Pre-fill student marks from quiz submissions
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
      `Imported ${importedQuestions.length} question(s) from "${quiz.title}". Review standards & marks, then save!`,
      'success',
    );
  };

  const handleSaveAssessment = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!title.trim()) {
      onNotify('Enter an assessment title first.', 'error');
      return;
    }
    if (questions.length === 0) {
      onNotify('Add at least 1 question.', 'error');
      return;
    }

    const cleanQuestions: StandardsAssessmentQuestion[] = [];
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      // Flush any typed but not-yet-submitted pendingStandard text
      const pending = q.pendingStandard
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const mergedStandards = Array.from(new Set([...q.standards, ...pending]));
      if (mergedStandards.length === 0) {
        onNotify(`${q.label || `Q${i + 1}`} needs at least 1 standard.`, 'error');
        return;
      }
      cleanQuestions.push({
        id: q.id,
        label: q.label.trim() || `Q${i + 1}`,
        ...(q.prompt.trim() ? { prompt: q.prompt.trim() } : {}),
        max_mark: Math.max(0.5, Number(q.max_mark) || 1),
        standards: mergedStandards,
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
        onNotify('Data analysis marks and standards saved!', 'success');
      } else {
        const res = await apiRequest<{ assessment: StandardsAssessment }>('/api/standards-assessments', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        await loadData();
        populateFromAssessment(res.assessment);
        onNotify('Assessment created! Switch to Charts & Analysis anytime.', 'success');
      }
    } catch (err: any) {
      onNotify(err.message || 'Could not save assessment.', 'error');
    } finally {
      setSaving(false);
    }
  };

  // ==========================================
  // COMPUTED STANDARDS ANALYTICS
  // ==========================================
  const perStandardAnalytics = useMemo(() => {
    return activeAssessmentStandards.map((std) => {
      const matchingQs = questions.filter((q) => q.standards.includes(std));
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
        questionCount: matchingQs.length,
        totalPossible: Math.round(totalPossible * 10) / 10,
        assessedCount,
        avgPct,
        avgMark,
        masteredCount,
      };
    });
  }, [activeAssessmentStandards, questions, scores, visibleStudents]);

  // Filtered questions based on selected standard(s)
  const filteredQuestions = useMemo(() => {
    if (effectiveSelectedStandards.length === 0) return questions;
    return questions.filter((q) => q.standards.some((s) => effectiveSelectedStandards.includes(s)));
  }, [effectiveSelectedStandards, questions]);

  // Per-student breakdown for both filtered standard(s) AND every individual standard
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

      const byStandard: Record<string, { earned: number; possible: number; pct: number | null }> = {};
      for (const std of activeAssessmentStandards) {
        const qsForStd = questions.filter((q) => q.standards.includes(std));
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
  }, [activeAssessmentStandards, filteredQuestions, questions, scores, sortOrder, visibleStudents]);

  const summaryKpis = useMemo(() => {
    const scoredRows = studentAnalysisRows.filter((r) => r.hasFilteredData && r.filteredPct !== null);
    const avgPct =
      scoredRows.length > 0
        ? Math.round((scoredRows.reduce((s, r) => s + (r.filteredPct || 0), 0) / scoredRows.length) * 10) / 10
        : null;
    const mastered = scoredRows.filter((r) => (r.filteredPct || 0) >= 80).length;
    const masteryRate = scoredRows.length > 0 ? Math.round((mastered / scoredRows.length) * 100) : null;
    return {
      assessedStudents: scoredRows.length,
      totalStudents: visibleStudents.length,
      standardsCount: activeAssessmentStandards.length,
      avgPct,
      masteryRate,
    };
  }, [activeAssessmentStandards.length, studentAnalysisRows, visibleStudents.length]);

  const toggleStandardFilter = (std: string) => {
    setSelectedStandards((prev) =>
      prev.includes(std) ? prev.filter((x) => x !== std) : [...prev, std],
    );
  };

  const handleExportExcel = () => {
    if (studentAnalysisRows.length === 0) {
      onNotify('No student data to export.', 'error');
      return;
    }
    const rows = studentAnalysisRows.map((r) => {
      const obj: Record<string, unknown> = {
        Student: r.student.full_name,
        Class: classes.find((c) => c.id === r.student.class_id)?.name || '—',
        'Filtered Standards Earned': r.hasFilteredData ? r.filteredEarned : '—',
        'Filtered Standards Max': r.hasFilteredData ? r.filteredPossible : '—',
        'Filtered Standards %': r.filteredPct !== null ? `${r.filteredPct}%` : '—',
      };
      for (const std of activeAssessmentStandards) {
        const d = r.byStandard[std];
        obj[`${std} (Mark)`] = d && d.pct !== null ? `${d.earned}/${d.possible}` : '—';
        obj[`${std} (%)`] = d && d.pct !== null ? `${d.pct}%` : '—';
      }
      return obj;
    });
    exportJsonToExcel(
      rows,
      'Standards Analysis',
      `standards-analysis-${(title || 'assessment').replace(/[^a-zA-Z0-9]/g, '-')}.xlsx`,
    );
    onNotify('Excel analysis exported!', 'success');
  };

  const handleExportPdf = () => {
    if (studentAnalysisRows.length === 0) {
      onNotify('No student data to export.', 'error');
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
    doc.text(`Date: ${assessmentDate} · Filter: ${filterLabel}`, 14, 25);

    const head = [
      'Student',
      'Filtered Mark',
      'Filtered %',
      ...activeAssessmentStandards.map((s) => `${s}`),
    ];
    const body = studentAnalysisRows.map((r) => [
      r.student.full_name,
      r.hasFilteredData ? `${r.filteredEarned} / ${r.filteredPossible}` : '—',
      r.filteredPct !== null ? `${r.filteredPct}%` : '—',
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
    onNotify('PDF report downloaded!', 'success');
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        Loading standards data analysis…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Data Analysis &amp; Standards Mastery</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Tag 1 or more standards to each question, enter student marks per question, filter by standards, and inspect bar charts.
          </p>
        </div>

        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            {quizzes.some((q) => (q.questions?.length || 0) > 0) && (
              <button
                type="button"
                onClick={() => setQuizImportOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                <Layers className="h-3.5 w-3.5 text-teal-600" />
                Import from Quiz
              </button>
            )}
            <button
              type="button"
              onClick={() => populateFromAssessment(null)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              New Analysis Assessment
            </button>
          </div>
        )}
      </div>

      {/* Optional Import Quiz Picker */}
      {quizImportOpen && !readOnly && (
        <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-teal-950">
              Import Questions &amp; Student Scores from an Existing Quiz
            </h3>
            <button
              type="button"
              onClick={() => setQuizImportOpen(false)}
              className="text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Close
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {quizzes
              .filter((q) => (q.questions?.length || 0) > 0)
              .map((qz) => (
                <button
                  key={qz.id}
                  type="button"
                  onClick={() => handleImportQuiz(qz)}
                  className="rounded-xl border border-slate-200 bg-white p-3 text-left hover:border-teal-500 transition cursor-pointer"
                >
                  <p className="text-xs font-bold text-slate-900 truncate">{qz.title}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                    {qz.questions?.length || 0} questions · {qz.max_mark} pts · {qz.quiz_date}
                  </p>
                </button>
              ))}
          </div>
        </div>
      )}

      {/* Main Split: Assessments Sidebar + Active Workspace */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Saved Assessments Sidebar */}
        <aside className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 lg:col-span-3 h-fit">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Saved Assessments ({assessments.length})</h3>
          </div>
          {assessments.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 p-4 text-xs text-slate-500">
              No saved assessments yet. Build one on the right or import an existing quiz.
            </p>
          ) : (
            <div className="space-y-2 max-h-[65vh] overflow-y-auto">
              {assessments.map((a) => {
                const active = a.id === selectedId;
                const stdSet = new Set(a.questions.flatMap((q) => q.standards || []));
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
                      className="w-full text-left cursor-pointer"
                    >
                      <p className="text-xs font-bold text-slate-900 truncate">{a.title}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                        {a.questions.length} Qs · {stdSet.size} Std{stdSet.size === 1 ? '' : 's'} · {a.assessment_date}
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
                                onNotify('Assessment deleted.', 'info');
                              }}
                              className="font-bold text-rose-600 hover:underline cursor-pointer"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-slate-500 hover:underline cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(a.id)}
                            className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" /> Delete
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
        <section className="space-y-5 lg:col-span-9">
          {/* Sub-view Switcher & Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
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
                Charts &amp; Standards Filter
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
                Questions, Standards &amp; Marks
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
                    Export Excel
                  </button>
                  <button
                    type="button"
                    onClick={handleExportPdf}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5 text-teal-600" />
                    Export PDF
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
                  {saving ? 'Saving…' : selectedAssessment ? 'Save Changes' : 'Save Assessment'}
                </button>
              )}
            </div>
          </div>

          {subView === 'entry' ? (
            /* ==========================================
               SUB-VIEW 1: QUESTIONS, STANDARDS & MARK MATRIX
               ========================================== */
            <div className="space-y-5">
              {/* Assessment Details */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <h3 className="text-base font-bold text-slate-900">1. Assessment Details</h3>
                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Assessment Title</label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      placeholder="e.g. Unit 4 Fractions & Geometry Test"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Subject</label>
                    <select
                      disabled={!canEdit}
                      value={subjectId}
                      onChange={(e) => setSubjectId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                    >
                      <option value="">All / General</option>
                      {editableSubjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.icon} {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Date</label>
                    <input
                      type="date"
                      disabled={!canEdit}
                      value={assessmentDate}
                      onChange={(e) => setAssessmentDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                    />
                  </div>
                </div>
                <div className="sm:max-w-xs">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Target Class</label>
                  <select
                    disabled={!canEdit}
                    value={classId}
                    onChange={(e) => {
                      setClassId(e.target.value);
                      setFilterClassId(e.target.value || 'all');
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                  >
                    <option value="">All My Students</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Questions + Multiple Standards */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      2. Questions &amp; Learning Standards ({questions.length})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Attach 1 or more curriculum standards to each question (type a standard and press Enter or Add).
                    </p>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => setQuestions((prev) => [...prev, makeEmptyAnalysisQuestion(prev.length)])}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Question
                    </button>
                  )}
                </div>

                {suggestedStandards.length > 0 && canEdit && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                    <span className="font-semibold text-slate-700">Existing standards in your school: </span>
                    {suggestedStandards.slice(0, 14).join(' · ')}
                  </div>
                )}

                <div className="space-y-3">
                  {questions.map((q, qIdx) => (
                    <div
                      key={q.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
                    >
                      <div className="grid gap-3 sm:grid-cols-12 items-end">
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-[11px] font-semibold text-slate-600">Question #</label>
                          <input
                            type="text"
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
                        <div className="sm:col-span-7">
                          <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                            Question Topic / Note (Optional)
                          </label>
                          <input
                            type="text"
                            disabled={!canEdit}
                            placeholder="e.g. Solve fraction word problem"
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
                          <label className="mb-1 block text-[11px] font-semibold text-slate-600">Max Mark</label>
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
                              aria-label="Remove question"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Standards for this question */}
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-slate-600">Standards:</span>
                          {q.standards.length === 0 ? (
                            <span className="text-[11px] font-semibold text-amber-700">
                              Add at least 1 standard below
                            </span>
                          ) : (
                            q.standards.map((std) => (
                              <span
                                key={std}
                                className="inline-flex items-center gap-1 rounded-md border border-teal-300 bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-900"
                              >
                                {std}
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
                                    aria-label={`Remove ${std}`}
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                )}
                              </span>
                            ))
                          )}
                        </div>

                        {canEdit && (
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              list={`std-suggest-${q.id}`}
                              placeholder="Type standard (e.g. 5.NF.A.1 or MP.2) — comma-separated for multiple"
                              value={q.pendingStandard}
                              onChange={(e) =>
                                setQuestions((prev) =>
                                  prev.map((item, i) =>
                                    i === qIdx ? { ...item, pendingStandard: e.target.value } : item,
                                  ),
                                )
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleAddStandardToQuestion(qIdx);
                                }
                              }}
                              className="flex-1 min-w-[220px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                            />
                            <datalist id={`std-suggest-${q.id}`}>
                              {suggestedStandards.map((s) => (
                                <option key={s} value={s} />
                              ))}
                            </datalist>
                            <button
                              type="button"
                              onClick={() => handleAddStandardToQuestion(qIdx)}
                              className="rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer whitespace-nowrap"
                            >
                              + Add Standard
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Student Marks Matrix */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      3. Student Marks per Question ({visibleStudents.length} students)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Enter each student’s score for every question. Leave blank if a student was absent.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={filterClassId}
                      onChange={(e) => setFilterClassId(e.target.value)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    >
                      <option value="all">All Classes</option>
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="search"
                      placeholder="Filter student…"
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>

                {visibleStudents.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                    No students match this class filter.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                          <th className="px-3 py-2.5 font-bold sticky left-0 bg-slate-50 z-10 min-w-[160px]">
                            Student
                          </th>
                          {questions.map((q) => (
                            <th key={q.id} className="px-3 py-2.5 font-bold min-w-[110px]">
                              <div>
                                {q.label} <span className="font-normal text-slate-500">(/{q.max_mark})</span>
                              </div>
                              <div className="text-[10px] font-medium text-teal-700 truncate max-w-[120px]">
                                {q.standards.join(', ') || 'No standard'}
                              </div>
                            </th>
                          ))}
                          <th className="px-3 py-2.5 font-bold text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {visibleStudents.map((st) => {
                          const row = scores[st.id] || {};
                          let totalEarned = 0;
                          let totalPossible = 0;
                          for (const q of questions) {
                            const val = (row[q.id] ?? '').trim();
                            if (val !== '' && Number.isFinite(Number(val))) {
                              totalEarned += Math.max(0, Math.min(q.max_mark, Number(val)));
                              totalPossible += q.max_mark;
                            }
                          }
                          return (
                            <tr key={st.id} className="hover:bg-slate-50">
                              <td className="px-3 py-2 font-semibold text-slate-900 sticky left-0 bg-white">
                                {st.full_name}
                              </td>
                              {questions.map((q) => (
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
                              <td className="px-3 py-2 text-right tabular-nums font-bold text-teal-800">
                                {totalPossible > 0
                                  ? `${Math.round(totalEarned * 10) / 10} / ${Math.round(totalPossible * 10) / 10}`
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
                      {saving ? 'Saving…' : 'Save & View Bar Charts'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* ==========================================
               SUB-VIEW 2: STANDARDS FILTER, BAR CHARTS & BREAKDOWN
               ========================================== */
            <div className="space-y-5">
              {/* Filter Controls */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                    <Filter className="h-3.5 w-3.5 text-teal-600" />
                    <span>Filter by Standard(s)</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={filterClassId}
                      onChange={(e) => setFilterClassId(e.target.value)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    >
                      <option value="all">All Classes</option>
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="search"
                        placeholder="Search student…"
                        value={studentSearch}
                        onChange={(e) => setStudentSearch(e.target.value)}
                        className="rounded-lg border border-slate-200 py-1.5 pl-8 pr-2.5 text-xs"
                      />
                    </div>
                    <select
                      value={sortOrder}
                      onChange={(e) => setSortOrder(e.target.value as 'desc' | 'asc' | 'name')}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    >
                      <option value="desc">Highest % First</option>
                      <option value="asc">Lowest % First</option>
                      <option value="name">Student Name A–Z</option>
                    </select>
                  </div>
                </div>

                {activeAssessmentStandards.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No standards tagged yet. Switch to &ldquo;Questions, Standards &amp; Marks&rdquo; to add standards.
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedStandards([])}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        effectiveSelectedStandards.length === 0
                          ? 'bg-teal-600 text-white'
                          : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      All Standards ({activeAssessmentStandards.length})
                    </button>
                    {activeAssessmentStandards.map((std) => {
                      const active = effectiveSelectedStandards.includes(std);
                      return (
                        <button
                          key={std}
                          type="button"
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
                )}
              </div>

              {/* 4-Card Summary Strip */}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-semibold text-slate-500">Assessed Students</p>
                  <p className="mt-1 tabular-nums text-2xl font-bold text-slate-900">
                    {summaryKpis.assessedStudents}{' '}
                    <span className="text-sm font-medium text-slate-400">/ {summaryKpis.totalStudents}</span>
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-semibold text-slate-500">Matching Questions</p>
                  <p className="mt-1 tabular-nums text-2xl font-bold text-slate-900">
                    {filteredQuestions.length}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-semibold text-slate-500">
                    {effectiveSelectedStandards.length > 0 ? 'Filtered Standards Avg' : 'Overall Average'}
                  </p>
                  <p className="mt-1 tabular-nums text-2xl font-bold text-teal-700">
                    {summaryKpis.avgPct !== null ? `${summaryKpis.avgPct}%` : '—'}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-semibold text-slate-500">Mastery Rate (≥ 80%)</p>
                  <p className="mt-1 tabular-nums text-2xl font-bold text-emerald-700">
                    {summaryKpis.masteryRate !== null ? `${summaryKpis.masteryRate}%` : '—'}
                  </p>
                </div>
              </div>

              {/* Bar Chart 1: Class Average % by Standard */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Bar Chart: Class Average by Standard (%)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Click any standard bar to filter student marks below by that standard. Dashed line marks 80% mastery.
                    </p>
                  </div>
                  {effectiveSelectedStandards.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedStandards([])}
                      className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                    >
                      Show All Standards
                    </button>
                  )}
                </div>

                {perStandardAnalytics.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">
                    Add standards and student marks to see the standard mastery bar chart.
                  </p>
                ) : (
                  <div className="relative pt-4">
                    {/* Chart Plot Area */}
                    <div className="relative h-64 border-b border-l border-slate-300 pl-10 pr-2 flex items-end gap-4 overflow-x-auto">
                      {/* Horizontal percentage gridlines */}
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
                        const tier = getMasteryLabel(pct);
                        return (
                          <button
                            key={item.standard}
                            type="button"
                            onClick={() => toggleStandardFilter(item.standard)}
                            className="group relative z-10 flex h-full min-w-[84px] flex-1 flex-col items-center justify-end cursor-pointer focus:outline-none"
                            title={`${item.standard}: ${item.avgPct !== null ? `${item.avgPct}%` : 'No scores yet'}`}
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

                    {/* X-Axis Standard Labels */}
                    <div className="pl-10 pr-2 pt-2 flex gap-4 overflow-x-auto">
                      {perStandardAnalytics.map((item) => {
                        const isSelected = effectiveSelectedStandards.includes(item.standard);
                        return (
                          <div key={item.standard} className="min-w-[84px] flex-1 text-center">
                            <p
                              className={`truncate text-xs font-bold ${
                                isSelected ? 'text-teal-700' : 'text-slate-800'
                              }`}
                              title={item.standard}
                            >
                              {item.standard}
                            </p>
                            <p className="text-[10px] text-slate-500 tabular-nums">
                              {item.questionCount} Q · avg {item.avgMark !== null ? `${item.avgMark}/${item.totalPossible}` : '—'}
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
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Bar Chart: Student Performance{' '}
                      {effectiveSelectedStandards.length > 0
                        ? `in ${effectiveSelectedStandards.join(', ')}`
                        : '(All Standards Combined)'}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Displays each student’s mark and percentage mastery for the active standard filter.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold">
                    <span className="text-emerald-700">Mastered (≥80%)</span>
                    <span className="text-amber-700">Developing (60–79%)</span>
                    <span className="text-rose-700">Needs Support (&lt;60%)</span>
                  </div>
                </div>

                {studentAnalysisRows.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">
                    No students match the current filter.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {studentAnalysisRows.map((row) => {
                      const pct = row.filteredPct ?? 0;
                      const tier = getMasteryLabel(pct);
                      return (
                        <div key={row.student.id} className="grid grid-cols-12 items-center gap-3">
                          <div className="col-span-4 sm:col-span-3 truncate text-xs font-semibold text-slate-900">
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
                          <div className="col-span-3 text-right text-xs tabular-nums">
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
                              <span className="text-slate-400">No marks</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Complete Student × Standard Breakdown Table */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Student Marks by Each Standard
                  </h3>
                  <p className="text-xs text-slate-500">
                    Every student’s exact score in each standard side-by-side. Click any standard column to filter.
                  </p>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                        <th className="px-3 py-2.5 font-bold">Student</th>
                        <th className="px-3 py-2.5 font-bold">
                          {effectiveSelectedStandards.length > 0 ? 'Filtered Total' : 'Overall Total'}
                        </th>
                        {activeAssessmentStandards.map((std) => {
                          const active = effectiveSelectedStandards.includes(std);
                          return (
                            <th key={std} className="px-3 py-2.5 font-bold">
                              <button
                                type="button"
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
                      {studentAnalysisRows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={2 + activeAssessmentStandards.length}
                            className="px-3 py-8 text-center text-slate-500"
                          >
                            No student marks recorded yet.
                          </td>
                        </tr>
                      ) : (
                        studentAnalysisRows.map((row) => (
                          <tr key={row.student.id} className="hover:bg-slate-50">
                            <td className="px-3 py-2.5 font-semibold text-slate-900">
                              {row.student.full_name}
                            </td>
                            <td className="px-3 py-2.5 tabular-nums font-bold text-slate-900">
                              {row.hasFilteredData && row.filteredPct !== null
                                ? `${row.filteredEarned}/${row.filteredPossible} (${row.filteredPct}%)`
                                : '—'}
                            </td>
                            {activeAssessmentStandards.map((std) => {
                              const cell = row.byStandard[std];
                              if (!cell || cell.pct === null) {
                                return (
                                  <td key={std} className="px-3 py-2.5 tabular-nums text-slate-400">
                                    —
                                  </td>
                                );
                              }
                              const tier = getMasteryLabel(cell.pct);
                              return (
                                <td key={std} className={`px-3 py-2.5 tabular-nums font-semibold ${tier.textCls}`}>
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
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
