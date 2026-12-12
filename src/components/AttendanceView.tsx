import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, CheckCircle2, Clock, FileCheck2, UserCheck, XCircle } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useI18n } from '../lib/i18n';
import type { AttendanceRecord, AttendanceStatus, SchoolClass, UserProfile, YearGroupConfig } from '../types';

interface AttendanceViewProps {
  currentUser: UserProfile;
  classes: SchoolClass[];
  yearGroups?: YearGroupConfig[];
  users: UserProfile[];
  realtimeTick: number;
  readOnly?: boolean;
  addOnly?: boolean;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const STATUS_META: Record<
  AttendanceStatus,
  { labelEn: string; labelAr: string; colorClass: string; icon: React.ReactNode }
> = {
  present: {
    labelEn: 'Present',
    labelAr: 'حاضر',
    colorClass: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    icon: <CheckCircle2 className="h-3.5 w-3.5" />,
  },
  late: {
    labelEn: 'Late',
    labelAr: 'متأخر',
    colorClass: 'text-amber-700 bg-amber-50 border-amber-200',
    icon: <Clock className="h-3.5 w-3.5" />,
  },
  absent: {
    labelEn: 'Absent',
    labelAr: 'غائب',
    colorClass: 'text-rose-700 bg-rose-50 border-rose-200',
    icon: <XCircle className="h-3.5 w-3.5" />,
  },
  excused: {
    labelEn: 'Excused',
    labelAr: 'بعذر',
    colorClass: 'text-slate-700 bg-slate-100 border-slate-200',
    icon: <FileCheck2 className="h-3.5 w-3.5" />,
  },
};

export const AttendanceView: React.FC<AttendanceViewProps> = ({
  currentUser,
  classes,
  yearGroups = [],
  users,
  realtimeTick,
  readOnly = false,
  addOnly = false,
  onNotify,
}) => {
  const { lang } = useI18n();
  const ar = lang === 'ar';
  const canAdd = !readOnly || addOnly;
  const isStaff = ['owner', 'admin', 'teacher'].includes(currentUser.role);
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().slice(0, 10));
  const [selectedYearGroup, setSelectedYearGroup] = useState<string>('all');
  const [selectedClassId, setSelectedClassId] = useState<string>('all');
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [draftStatuses, setDraftStatuses] = useState<Record<string, { status: AttendanceStatus; note: string }>>({});
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadAttendance = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (isStaff && selectedDate) params.set('date', selectedDate);
      if (selectedClassId !== 'all') params.set('class_id', selectedClassId);
      const res = await apiRequest<{ attendance: AttendanceRecord[] }>(`/api/attendance?${params.toString()}`);
      setRecords(res.attendance || []);

