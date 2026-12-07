import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, Clock, MapPin, Pencil, Plus, ShieldAlert, Trash2, User, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  getAccessibleSubjectIds,
  getAccessibleTeacherIds,
  getHierarchyRank,
} from '../lib/hierarchy';
import type {
  DayOfWeek,
  Department,
  ScheduleEntry,
  SchoolClass,
  Subject,
  UserProfile,
} from '../types';

interface ScheduleViewProps {
  currentUser: UserProfile;
  classes: SchoolClass[];
  departments: Department[];
  subjects: Subject[];
  users: UserProfile[];
  realtimeTick: number;
  readOnly?: boolean;
  addOnly?: boolean;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const DAYS_OF_WEEK: DayOfWeek[] = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

function weekdayFromIsoDate(isoDate: string): DayOfWeek {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return 'Monday';
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  const map: DayOfWeek[] = [
    'Sunday',
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
  ];
  return map[d.getDay()] || 'Monday';
}

export const ScheduleView: React.FC<ScheduleViewProps> = ({
  currentUser,
  classes,
  departments,
  subjects,
  users,
  realtimeTick,
  readOnly = false,
  addOnly = false,
  onNotify,
}) => {
  const canAdd = !readOnly || addOnly;
  const isStaff = ['owner', 'admin', 'teacher'].includes(currentUser.role);
  const isTeacher = currentUser.role === 'teacher';
  const canManageAll = currentUser.role === 'owner' || currentUser.role === 'admin';
  const isLeader = isTeacher && getHierarchyRank(currentUser, departments, subjects) >= 1;
  const accessibleSubjectIds = useMemo(
    () => getAccessibleSubjectIds(currentUser, departments, subjects, users),
    [currentUser, departments, subjects, users],
  );
  const accessibleTeacherIds = useMemo(
    () => getAccessibleTeacherIds(currentUser, users, departments, subjects),
    [currentUser, departments, subjects, users],
  );
  const availableSubjects = useMemo(() => {
    if (!isTeacher) return subjects;
    return subjects.filter((s) => accessibleSubjectIds.has(s.id));
  }, [accessibleSubjectIds, isTeacher, subjects]);
  const staffTeachers = useMemo(() => {
    if (!isTeacher) {
      return users.filter((u) => u.role === 'teacher' || u.role === 'admin' || u.role === 'owner');
    }
    if (!isLeader) return [currentUser];
    const team = users.filter((u) => accessibleTeacherIds.has(u.id));
    return team.some((u) => u.id === currentUser.id) ? team : [currentUser, ...team];
  }, [accessibleTeacherIds, currentUser, isLeader, isTeacher, users]);

  const [entries, setEntries] = useState<ScheduleEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterClassId, setFilterClassId] = useState<string>(
    currentUser.role === 'student' && currentUser.class_id ? currentUser.class_id : 'all',
  );
  const [filterDay, setFilterDay] = useState<'all' | DayOfWeek>('all');

  // Add / Edit slot form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [entryType, setEntryType] = useState<'lesson' | 'duty'>('lesson');
  const [recurrence, setRecurrence] = useState<'fixed' | 'one_time'>('fixed');
  const [oneTimeDate, setOneTimeDate] = useState<string>(new Date().toISOString().slice(0, 10));

