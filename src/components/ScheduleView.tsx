import React, { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Calendar,
  Clock,
  Download,
  FileSpreadsheet,
  FileUp,
  Grid,
  LayoutList,
  MapPin,
  Pencil,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useI18n } from '../lib/i18n';
import {
  getAccessibleSubjectIds,
  getAccessibleTeacherIds,
  getHierarchyRank,
} from '../lib/hierarchy';
import { exportTimetablePdf, resolveOrderedScheduleDays } from '../lib/schedulePdf';
import type {
  DayOfWeek,
  Department,
  ScheduleEntry,
  School,
  SchoolClass,
  Subject,
  UserProfile,
} from '../types';

interface ScheduleViewProps {
  currentUser: UserProfile;
  schools?: School[];
  activeOwnerSchool?: School | null;
  classes: SchoolClass[];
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

interface ImportedSlotDraft {
  localId: string;
  day_of_week: DayOfWeek;
  start_time: string;
  end_time: string;
  subject_id: string | null;
  subject_label: string;
  teacher_id: string | null;
  teacher_name: string;
  room: string;
  notes: string;
}

const DAYS_OF_WEEK: DayOfWeek[] = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const DAY_LABELS_AR: Record<DayOfWeek, string> = {
  Sunday: 'الأحد',
  Monday: 'الإثنين',
  Tuesday: 'الثلاثاء',
  Wednesday: 'الأربعاء',
  Thursday: 'الخميس',
  Friday: 'الجمعة',
  Saturday: 'السبت',
};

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
  schools = [],
  activeOwnerSchool = null,
  classes,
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
  const isAr = lang === 'ar';
  const dayLabel = useCallback((d: DayOfWeek) => (isAr ? DAY_LABELS_AR[d] : d), [isAr]);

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

  const schoolTeachersOnly = useMemo(
    () => users.filter((u) => u.role === 'teacher'),
    [users],
  );

  const parentChildren = useMemo(() => {
    if (currentUser.role !== 'parent') return [];
    const childSet = new Set(currentUser.child_ids || []);
    return users.filter((u) => u.role === 'student' && childSet.has(u.id));
  }, [currentUser.child_ids, currentUser.role, users]);

  const activeSchool = useMemo(() => {
    if (activeOwnerSchool) return activeOwnerSchool;
    if (currentUser.school_id) {
      return schools.find((s) => s.id === currentUser.school_id) || null;
    }
    return schools[0] || null;
  }, [activeOwnerSchool, currentUser.school_id, schools]);

  const [entries, setEntries] = useState<ScheduleEntry[]>([]);
  const [loading, setLoading] = useState(true);

  // View modes
  const [audienceMode, setAudienceMode] = useState<'class' | 'teacher' | 'my_schedule'>(() =>
    isTeacher ? 'my_schedule' : 'class',
  );
  const [layoutMode, setLayoutMode] = useState<'grid' | 'cards'>('grid');

  const [filterClassId, setFilterClassId] = useState<string>(
    currentUser.role === 'student' && currentUser.class_id ? currentUser.class_id : 'all',
  );
  const [filterTeacherId, setFilterTeacherId] = useState<string>('all');
  const [filterChildId, setFilterChildId] = useState<string>('all');
  const [filterDay, setFilterDay] = useState<'all' | DayOfWeek>('all');
  const [localSubjectId, setLocalSubjectId] = useState<string>('all');
  const filterSubjectId = propSelectedSubjectId ?? localSubjectId;
  const setFilterSubjectId = (val: string) => {
    setLocalSubjectId(val);
    onSelectSubjectId?.(val);
  };