      const nextDraft: Record<string, { status: AttendanceStatus; note: string }> = {};
      for (const r of res.attendance || []) {
        nextDraft[r.student_id] = { status: r.status, note: r.note || '' };
      }
      setDraftStatuses(nextDraft);
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [isStaff, onNotify, selectedClassId, selectedDate]);

  useEffect(() => {
    loadAttendance();
  }, [loadAttendance, realtimeTick]);

  const getStudentYearGroup = (u: UserProfile) => {
    if (u.year_group?.trim()) return u.year_group.trim();
    if (u.class_id) {
      const cls = classes.find((c) => c.id === u.class_id);
      if (cls?.year_group?.trim()) return cls.year_group.trim();
    }
    return '';
  };

  const yearGroupOptions = Array.from(
    new Set([
      ...yearGroups.map((y) => y.name?.trim()).filter(Boolean),
      ...classes.map((c) => c.year_group?.trim()).filter(Boolean),
      ...users
        .filter((u) => u.role === 'student')
        .map((u) => getStudentYearGroup(u))
        .filter(Boolean),
    ] as string[]),
  ).sort((a, b) => a.localeCompare(b));

  const filteredClasses =
    selectedYearGroup === 'all'
      ? classes
      : classes.filter((c) => (c.year_group || '').trim() === selectedYearGroup);

  const students = users.filter((u) => {
    if (u.role !== 'student') return false;
    if (selectedYearGroup !== 'all' && getStudentYearGroup(u) !== selectedYearGroup) return false;
    if (selectedClassId !== 'all' && u.class_id !== selectedClassId) return false;
    return true;
  });

  const alreadyMarkedIds = new Set(
    records.filter((r) => r.date === selectedDate).map((r) => r.student_id),
  );

  const handleSetDraft = (studentId: string, status: AttendanceStatus) => {
    setDraftStatuses((prev) => ({
      ...prev,
      [studentId]: { status, note: prev[studentId]?.note || '' },
    }));
  };

  const handleSetNote = (studentId: string, note: string) => {
    setDraftStatuses((prev) => ({
      ...prev,
      [studentId]: { status: prev[studentId]?.status || 'present', note },
    }));
  };

  const handleMarkAllPresent = () => {
    const next = { ...draftStatuses };
    for (const s of students) {
      if (readOnly && addOnly && alreadyMarkedIds.has(s.id)) continue;
      next[s.id] = { status: 'present', note: next[s.id]?.note || '' };
    }
    setDraftStatuses(next);
  };

  const handleSaveRollCall = async () => {
    const targetStudents =
      readOnly && addOnly ? students.filter((s) => !alreadyMarkedIds.has(s.id)) : students;
    if (targetStudents.length === 0) {
      onNotify(
        readOnly && addOnly
          ? ar
            ? 'جميع الطلاب في هذا العرض تم تسجيل حضورهم لهذا التاريخ بالفعل.'
            : 'All students in view already have attendance marked for this date.'
          : ar
            ? 'لا يوجد طلاب محددون.'
            : 'No students selected.',
        'info',
      );
      return;
    }
    setSaving(true);
    try {
      const entries = targetStudents.map((s) => ({
        student_id: s.id,
        class_id: selectedClassId !== 'all' ? selectedClassId : s.class_id || 'unassigned',
        date: selectedDate,
        status: draftStatuses[s.id]?.status || 'present',
        note: draftStatuses[s.id]?.note || '',
      }));
      await apiRequest('/api/attendance/mark', {
        method: 'POST',
        body: JSON.stringify({ entries }),
      });
      onNotify(
        ar
          ? `تم حفظ وبث الحضور الفوري لـ ${entries.length} طالب.`
          : `Saved real-time attendance for ${entries.length} student(s).`,
        'success',
      );
      await loadAttendance();
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const visibleRecords =
    isStaff && selectedYearGroup !== 'all'
      ? records.filter((r) => students.some((s) => s.id === r.student_id))
      : records;

  const presentCount = visibleRecords.filter((r) => r.status === 'present').length;
  const lateCount = visibleRecords.filter((r) => r.status === 'late').length;
  const absentCount = visibleRecords.filter((r) => r.status === 'absent').length;
  const ratePct =
    visibleRecords.length > 0 ? Math.round(((presentCount + lateCount) / visibleRecords.length) * 100) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-2xl font-bold text-slate-900">
            {ar ? 'الحضور والانصراف الفوري' : 'Real-Time Attendance'}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600 break-words">
            {isStaff
              ? ar
                ? 'سجّل حضور الفصل مباشرة. يرى الطلاب وأولياء الأمور وإدارة المدرسة التحديثات فوراً.'
                : 'Mark live class roll call. Students, parents, and school admins see updates immediately.'
              : ar
                ? 'سجل الحضور الفوري وملخص الانضباط المتزامن من فصلك الدراسي.'
                : 'Live attendance log and punctuality summary synced from your classroom.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {isStaff && (
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5">
              <Calendar className="h-4 w-4 text-slate-500" />
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="text-sm font-medium text-slate-800 focus:outline-none"
              />
            </div>
          )}

          {isStaff && yearGroupOptions.length > 0 && (
            <select
              value={selectedYearGroup}
              onChange={(e) => {
                const nextYg = e.target.value;
                setSelectedYearGroup(nextYg);
                if (
                  nextYg !== 'all' &&
                  selectedClassId !== 'all' &&
                  (classes.find((c) => c.id === selectedClassId)?.year_group || '').trim() !== nextYg
                ) {
                  setSelectedClassId('all');
                }
              }}
              aria-label={ar ? 'تصفية حسب المرحلة الدراسية' : 'Filter by Year Group'}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">{ar ? 'كل المراحل الدراسية' : 'All Year Groups'}</option>
              {yearGroupOptions.map((yg) => (
                <option key={yg} value={yg}>
                  {yg}
                </option>
              ))}
            </select>
          )}

          {classes.length > 0 && (
            <select
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(e.target.value)}
              aria-label={ar ? 'تصفية حسب الفصل' : 'Filter by Class'}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">{ar ? 'كل الفصول' : 'All Classes'}</option>
              {filteredClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">{ar ? 'نسبة الحضور' : 'Attendance Rate'}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-blue-700">
            {ratePct !== null ? `${ratePct}%` : '—'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">{ar ? 'حاضر' : 'Present'}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-600">{presentCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">{ar ? 'متأخر' : 'Late'}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-amber-600">{lateCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">{ar ? 'غائب' : 'Absent'}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-rose-600">{absentCount}</p>
        </div>
      </div>

      {isStaff ? (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {ar ? `كشف الحضور · ${selectedDate}` : `Class Roll Call · ${selectedDate}`}
              </h3>
              <p className="text-xs text-slate-500">
                {ar ? `${students.length} طالب في العرض الحالي` : `${students.length} student(s) in current view`}
              </p>
            </div>
            {canAdd && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleMarkAllPresent}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <UserCheck className="h-4 w-4 text-emerald-600" />
                  {ar ? 'تحديد الكل حاضر' : 'Mark All Present'}
                </button>
                <button
                  type="button"
                  disabled={
                    saving ||
                    students.length === 0 ||
                    (readOnly && addOnly && students.every((s) => alreadyMarkedIds.has(s.id)))
                  }
                  onClick={handleSaveRollCall}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  {saving ? (ar ? 'جارٍ المزامنة…' : 'Syncing…') : ar ? 'حفظ وبث الحضور' : 'Save & Broadcast Attendance'}
                </button>
              </div>
            )}
          </div>

          {loading ? (
            <p className="py-8 text-center text-sm text-slate-500">
              {ar ? 'جارٍ تحميل كشف الحضور…' : 'Loading attendance roll…'}
            </p>
          ) : students.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              {ar
                ? 'لا يوجد طلاب مسجلون في هذا الفصل بعد. أضف الطلاب من إدارة الفصول أولاً.'
                : 'No students registered in this class yet. Add students in Classroom Management first.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse text-start text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="px-3 py-2.5 whitespace-nowrap text-start">{ar ? 'الطالب' : 'Student'}</th>
                    <th className="px-3 py-2.5 whitespace-nowrap text-start">{ar ? 'الفصل' : 'Class'}</th>
                    <th className="px-3 py-2.5 whitespace-nowrap text-start">{ar ? 'الحالة' : 'Status'}</th>
                    <th className="px-3 py-2.5 whitespace-nowrap text-start">{ar ? 'ملاحظة' : 'Note'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {students.map((s) => {
                    const current = draftStatuses[s.id]?.status || 'present';
                    const clsName = classes.find((c) => c.id === s.class_id)?.name || (ar ? 'عام' : 'General');
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-3 font-medium text-slate-900">
                          {s.full_name}
                          <span className="ms-2 text-xs text-slate-400">
                            {s.username || (ar ? 'بانتظار التفعيل' : 'pending')}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-600">{clsName}</td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap gap-1.5">
                            {(['present', 'late', 'absent', 'excused'] as AttendanceStatus[]).map((st) => {
                              const meta = STATUS_META[st];
                              const active = current === st;
                              const rowDisabled = readOnly && (!addOnly || alreadyMarkedIds.has(s.id));
                              return (
                                <button
                                  key={st}
                                  type="button"
                                  disabled={rowDisabled}
                                  onClick={() => handleSetDraft(s.id, st)}
                                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-75 ${
                                    active
                                      ? meta.colorClass
                                      : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                                  }`}
                                >
                                  {meta.icon}
                                  {ar ? meta.labelAr : meta.labelEn}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <input
                            type="text"
                            dir="auto"
                            disabled={readOnly && (!addOnly || alreadyMarkedIds.has(s.id))}
                            placeholder={ar ? 'ملاحظة اختيارية…' : 'Optional note…'}
                            value={draftStatuses[s.id]?.note || ''}
                            onChange={(e) => handleSetNote(s.id, e.target.value)}
                            className="w-full min-w-[160px] rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-4 text-base font-bold text-slate-900">
            {ar ? 'سجل الحضور' : 'Attendance History'}
          </h3>
          {loading ? (
            <p className="py-8 text-center text-sm text-slate-500">
              {ar ? 'جارٍ تحميل سجلات الحضور…' : 'Loading attendance records…'}
            </p>
          ) : records.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              {ar
                ? 'لا توجد سجلات حضور مسجلة بعد. تظهر السجلات فور قيام المعلم بتسجيل الغياب.'
                : 'No attendance records logged yet. Records appear live as soon as your teacher marks roll call.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[580px] border-collapse text-start text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="px-3 py-2.5 whitespace-nowrap text-start">{ar ? 'التاريخ' : 'Date'}</th>
                    <th className="px-3 py-2.5 whitespace-nowrap text-start">{ar ? 'الطالب' : 'Student'}</th>
                    <th className="px-3 py-2.5 whitespace-nowrap text-start">{ar ? 'الفصل' : 'Class'}</th>
                    <th className="px-3 py-2.5 whitespace-nowrap text-start">{ar ? 'الحالة' : 'Status'}</th>
                    <th className="px-3 py-2.5 whitespace-nowrap text-start">{ar ? 'ملاحظة' : 'Note'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {records.map((r) => {
                    const meta = STATUS_META[r.status];
                    return (
                      <tr key={r.id}>
                        <td className="px-3 py-2.5 font-mono-num text-xs text-slate-700">{r.date}</td>
                        <td className="px-3 py-2.5 font-medium text-slate-900">{r.student_name}</td>
                        <td className="px-3 py-2.5 text-xs text-slate-600">{r.class_name}</td>
                        <td className="px-3 py-2.5">
                          <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold ${meta.colorClass}`}>
                            {meta.icon}
                            {ar ? meta.labelAr : meta.labelEn}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-500">{r.note || '—'}</td>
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
  );
};
