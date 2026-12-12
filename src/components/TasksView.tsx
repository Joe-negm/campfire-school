import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  Plus,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { getHierarchyLabel, getHierarchyRank, getSupervisedStaffIds } from '../lib/hierarchy';
import { useI18n } from '../lib/i18n';
import { UserAvatar } from './UserAvatar';
import type {
  Department,
  Subject,
  TaskStatus,
  TaskUrgency,
  TeacherTask,
  UserProfile,
} from '../types';

interface TasksViewProps {
  currentUser: UserProfile;
  tasks: TeacherTask[];
  users: UserProfile[];
  departments: Department[];
  subjects: Subject[];
  readOnly?: boolean;
  addOnly?: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const URGENCY_META: Record<TaskUrgency, { labelEn: string; labelAr: string; style: string }> = {
  urgent: { labelEn: 'Urgent', labelAr: 'عاجل', style: 'border-rose-300 bg-rose-50 text-rose-800' },
  high: { labelEn: 'High Priority', labelAr: 'أولوية عالية', style: 'border-amber-300 bg-amber-50 text-amber-800' },
  medium: { labelEn: 'Medium', labelAr: 'متوسط', style: 'border-sky-200 bg-sky-50 text-sky-800' },
  low: { labelEn: 'Low', labelAr: 'منخفض', style: 'border-slate-200 bg-slate-100 text-slate-700' },
};

const STATUS_META: Record<TaskStatus, { labelEn: string; labelAr: string; style: string }> = {
  pending: { labelEn: 'Pending', labelAr: 'قيد الانتظار', style: 'text-amber-700' },
  in_progress: { labelEn: 'In Progress', labelAr: 'جارٍ التنفيذ', style: 'text-blue-700' },
  completed: { labelEn: 'Completed', labelAr: 'مكتمل', style: 'text-emerald-700' },
};

export const TasksView: React.FC<TasksViewProps> = ({
  currentUser,
  tasks,
  users,
  departments,
  subjects,
  readOnly = false,
  addOnly = false,
  onRefresh,
  onNotify,
}) => {
  const { lang } = useI18n();
  const ar = lang === 'ar';
  const actorRank = getHierarchyRank(currentUser, departments, subjects);
  const canAdd = !readOnly || addOnly;
  const canAssignTasks = actorRank >= 1 && canAdd;

  const assignableStaff = useMemo(() => {
    if (actorRank < 1) return [];
    const supervised = getSupervisedStaffIds(currentUser, users, departments, subjects);
    return users
      .filter((u) => {
        if (u.id === currentUser.id) return false;
        if (u.role !== 'teacher' && u.role !== 'admin') return false;
        if (currentUser.role === 'owner') return true;
        return supervised.has(u.id);
      })
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [actorRank, currentUser, departments, subjects, users]);

  const [assignedTo, setAssignedTo] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date(Date.now() + 3 * 86400000);
    return d.toISOString().slice(0, 10);
  });
  const [urgency, setUrgency] = useState<TaskUrgency>('medium');
  const [creating, setCreating] = useState(false);