  // PDF / Excel Class Timetable Import state
  const [importClassId, setImportClassId] = useState<string>(classes[0]?.id || '');
  const [importFile, setImportFile] = useState<File | null>(null);
  const [parsingImport, setParsingImport] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importDraftSlots, setImportDraftSlots] = useState<ImportedSlotDraft[]>([]);
  const [importSourceKind, setImportSourceKind] = useState<'pdf' | 'excel'>('excel');
  const [importMode, setImportMode] = useState<'replace' | 'append'>(() =>
    readOnly ? 'append' : 'replace',
  );
  const [committingImport, setCommittingImport] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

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
    if (!importClassId && classes[0]?.id) {
      setImportClassId(classes[0].id);
    }
  }, [classes, importClassId]);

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
        onNotify(isAr ? 'أنشئ فصلاً أولاً قبل إضافة حصة.' : 'Create a class first before adding a lesson slot.', 'error');
        return;
      }
      if (isTeacher && !formSubjectId) {
        onNotify(
          isAr
            ? 'اطلب من مدير المدرسة تعيين مادتك أو اختر مناوبة.'
            : 'Ask your School Admin or Owner to assign your subject, or switch to Duty.',
          'error',
        );
        return;
      }
    } else if (!formNotes.trim() && !formRoom.trim()) {
      onNotify(isAr ? 'أدخل ملاحظة أو مكان المناوبة.' : 'Enter a duty note or location/room for this duty.', 'error');
      return;
    }

    if (recurrence === 'one_time' && !/^\d{4}-\d{2}-\d{2}$/.test(oneTimeDate)) {
      onNotify(isAr ? 'اختر تاريخاً صحيحاً.' : 'Select a valid date for a one-time schedule item.', 'error');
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
          entryType === 'duty'
            ? isAr ? 'تم تحديث المناوبة!' : 'Duty updated!'
            : isAr ? 'تم تحديث الحصة!' : 'Schedule lesson updated!',
          'success',
        );
      } else {
        await apiRequest('/api/schedule', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onNotify(
          entryType === 'duty'
            ? isAr ? 'تم حفظ المناوبة للمعلمين فقط.' : 'Teacher duty saved (staff-only). You will receive a reminder 5 minutes before it starts.'
            : isAr ? 'تمت إضافة الحصة بنجاح!' : `${recurrence === 'fixed' ? 'Weekly' : 'One-time'} lesson added! You will be reminded 5 minutes before it starts.`,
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
      onNotify(isAr ? 'تم حذف الحصة.' : 'Schedule item removed.', 'info');
      await loadSchedule();
    } catch (err: any) {
      onNotify(err.message || 'Could not remove slot.', 'error');
    }
  };

  const downloadExcelScheduleTemplate = () => {
    const sampleTeacher = schoolTeachersOnly[0]?.full_name || 'Mr. Ahmed';
    const sampleSub1 = subjects[0]?.name || 'Mathematics';
    const sampleSub2 = subjects[1]?.name || 'Science';
    const sampleSub3 = subjects[2]?.name || 'English';

    const gridRows = [
      {
        Day: 'Sunday',
        '08:00 - 08:45': `${sampleSub1} - ${sampleTeacher} (Room 101)`,
        '08:45 - 09:30': sampleSub2,
        '09:30 - 10:00': 'Break',
        '10:00 - 10:45': sampleSub3,
      },
      {
        Day: 'Monday',
        '08:00 - 08:45': sampleSub3,
        '08:45 - 09:30': `${sampleSub1} - ${sampleTeacher}`,
        '09:30 - 10:00': 'Break',
        '10:00 - 10:45': sampleSub2,
      },
    ];
    const ws = XLSX.utils.json_to_sheet(gridRows);
    ws['!cols'] = [{ wch: 14 }, { wch: 28 }, { wch: 24 }, { wch: 14 }, { wch: 24 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Class Timetable');
    XLSX.writeFile(wb, 'class-schedule-template.xlsx');
  };

  const handleParseScheduleFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importClassId) {
      onNotify(isAr ? 'اختر الفصل أولاً.' : 'Select a class first.', 'error');
      return;
    }
    if (!importFile) {
      onNotify(isAr ? 'يرجى اختيار ملف PDF أو Excel.' : 'Choose a PDF or Excel/CSV schedule file first.', 'error');
      return;
    }
    setParsingImport(true);
    try {
      const formData = new FormData();
      formData.append('class_id', importClassId);
      formData.append('language', lang);
      formData.append('file', importFile);

      const res = await apiRequest<{
        class_id: string;
        class_name: string;
        source_kind: 'pdf' | 'excel';
        slots: Array<Omit<ImportedSlotDraft, 'localId'>>;
      }>('/api/schedule/import/parse', {
        method: 'POST',
        body: formData,
        skipRateLimitRetry: true,
      });

      if (!Array.isArray(res.slots) || res.slots.length === 0) {
        onNotify(
          isAr
            ? 'لم يتم العثور على حصص واضحة في الملف. تأكد من وضوح الأيام والأوقات ثم أعد المحاولة.'
            : 'No timetable slots were detected in this file. Check that days and time ranges are clearly listed.',
          'error',
        );
        return;
      }

      setImportSourceKind(res.source_kind);
      setImportDraftSlots(
        res.slots.map((s, idx) => ({
          ...s,
          localId: `imp-${Date.now()}-${idx}`,
        })),
      );
      setImportMode(readOnly ? 'append' : 'replace');
      setImportModalOpen(true);
    } catch (err: any) {
      onNotify(err.message || 'Could not parse schedule file.', 'error');
    } finally {
      setParsingImport(false);
    }
  };

  const handleCommitImportedSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importClassId || importDraftSlots.length === 0) return;
    setCommittingImport(true);
    try {
      const res = await apiRequest<{ ok: boolean; created_count: number; replaced_count: number }>(
        '/api/schedule/import/commit',
        {
          method: 'POST',
          body: JSON.stringify({
            class_id: importClassId,
            mode: readOnly ? 'append' : importMode,
            slots: importDraftSlots.map((s) => ({
              day_of_week: s.day_of_week,
              start_time: s.start_time,
              end_time: s.end_time,
              subject_id: s.subject_id || null,
              subject_label: s.subject_label.trim(),
              teacher_id: s.teacher_id || null,
              room: s.room.trim(),
              notes: s.notes.trim(),
            })),
          }),
        },
      );
      setImportModalOpen(false);
      setImportFile(null);
      setFilterClassId(importClassId);
      setAudienceMode('class');
      onNotify(
        isAr
          ? `تم توليد ونشر ${res.created_count} حصة في الجدول للطلاب وأولياء الأمور والمعلمين!`
          : `Published ${res.created_count} timetable slot(s) for students, parents, and teachers!`,
        'success',
      );
      await loadSchedule();
    } catch (err: any) {
      onNotify(err.message || 'Could not publish imported timetable.', 'error');
    } finally {
      setCommittingImport(false);
    }
  };

  // Teachers who actually have entries (plus all school teachers for selection)
  const teachersWithSchedule = useMemo(() => {
    const teacherMap = new Map<string, UserProfile>();
    for (const t of staffTeachers) {
      teacherMap.set(t.id, t);
    }
    for (const e of entries) {
      if (e.teacher_id && !teacherMap.has(e.teacher_id)) {
        const found = users.find((u) => u.id === e.teacher_id);
        if (found) teacherMap.set(found.id, found);
      }
    }
    return Array.from(teacherMap.values()).filter(
      (t) => t.role === 'teacher' || entries.some((e) => e.teacher_id === t.id),
    );
  }, [entries, staffTeachers, users]);

  const visibleEntries = useMemo(() => {
    return entries.filter((entry) => {
      if (!isStaff && entry.entry_type === 'duty') return false;
      if (filterDay !== 'all' && entry.day_of_week !== filterDay) return false;
      if (currentUser.role === 'student' && filterSubjectId !== 'all' && entry.subject_id !== filterSubjectId) {
        return false;
      }

      if (currentUser.role === 'parent' && filterChildId !== 'all') {
        const ch = parentChildren.find((c) => c.id === filterChildId);
        if (!ch?.class_id || entry.class_id !== ch.class_id) return false;
      }

      if (isTeacher && audienceMode === 'my_schedule') {
        if (entry.teacher_id !== currentUser.id) return false;
        if (filterClassId !== 'all' && entry.class_id !== filterClassId) return false;
        return true;
      }

      if (canManageAll && audienceMode === 'teacher') {
        if (filterTeacherId !== 'all' && entry.teacher_id !== filterTeacherId) return false;
        if (filterClassId !== 'all' && entry.class_id !== filterClassId) return false;
        return Boolean(entry.teacher_id);
      }

      if (filterClassId !== 'all' && entry.class_id !== filterClassId) return false;
      return true;
    });
  }, [
    audienceMode,
    canManageAll,
    currentUser.id,
    currentUser.role,
    entries,
    filterChildId,
    filterClassId,
    filterDay,
    filterSubjectId,
    filterTeacherId,
    isStaff,
    isTeacher,
    parentChildren,
  ]);

  const daysToDisplay = useMemo(() => {
    if (filterDay !== 'all') return [filterDay];
    return resolveOrderedScheduleDays(visibleEntries);
  }, [filterDay, visibleEntries]);

  const handleExportCurrentPdf = async () => {
    setExportingPdf(true);
    try {
      const targetSchool = activeSchool;
      if (canManageAll && audienceMode === 'teacher') {
        if (filterTeacherId === 'all') {
          const pages = teachersWithSchedule
            .map((t) => {
              const tEntries = entries.filter(
                (e) => e.teacher_id === t.id && (filterDay === 'all' || e.day_of_week === filterDay),
              );
              return {
                title: t.full_name,
                subtitle: t.staff_title || (isAr ? 'جدول المعلم لجميع فصوله' : 'All Assigned Classes'),
                mode: 'teacher' as const,
                entries: tEntries,
              };
            })
            .filter((p) => p.entries.length > 0);
          if (pages.length === 0) {
            onNotify(isAr ? 'لا توجد حصص معينة للمعلمين للتصدير.' : 'No teacher slots found to export.', 'info');
            return;
          }
          await exportTimetablePdf({
            pages,
            schoolName: targetSchool?.name,
            schoolLogoUrl: targetSchool?.logo_url,
            lang,
            filename: 'all-teachers-schedules.pdf',
          });
          onNotify(
            isAr ? `تم تحميل ملف PDF منفصل لكل معلم (${pages.length} صفحات).` : `Downloaded separate schedule pages for ${pages.length} teacher(s).`,
            'success',
          );
          return;
        }
        const t = teachersWithSchedule.find((x) => x.id === filterTeacherId);
        await exportTimetablePdf({
          pages: [
            {
              title: t?.full_name || 'Teacher Schedule',
              subtitle: isAr ? 'جدول الحصص لجميع الفصول' : 'All Assigned Classes',
              mode: 'teacher',
              entries: visibleEntries,
            },
          ],
          schoolName: targetSchool?.name,
          schoolLogoUrl: targetSchool?.logo_url,
          lang,
          filename: `teacher-schedule-${(t?.full_name || 'teacher').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`,
        });
        return;
      }

      if (isTeacher && audienceMode === 'my_schedule') {
        await exportTimetablePdf({
          pages: [
            {
              title: currentUser.full_name,
              subtitle: isAr ? 'جدولي الأسبوعي لجميع الفصول' : 'My Teaching Schedule (All Classes)',
              mode: 'teacher',
              entries: visibleEntries,
            },
          ],
          schoolName: targetSchool?.name,
          schoolLogoUrl: targetSchool?.logo_url,
          lang,
          filename: 'my-teaching-schedule.pdf',
        });
        return;
      }

      const selectedCls =
        filterClassId !== 'all' ? classes.find((c) => c.id === filterClassId) : null;
      const selectedChild =
        currentUser.role === 'parent' && filterChildId !== 'all'
          ? parentChildren.find((c) => c.id === filterChildId)
          : null;
      const classTitle = selectedChild
        ? `${selectedChild.full_name} — ${classes.find((c) => c.id === selectedChild.class_id)?.name || ''}`
        : selectedCls
          ? selectedCls.name
          : currentUser.role === 'student'
            ? classes.find((c) => c.id === currentUser.class_id)?.name || currentUser.full_name
            : isAr
              ? 'الجدول المدرسي'
              : 'School Timetable';

      await exportTimetablePdf({
        pages: [
          {
            title: classTitle,
            subtitle: selectedCls?.year_group || selectedCls?.stage || undefined,
            mode: 'class',
            entries: visibleEntries,
          },
        ],
        schoolName: targetSchool?.name,
        schoolLogoUrl: targetSchool?.logo_url,
        lang,
        filename: 'class-timetable.pdf',
      });
    } catch (err: any) {
      onNotify(err.message || 'Could not export timetable PDF.', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const renderTimetableGrid = (
    gridEntries: ScheduleEntry[],
    gridMode: 'class' | 'teacher',
    emptyMsg: string,
  ) => {
    const orderedDays = filterDay !== 'all' ? [filterDay] : resolveOrderedScheduleDays(gridEntries);
    const timePairs = new Map<string, { start_time: string; end_time: string }>();
    for (const e of gridEntries) {
      const k = `${e.start_time}-${e.end_time}`;
      if (!timePairs.has(k)) timePairs.set(k, { start_time: e.start_time, end_time: e.end_time });
    }
    const timeRows = Array.from(timePairs.values()).sort(
      (a, b) => a.start_time.localeCompare(b.start_time) || a.end_time.localeCompare(b.end_time),
    );

    if (timeRows.length === 0) {
      return (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          {emptyMsg}
        </div>
      );
    }

    return (
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
        <table className="w-full min-w-[760px] border-collapse text-sm">
          <thead>
            <tr className="bg-[#0F2942] text-white text-xs font-bold">
              <th className="w-32 border-b border-slate-200 px-3 py-3 text-center text-amber-300">
                {isAr ? 'الوقت' : 'Time'}
              </th>
              {orderedDays.map((day) => (
                <th key={day} className="border-b border-l border-white/15 px-3 py-3 text-center">
                  {dayLabel(day)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {timeRows.map((tr) => (
              <tr key={`${tr.start_time}-${tr.end_time}`} className="align-top hover:bg-slate-50/40">
                <td
                  dir="ltr"
                  className="border-r border-slate-200 bg-slate-50 px-2.5 py-3 text-center font-mono text-xs font-bold text-[#0F2942] whitespace-nowrap"
                >
                  {tr.start_time} – {tr.end_time}
                </td>
                {orderedDays.map((day) => {
                  const cellSlots = gridEntries.filter(
                    (e) =>
                      e.day_of_week === day &&
                      e.start_time === tr.start_time &&
                      e.end_time === tr.end_time,
                  );
                  return (
                    <td key={day} className="border-l border-slate-200 p-1.5 min-w-[130px]">
                      {cellSlots.length === 0 ? (
                        <div className="h-12" />
                      ) : (
                        <div className="space-y-1.5">
                          {cellSlots.map((slot) => {
                            const isDuty = slot.entry_type === 'duty';
                            const canEditSlot =
                              !readOnly &&
                              (canManageAll ||
                                (currentUser.role === 'teacher' && slot.teacher_id === currentUser.id));
                            return (
                              <div
                                key={slot.id}
                                className={`group relative rounded-xl border p-2 text-xs transition ${
                                  isDuty
                                    ? 'border-amber-300 bg-amber-50/80 text-amber-950'
                                    : 'border-teal-200 bg-teal-50/60 text-slate-900'
                                }`}
                              >
                                <div className="flex items-start justify-between gap-1">
                                  <span className="font-bold leading-tight text-[#0F2942] truncate">
                                    {isDuty
                                      ? slot.notes || slot.room || (isAr ? 'مناوبة' : 'Duty')
                                      : slot.subject_name || slot.subject_label || 'General'}
                                  </span>
                                  {canEditSlot && (
                                    <div className="flex items-center gap-0.5 shrink-0 opacity-75 group-hover:opacity-100">
                                      <button
                                        type="button"
                                        onClick={() => handleStartEdit(slot)}
                                        className="rounded p-0.5 text-slate-500 hover:bg-white hover:text-teal-700 cursor-pointer"
                                        aria-label={`Edit ${slot.subject_name || 'schedule'} slot`}
                                      >
                                        <Pencil className="h-3 w-3" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteSlot(slot.id)}
                                        className="rounded p-0.5 text-slate-500 hover:bg-white hover:text-rose-600 cursor-pointer"
                                        aria-label={`Remove ${slot.subject_name || 'schedule'} slot`}
                                      >
                                        <Trash2 className="h-3 w-3" />
                                      </button>
                                    </div>
                                  )}
                                </div>
                                <div className="mt-0.5 text-[11px] font-semibold text-teal-800 truncate">
                                  {gridMode === 'teacher'
                                    ? slot.class_name || (isDuty ? (isAr ? 'مناوبة' : 'Duty') : 'Class')
                                    : slot.teacher_name && slot.teacher_name !== 'TBA'
                                      ? slot.teacher_name
                                      : filterClassId === 'all' && slot.class_name
                                        ? slot.class_name
                                        : ''}
                                </div>
                                {(slot.room || (gridMode === 'class' && filterClassId === 'all' && slot.class_name && slot.teacher_name && slot.teacher_name !== 'TBA')) && (
                                  <div className="mt-0.5 text-[10px] text-slate-500 truncate">
                                    {[
                                      filterClassId === 'all' && gridMode === 'class' ? slot.class_name : '',
                                      slot.room || '',
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  const renderDayCards = (cardEntries: ScheduleEntry[], mode: 'class' | 'teacher') => (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {daysToDisplay.map((day) => {
        const daySlots = cardEntries
          .filter((e) => e.day_of_week === day)
          .sort((a, b) => a.start_time.localeCompare(b.start_time));

        return (
          <div
            key={day}
            className="flex flex-col rounded-2xl border border-slate-200 bg-white overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
              <h3 className="text-sm font-bold text-slate-900">{dayLabel(day)}</h3>
              <span className="text-xs font-medium text-slate-500 tabular-nums">
                {daySlots.length} {isAr ? 'حصة' : daySlots.length === 1 ? 'item' : 'items'}
              </span>
            </div>

            <div className="flex-1 divide-y divide-slate-100 p-2">
              {daySlots.length === 0 ? (
                <p className="px-3 py-6 text-center text-xs text-slate-400">
                  {isAr ? `لا توجد حصص يوم ${dayLabel(day)}.` : `Nothing scheduled for ${day}.`}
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
                              dir="ltr"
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
                                <span className="font-semibold text-amber-800">
                                  {isAr ? 'مناوبة · للمعلمين فقط' : 'Duty · Staff Only'}
                                </span>
                              </>
                            )}
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span className="font-medium text-slate-500">
                              {isOneTime
                                ? `${isAr ? 'مرة واحدة' : 'One-Time'} (${slot.one_time_date || ''})`
                                : isAr
                                  ? 'أسبوعي ثابت'
                                  : 'Fixed Weekly'}
                            </span>
                          </div>

                          <h4 className="mt-1 text-sm font-bold text-slate-900 truncate">
                            {isDuty
                              ? slot.notes || slot.room || (isAr ? 'مناوبة' : 'Teacher Duty')
                              : slot.subject_name || slot.subject_label || 'General'}
                          </h4>

                          <p className="mt-0.5 text-xs font-medium text-slate-600">
                            {mode === 'teacher' ? (
                              <>
                                <span className="font-bold text-teal-800">
                                  {slot.class_name || (isDuty ? (isAr ? 'مناوبة' : 'Duty') : 'Class')}
                                </span>
                                <span className="mx-1.5 text-slate-300">·</span>
                                <span>{slot.teacher_name || 'TBA'}</span>
                              </>
                            ) : (
                              <>
                                {slot.class_name ? `${slot.class_name}` : isDuty ? (isAr ? 'مناوبة' : 'No class') : 'Class'}
                                <span className="mx-1.5 text-slate-300">·</span>
                                <span className="inline-flex items-center gap-1">
                                  <User className="h-3 w-3 text-slate-400" />
                                  {slot.teacher_name || 'TBA'}
                                </span>
                              </>
                            )}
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
  );

  return (
    <div className="space-y-6">
      {/* Header & Top Audience Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 font-['Outfit']">
            {isAr ? 'الجدول المدرسي والحصص' : 'School Schedule'}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600">
            {canManageAll
              ? isAr
                ? 'ارفع جدول كل فصل (PDF أو Excel) لتوليد جداول الطلاب وأولياء الأمور، واستخرج جدول كل معلم لجميع فصوله.'
                : 'Upload each class timetable (PDF or Excel) for students & parents, and view/export separate schedules for every teacher.'
              : isTeacher
                ? isAr
                  ? 'جدولك الأسبوعي لجميع فصولك الدراسية ومناوباتك وتنبيهات قبل الحصة بـ ٥ دقائق.'
                  : 'Your personal weekly schedule across all your classes, staff duties, and 5-minute start reminders.'
                : currentUser.role === 'parent'
                  ? isAr
                    ? 'الجدول الأسبوعي لفصول أبنائك الدراسيين.'
                    : "Weekly timetable for your child's class."
                  : isAr
                    ? 'جدولك الأسبوعي لحصص الفصل الدراسي.'
                    : 'Your weekly class timetable and scheduled lessons.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Role-specific view switcher */}
          {canManageAll && (
            <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setAudienceMode('class')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  audienceMode === 'class'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Calendar className="h-3.5 w-3.5 text-teal-600" />
                {isAr ? 'جداول الفصول' : 'Class Timetables'}
              </button>
              <button
                type="button"
                onClick={() => setAudienceMode('teacher')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  audienceMode === 'teacher'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="h-3.5 w-3.5 text-blue-600" />
                {isAr ? 'جدول كل معلم' : 'Each Teacher Schedule'}
              </button>
            </div>
          )}

          {isTeacher && (
            <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setAudienceMode('my_schedule')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  audienceMode === 'my_schedule'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <User className="h-3.5 w-3.5 text-teal-600" />
                {isAr ? 'جدولي (كل فصولي)' : 'My Schedule (All Classes)'}
              </button>
              <button
                type="button"
                onClick={() => setAudienceMode('class')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  audienceMode === 'class'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Calendar className="h-3.5 w-3.5 text-blue-600" />
                {isAr ? 'جداول الفصول' : 'Class & Team'}
              </button>
            </div>
          )}

          {/* Grid vs Cards switch */}
          <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setLayoutMode('grid')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                layoutMode === 'grid' ? 'bg-[#0F2942] text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Grid className="h-3.5 w-3.5" />
              {isAr ? 'شبكة' : 'Grid'}
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('cards')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                layoutMode === 'cards' ? 'bg-[#0F2942] text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <LayoutList className="h-3.5 w-3.5" />
              {isAr ? 'بطاقات' : 'Cards'}
            </button>
          </div>

          <button
            type="button"
            disabled={exportingPdf || visibleEntries.length === 0}
            onClick={() => void handleExportCurrentPdf()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0F2942] to-[#0D9488] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-amber-300" />
            {exportingPdf
              ? isAr
                ? 'جارٍ التصدير…'
                : 'Exporting PDF…'
              : canManageAll && audienceMode === 'teacher' && filterTeacherId === 'all'
                ? isAr
                  ? 'تحميل PDF لكل معلم (صفحات منفصلة)'
                  : 'Download All Teachers PDF'
                : isAr
                  ? 'تحميل الجدول PDF'
                  : 'Download Timetable PDF'}
          </button>
        </div>
      </div>

      {/* Filters Row */}
      <div className="flex flex-wrap items-center gap-2.5">
        {currentUser.role === 'parent' && parentChildren.length > 1 && (
          <select
            value={filterChildId}
            onChange={(e) => setFilterChildId(e.target.value)}
            aria-label="Filter schedule by child"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700"
          >
            <option value="all">{isAr ? 'كل الأبناء' : 'All Children'}</option>
            {parentChildren.map((ch) => (
              <option key={ch.id} value={ch.id}>
                {ch.full_name} ({classes.find((c) => c.id === ch.class_id)?.name || 'No Class'})
              </option>
            ))}
          </select>
        )}

        {canManageAll && audienceMode === 'teacher' && (
          <select
            value={filterTeacherId}
            onChange={(e) => setFilterTeacherId(e.target.value)}
            aria-label="Filter schedule by teacher"
            className="rounded-xl border border-blue-200 bg-blue-50/50 px-3 py-2 text-sm font-semibold text-blue-950"
          >
            <option value="all">
              {isAr ? `عرض كل معلم منفرداً (${teachersWithSchedule.length})` : `Each Teacher Separately (${teachersWithSchedule.length})`}
            </option>
            {teachersWithSchedule.map((t) => (
              <option key={t.id} value={t.id}>
                {t.full_name}
              </option>
            ))}
          </select>
        )}

        {currentUser.role !== 'parent' && (
          <select
            value={filterClassId}
            onChange={(e) => setFilterClassId(e.target.value)}
            aria-label="Filter schedule by class"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700"
          >
            <option value="all">{isAr ? 'كل الفصول' : 'All Classes'}</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}

        {currentUser.role === 'student' && subjects.length > 0 && (
          <select
            value={filterSubjectId}
            onChange={(e) => setFilterSubjectId(e.target.value)}
            aria-label={isAr ? 'تصفية الجدول حسب المادة' : 'Filter schedule by subject'}
            className="rounded-xl border border-teal-200 bg-teal-50/50 px-3 py-2 text-sm font-semibold text-slate-800"
          >
            <option value="all">{isAr ? 'كل المواد المسندة' : 'All Assigned Subjects'}</option>
            {subjects.map((sub) => (
              <option key={sub.id} value={sub.id}>
                {sub.icon} {sub.name}
              </option>
            ))}
          </select>
        )}

        <select
          value={filterDay}
          onChange={(e) => setFilterDay(e.target.value as 'all' | DayOfWeek)}
          aria-label="Filter schedule by day"
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700"
        >
          <option value="all">{isAr ? 'كل الأيام' : 'All Days'}</option>
          {DAYS_OF_WEEK.map((d) => (
            <option key={d} value={d}>
              {dayLabel(d)}
            </option>
          ))}
        </select>
      </div>

      {/* Owner & Admin: PDF / Excel Class Timetable Importer */}
      {canManageAll && canAdd && (
        <form
          onSubmit={handleParseScheduleFile}
          className="rounded-2xl border border-teal-200 bg-gradient-to-br from-teal-50/70 via-white to-slate-50 p-5 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
            <div className="flex items-start gap-2.5 flex-1 min-w-[min(100%,220px)]">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white">
                <FileUp className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold text-slate-900 break-words">
                    {isAr ? 'توليد جدول الفصل من ملف PDF أو Excel' : 'Import & Generate Class Timetable (PDF or Excel)'}
                  </h3>
                  <span className="inline-flex items-center gap-1 rounded bg-teal-100 px-2 py-0.5 text-[10px] font-bold text-teal-800 shrink-0">
                    <Sparkles className="h-3 w-3" />
                    {isAr ? 'تحليل تلقائي' : 'Auto-Extract'}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-600 break-words">
                  {isAr
                    ? 'اختر الفصل وارفع ملف PDF أو Excel للجدول؛ ستقوم المنصة بقراءة الحصص وأسماء المواد والمعلمين وتوليد جدول الفصل للطلاب وأولياء الأمور وجدول كل معلم على حدة.'
                    : 'Choose a class and upload its PDF or Excel (.xlsx/.xls/.csv) schedule. The platform extracts all periods, links subjects & teachers, shows the timetable to students and parents, and builds each teacher’s separate schedule across all their classes.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={downloadExcelScheduleTemplate}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
              {isAr ? 'تحميل نموذج Excel' : 'Excel Template'}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-12 items-end">
            <div className="md:col-span-4">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {isAr ? 'الفصل الدراسي المستهدف' : 'Target Class'}
              </label>
              <select
                required
                value={importClassId}
                onChange={(e) => setImportClassId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {classes.length === 0 && (
                  <option value="">{isAr ? 'لا توجد فصول بعد' : 'Create a class first'}</option>
                )}
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.year_group || c.stage ? ` · ${c.year_group || c.stage}` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-5">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {isAr ? 'ملف الجدول (PDF أو Excel / CSV)' : 'Schedule File (PDF, .xlsx, .xls, or .csv)'}
              </label>
              <input
                type="file"
                accept=".pdf,.xlsx,.xls,.csv,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                onChange={(e) => setImportFile(e.target.files?.[0] || null)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs file:me-3 file:rounded-lg file:border-0 file:bg-teal-50 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-teal-800 hover:file:bg-teal-100 cursor-pointer"
              />
            </div>

            <div className="md:col-span-3">
              <button
                type="submit"
                disabled={parsingImport || !importClassId || !importFile || classes.length === 0}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {parsingImport
                  ? isAr
                    ? 'جارٍ قراءة الملف…'
                    : 'Extracting Timetable…'
                  : isAr
                    ? 'قراءة وتوليد الجدول'
                    : 'Extract & Generate'}
              </button>
            </div>
          </div>
        </form>
      )}

      {isTeacher && availableSubjects.length === 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <strong>{isAr ? 'لم تُعيّن مادة بعد.' : 'No subject assigned yet.'}</strong>{' '}
          {isAr
            ? 'يمكن للمعلمين إضافة المناوبات في أي وقت أو طلب تعيين المادة من مدير المدرسة.'
            : 'Teachers can still add Teacher Duty entries anytime, or ask your School Admin to assign your subject for lessons.'}
        </div>
      )}

      {/* Manual Add / Edit Slot Form */}
      {isStaff && (editingId ? !readOnly : canAdd) && (
        <form
          onSubmit={handleSubmitSlot}
          className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-teal-600" />
              <h3 className="text-base font-bold text-slate-900">
                {editingId
                  ? isAr ? 'تعديل حصة الجدول' : 'Edit Schedule Item'
                  : isAr ? 'إضافة حصة أو مناوبة يدوياً' : 'Add Lesson or Duty Manually'}
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-2">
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
                  {isAr ? 'حصة دراسية' : 'Class Lesson'}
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
                  {isAr ? 'مناوبة (للمعلمين)' : 'Duty (Staff Only)'}
                </button>
              </div>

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
                  {isAr ? 'ثابت أسبوعياً' : 'Fixed (Every Week)'}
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
                  {isAr ? 'مرة واحدة' : 'One-Time Only'}
                </button>
              </div>
            </div>
          </div>

          {entryType === 'duty' && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {isAr
                ? 'المناوبات مرئية للمعلمين والإدارة فقط ولا تظهر للطلاب أو أولياء الأمور.'
                : 'Duty entries are visible only to teachers & staff — students and parents cannot see them. Class is optional.'}
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                {isAr ? 'الفصل' : 'Class'} {entryType === 'duty' ? (isAr ? '(اختياري)' : '(Optional)') : ''}
              </label>
              <select
                required={entryType === 'lesson'}
                value={formClassId}
                onChange={(e) => setFormClassId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {entryType === 'duty' && <option value="">{isAr ? 'بدون فصل (مناوبة)' : 'No specific class (Duty only)'}</option>}
                {entryType === 'lesson' && classes.length === 0 && (
                  <option value="">{isAr ? 'لا توجد فصول بعد' : 'No classes yet'}</option>
                )}
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                {isAr ? 'المادة' : 'Subject'} {entryType === 'duty' ? (isAr ? '(اختياري)' : '(Optional)') : ''}
              </label>
              <select
                value={formSubjectId}
                onChange={(e) => setFormSubjectId(e.target.value)}
                required={entryType === 'lesson' && isTeacher}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {(entryType === 'duty' || !isTeacher) && <option value="">{isAr ? 'عام / مناوبة' : 'General / Duty'}</option>}
                {entryType === 'lesson' && isTeacher && availableSubjects.length === 0 && (
                  <option value="">{isAr ? 'لا توجد مادة مسندة' : 'No assigned subject'}</option>
                )}
                {availableSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.icon} {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                {isAr ? 'المعلم / الموظف' : 'Teacher / Staff'}
              </label>
              <select
                value={formTeacherId}
                onChange={(e) => setFormTeacherId(e.target.value)}
                disabled={isTeacher && !isLeader}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              >
                {!isTeacher && <option value="">{isAr ? 'غير محدد' : 'Unassigned'}</option>}
                {staffTeachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.full_name}
                  </option>
                ))}
              </select>
            </div>

            {recurrence === 'fixed' ? (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  {isAr ? 'اليوم' : 'Day of Week'}
                </label>
                <select
                  value={formDay}
                  onChange={(e) => setFormDay(e.target.value as DayOfWeek)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {DAYS_OF_WEEK.map((d) => (
                    <option key={d} value={d}>
                      {dayLabel(d)}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  {isAr ? 'التاريخ' : 'One-Time Date'}
                </label>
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
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                {isAr ? 'وقت البداية' : 'Start Time'}
              </label>
              <input
                type="time"
                required
                value={formStartTime}
                onChange={(e) => setFormStartTime(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                {isAr ? 'وقت النهاية' : 'End Time'}
              </label>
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
                {entryType === 'duty' ? (isAr ? 'مكان المناوبة' : 'Duty Location') : (isAr ? 'القاعة / المعمل' : 'Room / Lab')}
              </label>
              <input
                type="text"
                placeholder={entryType === 'duty' ? 'e.g. Main Gate' : 'e.g. Room 204'}
                value={formRoom}
                onChange={(e) => setFormRoom(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                {entryType === 'duty' ? (isAr ? 'تفاصيل المناوبة' : 'Duty Note (Staff Only)') : (isAr ? 'ملاحظات (اختياري)' : 'Notes (Optional)')}
              </label>
              <input
                type="text"
                placeholder={entryType === 'duty' ? 'e.g. Break supervision' : 'e.g. Bring geometry kit'}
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
                {isAr ? 'إلغاء التعديل' : 'Cancel Edit'}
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
                ? isAr ? 'جارٍ الحفظ…' : 'Saving…'
                : editingId
                  ? isAr ? 'حفظ التعديلات' : 'Save Changes'
                  : entryType === 'duty'
                    ? isAr ? 'حفظ المناوبة' : 'Save Duty'
                    : isAr ? 'إضافة للجدول' : 'Add to Schedule'}
            </button>
          </div>
        </form>
      )}

      {/* Main Timetable Display */}
      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          {isAr ? 'جارٍ تحميل الجدول الأسبوعي…' : 'Loading weekly schedule…'}
        </div>
      ) : canManageAll && audienceMode === 'teacher' && filterTeacherId === 'all' ? (
        /* Owner/Admin: Separate Schedule Card/Grid for EACH teacher across all their classes */
        (() => {
          const cards = teachersWithSchedule
            .map((t) => ({
              teacher: t,
              teacherEntries: visibleEntries.filter((e) => e.teacher_id === t.id),
            }))
            .filter((x) => x.teacherEntries.length > 0);

          if (cards.length === 0) {
            return (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                {isAr
                  ? 'لا توجد حصص معينة للمعلمين بعد. ارفع جداول الفصول أو عيّن المعلمين للحصص ليظهر جدول كل معلم منفرداً هنا.'
                  : 'No teacher-assigned timetable slots yet. Import a class timetable or assign teachers to slots to generate each teacher’s separate schedule.'}
              </div>
            );
          }

          return (
            <div className="space-y-6">
              {cards.map(({ teacher, teacherEntries }) => {
                const taughtClasses = Array.from(
                  new Set(teacherEntries.map((e) => e.class_name).filter(Boolean)),
                );
                return (
                  <div key={teacher.id} className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="text-base font-bold text-slate-900">
                          {teacher.full_name}
                        </h3>
                        <p className="text-xs text-slate-600">
                          {isAr
                            ? `${teacherEntries.length} حصة · الفصول: ${taughtClasses.join('، ') || 'متنوع'}`
                            : `${teacherEntries.length} slot(s) · Classes: ${taughtClasses.join(', ') || 'Various'}`}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void exportTimetablePdf({
                            pages: [
                              {
                                title: teacher.full_name,
                                subtitle: isAr ? 'جميع الفصول' : 'All Assigned Classes',
                                mode: 'teacher',
                                entries: teacherEntries,
                              },
                            ],
                            schoolName: activeSchool?.name,
                            schoolLogoUrl: activeSchool?.logo_url,
                            lang,
                            filename: `teacher-schedule-${teacher.full_name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5 text-teal-600" />
                        {isAr ? 'PDF للمعلم' : 'Teacher PDF'}
                      </button>
                    </div>
                    {layoutMode === 'grid'
                      ? renderTimetableGrid(
                          teacherEntries,
                          'teacher',
                          isAr ? 'لا توجد حصص لهذا المعلم.' : 'No slots for this teacher.',
                        )
                      : renderDayCards(teacherEntries, 'teacher')}
                  </div>
                );
              })}
            </div>
          );
        })()
      ) : (
        /* Standard Class / Single Teacher / Student / Parent Timetable */
        (() => {
          const gridMode: 'class' | 'teacher' =
            (isTeacher && audienceMode === 'my_schedule') ||
            (canManageAll && audienceMode === 'teacher')
              ? 'teacher'
              : 'class';
          const emptyMsg = isAr
            ? 'لا توجد حصص مجدولة لهذا العرض بعد.'
            : 'No scheduled lessons found for this view yet.';
          return layoutMode === 'grid'
            ? renderTimetableGrid(visibleEntries, gridMode, emptyMsg)
            : renderDayCards(visibleEntries, gridMode);
        })()
      )}

      {/* Preview & Confirm Imported Timetable Modal */}
      {importModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          onClick={() => !committingImport && setImportModalOpen(false)}
        >
          <form
            dir={isAr ? 'rtl' : 'ltr'}
            onSubmit={handleCommitImportedSchedule}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {isAr
                    ? `مراجعة جدول الفصل: ${classes.find((c) => c.id === importClassId)?.name || ''}`
                    : `Review Extracted Timetable: ${classes.find((c) => c.id === importClassId)?.name || ''}`}
                </h3>
                <p className="text-xs text-slate-500">
                  {isAr
                    ? `تم استخراج ${importDraftSlots.length} حصة من ملف ${importSourceKind === 'pdf' ? 'PDF' : 'Excel'}. يمكنك تعديل المواد أو المعلمين قبل التوليد والنشر.`
                    : `Extracted ${importDraftSlots.length} lesson slot(s) from ${importSourceKind.toUpperCase()}. Adjust any day, time, subject, or teacher before publishing.`}
                </p>
              </div>
              <button
                type="button"
                disabled={committingImport}
                onClick={() => setImportModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {!readOnly && (
                <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
                  <span className="font-bold text-slate-700">
                    {isAr ? 'وضع التحديث:' : 'Import Mode:'}
                  </span>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="scheduleImportMode"
                      checked={importMode === 'replace'}
                      onChange={() => setImportMode('replace')}
                    />
                    <span className="font-semibold text-slate-800">
                      {isAr ? 'استبدال الجدول الأسبوعي الحالي لهذا الفصل' : 'Replace existing weekly timetable for this class'}
                    </span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="scheduleImportMode"
                      checked={importMode === 'append'}
                      onChange={() => setImportMode('append')}
                    />
                    <span className="font-semibold text-slate-800">
                      {isAr ? 'إضافة إلى الجدول الحالي' : 'Add alongside existing slots'}
                    </span>
                  </label>
                </div>
              )}

              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[780px] border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                      <th className="px-2.5 py-2 text-start">{isAr ? 'اليوم' : 'Day'}</th>
                      <th className="px-2.5 py-2 text-start">{isAr ? 'من' : 'Start'}</th>
                      <th className="px-2.5 py-2 text-start">{isAr ? 'إلى' : 'End'}</th>
                      <th className="px-2.5 py-2 text-start">{isAr ? 'المادة' : 'Subject'}</th>
                      <th className="px-2.5 py-2 text-start">{isAr ? 'المعلم' : 'Teacher'}</th>
                      <th className="px-2.5 py-2 text-start">{isAr ? 'القاعة' : 'Room'}</th>
                      <th className="px-2.5 py-2 text-end"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {importDraftSlots.map((slot) => (
                      <tr key={slot.localId} className="hover:bg-slate-50/70">
                        <td className="px-2 py-1.5">
                          <select
                            value={slot.day_of_week}
                            onChange={(e) =>
                              setImportDraftSlots((prev) =>
                                prev.map((r) =>
                                  r.localId === slot.localId
                                    ? { ...r, day_of_week: e.target.value as DayOfWeek }
                                    : r,
                                ),
                              )
                            }
                            className="rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                          >
                            {DAYS_OF_WEEK.map((d) => (
                              <option key={d} value={d}>
                                {dayLabel(d)}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="time"
                            value={slot.start_time}
                            onChange={(e) =>
                              setImportDraftSlots((prev) =>
                                prev.map((r) =>
                                  r.localId === slot.localId ? { ...r, start_time: e.target.value } : r,
                                ),
                              )
                            }
                            className="rounded border border-slate-200 px-1.5 py-1 text-xs tabular-nums"
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="time"
                            value={slot.end_time}
                            onChange={(e) =>
                              setImportDraftSlots((prev) =>
                                prev.map((r) =>
                                  r.localId === slot.localId ? { ...r, end_time: e.target.value } : r,
                                ),
                              )
                            }
                            className="rounded border border-slate-200 px-1.5 py-1 text-xs tabular-nums"
                          />
                        </td>
                        <td className="px-2 py-1.5 space-y-1">
                          <select
                            value={slot.subject_id || '__custom__'}
                            onChange={(e) => {
                              const val = e.target.value;
                              const subObj = subjects.find((s) => s.id === val);
                              setImportDraftSlots((prev) =>
                                prev.map((r) =>
                                  r.localId === slot.localId
                                    ? {
                                        ...r,
                                        subject_id: val === '__custom__' ? null : val,
                                        subject_label: subObj ? subObj.name : r.subject_label,
                                      }
                                    : r,
                                ),
                              );
                            }}
                            className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                          >
                            <option value="__custom__">
                              {isAr ? 'اسم مخصص (كما بالملف)' : 'Custom / Keep Label'}
                            </option>
                            {subjects.map((sub) => (
                              <option key={sub.id} value={sub.id}>
                                {sub.icon} {sub.name}
                              </option>
                            ))}
                          </select>
                          {!slot.subject_id && (
                            <input
                              type="text"
                              value={slot.subject_label}
                              onChange={(e) =>
                                setImportDraftSlots((prev) =>
                                  prev.map((r) =>
                                    r.localId === slot.localId
                                      ? { ...r, subject_label: e.target.value }
                                      : r,
                                  ),
                                )
                              }
                              placeholder={isAr ? 'اسم المادة…' : 'Subject name…'}
                              className="w-full rounded border border-amber-300 bg-amber-50/40 px-2 py-0.5 text-[11px]"
                            />
                          )}
                        </td>
                        <td className="px-2 py-1.5">
                          <select
                            value={slot.teacher_id || ''}
                            onChange={(e) =>
                              setImportDraftSlots((prev) =>
                                prev.map((r) =>
                                  r.localId === slot.localId
                                    ? { ...r, teacher_id: e.target.value || null }
                                    : r,
                                ),
                              )
                            }
                            className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                          >
                            <option value="">
                              {slot.teacher_name
                                ? `${isAr ? 'غير مربوط:' : 'Unmatched:'} ${slot.teacher_name}`
                                : isAr
                                  ? 'غير محدد (TBA)'
                                  : 'Unassigned (TBA)'}
                            </option>
                            {staffTeachers.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.full_name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="text"
                            value={slot.room}
                            onChange={(e) =>
                              setImportDraftSlots((prev) =>
                                prev.map((r) =>
                                  r.localId === slot.localId ? { ...r, room: e.target.value } : r,
                                ),
                              )
                            }
                            placeholder="Room"
                            className="w-24 rounded border border-slate-200 px-2 py-1 text-xs"
                          />
                        </td>
                        <td className="px-2 py-1.5 text-end">
                          <button
                            type="button"
                            onClick={() =>
                              setImportDraftSlots((prev) => prev.filter((r) => r.localId !== slot.localId))
                            }
                            className="rounded p-1 text-rose-500 hover:bg-rose-50 cursor-pointer"
                            aria-label="Delete slot row"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <button
                type="button"
                onClick={() =>
                  setImportDraftSlots((prev) => [
                    ...prev,
                    {
                      localId: `imp-add-${Date.now()}`,
                      day_of_week: 'Sunday',
                      start_time: '08:00',
                      end_time: '08:45',
                      subject_id: subjects[0]?.id || null,
                      subject_label: subjects[0]?.name || 'Mathematics',
                      teacher_id: schoolTeachersOnly[0]?.id || null,
                      teacher_name: schoolTeachersOnly[0]?.full_name || '',
                      room: '',
                      notes: '',
                    },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                {isAr ? 'إضافة حصة يدوياً' : 'Add Slot Row'}
              </button>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3.5">
              <button
                type="button"
                disabled={committingImport}
                onClick={() => setImportModalOpen(false)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={committingImport || importDraftSlots.length === 0}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {committingImport
                  ? isAr
                    ? 'جارٍ التوليد والنشر…'
                    : 'Publishing Timetable…'
                  : isAr
                    ? `نشر الجدول (${importDraftSlots.length} حصة)`
                    : `Publish Timetable (${importDraftSlots.length} slots)`}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
