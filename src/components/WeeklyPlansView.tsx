import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  Save,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { getAccessibleSubjectIds } from '../lib/hierarchy';
import type {
  AssignmentScope,
  Department,
  SchoolClass,
  Subject,
  UserProfile,
  WeeklyPlan,
  WeeklyPlanDayEntry,
  YearGroupConfig,
} from '../types';

interface WeeklyPlansViewProps {
  currentUser: UserProfile;
  classes: SchoolClass[];
  yearGroups?: YearGroupConfig[];
  departments: Department[];
  subjects: Subject[];
  users: UserProfile[];
  selectedSubjectId?: string;
  onSelectSubjectId?: (subjectId: string) => void;
  realtimeTick: number;
  readOnly?: boolean;
  addOnly?: boolean;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const MON_FRI_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const SUN_THU_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];

function getMondayAndFridayIso(): { start: string; end: string } {
  const today = new Date();
  const day = today.getDay(); // 0=Sun..6=Sat
  const diffToMon = day === 0 ? 1 : 1 - day;
  const mon = new Date(today);
  mon.setDate(today.getDate() + diffToMon);
  const fri = new Date(mon);
  fri.setDate(mon.getDate() + 4);
  return {
    start: mon.toISOString().slice(0, 10),
    end: fri.toISOString().slice(0, 10),
  };
}

function makePresetDays(dayNames: string[]): WeeklyPlanDayEntry[] {
  return dayNames.map((day) => ({ day, focus: '', activities: '', homework: '' }));
}

const DAY_TRANSLATIONS_AR: Record<string, string> = {
  monday: 'الإثنين',
  tuesday: 'الثلاثاء',
  wednesday: 'الأربعاء',
  thursday: 'الخميس',
  friday: 'الجمعة',
  saturday: 'السبت',
  sunday: 'الأحد',
};

function translateDayDisplay(day: string, ar: boolean): string {
  if (!ar) return day;
  const trimmed = day.trim();
  const mapped = DAY_TRANSLATIONS_AR[trimmed.toLowerCase()];
  if (mapped) return mapped;
  const dayNumMatch = /^day\s+(\d+)$/i.exec(trimmed);
  if (dayNumMatch) return `اليوم ${dayNumMatch[1]}`;
  return day;
}

