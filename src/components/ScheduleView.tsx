import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, Clock, MapPin, Plus, Trash2, User } from 'lucide-react';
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

export const ScheduleView: React.FC<ScheduleViewProps> = ({
  currentUser,
  classes,
  departments,
  subjects,
  users,
  realtimeTick,
  readOnly = false,
  onNotify,
}) => {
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

  // Add slot form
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
    if (!formClassId && classes[0]?.id) setFormClassId(classes[0].id);
  }, [classes, formClassId]);

  useEffect(() => {
    if (isTeacher) {
      if (!availableSubjects.some((s) => s.id === formSubjectId)) {
        setFormSubjectId(availableSubjects[0]?.id || '');
      }
      if (!isLeader && formTeacherId !== currentUser.id) {
        setFormTeacherId(currentUser.id);
      } else if (isLeader && !staffTeachers.some((t) => t.id === formTeacherId)) {
        setFormTeacherId(currentUser.id);
      }
    } else if (!formSubjectId && availableSubjects[0]?.id) {
      setFormSubjectId(availableSubjects[0].id);
    }
  }, [availableSubjects, currentUser.id, formSubjectId, formTeacherId, isLeader, isTeacher, staffTeachers]);

  const handleAddSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedClassId = formClassId || classes[0]?.id || '';
    if (!resolvedClassId) {
      onNotify('Create a class first before adding a schedule slot.', 'error');
      return;
    }
    if (isTeacher && !formSubjectId) {
      onNotify('Ask your School Admin or Owner to assign your subject before adding a schedule slot.', 'error');
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/api/schedule', {
        method: 'POST',
        body: JSON.stringify({
          class_id: resolvedClassId,
          subject_id: formSubjectId || null,
          teacher_id: formTeacherId || null,
          day_of_week: formDay,
          start_time: formStartTime,
          end_time: formEndTime,
          room: formRoom,
          notes: formNotes,
        }),
      });
      setFormRoom('');
      setFormNotes('');
      onNotify('Schedule slot added!', 'success');
      await loadSchedule();
    } catch (err: any) {
      onNotify(err.message || 'Could not add schedule slot.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSlot = async (id: string) => {
    try {
      await apiRequest(`/api/schedule/${id}`, { method: 'DELETE' });
      onNotify('Schedule slot removed.', 'info');
      await loadSchedule();
    } catch (err: any) {
      onNotify(err.message || 'Could not remove slot.', 'error');
    }
  };

  const visibleEntries = useMemo(() => {
    return entries.filter((entry) => {
      if (filterClassId !== 'all' && entry.class_id !== filterClassId) return false;
      if (filterDay !== 'all' && entry.day_of_week !== filterDay) return false;
      return true;
    });
  }, [entries, filterClassId, filterDay]);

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
            Weekly class timetable with subjects, rooms, and assigned teachers across Campfire.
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
          <strong>No subject assigned yet.</strong> Teachers only see and schedule classes for their assigned subject. Ask your School Admin or Owner to assign your subject.
        </div>
      )}

      {isStaff && !readOnly && (
        <form
          onSubmit={handleAddSlot}
          className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-teal-600" />
            <h3 className="text-base font-bold text-slate-900">Add Schedule Slot</h3>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Class</label>
              <select
                required
                value={formClassId}
                onChange={(e) => setFormClassId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {classes.length === 0 && <option value="">No classes yet</option>}
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Subject</label>
              <select
                value={formSubjectId}
                onChange={(e) => setFormSubjectId(e.target.value)}
                required={isTeacher}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {!isTeacher && <option value="">General / Homeroom</option>}
                {isTeacher && availableSubjects.length === 0 && (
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
              <label className="mb-1 block text-xs font-semibold text-slate-600">Teacher</label>
              <select
                value={formTeacherId}
                onChange={(e) => setFormTeacherId(e.target.value)}
                disabled={isTeacher}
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
              <label className="mb-1 block text-xs font-semibold text-slate-600">Room / Lab</label>
              <input
                type="text"
                placeholder="e.g. Room 204 or Science Lab"
                value={formRoom}
                onChange={(e) => setFormRoom(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Notes (optional)</label>
              <input
                type="text"
                placeholder="e.g. Bring geometry kit"
                value={formNotes}
                onChange={(e) => setFormNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving || classes.length === 0 || (isTeacher && availableSubjects.length === 0)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              {saving ? 'Adding…' : 'Add to Schedule'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading weekly schedule…
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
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
                    {daySlots.length} {daySlots.length === 1 ? 'lesson' : 'lessons'}
                  </span>
                </div>

                <div className="flex-1 divide-y divide-slate-100 p-2">
                  {daySlots.length === 0 ? (
                    <p className="px-3 py-6 text-center text-xs text-slate-400">
                      No classes scheduled for {day}.
                    </p>
                  ) : (
                    daySlots.map((slot) => {
                      const canDelete =
                        !readOnly &&
                        (canManageAll ||
                          (currentUser.role === 'teacher' && slot.teacher_id === currentUser.id));

                      return (
                        <div key={slot.id} className="rounded-xl p-3 hover:bg-slate-50 transition">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-teal-700 tabular-nums inline-flex items-center gap-1">
                                <Clock className="h-3.5 w-3.5 shrink-0" />
                                {slot.start_time} – {slot.end_time}
                              </p>
                              <h4 className="mt-1 text-sm font-bold text-slate-900 truncate">
                                {slot.subject_name || 'General'}
                              </h4>
                              <p className="mt-0.5 text-xs font-medium text-slate-600">
                                {slot.class_name || 'Class'}
                                <span className="mx-1.5 text-slate-300">·</span>
                                <span className="inline-flex items-center gap-1">
                                  <User className="h-3 w-3 text-slate-400" />
                                  {slot.teacher_name || 'TBA'}
                                </span>
                              </p>
                              {(slot.room || slot.notes) && (
                                <p className="mt-1 text-[11px] text-slate-500">
                                  {slot.room && (
                                    <span className="inline-flex items-center gap-1">
                                      <MapPin className="h-3 w-3 text-slate-400" />
                                      {slot.room}
                                    </span>
                                  )}
                                  {slot.room && slot.notes && <span className="mx-1.5 text-slate-300">·</span>}
                                  {slot.notes && <span>{slot.notes}</span>}
                                </p>
                              )}
                            </div>

                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => handleDeleteSlot(slot.id)}
                                className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                                aria-label={`Remove ${slot.subject_name || 'lesson'} slot`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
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