  const [statusFilter, setStatusFilter] = useState<'all' | TaskStatus>('all');
  const [urgencyFilter, setUrgencyFilter] = useState<'all' | TaskUrgency>('all');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'mine' | 'assigned_by_me'>('all');
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);

  const effectiveAssignee = assignableStaff.some((u) => u.id === assignedTo)
    ? assignedTo
    : assignableStaff[0]?.id || '';

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveAssignee) {
      onNotify(ar ? 'اختر أحد أعضاء الطاقم تحت إشرافك أولاً.' : 'Select a staff member you supervise first.', 'error');
      return;
    }
    setCreating(true);
    try {
      await apiRequest('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          assigned_to: effectiveAssignee,
          title: title.trim(),
          description: description.trim(),
          due_date: dueDate,
          urgency,
        }),
      });
      setTitle('');
      setDescription('');
      setUrgency('medium');
      onNotify(ar ? 'تم إرسال طلب المهمة!' : 'Task request sent!', 'success');
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر تعيين المهمة.' : 'Could not assign task.'), 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleUpdateTask = async (
    taskId: string,
    payload: { status?: TaskStatus; teacher_note?: string },
  ) => {
    if (readOnly) return;
    setBusyTaskId(taskId);
    try {
      await apiRequest(`/api/tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      onNotify(ar ? 'تم تحديث المهمة.' : 'Task updated.', 'success');
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر تحديث المهمة.' : 'Could not update task.'), 'error');
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    if (readOnly) return;
    setBusyTaskId(taskId);
    try {
      await apiRequest(`/api/tasks/${taskId}`, { method: 'DELETE' });
      onNotify(ar ? 'تم حذف المهمة.' : 'Task deleted.', 'info');
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر حذف المهمة.' : 'Could not delete task.'), 'error');
    } finally {
      setBusyTaskId(null);
    }
  };

  const visibleTasks = tasks.filter((t) => {
    if (statusFilter !== 'all' && t.status !== statusFilter) return false;
    if (urgencyFilter !== 'all' && t.urgency !== urgencyFilter) return false;
    if (scopeFilter === 'mine' && t.assigned_to !== currentUser.id) return false;
    if (scopeFilter === 'assigned_by_me' && t.created_by !== currentUser.id) return false;
    return true;
  });

  const pendingCount = tasks.filter((t) => t.status !== 'completed' && t.assigned_to === currentUser.id).length;
  const urgentCount = tasks.filter(
    (t) => t.status !== 'completed' && (t.urgency === 'urgent' || t.urgency === 'high'),
  ).length;
  const completedCount = tasks.filter((t) => t.status === 'completed').length;

  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-2xl font-bold text-slate-900">
            {ar ? 'مهام الطاقم والمواعيد النهائية' : 'Staff Task Requests & Deadlines'}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600 break-words">
            {actorRank >= 1
              ? ar
                ? 'اطلب مهاماً من المعلمين بمواعيد نهائية واضحة ومستويات أولوية، وتابع الإنجاز.'
                : 'Request tasks from teachers with clear deadlines and urgency levels, and track completion.'
              : ar
                ? 'راجع المهام المسندة إليك من القيادة، وحدّث التقدم وأضف ملاحظات الإنجاز.'
                : 'Review tasks assigned to you by leadership, update progress, and attach completion notes.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-3 text-xs tabular-nums">
          <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2">
            <span className="text-slate-500">{ar ? 'مسندة إليّ: ' : 'Assigned to Me: '}</span>
            <strong className="text-slate-900">{ar ? `${pendingCount} مفتوحة` : `${pendingCount} open`}</strong>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2">
            <span className="text-slate-500">{ar ? 'عالية / عاجلة: ' : 'High / Urgent: '}</span>
            <strong className="text-rose-700">{urgentCount}</strong>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2">
            <span className="text-slate-500">{ar ? 'مكتملة: ' : 'Completed: '}</span>
            <strong className="text-emerald-700">{completedCount}</strong>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {canAssignTasks && (
          <form
            onSubmit={handleCreateTask}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 min-w-0 lg:col-span-4 h-fit"
          >
            <div className="flex items-center gap-2 text-base font-bold text-slate-900">
              <ClipboardList className="h-4 w-4 text-teal-600" />
              {ar ? 'طلب مهمة جديدة' : 'Request a Task'}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {ar ? 'تعيين إلى معلم / عضو طاقم' : 'Assign to Teacher / Staff'}
              </label>
              <select
                value={effectiveAssignee}
                onChange={(e) => setAssignedTo(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {assignableStaff.length === 0 ? (
                  <option value="">{ar ? 'لا يوجد موظفون تحت إشرافك' : 'No supervised staff members found'}</option>
                ) : (
                  assignableStaff.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name} — {getHierarchyLabel(u, departments, subjects, lang)}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {ar ? 'عنوان المهمة' : 'Task Title'}
              </label>
              <input
                type="text"
                dir="auto"
                required
                placeholder={ar ? 'مثال: تسليم خطة اختبار الفصل الثاني' : 'e.g. Submit Term 2 Exam Blueprint'}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {ar ? 'التعليمات / التفاصيل' : 'Instructions / Details'}
              </label>
              <textarea
                rows={3}
                dir="auto"
                placeholder={ar ? 'وضّح المطلوب تسليمه، الفصول، أو المعايير…' : 'Outline deliverables, classes, or standards to cover…'}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {ar ? 'الموعد النهائي' : 'Deadline'}
                </label>
                <input
                  type="date"
                  required
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {ar ? 'الأولوية' : 'Urgency'}
                </label>
                <select
                  value={urgency}
                  onChange={(e) => setUrgency(e.target.value as TaskUrgency)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="low">{ar ? 'منخفضة' : 'Low'}</option>
                  <option value="medium">{ar ? 'متوسطة' : 'Medium'}</option>
                  <option value="high">{ar ? 'أولوية عالية' : 'High Priority'}</option>
                  <option value="urgent">{ar ? 'عاجلة' : 'Urgent'}</option>
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={creating || !effectiveAssignee}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              {creating ? (ar ? 'جارٍ الإرسال…' : 'Sending Request…') : ar ? 'إرسال طلب المهمة' : 'Send Task Request'}
            </button>
          </form>
        )}

        <div className={`space-y-4 min-w-0 ${canAssignTasks ? 'lg:col-span-8' : 'lg:col-span-12'}`}>
          {/* Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'all', label: ar ? 'كل الحالات' : 'All Statuses' },
                  { id: 'pending', label: ar ? 'قيد الانتظار' : 'Pending' },
                  { id: 'in_progress', label: ar ? 'جارٍ التنفيذ' : 'In Progress' },
                  { id: 'completed', label: ar ? 'مكتمل' : 'Completed' },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStatusFilter(s.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer transition ${
                    statusFilter === s.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={urgencyFilter}
                onChange={(e) => setUrgencyFilter(e.target.value as 'all' | TaskUrgency)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
              >
                <option value="all">{ar ? 'كل الأولويات' : 'All Urgencies'}</option>
                <option value="urgent">{ar ? 'العاجلة فقط' : 'Urgent Only'}</option>
                <option value="high">{ar ? 'أولوية عالية' : 'High Priority'}</option>
                <option value="medium">{ar ? 'متوسطة' : 'Medium'}</option>
                <option value="low">{ar ? 'منخفضة' : 'Low'}</option>
              </select>
              {actorRank >= 1 && (
                <select
                  value={scopeFilter}
                  onChange={(e) => setScopeFilter(e.target.value as 'all' | 'mine' | 'assigned_by_me')}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                >
                  <option value="all">{ar ? 'كل المهام المرئية' : 'All Visible Tasks'}</option>
                  <option value="mine">{ar ? 'المسندة إليّ' : 'Assigned to Me'}</option>
                  <option value="assigned_by_me">{ar ? 'المرسلة مني' : 'Requested by Me'}</option>
                </select>
              )}
            </div>
          </div>

          {visibleTasks.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
              {ar ? 'لا توجد مهام تطابق التصفية الحالية.' : 'No tasks match the current filter.'}
            </div>
          ) : (
            <div className="space-y-3">
              {visibleTasks.map((t) => {
                const assigneeUser = users.find((u) => u.id === t.assigned_to);
                const creatorRoleText = t.created_by_role || t.created_by_role_label || '';
                const isOverdue = t.status !== 'completed' && t.due_date < todayIso;
                const urgencyInfo = URGENCY_META[t.urgency] || URGENCY_META.medium;
                const statusInfo = STATUS_META[t.status] || STATUS_META.pending;
                const canDelete =
                  !readOnly &&
                  (currentUser.role === 'owner' ||
                    currentUser.role === 'admin' ||
                    t.created_by === currentUser.id);
                const draftNote =
                  noteDrafts[t.id] !== undefined ? noteDrafts[t.id] : t.teacher_note || '';

                return (
                  <div
                    key={t.id}
                    className={`rounded-xl border bg-white p-4 space-y-3 ${
                      t.status === 'completed'
                        ? 'border-slate-200 opacity-85'
                        : isOverdue || t.urgency === 'urgent'
                          ? 'border-rose-300'
                          : 'border-slate-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
                      <div className="space-y-1 flex-1 min-w-[min(100%,220px)]">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span
                            className={`rounded-md border px-2 py-0.5 font-semibold ${urgencyInfo.style}`}
                          >
                            {ar ? urgencyInfo.labelAr : urgencyInfo.labelEn}
                          </span>
                          <span className={`font-bold ${statusInfo.style}`}>
                            · {ar ? statusInfo.labelAr : statusInfo.labelEn}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 tabular-nums font-semibold ${
                              isOverdue ? 'text-rose-700' : 'text-slate-600'
                            }`}
                          >
                            {isOverdue ? (
                              <AlertTriangle className="h-3.5 w-3.5" />
                            ) : (
                              <Clock className="h-3.5 w-3.5" />
                            )}
                            {ar ? `الموعد: ${t.due_date}` : `Due ${t.due_date}`}
                            {isOverdue ? (ar ? ' (متأخر)' : ' (Overdue)') : ''}
                          </span>
                        </div>

                        <h3 className="text-base font-bold text-slate-900 break-words" dir="auto">{t.title}</h3>
                        {t.description && (
                          <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-600 break-words" dir="auto">
                            {t.description}
                          </p>
                        )}
                      </div>

                      {canDelete && (
                        <button
                          type="button"
                          disabled={busyTaskId === t.id}
                          onClick={() => void handleDeleteTask(t.id)}
                          aria-label={ar ? 'حذف المهمة' : 'Delete task'}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer shrink-0"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs text-slate-600">
                      <div className="flex items-center gap-2 min-w-0">
                        <UserAvatar
                          name={t.assigned_to_name || assigneeUser?.full_name || (ar ? 'معلم' : 'Teacher')}
                          avatarUrl={assigneeUser?.avatar_url}
                          size="xs"
                        />
                        <span className="break-words">
                          {ar ? 'مسندة إلى ' : 'Assigned to '}
                          <strong className="text-slate-900">{t.assigned_to_name || assigneeUser?.full_name}</strong>
                          {' · '}
                          {ar ? 'بطلب من ' : 'Requested by '}
                          <strong className="text-slate-800">{t.created_by_name}</strong>
                          {creatorRoleText ? ` (${creatorRoleText})` : ''}
                        </span>
                      </div>

                      {!readOnly && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(
                            [
                              { id: 'pending', label: ar ? 'قيد الانتظار' : 'Pending' },
                              { id: 'in_progress', label: ar ? 'جارٍ التنفيذ' : 'In Progress' },
                              { id: 'completed', label: ar ? 'إتمام' : 'Complete' },
                            ] as const
                          ).map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              disabled={busyTaskId === t.id || t.status === st.id}
                              onClick={() => void handleUpdateTask(t.id, { status: st.id })}
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer transition ${
                                t.status === st.id
                                  ? st.id === 'completed'
                                    ? 'border-emerald-600 bg-emerald-600 text-white'
                                    : 'border-slate-900 bg-slate-900 text-white'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {st.id === 'completed' && <CheckCircle2 className="h-3 w-3" />}
                              {st.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {(!readOnly || t.teacher_note) && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          type="text"
                          dir="auto"
                          disabled={readOnly}
                          placeholder={ar ? 'أضف ملاحظة المعلم أو ملخص التقدم…' : 'Add teacher progress note or handover remark…'}
                          value={draftNote}
                          onChange={(e) =>
                            setNoteDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))
                          }
                          className="flex-1 min-w-0 sm:min-w-[180px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs focus:border-teal-600 focus:bg-white focus:outline-none"
                        />
                        {!readOnly && (
                          <button
                            type="button"
                            disabled={busyTaskId === t.id}
                            onClick={() =>
                              void handleUpdateTask(t.id, { teacher_note: draftNote.trim() })
                            }
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            {ar ? 'حفظ الملاحظة' : 'Save Note'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
