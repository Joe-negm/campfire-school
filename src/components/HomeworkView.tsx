import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookCheck,
  CheckCircle2,
  ClipboardCheck,
  MessageSquare,
  Plus,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useI18n } from '../lib/i18n';
import {
  HomeworkAssignment,
  HomeworkCheckRecord,
  HomeworkStatus,
  SchoolClass,
  Subject,
  UserProfile,
  YearGroupConfig,
} from '../types';

interface HomeworkViewProps {
  currentUser: UserProfile;
  users: UserProfile[];
  classes: SchoolClass[];
  subjects: Subject[];
  yearGroups: YearGroupConfig[];
  selectedSubjectId?: string;
  onSelectSubjectId?: (subjectId: string) => void;
  realtimeTick: number;
  isReadOnlyView?: boolean;
}

interface HomeworkListResponse {
  assignments: HomeworkAssignment[];
  checks: HomeworkCheckRecord[];
  parent_links?: Record<string, { has_parent: boolean; parent_names: string[] }>;
}

interface HomeworkCheckResponse {
  checks: HomeworkCheckRecord[];
  auto_messages_sent: Array<{
    student_id: string;
    student_name: string;
    parent_id: string;
    parent_name: string;
    pages: string;
    status: HomeworkStatus;
  }>;
  skipped_no_parent: Array<{ student_id: string; student_name: string }>;
}

interface DraftCheckRow {
  status: HomeworkStatus | '';
  missing_pages: string;
  note: string;
}