export const WeeklyPlansView: React.FC<WeeklyPlansViewProps> = ({
  currentUser,
  classes,
  yearGroups = [],
  departments,
  subjects,
  users,
  selectedSubjectId: propSelectedSubjectId,
  onSelectSubjectId,
  realtimeTick,
  readOnly = false,
  addOnly = false,
  onNotify,
}) => {
  const { lang } = useI18n();
  const ar = lang === 'ar';
  const canAdd = !readOnly || addOnly;
  const isStaff = ['owner', 'admin', 'teacher'].includes(currentUser.role);
  const isLeader = currentUser.role === 'owner' || currentUser.role === 'admin';

  const [plans, setPlans] = useState<WeeklyPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [localSubjectFilter, setLocalSubjectFilter] = useState('all');
  const subjectFilter =
    !isStaff && propSelectedSubjectId !== undefined ? propSelectedSubjectId : localSubjectFilter;
  const setSubjectFilter = (val: string) => {
    setLocalSubjectFilter(val);
    if (!isStaff) {
      onSelectSubjectId?.(val);
    }
  };
  const [shareFilter, setShareFilter] = useState<'all' | 'students' | 'parents' | 'private'>('all');
  const [childFilter, setChildFilter] = useState('all');

  // Editor State (Staff)
  const initialDates = useMemo(() => getMondayAndFridayIso(), []);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [weekStart, setWeekStart] = useState(initialDates.start);
  const [weekEnd, setWeekEnd] = useState(initialDates.end);
  const [subjectId, setSubjectId] = useState('');
  const [assignmentScope, setAssignmentScope] = useState<AssignmentScope>('all');
  const [classId, setClassId] = useState('');
  const [targetYearGroup, setTargetYearGroup] = useState('');
  const [studentIds, setStudentIds] = useState<string[]>([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [summary, setSummary] = useState('');
  const [days, setDays] = useState<WeeklyPlanDayEntry[]>(() => makePresetDays(MON_FRI_DAYS));
  const [shareWithStudents, setShareWithStudents] = useState(true);
  const [shareWithParents, setShareWithParents] = useState(true);

  const editableSubjects = useMemo(() => {
    if (isLeader) return subjects;
    const allowedIds = getAccessibleSubjectIds(currentUser, departments, subjects, users);
    return subjects.filter((s) => allowedIds.has(s.id));
  }, [currentUser, departments, isLeader, subjects, users]);

  const schoolStudents = useMemo(() => {
    return users
      .filter((u) => {
        if (u.role !== 'student') return false;
        if (currentUser.role === 'owner') return true;
        return (u.school_id ?? null) === (currentUser.school_id ?? null);
      })
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [currentUser.role, currentUser.school_id, users]);

  const yearGroupOptions = useMemo(() => {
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

  const loadPlans = useCallback(async () => {
    try {
      const res = await apiRequest<{ weekly_plans: WeeklyPlan[] }>('/api/weekly-plans');
      setPlans(res.weekly_plans || []);
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر تحميل الخطط الأسبوعية.' : 'Could not load weekly plans.'), 'error');
    } finally {
      setLoading(false);
    }
  }, [ar, onNotify]);

  useEffect(() => {
    loadPlans();
  }, [loadPlans, realtimeTick]);

  const loadPlanIntoEditor = useCallback(
    (plan: WeeklyPlan | null) => {
      setConfirmDeleteId(null);
      setStudentSearch('');
      if (!plan) {
        const d = getMondayAndFridayIso();
        setSelectedPlanId(null);
        setTitle('');
        setWeekStart(d.start);
        setWeekEnd(d.end);
        setSubjectId(editableSubjects[0]?.id || '');
        setAssignmentScope('all');
        setClassId('');
        setTargetYearGroup('');
        setStudentIds([]);
        setSummary('');
        setDays(makePresetDays(MON_FRI_DAYS));
        setShareWithStudents(true);
        setShareWithParents(true);
        return;
      }
      setSelectedPlanId(plan.id);
      setTitle(plan.title);
      setWeekStart(plan.week_start);
      setWeekEnd(plan.week_end);
      setSubjectId(plan.subject_id || '');
      setAssignmentScope(plan.assignment_scope || 'all');
      setClassId(plan.class_id || '');
      setTargetYearGroup(plan.target_year_group || '');
      setStudentIds(Array.isArray(plan.student_ids) ? plan.student_ids : []);
      setSummary(plan.summary || '');
      setDays(
        plan.days && plan.days.length > 0
          ? plan.days.map((d) => ({
              day: d.day,
              focus: d.focus || '',
              activities: d.activities || '',
              homework: d.homework || '',
            }))
          : makePresetDays(MON_FRI_DAYS),
      );
      setShareWithStudents(Boolean(plan.share_with_students));
      setShareWithParents(Boolean(plan.share_with_parents));
    },
    [editableSubjects],
  );

  const selectedPlan = plans.find((p) => p.id === selectedPlanId) || null;
  const canEditSelected = selectedPlan
    ? !readOnly && (isLeader || selectedPlan.teacher_id === currentUser.id)
    : canAdd;

  const handleApplyDayPreset = (preset: string[]) => {
    setDays((prev) =>
      preset.map((dayName, idx) => {
        const existing =
          prev.find((d) => d.day.trim().toLowerCase() === dayName.toLowerCase()) || prev[idx];
        return {
          day: dayName,
          focus: existing?.focus || '',
          activities: existing?.activities || '',
          homework: existing?.homework || '',
        };
      }),
    );
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      onNotify(ar ? 'أدخل عنوان الخطة الأسبوعية أولاً.' : 'Enter a weekly plan title first.', 'error');
      return;
    }
    if (!weekStart || !weekEnd || weekEnd < weekStart) {
      onNotify(ar ? 'اختر تاريخ بداية ونهاية أسبوع صحيحين.' : 'Choose a valid week start and end date.', 'error');
      return;
    }
    if (assignmentScope === 'class' && !classId) {
      onNotify(ar ? 'اختر الفصل المستهدف.' : 'Select a target class.', 'error');
      return;
    }
    if (assignmentScope === 'year_group' && !targetYearGroup) {
      onNotify(ar ? 'اختر المرحلة الدراسية المستهدفة.' : 'Select a target year group.', 'error');
      return;
    }
    if (assignmentScope === 'selected' && studentIds.length === 0) {
      onNotify(ar ? 'اختر طالباً واحداً على الأقل.' : 'Select at least one student.', 'error');
      return;
    }

    const cleanedDays = days
      .map((d) => ({
        day: d.day.trim(),
        focus: d.focus.trim(),
        activities: d.activities.trim(),
        ...(d.homework?.trim() ? { homework: d.homework.trim() } : {}),
      }))
      .filter((d) => d.day && (d.focus || d.activities || d.homework));

    if (cleanedDays.length === 0 && !summary.trim()) {
      onNotify(ar ? 'أضف نظرة عامة أو املأ يوماً واحداً على الأقل.' : 'Add an overview or fill in at least one day entry.', 'error');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        week_start: weekStart,
        week_end: weekEnd,
        subject_id: subjectId || null,
        assignment_scope: assignmentScope,
        class_id: assignmentScope === 'class' ? classId || null : null,
        target_year_group: assignmentScope === 'year_group' ? targetYearGroup || null : null,
        student_ids: assignmentScope === 'selected' ? studentIds : [],
        summary: summary.trim(),
        days: cleanedDays,
        share_with_students: shareWithStudents,
        share_with_parents: shareWithParents,
      };
      if (selectedPlan) {
        const res = await apiRequest<{ weekly_plan: WeeklyPlan }>(`/api/weekly-plans/${selectedPlan.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        loadPlanIntoEditor(res.weekly_plan);
        onNotify(ar ? 'تم تحديث الخطة الأسبوعية!' : 'Weekly plan updated!', 'success');
      } else {
        const res = await apiRequest<{ weekly_plan: WeeklyPlan }>('/api/weekly-plans', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        loadPlanIntoEditor(res.weekly_plan);
        onNotify(ar ? 'تم حفظ الخطة الأسبوعية!' : 'Weekly plan saved!', 'success');
      }
      await loadPlans();
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر حفظ الخطة الأسبوعية.' : 'Could not save weekly plan.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickShareToggle = async (
    plan: WeeklyPlan,
    field: 'share_with_students' | 'share_with_parents',
  ) => {
    setTogglingId(`${plan.id}:${field}`);
    try {
      const nextVal = !plan[field];
      const res = await apiRequest<{ weekly_plan: WeeklyPlan }>(`/api/weekly-plans/${plan.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ [field]: nextVal }),
      });
      if (selectedPlan?.id === plan.id) {
        if (field === 'share_with_students') setShareWithStudents(nextVal);
        else setShareWithParents(nextVal);
      }
      setPlans((prev) => prev.map((p) => (p.id === plan.id ? res.weekly_plan : p)));
      onNotify(
        field === 'share_with_students'
          ? nextVal
            ? (ar ? 'أصبحت الخطة مرئية للطلاب الآن.' : 'Plan is now visible to students.')
            : (ar ? 'تم إخفاء الخطة عن الطلاب.' : 'Plan hidden from students.')
          : nextVal
            ? (ar ? 'أصبحت الخطة مرئية لأولياء الأمور الآن.' : 'Plan is now visible to parents.')
            : (ar ? 'تم إخفاء الخطة عن أولياء الأمور.' : 'Plan hidden from parents.'),
        'success',
      );
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر تحديث إعداد المشاركة.' : 'Could not update sharing setting.'), 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const handleDeletePlan = async (planId: string) => {
    try {
      await apiRequest(`/api/weekly-plans/${planId}`, { method: 'DELETE' });
      onNotify(ar ? 'تم حذف الخطة الأسبوعية.' : 'Weekly plan deleted.', 'info');
      if (selectedPlanId === planId) loadPlanIntoEditor(null);
      await loadPlans();
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر حذف الخطة الأسبوعية.' : 'Could not delete weekly plan.'), 'error');
    }
  };

  const filteredPlans = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return plans.filter((p) => {
      if (subjectFilter !== 'all' && p.subject_id !== subjectFilter) return false;
      if (isStaff) {
        if (shareFilter === 'students' && !p.share_with_students) return false;
        if (shareFilter === 'parents' && !p.share_with_parents) return false;
        if (shareFilter === 'private' && (p.share_with_students || p.share_with_parents)) return false;
      }
      if (
        currentUser.role === 'parent' &&
        childFilter !== 'all' &&
        !(p.matched_child_names || []).includes(childFilter)
      ) {
        return false;
      }
      if (needle) {
        const hay = [
          p.title,
          p.subject_name || '',
          p.teacher_name || '',
          p.target_label || '',
          p.summary || '',
          ...p.days.map((d) => `${d.day} ${d.focus} ${d.activities}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [childFilter, currentUser.role, isStaff, plans, searchQuery, shareFilter, subjectFilter]);

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        {ar ? 'جارٍ تحميل الخطط الأسبوعية…' : 'Loading weekly plans…'}
      </div>
    );
  }

  // ==========================================
  // STUDENT & PARENT VIEW
  // ==========================================
  if (!isStaff) {
    const linkedChildrenNames = Array.from(
      new Set(plans.flatMap((p) => p.matched_child_names || [])),
    );

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 min-w-0">
          <div className="flex-1 min-w-[min(100%,240px)]">
            <h2 className="text-2xl font-bold text-slate-900 break-words">
              {currentUser.role === 'parent'
                ? (ar ? 'الخطط الأسبوعية للأبناء' : 'Child Weekly Plans')
                : (ar ? 'خطط التعلم الأسبوعية' : 'Weekly Learning Plans')}
            </h2>
            <p className="mt-0.5 text-sm text-slate-600 break-words">
              {currentUser.role === 'parent'
                ? (ar ? 'راجع موضوعات الدروس القادمة والأنشطة الصفية والواجبات التي يشاركها المعلمون.' : 'Review upcoming lesson topics, class activities, and homework shared by teachers.')
                : (ar ? 'تابع تركيز معلميك الأسبوعي وأنشطة الدروس والتدريبات المنزلية.' : 'Follow your teachers’ weekly focus, lesson activities, and home practice.')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            {currentUser.role === 'parent' && linkedChildrenNames.length > 1 && (
              <select
                value={childFilter}
                onChange={(e) => setChildFilter(e.target.value)}
                aria-label={ar ? 'تصفية الخطط الأسبوعية حسب الابن' : 'Filter weekly plans by child'}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
              >
                <option value="all">{ar ? 'جميع الأبناء' : 'All Children'}</option>
                {linkedChildrenNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              aria-label={ar ? 'تصفية الخطط الأسبوعية حسب المادة' : 'Filter weekly plans by subject'}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
            >
              <option value="all">{ar ? 'جميع المواد' : 'All Subjects'}</option>
              {subjects.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.name}
                </option>
              ))}
            </select>
            <div className="relative flex-1 min-w-[160px] sm:flex-initial">
              <Search className="pointer-events-none absolute start-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="search"
                placeholder={ar ? 'ابحث في الخطط…' : 'Search plans…'}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white py-2 ps-8 pe-3 text-xs"
              />
            </div>
          </div>
        </div>

        {filteredPlans.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
            {ar ? 'لم تتم مشاركة أي خطط أسبوعية بعد. تحقق لاحقاً بعد نشر معلمك لخطة هذا الأسبوع.' : 'No weekly plans have been shared yet. Check back after your teacher publishes this week’s plan.'}
          </div>
        ) : (
          <div className="space-y-5">
            {filteredPlans.map((plan) => (
              <article
                key={plan.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                      <span className="inline-flex items-center gap-1 rounded-md bg-teal-50 px-2.5 py-0.5 text-teal-800 tabular-nums">
                        <CalendarDays className="h-3.5 w-3.5" />
                        {plan.week_start} – {plan.week_end}
                      </span>
                      {plan.subject_name && (
                        <span className="rounded-md bg-slate-100 px-2.5 py-0.5 text-slate-700">
                          {plan.subject_name}
                        </span>
                      )}
                      {plan.matched_child_names && plan.matched_child_names.length > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2.5 py-0.5 text-blue-800">
                          <Users className="h-3 w-3" />
                          {plan.matched_child_names.join(', ')}
                        </span>
                      )}
                    </div>
                    <h3 dir="auto" className="text-lg font-bold text-slate-900 break-words">{plan.title}</h3>
                    <p className="text-xs text-slate-500 break-words">
                      {plan.teacher_name || (ar ? 'المعلم' : 'Teacher')}
                      {plan.target_label ? ` · ${plan.target_label}` : ''}
                    </p>
                  </div>
                </div>

                {plan.summary && (
                  <div dir="auto" className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700 whitespace-pre-wrap break-words">
                    {plan.summary}
                  </div>
                )}

                {plan.days.length > 0 && (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                    {plan.days.map((entry, idx) => (
                      <div
                        key={`${plan.id}-day-${idx}`}
                        className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2 min-w-0"
                      >
                        <p dir="auto" className="text-xs font-bold uppercase tracking-wide text-teal-800 border-b border-slate-200 pb-1.5">
                          {translateDayDisplay(entry.day, ar)}
                        </p>
                        {entry.focus && (
                          <div>
                            <p className="text-[11px] font-semibold text-slate-500">{ar ? 'التركيز والأهداف' : 'Focus & Objectives'}</p>
                            <p dir="auto" className="text-xs font-medium text-slate-900 whitespace-pre-wrap break-words">{entry.focus}</p>
                          </div>
                        )}
                        {entry.activities && (
                          <div>
                            <p className="text-[11px] font-semibold text-slate-500">{ar ? 'أنشطة الدرس' : 'Lesson Activities'}</p>
                            <p dir="auto" className="text-xs text-slate-700 whitespace-pre-wrap break-words">{entry.activities}</p>
                          </div>
                        )}
                        {entry.homework && (
                          <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1.5">
                            <p className="text-[11px] font-semibold text-amber-900">{ar ? 'الواجب / التدريب المنزلي' : 'Homework / Practice'}</p>
                            <p dir="auto" className="text-xs text-amber-950 whitespace-pre-wrap break-words">{entry.homework}</p>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ==========================================
  // STAFF VIEW (CREATE, EDIT, SHARE WITH STUDENTS & PARENTS)
  // ==========================================
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 min-w-0">
        <div className="flex-1 min-w-[min(100%,240px)]">
          <h2 className="text-2xl font-bold text-slate-900 break-words">
            {ar ? 'الخطط الأسبوعية للمعلمين' : 'Teacher Weekly Plans'}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600 break-words">
            {ar ? 'أنشئ وعدّل خطط الدروس الأسبوعية حسب الفصل أو المرحلة أو طلاب محددين، وشاركها مع الطلاب وأولياء الأمور.' : 'Create and edit weekly lesson plans by class, year group, or individual students, and share them with students and parents.'}
          </p>
        </div>
        {canAdd && (
          <button
            type="button"
            onClick={() => loadPlanIntoEditor(null)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer shrink-0"
          >
            <Plus className="h-4 w-4" />
            {ar ? 'خطة أسبوعية جديدة' : 'New Weekly Plan'}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Saved Weekly Plans List */}
        <div className="space-y-3 min-w-0 lg:col-span-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {ar ? `الخطط المحفوظة (${filteredPlans.length})` : `Saved Plans (${filteredPlans.length})`}
              </h3>
            </div>
            <div className="space-y-2">
              <div className="relative">
                <Search className="pointer-events-none absolute start-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="search"
                  placeholder={ar ? 'ابحث في الخطط…' : 'Search plans…'}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 py-1.5 ps-8 pe-2.5 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={subjectFilter}
                  onChange={(e) => setSubjectFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="all">{ar ? 'جميع المواد' : 'All Subjects'}</option>
                  {editableSubjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  value={shareFilter}
                  onChange={(e) => setShareFilter(e.target.value as typeof shareFilter)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="all">{ar ? 'كل حالات العرض' : 'All Visibility'}</option>
                  <option value="students">{ar ? 'مشاركة مع الطلاب' : 'Shared w/ Students'}</option>
                  <option value="parents">{ar ? 'مشاركة مع أولياء الأمور' : 'Shared w/ Parents'}</option>
                  <option value="private">{ar ? 'خاصة فقط' : 'Private Only'}</option>
                </select>
              </div>
            </div>

            {filteredPlans.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                {ar ? 'لا توجد خطط أسبوعية تطابق هذا الفلتر بعد.' : 'No weekly plans match this filter yet.'}
              </p>
            ) : (
              <div className="space-y-2.5 max-h-[68vh] overflow-y-auto">
                {filteredPlans.map((plan) => {
                  const isSel = plan.id === selectedPlanId;
                  const canManageThis =
                    !readOnly && (isLeader || plan.teacher_id === currentUser.id);
                  return (
                    <div
                      key={plan.id}
                      className={`rounded-xl border p-3 transition space-y-2 ${
                        isSel
                          ? 'border-teal-600 bg-teal-50/70'
                          : 'border-slate-200 bg-white hover:border-teal-300'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => loadPlanIntoEditor(plan)}
                        className="w-full text-start cursor-pointer"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p dir="auto" className="text-sm font-bold text-slate-900 min-w-0 break-words">{plan.title}</p>
                          <Pencil className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                          {plan.week_start} → {plan.week_end}
                          {plan.subject_name ? ` · ${plan.subject_name}` : ''}
                        </p>
                        <p className="mt-0.5 text-[11px] font-medium text-teal-800">
                          {plan.target_label || (ar ? 'جميع الطلاب' : 'All Students')} · {ar ? `${plan.days.length} يوم` : `${plan.days.length} day(s)`}
                        </p>
                      </button>

                      {/* Quick Student & Parent Share Toggles */}
                      <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2">
                        <button
                          type="button"
                          disabled={!canManageThis || togglingId === `${plan.id}:share_with_students`}
                          onClick={() => handleQuickShareToggle(plan, 'share_with_students')}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition cursor-pointer disabled:opacity-60 ${
                            plan.share_with_students
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {plan.share_with_students ? (
                            <Eye className="h-3 w-3" />
                          ) : (
                            <EyeOff className="h-3 w-3" />
                          )}
                          {ar ? `الطلاب: ${plan.share_with_students ? 'مشارك' : 'مخفي'}` : `Students: ${plan.share_with_students ? 'Shared' : 'Hidden'}`}
                        </button>
                        <button
                          type="button"
                          disabled={!canManageThis || togglingId === `${plan.id}:share_with_parents`}
                          onClick={() => handleQuickShareToggle(plan, 'share_with_parents')}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition cursor-pointer disabled:opacity-60 ${
                            plan.share_with_parents
                              ? 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {plan.share_with_parents ? (
                            <Eye className="h-3 w-3" />
                          ) : (
                            <EyeOff className="h-3 w-3" />
                          )}
                          {ar ? `أولياء الأمور: ${plan.share_with_parents ? 'مشارك' : 'مخفي'}` : `Parents: ${plan.share_with_parents ? 'Shared' : 'Hidden'}`}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Weekly Plan Editor */}
        <form
          onSubmit={handleSavePlan}
          className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 min-w-0 lg:col-span-8 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 min-w-0">
            <div className="flex-1 min-w-[min(100%,240px)]">
              <h3 dir="auto" className="text-base font-bold text-slate-900 break-words">
                {selectedPlan
                  ? (ar ? `تعديل الخطة الأسبوعية: ${selectedPlan.title}` : `Edit Weekly Plan: ${selectedPlan.title}`)
                  : (ar ? 'إنشاء خطة أسبوعية جديدة' : 'Create New Weekly Plan')}
              </h3>
              <p className="text-xs text-slate-500 break-words">
                {selectedPlan
                  ? (ar
                      ? `أنشئت بواسطة ${selectedPlan.teacher_name || 'المعلم'} · آخر تحديث ${new Date(selectedPlan.updated_at).toLocaleDateString('ar-EG')}`
                      : `Created by ${selectedPlan.teacher_name || 'Teacher'} · Last updated ${new Date(selectedPlan.updated_at).toLocaleDateString()}`)
                  : (ar
                      ? 'حدّد الأهداف الأسبوعية والأنشطة اليومية والواجبات، ثم اختر مشاركتها مع الطلاب وأولياء الأمور.'
                      : 'Outline weekly goals, daily activities, and homework, then choose whether to share with students and parents.')}
              </p>
              {selectedPlan && readOnly && addOnly && (
                <p className="mt-1 text-xs font-semibold text-amber-800">
                  {ar
                    ? 'الخطة الحالية مقفلة في وضع الإضافة فقط. اضغط «خطة أسبوعية جديدة» أعلاه لإضافة خطة جديدة.'
                    : 'Existing plan is locked in Add-Only mode. Click “New Weekly Plan” above to add a new plan.'}
                </p>
              )}
            </div>
            {selectedPlan && canEditSelected && (
              <div>
                {confirmDeleteId === selectedPlan.id ? (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold text-rose-700">{ar ? 'حذف الخطة؟' : 'Delete plan?'}</span>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="rounded border border-slate-200 px-2 py-1 text-slate-600 cursor-pointer"
                    >
                      {ar ? 'إلغاء' : 'Cancel'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeletePlan(selectedPlan.id)}
                      className="rounded bg-rose-600 px-2.5 py-1 font-semibold text-white cursor-pointer"
                    >
                      {ar ? 'تأكيد الحذف' : 'Confirm Delete'}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(selectedPlan.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {ar ? 'حذف' : 'Delete'}
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">{ar ? 'عنوان الخطة' : 'Plan Title'}</label>
              <input
                type="text"
                required
                disabled={!canEditSelected}
                placeholder={ar ? 'مثال: الأسبوع ٤ — الكسور والأعداد العشرية والمسائل الكلامية' : 'e.g. Week 4 — Fractions, Decimals & Word Problems'}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">{ar ? 'تاريخ بداية الأسبوع' : 'Week Start Date'}</label>
              <input
                type="date"
                required
                disabled={!canEditSelected}
                value={weekStart}
                onChange={(e) => setWeekStart(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">{ar ? 'تاريخ نهاية الأسبوع' : 'Week End Date'}</label>
              <input
                type="date"
                required
                disabled={!canEditSelected}
                value={weekEnd}
                onChange={(e) => setWeekEnd(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">{ar ? 'المادة (اختياري)' : 'Subject (Optional)'}</label>
              <select
                disabled={!canEditSelected}
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              >
                <option value="">{ar ? 'عام / متعدد المواد' : 'General / Cross-Subject'}</option>
                {editableSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Target Audience */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-semibold text-slate-800">
                {ar ? 'الجمهور المستهدف' : 'Target Audience'}
              </label>
              <span className="text-[11px] font-medium text-slate-500">
                {ar ? 'ينطبق على الطلاب وأولياء أمورهم المرتبطين عند المشاركة' : 'Applies to Students & their linked Parents when shared'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {(
                [
                  { id: 'all', label: ar ? 'جميع الطلاب' : 'All Students' },
                  { id: 'class', label: ar ? 'فصل محدد' : 'Specific Class' },
                  { id: 'year_group', label: ar ? 'المرحلة الدراسية' : 'Year Group' },
                  { id: 'selected', label: ar ? 'طلاب محددون' : 'Selected Students' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={!canEditSelected}
                  onClick={() => setAssignmentScope(opt.id)}
                  className={`rounded-xl border px-2.5 py-2 text-xs font-semibold transition cursor-pointer disabled:opacity-60 ${
                    assignmentScope === opt.id
                      ? 'border-teal-600 bg-teal-600 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {assignmentScope === 'class' && (
              <select
                disabled={!canEditSelected}
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-50"
              >
                <option value="">{ar ? 'اختر الفصل…' : 'Select Class…'}</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.year_group ? ` (${c.year_group})` : ''}
                  </option>
                ))}
              </select>
            )}

            {assignmentScope === 'year_group' && (
              <select
                disabled={!canEditSelected}
                value={targetYearGroup}
                onChange={(e) => setTargetYearGroup(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-50"
              >
                <option value="">{ar ? 'اختر المرحلة الدراسية…' : 'Select Year Group…'}</option>
                {yearGroupOptions.map((yg) => (
                  <option key={yg} value={yg}>
                    {yg}
                  </option>
                ))}
              </select>
            )}

            {assignmentScope === 'selected' && (
              <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="search"
                    disabled={!canEditSelected}
                    placeholder={ar ? 'ابحث عن الطلاب…' : 'Search students…'}
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    className="flex-1 min-w-[160px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                  <span className="text-xs font-semibold text-teal-800">
                    {ar ? `${studentIds.length} محدد` : `${studentIds.length} selected`}
                  </span>
                </div>
                <div className="grid max-h-40 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
                  {schoolStudents
                    .filter((st) => {
                      const needle = studentSearch.trim().toLowerCase();
                      if (!needle) return true;
                      return (
                        st.full_name.toLowerCase().includes(needle) ||
                        (st.username || '').toLowerCase().includes(needle)
                      );
                    })
                    .map((st) => {
                      const checked = studentIds.includes(st.id);
                      const cls = classes.find((c) => c.id === st.class_id);
                      const yg = st.year_group || cls?.year_group || '';
                      return (
                        <label
                          key={st.id}
                          className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer ${
                            checked
                              ? 'border-teal-500 bg-teal-50 text-teal-950'
                              : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={!canEditSelected}
                            checked={checked}
                            onChange={() =>
                              setStudentIds((prev) =>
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
                </div>
              </div>
            )}
          </div>

          {/* Weekly Overview */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {ar ? 'النظرة الأسبوعية العامة / أهداف التعلم (اختياري)' : 'Weekly Overview / Learning Objectives (Optional)'}
            </label>
            <textarea
              rows={2}
              disabled={!canEditSelected}
              placeholder={ar ? 'لخّص المهارات الأساسية أو التقييمات القادمة أو الملاحظات لهذا الأسبوع…' : 'Summarize key skills, upcoming assessments, or reminders for this week…'}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            />
          </div>

          {/* Day-by-Day Entries */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900">
                {ar ? `الجدول اليومي (${days.length} يوم)` : `Daily Schedule (${days.length} day${days.length === 1 ? '' : 's'})`}
              </h4>
              {canEditSelected && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => handleApplyDayPreset(MON_FRI_DAYS)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    {ar ? 'الإثنين–الجمعة' : 'Mon–Fri'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyDayPreset(SUN_THU_DAYS)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    {ar ? 'الأحد–الخميس' : 'Sun–Thu'}
                  </button>
                  {days.length < 7 && (
                    <button
                      type="button"
                      onClick={() =>
                        setDays((prev) => [
                          ...prev,
                          { day: ar ? `اليوم ${prev.length + 1}` : `Day ${prev.length + 1}`, focus: '', activities: '', homework: '' },
                        ])
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 font-semibold text-white hover:bg-slate-800 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {ar ? 'إضافة يوم' : 'Add Day'}
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-3">
              {days.map((entry, idx) => (
                <div
                  key={`day-edit-${idx}`}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <input
                      type="text"
                      disabled={!canEditSelected}
                      value={translateDayDisplay(entry.day, ar)}
                      onChange={(e) =>
                        setDays((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, day: e.target.value } : item)),
                        )
                      }
                      placeholder={ar ? 'اسم اليوم (مثال: الإثنين)' : 'Day name (e.g. Monday)'}
                      className="w-40 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-teal-900 disabled:bg-slate-50"
                    />
                    {canEditSelected && days.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setDays((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                      >
                        {ar ? 'إزالة اليوم' : 'Remove Day'}
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {ar ? 'تركيز الدرس / الموضوع' : 'Lesson Focus / Topic'}
                      </label>
                      <textarea
                        rows={2}
                        disabled={!canEditSelected}
                        placeholder={ar ? 'مثال: جمع الأعداد الكسرية' : 'e.g. Adding mixed numbers'}
                        value={entry.focus}
                        onChange={(e) =>
                          setDays((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, focus: e.target.value } : item)),
                          )
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {ar ? 'أنشطة الفصل والمواد' : 'Class Activities & Materials'}
                      </label>
                      <textarea
                        rows={2}
                        disabled={!canEditSelected}
                        placeholder={ar ? 'مثال: تدريب موجه ص ٤٢–٤٤ + اختبار قصير' : 'e.g. Guided practice pp. 42–44 + quiz'}
                        value={entry.activities}
                        onChange={(e) =>
                          setDays((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, activities: e.target.value } : item)),
                          )
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {ar ? 'الواجب / التدريب المنزلي' : 'Homework / Home Practice'}
                      </label>
                      <textarea
                        rows={2}
                        disabled={!canEditSelected}
                        placeholder={ar ? 'مثال: إكمال ٥ أسئلة تدريبية عبر المنصة' : 'e.g. Complete 5 online practice questions'}
                        value={entry.homework || ''}
                        onChange={(e) =>
                          setDays((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, homework: e.target.value } : item)),
                          )
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Sharing Options */}
          <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4 space-y-2.5">
            <p className="text-xs font-bold text-teal-950">{ar ? 'خيارات المشاركة' : 'Sharing Options'}</p>
            <div className="flex flex-wrap gap-4 text-xs">
              <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canEditSelected}
                  checked={shareWithStudents}
                  onChange={(e) => setShareWithStudents(e.target.checked)}
                  className="h-4 w-4 accent-teal-600"
                />
                <span>{ar ? 'مشاركة مع الطلاب' : 'Share with Students'}</span>
              </label>
              <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canEditSelected}
                  checked={shareWithParents}
                  onChange={(e) => setShareWithParents(e.target.checked)}
                  className="h-4 w-4 accent-blue-600"
                />
                <span>{ar ? 'مشاركة مع أولياء الأمور' : 'Share with Parents'}</span>
              </label>
            </div>
            <p className="text-[11px] text-slate-600">
              {ar
                ? 'قم بإلغاء تحديد الخيارين للاحتفاظ بهذه الخطة كمسودة خاصة حتى تكون جاهزاً للمشاركة.'
                : 'Uncheck both to keep this weekly plan as a private draft until you are ready to share.'}
            </p>
          </div>

          {canEditSelected && (
            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-3">
              {selectedPlan && (
                <button
                  type="button"
                  onClick={() => loadPlanIntoEditor(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  {ar ? 'إلغاء التعديل' : 'Cancel Edit'}
                </button>
              )}
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
              >
                {selectedPlan ? <Save className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
                {saving
                  ? (ar ? 'جارٍ الحفظ…' : 'Saving…')
                  : selectedPlan
                    ? (ar ? 'حفظ تعديلات الخطة' : 'Save Plan Changes')
                    : (ar ? 'حفظ الخطة الأسبوعية' : 'Save Weekly Plan')}
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