  const [formClassId, setFormClassId] = useState<string>(classes[0]?.id || '');
  const [formSubjectId, setFormSubjectId] = useState<string>(availableSubjects[0]?.id || '');
  const [formTeacherId, setFormTeacherId] = useState<string>(
    isTeacher ? currentUser.id : staffTeachers[0]?.id || '',
  );
  const [formDay, setFormDay] = useState<DayOfWeek>('Monday');
  const [formStartTime, setFormStartTime] = useState('08:30');
  const [formEndTime, setFormEndTime] = useState('09:15');
  const [formRoom, setFormRoom] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const loadSchedule = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ schedule: ScheduleEntry[] }>('/api/schedule');
      setEntries(res.schedule || []);
    } catch (err: any) {
      onNotify(err.message || 'Could not load school schedule.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadSchedule();
  }, [loadSchedule, realtimeTick]);

  useEffect(() => {
    if (!editingId && entryType === 'lesson' && !formClassId && classes[0]?.id) {
      setFormClassId(classes[0].id);
    }
  }, [classes, editingId, entryType, formClassId]);

  useEffect(() => {
    if (isTeacher) {
      if (entryType === 'lesson' && !availableSubjects.some((s) => s.id === formSubjectId)) {
        setFormSubjectId(availableSubjects[0]?.id || '');
      }
      if (!isLeader && formTeacherId !== currentUser.id) {
        setFormTeacherId(currentUser.id);
      } else if (isLeader && !staffTeachers.some((t) => t.id === formTeacherId)) {
        setFormTeacherId(currentUser.id);
      }
    } else if (entryType === 'lesson' && !formSubjectId && availableSubjects[0]?.id) {
      setFormSubjectId(availableSubjects[0].id);
    }
  }, [availableSubjects, currentUser.id, entryType, formSubjectId, formTeacherId, isLeader, isTeacher, staffTeachers]);

  const resetForm = () => {
    setEditingId(null);
    setEntryType('lesson');
    setRecurrence('fixed');
    setOneTimeDate(new Date().toISOString().slice(0, 10));
    setFormClassId(classes[0]?.id || '');
    setFormSubjectId(availableSubjects[0]?.id || '');
    setFormTeacherId(isTeacher ? currentUser.id : staffTeachers[0]?.id || '');
    setFormDay('Monday');
    setFormStartTime('08:30');
    setFormEndTime('09:15');
    setFormRoom('');
    setFormNotes('');
  };

  const handleStartEdit = (slot: ScheduleEntry) => {
    setEditingId(slot.id);
    setEntryType(slot.entry_type === 'duty' ? 'duty' : 'lesson');
    setRecurrence(slot.recurrence === 'one_time' ? 'one_time' : 'fixed');
    setOneTimeDate(slot.one_time_date || new Date().toISOString().slice(0, 10));
    setFormClassId(slot.class_id || '');
    setFormSubjectId(slot.subject_id || '');
    setFormTeacherId(slot.teacher_id || (isTeacher ? currentUser.id : ''));
    setFormDay(slot.day_of_week);
    setFormStartTime(slot.start_time);
    setFormEndTime(slot.end_time);
    setFormRoom(slot.room || '');
    setFormNotes(slot.notes || '');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSubmitSlot = async (e: React.FormEvent) => {
    e.preventDefault();

    if (entryType === 'lesson') {
      const resolvedClassId = formClassId || classes[0]?.id || '';
      if (!resolvedClassId) {
        onNotify('Create a class first before adding a lesson slot.', 'error');
        return;
      }
      if (isTeacher && !formSubjectId) {
        onNotify('Ask your School Admin or Owner to assign your subject, or switch to Duty.', 'error');
        return;
      }
    } else if (!formNotes.trim() && !formRoom.trim()) {
      onNotify('Enter a duty note or location/room for this duty.', 'error');
      return;
    }

    if (recurrence === 'one_time' && !/^\d{4}-\d{2}-\d{2}$/.test(oneTimeDate)) {
      onNotify('Select a valid date for a one-time schedule item.', 'error');
      return;
    }

    const effectiveDay = recurrence === 'one_time' ? weekdayFromIsoDate(oneTimeDate) : formDay;

    setSaving(true);
    try {
      const payload = {
        entry_type: entryType,
        recurrence,
        one_time_date: recurrence === 'one_time' ? oneTimeDate : null,
        tz_offset_min: new Date().getTimezoneOffset(),
        class_id: entryType === 'duty' ? (formClassId || null) : formClassId || classes[0]?.id || null,
        subject_id: entryType === 'duty' ? (formSubjectId || null) : formSubjectId || null,
        teacher_id: formTeacherId || null,
        day_of_week: effectiveDay,
        start_time: formStartTime,
        end_time: formEndTime,
        room: formRoom,
        notes: formNotes,
      };

      if (editingId) {
        await apiRequest(`/api/schedule/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onNotify(
          entryType === 'duty' ? 'Duty updated!' : 'Schedule lesson updated!',
          'success',
        );
      } else {
        await apiRequest('/api/schedule', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onNotify(
          entryType === 'duty'
            ? 'Teacher duty saved (staff-only). You will receive a reminder 5 minutes before it starts.'
            : `${recurrence === 'fixed' ? 'Weekly' : 'One-time'} lesson added! You will be reminded 5 minutes before it starts.`,
          'success',
        );
      }

      resetForm();
      await loadSchedule();
    } catch (err: any) {
      onNotify(err.message || 'Could not save schedule slot.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSlot = async (id: string) => {
    try {
      await apiRequest(`/api/schedule/${id}`, { method: 'DELETE' });
      if (editingId === id) resetForm();
      onNotify('Schedule item removed.', 'info');
      await loadSchedule();
    } catch (err: any) {
      onNotify(err.message || 'Could not remove slot.', 'error');
    }
  };

  const visibleEntries = useMemo(() => {
    return entries.filter((entry) => {
      if (!isStaff && entry.entry_type === 'duty') return false;
      if (filterClassId !== 'all' && entry.class_id !== filterClassId) return false;
      if (filterDay !== 'all' && entry.day_of_week !== filterDay) return false;
      return true;
    });
  }, [entries, filterClassId, filterDay, isStaff]);

  const daysToDisplay = useMemo(() => {
    if (filterDay !== 'all') return [filterDay];
    const hasWeekend = visibleEntries.some(
      (e) => e.day_of_week === 'Saturday' || e.day_of_week === 'Sunday',
    );
    return hasWeekend ? DAYS_OF_WEEK : DAYS_OF_WEEK.slice(0, 5);
  }, [filterDay, visibleEntries]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 font-['Outfit']">School Schedule</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Weekly and one-time lessons{isStaff ? ', private staff duties,' : ''} and automatic 5-minute start reminders.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filterClassId}
            onChange={(e) => setFilterClassId(e.target.value)}
            aria-label="Filter schedule by class"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700"
          >
            <option value="all">All Classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={filterDay}
            onChange={(e) => setFilterDay(e.target.value as 'all' | DayOfWeek)}
            aria-label="Filter schedule by day"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700"
          >
            <option value="all">All Days</option>
            {DAYS_OF_WEEK.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>
      </div>

      {isTeacher && availableSubjects.length === 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <strong>No subject assigned yet.</strong> Teachers can still add <strong>Teacher Duty</strong> entries anytime, or ask your School Admin to assign your subject for lessons.
        </div>
      )}

      {isStaff && (editingId ? !readOnly : canAdd) && (
        <form
          onSubmit={handleSubmitSlot}
          className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-teal-600" />
              <h3 className="text-base font-bold text-slate-900">
                {editingId ? 'Edit Schedule Item' : 'Add Lesson or Duty'}
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Lesson vs Duty segmented switch */}
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setEntryType('lesson')}
                  className={`rounded-md px-3 py-1 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                    entryType === 'lesson'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Class Lesson
                </button>
                <button
                  type="button"
                  onClick={() => setEntryType('duty')}
                  className={`inline-flex items-center gap-1 rounded-md px-3 py-1 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                    entryType === 'duty'
                      ? 'bg-amber-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ShieldAlert className="h-3 w-3" />
                  Duty (Staff Only)
                </button>
              </div>

              {/* Fixed vs One-Time segmented switch */}
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setRecurrence('fixed')}
                  className={`rounded-md px-3 py-1 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                    recurrence === 'fixed'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Fixed (Every Week)
                </button>
                <button
                  type="button"
                  onClick={() => setRecurrence('one_time')}
                  className={`rounded-md px-3 py-1 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                    recurrence === 'one_time'
                      ? 'bg-teal-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  One-Time Only
                </button>
              </div>
            </div>
          </div>

          {entryType === 'duty' && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Duty entries are visible only to teachers &amp; staff — students and parents cannot see them. Class is optional.
            </p>
          )}

          {recurrence === 'one_time' && (
            <p className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs text-teal-900">
              One-time schedule items automatically disappear after their scheduled date and end time pass.
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Class {entryType === 'duty' ? '(Optional)' : ''}
              </label>
              <select
                required={entryType === 'lesson'}
                value={formClassId}
                onChange={(e) => setFormClassId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {entryType === 'duty' && <option value="">No specific class (Duty only)</option>}
                {entryType === 'lesson' && classes.length === 0 && <option value="">No classes yet</option>}
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Subject {entryType === 'duty' ? '(Optional)' : ''}
              </label>
              <select
                value={formSubjectId}
                onChange={(e) => setFormSubjectId(e.target.value)}
                required={entryType === 'lesson' && isTeacher}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {(entryType === 'duty' || !isTeacher) && <option value="">General / Duty</option>}
                {entryType === 'lesson' && isTeacher && availableSubjects.length === 0 && (
                  <option value="">No assigned subject</option>
                )}
                {availableSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.icon} {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Teacher / Staff</label>
              <select
                value={formTeacherId}
                onChange={(e) => setFormTeacherId(e.target.value)}
                disabled={isTeacher && !isLeader}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              >
                {!isTeacher && <option value="">Unassigned</option>}
                {staffTeachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.full_name}
                  </option>
                ))}
              </select>
            </div>

            {recurrence === 'fixed' ? (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Day of Week</label>
                <select
                  value={formDay}
                  onChange={(e) => setFormDay(e.target.value as DayOfWeek)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {DAYS_OF_WEEK.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">One-Time Date</label>
                <input
                  type="date"
                  required
                  value={oneTimeDate}
                  onChange={(e) => {
                    setOneTimeDate(e.target.value);
                    setFormDay(weekdayFromIsoDate(e.target.value));
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Start Time</label>
              <input
                type="time"
                required
                value={formStartTime}
                onChange={(e) => setFormStartTime(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">End Time</label>
              <input
                type="time"
                required
                value={formEndTime}
                onChange={(e) => setFormEndTime(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                {entryType === 'duty' ? 'Duty Location' : 'Room / Lab'}
              </label>
              <input
                type="text"
                placeholder={entryType === 'duty' ? 'e.g. Main Gate / Courtyard' : 'e.g. Room 204 or Science Lab'}
                value={formRoom}
                onChange={(e) => setFormRoom(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                {entryType === 'duty' ? 'Duty Note (Staff Only)' : 'Notes (Optional)'}
              </label>
              <input
                type="text"
                placeholder={entryType === 'duty' ? 'e.g. Break supervision duty' : 'e.g. Bring geometry kit'}
                value={formNotes}
                onChange={(e) => setFormNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <X className="h-4 w-4" />
                Cancel Edit
              </button>
            )}
            <button
              type="submit"
              disabled={
                saving ||
                (entryType === 'lesson' && (classes.length === 0 || (isTeacher && availableSubjects.length === 0)))
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
            >
              {editingId ? <Pencil className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {saving
                ? 'Saving…'
                : editingId
                  ? 'Save Changes'
                  : entryType === 'duty'
                    ? 'Save Duty'
                    : 'Add to Schedule'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading weekly schedule…
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {daysToDisplay.map((day) => {
            const daySlots = visibleEntries
              .filter((e) => e.day_of_week === day)
              .sort((a, b) => a.start_time.localeCompare(b.start_time));

            return (
              <div
                key={day}
                className="flex flex-col rounded-2xl border border-slate-200 bg-white overflow-hidden"
              >
                <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
                  <h3 className="text-sm font-bold text-slate-900">{day}</h3>
                  <span className="text-xs font-medium text-slate-500 tabular-nums">
                    {daySlots.length} {daySlots.length === 1 ? 'item' : 'items'}
                  </span>
                </div>

                <div className="flex-1 divide-y divide-slate-100 p-2">
                  {daySlots.length === 0 ? (
                    <p className="px-3 py-6 text-center text-xs text-slate-400">
                      Nothing scheduled for {day}.
                    </p>
                  ) : (
                    daySlots.map((slot) => {
                      const canEditSlot =
                        !readOnly &&
                        (canManageAll ||
                          (currentUser.role === 'teacher' && slot.teacher_id === currentUser.id));
                      const isDuty = slot.entry_type === 'duty';
                      const isOneTime = slot.recurrence === 'one_time';

                      return (
                        <div
                          key={slot.id}
                          className={`rounded-xl p-3 transition ${
                            isDuty ? 'bg-amber-50/70 hover:bg-amber-50' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
                                <span
                                  className={`font-bold inline-flex items-center gap-1 ${
                                    isDuty ? 'text-amber-800' : 'text-teal-700'
                                  }`}
                                >
                                  <Clock className="h-3.5 w-3.5 shrink-0" />
                                  {slot.start_time} – {slot.end_time}
                                </span>
                                {isDuty && (
                                  <>
                                    <span aria-hidden="true" className="text-slate-300">·</span>
                                    <span className="font-semibold text-amber-800">Duty · Staff Only</span>
                                  </>
                                )}
                                <span aria-hidden="true" className="text-slate-300">·</span>
                                <span className="font-medium text-slate-500">
                                  {isOneTime
                                    ? `One-Time (${slot.one_time_date || 'Scheduled'})`
                                    : 'Fixed Weekly'}
                                </span>
                              </div>

                              <h4 className="mt-1 text-sm font-bold text-slate-900 truncate">
                                {isDuty
                                  ? slot.notes || slot.room || 'Teacher Duty'
                                  : slot.subject_name || 'General'}
                              </h4>

                              <p className="mt-0.5 text-xs font-medium text-slate-600">
                                {slot.class_name ? `${slot.class_name}` : isDuty ? 'No class assigned' : 'Class'}
                                <span className="mx-1.5 text-slate-300">·</span>
                                <span className="inline-flex items-center gap-1">
                                  <User className="h-3 w-3 text-slate-400" />
                                  {slot.teacher_name || 'TBA'}
                                </span>
                              </p>

                              {(slot.room || (!isDuty && slot.notes)) && (
                                <p className="mt-1 text-[11px] text-slate-500">
                                  {slot.room && (
                                    <span className="inline-flex items-center gap-1">
                                      <MapPin className="h-3 w-3 text-slate-400" />
                                      {slot.room}
                                    </span>
                                  )}
                                  {slot.room && !isDuty && slot.notes && (
                                    <span className="mx-1.5 text-slate-300">·</span>
                                  )}
                                  {!isDuty && slot.notes && <span>{slot.notes}</span>}
                                </p>
                              )}
                            </div>

                            {canEditSlot && (
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleStartEdit(slot)}
                                  className="rounded-lg p-1.5 text-slate-400 hover:bg-teal-50 hover:text-teal-700 cursor-pointer"
                                  aria-label={`Edit ${slot.subject_name || 'schedule'} slot`}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSlot(slot.id)}
                                  className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                                  aria-label={`Remove ${slot.subject_name || 'schedule'} slot`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