const STATUS_BADGE: Record<HomeworkStatus, { label: string; badgeClass: string }> = {
  completed: {
    label: 'Completed',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  missing_pages: {
    label: 'Missing Pages',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  not_done: {
    label: "Didn't Do It",
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
};

export function HomeworkView({
  currentUser,
  users,
  classes,
  subjects,
  yearGroups,
  selectedSubjectId: propSelectedSubjectId,
  onSelectSubjectId,
  realtimeTick,
  isReadOnlyView = false,
}: HomeworkViewProps) {
  const { lang, t } = useI18n();
  const isStaff =
    currentUser.role === 'owner' ||
    currentUser.role === 'admin' ||
    currentUser.role === 'teacher';

  const [localSubjectFilter, setLocalSubjectFilter] = useState<string>('all');
  const effectiveSubjectFilter = propSelectedSubjectId ?? localSubjectFilter;
  const setEffectiveSubjectFilter = (val: string) => {
    setLocalSubjectFilter(val);
    onSelectSubjectId?.(val);
  };

  const [assignments, setAssignments] = useState<HomeworkAssignment[]>([]);
  const [checks, setChecks] = useState<HomeworkCheckRecord[]>([]);
  const [parentLinks, setParentLinks] = useState<
    Record<string, { has_parent: boolean; parent_names: string[] }>
  >({});
  const [selectedHwId, setSelectedHwId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create homework form state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assignedPages, setAssignedPages] = useState('');
  const [dueDate, setDueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [classId, setClassId] = useState('');
  const [targetYearGroup, setTargetYearGroup] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [creating, setCreating] = useState(false);

  // Student check table state
  const [drafts, setDrafts] = useState<Record<string, DraftCheckRow>>({});
  const [savingAll, setSavingAll] = useState(false);
  const [savingStudentId, setSavingStudentId] = useState<string | null>(null);

  const fetchHomework = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiRequest<HomeworkListResponse>('/api/homework');
      setAssignments(res.assignments || []);
      setChecks(res.checks || []);
      if (res.parent_links) setParentLinks(res.parent_links);
      if (
        res.assignments?.length > 0 &&
        (!selectedHwId || !res.assignments.some((a) => a.id === selectedHwId))
      ) {
        setSelectedHwId(res.assignments[0].id);
      } else if (!res.assignments?.length) {
        setSelectedHwId('');
      }
      setError(null);
    } catch (err: any) {
      setError(err.message || (lang === 'ar' ? 'تعذر تحميل الواجبات.' : 'Could not load homework.'));
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void fetchHomework(false);
  }, []);

  useEffect(() => {
    if (realtimeTick > 0) {
      void fetchHomework(true);
    }
  }, [realtimeTick]);

  const selectedHw = useMemo(
    () => assignments.find((a) => a.id === selectedHwId) || null,
    [assignments, selectedHwId],
  );

  // Students applicable to selected homework
  const studentsForSelectedHw = useMemo(() => {
    if (!selectedHw) return [];
    const allStudents = users
      .filter((u) => u.role === 'student')
      .filter((u) => {
        if (selectedHw.school_id && u.school_id && u.school_id !== selectedHw.school_id) {
          return false;
        }
        if (selectedHw.class_id && u.class_id !== selectedHw.class_id) return false;
        if (
          selectedHw.target_year_group &&
          (u.year_group || '').trim().toLowerCase() !==
            selectedHw.target_year_group.trim().toLowerCase()
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
    return allStudents;
  }, [selectedHw, users]);

  // Sync draft rows when selectedHw or checks update
  useEffect(() => {
    if (!selectedHw) {
      setDrafts({});
      return;
    }
    const nextDrafts: Record<string, DraftCheckRow> = {};
    for (const st of studentsForSelectedHw) {
      const existing = checks.find(
        (c) => c.homework_id === selectedHw.id && c.student_id === st.id,
      );
      nextDrafts[st.id] = {
        status: existing?.status || '',
        missing_pages: existing?.missing_pages || '',
        note: existing?.note || '',
      };
    }
    setDrafts(nextDrafts);
  }, [selectedHw?.id, checks, studentsForSelectedHw]);

  const updateDraft = (studentId: string, patch: Partial<DraftCheckRow>) => {
    setDrafts((prev) => ({
      ...prev,
      [studentId]: {
        status: prev[studentId]?.status || '',
        missing_pages: prev[studentId]?.missing_pages || '',
        note: prev[studentId]?.note || '',
        ...patch,
      },
    }));
  };

  const handleCreateHomework = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError(lang === 'ar' ? 'عنوان الواجب مطلوب.' : 'Homework title is required.');
      return;
    }
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ assignment: HomeworkAssignment }>('/api/homework', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          assigned_pages: assignedPages.trim(),
          due_date: dueDate,
          class_id: classId || null,
          target_year_group: targetYearGroup || null,
          subject_id: subjectId || null,
        }),
      });
      setTitle('');
      setDescription('');
      setAssignedPages('');
      setClassId('');
      setTargetYearGroup('');
      setSubjectId('');
      setShowCreateForm(false);
      await fetchHomework(true);
      setSelectedHwId(res.assignment.id);
      setNotice(
        lang === 'ar'
          ? `تم إنشاء الواجب «${res.assignment.title}». يمكنك مراجعة الطلاب أدناه.`
          : `Homework "${res.assignment.title}" created. Check students below.`,
      );
    } catch (err: any) {
      setError(err.message || (lang === 'ar' ? 'تعذر إنشاء الواجب.' : 'Could not create homework.'));
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteHomework = async (hw: HomeworkAssignment) => {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/homework/${hw.id}`, { method: 'DELETE' });
      await fetchHomework(true);
      setNotice(lang === 'ar' ? `تم حذف «${hw.title}».` : `Removed "${hw.title}".`);
    } catch (err: any) {
      setError(err.message || (lang === 'ar' ? 'تعذر حذف الواجب.' : 'Could not delete homework.'));
    }
  };

  const formatSaveNotice = (res: HomeworkCheckResponse) => {
    const parts: string[] = [];
    if (res.auto_messages_sent?.length > 0) {
      const sentSummary = res.auto_messages_sent
        .map((m) =>
          lang === 'ar'
            ? `${m.parent_name} (${m.student_name}: الصفحات ${m.pages})`
            : `${m.parent_name} (${m.student_name}: Pages ${m.pages})`,
        )
        .join(', ');
      parts.push(
        lang === 'ar'
          ? `تم إرسال رسالة تلقائية لأولياء الأمور: ${sentSummary}.`
          : `Automatic message sent to parent(s): ${sentSummary}.`,
      );
    } else {
      parts.push(lang === 'ar' ? 'تم حفظ حالة الواجب.' : 'Homework status saved.');
    }
    if (res.skipped_no_parent?.length > 0) {
      const names = res.skipped_no_parent.map((s) => s.student_name).join(', ');
      parts.push(
        lang === 'ar'
          ? `لا يوجد حساب ولي أمر مرتبط للطلاب: ${names}.`
          : `No linked parent account found for: ${names}.`,
      );
    }
    return parts.join(' ');
  };

  const handleSaveStudentCheck = async (studentId: string, forceNotify = false) => {
    if (!selectedHw) return;
    const draft = drafts[studentId];
    if (!draft || !draft.status) {
      setError(
        lang === 'ar'
          ? 'اختر أولاً: تم الحل، صفحات ناقصة، أو لم يحل الواجب.'
          : "Select Completed, Missing Pages, or Didn't Do It first.",
      );
      return;
    }
    if (draft.status === 'missing_pages' && !draft.missing_pages.trim()) {
      const stName = users.find((u) => u.id === studentId)?.full_name || 'student';
      setError(
        lang === 'ar'
          ? `أدخل أرقام الصفحات الناقصة للطالب ${stName}.`
          : `Enter the missing page numbers for ${stName}.`,
      );
      return;
    }
    setSavingStudentId(studentId);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<HomeworkCheckResponse>(
        `/api/homework/${selectedHw.id}/check`,
        {
          method: 'POST',
          body: JSON.stringify({
            language: lang,
            entries: [
              {
                student_id: studentId,
                status: draft.status,
                missing_pages: draft.missing_pages.trim(),
                note: draft.note.trim(),
                force_notify: forceNotify,
              },
            ],
          }),
        },
      );
      await fetchHomework(true);
      setNotice(formatSaveNotice(res));
    } catch (err: any) {
      setError(err.message || (lang === 'ar' ? 'تعذر حفظ حالة الواجب.' : 'Could not save homework status.'));
    } finally {
      setSavingStudentId(null);
    }
  };

  const handleSaveAllChecks = async () => {
    if (!selectedHw) return;
    const entries: Array<{
      student_id: string;
      status: HomeworkStatus;
      missing_pages: string;
      note: string;
    }> = [];

    for (const st of studentsForSelectedHw) {
      const d = drafts[st.id];
      if (!d || !d.status) continue;
      if (d.status === 'missing_pages' && !d.missing_pages.trim()) {
        setError(
          lang === 'ar'
            ? `أدخل أرقام الصفحات الناقصة للطالب ${st.full_name} قبل الحفظ.`
            : `Enter the missing page numbers for ${st.full_name} before saving.`,
        );
        return;
      }
      entries.push({
        student_id: st.id,
        status: d.status,
        missing_pages: d.missing_pages.trim(),
        note: d.note.trim(),
      });
    }

    if (entries.length === 0) {
      setError(
        lang === 'ar'
          ? 'حدد حالة طالب واحد على الأقل أولاً.'
          : "Mark at least one student as Completed, Missing Pages, or Didn't Do It.",
      );
      return;
    }

    setSavingAll(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<HomeworkCheckResponse>(
        `/api/homework/${selectedHw.id}/check`,
        {
          method: 'POST',
          body: JSON.stringify({ language: lang, entries }),
        },
      );
      await fetchHomework(true);
      setNotice(formatSaveNotice(res));
    } catch (err: any) {
      setError(err.message || (lang === 'ar' ? 'تعذر حفظ قائمة مراجعة الواجب.' : 'Could not save homework checklist.'));
    } finally {
      setSavingAll(false);
    }
  };

  // --- STUDENT / PARENT VIEW ---
  if (!isStaff) {
    const childStudents =
      currentUser.role === 'parent'
        ? users.filter((u) => u.role === 'student' && currentUser.child_ids?.includes(u.id))
        : [currentUser];
    const visibleAssignments =
      effectiveSubjectFilter === 'all'
        ? assignments
        : assignments.filter((hw) => hw.subject_id === effectiveSubjectFilter);

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <BookCheck className="w-5 h-5 text-emerald-600" />
              {t('tab_homework', 'Homework Tracker')}
            </h2>
            <p className="text-sm text-slate-500">
              {currentUser.role === 'parent'
                ? lang === 'ar'
                  ? 'متابعة الواجبات المنزلية وحالة الإنجاز والصفحات غير المحلولة لأبنائك.'
                  : 'View assigned homework, completion status, and any unsolved pages for your child.'
                : lang === 'ar'
                  ? 'استعراض الواجبات المسندة ومواعيد التسليم ونتائج مراجعة المعلم.'
                  : 'View your homework assignments, due dates, and teacher check results.'}
            </p>
          </div>
          {subjects.length > 0 && (
            <select
              value={effectiveSubjectFilter}
              onChange={(e) => setEffectiveSubjectFilter(e.target.value)}
              aria-label={lang === 'ar' ? 'تصفية الواجبات حسب المادة' : 'Filter homework by subject'}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
            >
              <option value="all">
                {lang === 'ar' ? `جميع المواد (${assignments.length})` : `All Subjects (${assignments.length})`}
              </option>
              {subjects.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.icon} {sub.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {error && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-sm text-rose-700">
            {error}
          </div>
        )}

        {loading ? (
          <div className="p-8 bg-white border border-slate-200 rounded-2xl text-center text-sm text-slate-500">
            {lang === 'ar' ? 'جاري تحميل الواجبات…' : 'Loading homework...'}
          </div>
        ) : visibleAssignments.length === 0 ? (
          <div className="p-8 bg-white border border-slate-200 rounded-2xl text-center text-sm text-slate-500">
            {effectiveSubjectFilter !== 'all'
              ? lang === 'ar'
                ? 'لا توجد واجبات مسجلة لهذه المادة بعد.'
                : 'No homework assignments found for the selected subject.'
              : lang === 'ar'
                ? 'لا توجد واجبات مسجلة بعد.'
                : 'No homework assignments recorded yet.'}
          </div>
        ) : (
          <div className="space-y-4">
            {visibleAssignments.map((hw) => (
              <div
                key={hw.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 dir="auto" className="text-base font-bold text-slate-900">{hw.title}</h3>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-1">
                      {hw.subject_name && (
                        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold">
                          {hw.subject_name}
                        </span>
                      )}
                      {hw.assigned_pages && (
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                          {lang === 'ar' ? 'الصفحات:' : 'Pages:'} {hw.assigned_pages}
                        </span>
                      )}
                      <span>{lang === 'ar' ? 'الموعد:' : 'Due:'} {hw.due_date}</span>
                      <span>{lang === 'ar' ? 'المعلم:' : 'By:'} {hw.teacher_name}</span>
                    </div>
                  </div>
                </div>
                {hw.description && <p dir="auto" className="text-sm text-slate-600">{hw.description}</p>}

                <div className="pt-2 border-t border-slate-100 space-y-2">
                  {childStudents.map((st) => {
                    const chk = checks.find(
                      (c) => c.homework_id === hw.id && c.student_id === st.id,
                    );
                    const badge = chk ? STATUS_BADGE[chk.status] : null;
                    const badgeLabel = chk
                      ? chk.status === 'completed'
                        ? t('hw_completed', badge?.label)
                        : chk.status === 'missing_pages'
                          ? t('hw_missing_pages', badge?.label)
                          : t('hw_not_done', badge?.label)
                      : '';
                    return (
                      <div
                        key={st.id}
                        className="flex flex-wrap items-center justify-between gap-2 text-sm bg-slate-50 rounded-xl px-3 py-2"
                      >
                        <span className="font-semibold text-slate-800">{st.full_name}</span>
                        {chk && badge ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-2.5 py-0.5 rounded-lg border text-xs font-semibold ${badge.badgeClass}`}
                            >
                              {badgeLabel}
                            </span>
                            {(chk.status === 'missing_pages' || chk.status === 'not_done') &&
                              chk.missing_pages && (
                                <span className="text-xs font-semibold text-rose-700">
                                  {t('hw_unsolved_pages', 'Unsolved pages')}: {chk.missing_pages}
                                </span>
                              )}
                            {chk.note && (
                              <span dir="auto" className="text-xs text-slate-500">({chk.note})</span>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">
                            {lang === 'ar' ? 'لم تُراجع بعد' : 'Not checked yet'}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // --- STAFF / TEACHER / OWNER / ADMIN VIEW ---
  const summaryCounts = useMemo(() => {
    let completed = 0;
    let missingPages = 0;
    let notDone = 0;
    for (const st of studentsForSelectedHw) {
      const stStatus = drafts[st.id]?.status;
      if (stStatus === 'completed') completed += 1;
      else if (stStatus === 'missing_pages') missingPages += 1;
      else if (stStatus === 'not_done') notDone += 1;
    }
    return { completed, missingPages, notDone };
  }, [studentsForSelectedHw, drafts]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-emerald-600" />
            {t('hw_title', 'Homework Checklist & Parent Alerts')}
          </h2>
          <p className="text-sm text-slate-500">
            {lang === 'ar'
              ? 'حدّد حالة كل طالب (تم الحل، صفحات ناقصة، أو لم يحل الواجب). يتم إرسال رسالة تلقائية لولي الأمر بأرقام الصفحات الناقصة.'
              : "Mark whether each student completed homework, has missing pages, or didn't do it. Missing/unsolved pages automatically message linked parent accounts."}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateForm((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          {showCreateForm ? t('close', 'Close Form') : t('hw_new', 'New Homework')}
        </button>
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-sm text-rose-700 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {showCreateForm && (
        <form
          onSubmit={handleCreateHomework}
          className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4"
        >
          <h3 className="text-base font-bold text-slate-900">{t('hw_create_heading', 'Create Homework Assignment')}</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {lang === 'ar' ? 'عنوان الواجب *' : 'Homework Title *'}
              </label>
              <input
                type="text"
                dir="auto"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={lang === 'ar' ? 'مثال: كتاب التدريبات - الكسور والأعداد الكسرية' : 'e.g. Fractions & Mixed Numbers Workbook'}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {lang === 'ar' ? 'تاريخ التسليم' : 'Due Date'}
              </label>
              <input
                type="date"
                dir="ltr"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {lang === 'ar' ? 'الصفحات المطلوبة (اختياري)' : 'Assigned Pages (Optional)'}
              </label>
              <input
                type="text"
                dir="auto"
                value={assignedPages}
                onChange={(e) => setAssignedPages(e.target.value)}
                placeholder={lang === 'ar' ? 'مثال: الصفحات 12 إلى 16' : 'e.g. Pages 12 - 16'}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {lang === 'ar' ? 'المادة' : 'Subject'}
              </label>
              <select
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="">{lang === 'ar' ? 'الكل / عام' : 'All / General'}</option>
                {subjects.map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {lang === 'ar' ? 'الفصل' : 'Class'}
              </label>
              <select
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="">{lang === 'ar' ? 'كل طلابي' : 'All Accessible Students'}</option>
                {classes.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {lang === 'ar' ? 'المرحلة الدراسية (اختياري)' : 'Year Group (Optional)'}
              </label>
              <select
                value={targetYearGroup}
                onChange={(e) => setTargetYearGroup(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="">{lang === 'ar' ? 'كل المراحل' : 'All Year Groups'}</option>
                {yearGroups.map((yg) => (
                  <option key={yg.id} value={yg.name}>
                    {yg.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {lang === 'ar' ? 'التعليمات والتفاصيل (اختياري)' : 'Instructions / Details (Optional)'}
              </label>
              <input
                type="text"
                dir="auto"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={lang === 'ar' ? 'مثال: حل الأسئلة من 1 إلى 10 مع توضيح الخطوات.' : 'e.g. Solve questions 1 to 10 showing full working.'}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {t('cancel', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={creating}
              className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
            >
              {creating
                ? lang === 'ar' ? 'جاري الإنشاء…' : 'Creating...'
                : lang === 'ar' ? 'إضافة الواجب' : 'Create Homework'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="p-8 bg-white border border-slate-200 rounded-2xl text-center text-sm text-slate-500">
          {lang === 'ar' ? 'جاري تحميل الواجبات المنزلية…' : 'Loading homework assignments...'}
        </div>
      ) : assignments.length === 0 ? (
        <div className="p-8 bg-white border border-slate-200 rounded-2xl text-center space-y-2">
          <p className="text-sm font-semibold text-slate-700">
            {lang === 'ar' ? 'لا توجد واجبات منزلية بعد' : 'No homework assignments yet'}
          </p>
          <p className="text-xs text-slate-500">
            {lang === 'ar'
              ? 'انقر على "واجب جديد" لإضافة واجب ومتابعة إنجاز الطلاب.'
              : 'Click "New Homework" to add an assignment and check off student completion.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Homework Selector List */}
          <div className="lg:col-span-4 space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 px-1">
              {lang === 'ar' ? `الواجبات (${assignments.length})` : `Assignments (${assignments.length})`}
            </h3>
            {assignments.map((hw) => {
              const active = hw.id === selectedHwId;
              return (
                <div
                  key={hw.id}
                  onClick={() => setSelectedHwId(hw.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedHwId(hw.id);
                    }
                  }}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition-all ${
                    active
                      ? 'bg-emerald-50/80 border-emerald-400 shadow-sm'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="min-w-0 flex-1">
                      <p dir="auto" className="font-bold text-sm text-slate-900 truncate">{hw.title}</p>
                      <p className="text-xs text-slate-500 mt-0.5 break-words">
                        {hw.class_name} • {lang === 'ar' ? `التسليم ${hw.due_date}` : `Due ${hw.due_date}`}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        {hw.subject_name && (
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold break-words max-w-full">
                            {hw.subject_name}
                          </span>
                        )}
                        {hw.assigned_pages && (
                          <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 text-[11px] font-semibold break-words max-w-full">
                            {lang === 'ar' ? `الصفحات: ${hw.assigned_pages}` : `Pages: ${hw.assigned_pages}`}
                          </span>
                        )}
                      </div>
                    </div>
                    {!isReadOnlyView && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteHomework(hw);
                        }}
                        title={lang === 'ar' ? 'حذف الواجب' : 'Delete homework'}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Student Check Table */}
          <div className="lg:col-span-8 min-w-0">
            {selectedHw ? (
              <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden min-w-0">
                <div className="p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 min-w-0">
                  <div className="flex-1 min-w-[min(100%,220px)]">
                    <h3 dir="auto" className="text-lg font-bold text-slate-900 break-words">{selectedHw.title}</h3>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5">
                      <span className="break-words">{selectedHw.class_name}</span>
                      {selectedHw.assigned_pages && (
                        <span className="break-words">
                          • {lang === 'ar' ? `الصفحات: ${selectedHw.assigned_pages}` : `Pages: ${selectedHw.assigned_pages}`}
                        </span>
                      )}
                      <span>• {lang === 'ar' ? `التسليم ${selectedHw.due_date}` : `Due ${selectedHw.due_date}`}</span>
                    </div>
                    {selectedHw.description && (
                      <p dir="auto" className="text-xs text-slate-600 mt-1 break-words">{selectedHw.description}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-semibold">
                      {t('hw_completed', 'Done')}: {summaryCounts.completed}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 text-xs font-semibold">
                      {t('hw_missing_pages', 'Missing Pages')}: {summaryCounts.missingPages}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-semibold">
                      {t('hw_not_done', "Didn't Do")}: {summaryCounts.notDone}
                    </span>
                    <button
                      type="button"
                      disabled={savingAll || studentsForSelectedHw.length === 0}
                      onClick={() => void handleSaveAllChecks()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {savingAll ? (lang === 'ar' ? 'جاري الحفظ…' : 'Saving...') : t('hw_save_all', 'Save All & Notify Parents')}
                    </button>
                  </div>
                </div>

                {studentsForSelectedHw.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    {lang === 'ar'
                      ? 'لا يوجد طلاب مطابقون للفصل أو المرحلة المحددة.'
                      : "No students match this homework's class or year group filter."}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {studentsForSelectedHw.map((st) => {
                      const d = drafts[st.id] || { status: '', missing_pages: '', note: '' };
                      const existingCheck = checks.find(
                        (c) => c.homework_id === selectedHw.id && c.student_id === st.id,
                      );
                      const linkInfo = parentLinks[st.id];
                      const needsPages = d.status === 'missing_pages' || d.status === 'not_done';

                      return (
                        <div key={st.id} className="p-4 space-y-2.5 hover:bg-slate-50/50">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-sm text-slate-900">
                                  {st.full_name}
                                </span>
                                {st.username && (
                                  <span dir="ltr" className="text-xs text-slate-400">@{st.username}</span>
                                )}
                                {linkInfo?.has_parent ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[11px] font-semibold">
                                    <MessageSquare className="w-3 h-3" />
                                    {lang === 'ar' ? 'ولي الأمر:' : 'Parent:'} {linkInfo.parent_names.join(', ')}
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-500 text-[11px]">
                                    {lang === 'ar' ? 'لا يوجد ولي أمر مرتبط' : 'No Parent Linked'}
                                  </span>
                                )}
                              </div>
                              {existingCheck?.last_notified_at && (
                                <p className="text-[11px] text-emerald-700 mt-0.5">
                                  {lang === 'ar' ? 'تم إشعار' : 'Auto-notified'}{' '}
                                  {existingCheck.notified_parent_names?.join(', ') || (lang === 'ar' ? 'ولي الأمر' : 'parent')}{' '}
                                  {lang === 'ar' ? 'بتاريخ' : 'on'}{' '}
                                  {new Date(existingCheck.last_notified_at).toLocaleString()}
                                </p>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  updateDraft(st.id, { status: 'completed', missing_pages: '' })
                                }
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                                  d.status === 'completed'
                                    ? 'bg-emerald-600 text-white border-emerald-700'
                                    : 'bg-white text-slate-700 border-slate-300 hover:bg-emerald-50'
                                }`}
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {t('hw_completed', 'Completed')}
                              </button>

                              <button
                                type="button"
                                onClick={() => updateDraft(st.id, { status: 'missing_pages' })}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                                  d.status === 'missing_pages'
                                    ? 'bg-amber-500 text-white border-amber-600'
                                    : 'bg-white text-slate-700 border-slate-300 hover:bg-amber-50'
                                }`}
                              >
                                <AlertTriangle className="w-3.5 h-3.5" />
                                {t('hw_missing_pages', 'Missing Pages')}
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  updateDraft(st.id, {
                                    status: 'not_done',
                                    missing_pages:
                                      d.missing_pages || selectedHw.assigned_pages || '',
                                  })
                                }
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                                  d.status === 'not_done'
                                    ? 'bg-rose-600 text-white border-rose-700'
                                    : 'bg-white text-slate-700 border-slate-300 hover:bg-rose-50'
                                }`}
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                {t('hw_not_done', "Didn't Do It")}
                              </button>

                              <button
                                type="button"
                                disabled={!d.status || savingStudentId === st.id}
                                onClick={() => void handleSaveStudentCheck(st.id, false)}
                                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-40 ms-1 cursor-pointer"
                              >
                                {savingStudentId === st.id ? (lang === 'ar' ? 'جاري الحفظ…' : 'Saving...') : t('save', 'Save')}
                              </button>
                            </div>
                          </div>

                          {needsPages && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 ps-1">
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                                  {t('hw_unsolved_pages', 'Unsolved / Missing Page Numbers')}{' '}
                                  {d.status === 'missing_pages' ? '*' : lang === 'ar' ? '(اختياري)' : '(Optional)'}
                                </label>
                                <input
                                  type="text"
                                  dir="auto"
                                  value={d.missing_pages}
                                  onChange={(e) =>
                                    updateDraft(st.id, { missing_pages: e.target.value })
                                  }
                                  placeholder={lang === 'ar' ? 'مثال: صفحة 14، 15، 16' : 'e.g. Pages 14, 15, 16'}
                                  className="w-full px-2.5 py-1.5 border border-amber-300 bg-white rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                                  {lang === 'ar' ? 'ملاحظة المعلم لولي الأمر (اختياري)' : 'Teacher Note for Parent (Optional)'}
                                </label>
                                <input
                                  type="text"
                                  dir="auto"
                                  value={d.note}
                                  onChange={(e) => updateDraft(st.id, { note: e.target.value })}
                                  placeholder={lang === 'ar' ? 'مثال: يرجى الحل قبل الخميس' : 'e.g. Please complete before Thursday'}
                                  className="w-full px-2.5 py-1.5 border border-slate-300 bg-white rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
