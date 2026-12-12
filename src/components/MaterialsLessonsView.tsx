import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Headphones,
  Layers,
  Plus,
  Presentation,
  Trash2,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import { apiRequest, trackContentView, uploadFile } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { CollapsibleSection } from './CollapsibleSection';
import type {
  CourseMaterial,
  Department,
  InteractiveSlide,
  MaterialType,
  SchoolClass,
  Subject,
  Topic,
  UserProfile,
  VirtualLesson,
  VirtualPlatform,
  YearGroupConfig,
} from '../types';

interface MaterialsLessonsViewProps {
  currentUser: UserProfile;
  classes: SchoolClass[];
  yearGroups?: YearGroupConfig[];
  departments: Department[];
  subjects: Subject[];
  topics: Topic[];
  users: UserProfile[];
  selectedSubjectId?: string;
  onSelectSubjectId?: (subjectId: string) => void;
  realtimeTick: number;
  readOnly?: boolean;
  addOnly?: boolean;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const PLATFORM_LABELS: Record<VirtualPlatform, string> = {
  zoom: 'Zoom Meeting',
  teams: 'Microsoft Teams',
  google_classroom: 'Google Classroom / Meet',
};

export const MaterialsLessonsView: React.FC<MaterialsLessonsViewProps> = ({
  currentUser,
  classes,
  yearGroups = [],
  departments,
  subjects,
  topics,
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
  const platformLabels: Record<VirtualPlatform, string> = {
    zoom: ar ? 'اجتماع زوم (Zoom)' : 'Zoom Meeting',
    teams: ar ? 'مايكروسوفت تيمز (Teams)' : 'Microsoft Teams',
    google_classroom: ar ? 'جوجل كلاس روم / ميت' : 'Google Classroom / Meet',
  };
  const isStaff = ['owner', 'admin', 'teacher'].includes(currentUser.role);
  const isTeacher = currentUser.role === 'teacher';
  const isLeader = currentUser.role === 'owner' || currentUser.role === 'admin';
  const canAddStaff = isStaff && (!readOnly || addOnly);
  const canDeleteStaff = isStaff && !readOnly;
  const _hierarchyContext = { departments, users };
  void _hierarchyContext;
  const [materials, setMaterials] = useState<CourseMaterial[]>([]);
  const [lessons, setLessons] = useState<VirtualLesson[]>([]);
  const [filterType, setFilterType] = useState<'all' | MaterialType>('all');
  const [localSubjectFilter, setLocalSubjectFilter] = useState<string>('all');
  const selectedSubjectFilter = propSelectedSubjectId ?? localSubjectFilter;
  const setSelectedSubjectFilter = (val: string) => {
    setLocalSubjectFilter(val);
    onSelectSubjectId?.(val);
  };

  const yearGroupOptions = Array.from(
    new Set([
      ...yearGroups.map((yg) => yg.name),
      ...classes.map((c) => c.year_group || c.stage || '').filter(Boolean),
    ]),
  );

  // Create Material Form
  const [matTitle, setMatTitle] = useState('');
  const [matDesc, setMatDesc] = useState('');
  const [matType, setMatType] = useState<MaterialType>('pdf');
  const [matClassId, setMatClassId] = useState('');
  const [matYearGroup, setMatYearGroup] = useState('');
  const [matTopicId, setMatTopicId] = useState('');
  const [matFile, setMatFile] = useState<File | null>(null);
  const [matAudioFile, setMatAudioFile] = useState<File | null>(null);
  const [uploadingSlideAudioIdx, setUploadingSlideAudioIdx] = useState<number | null>(null);
  const [slidesDraft, setSlidesDraft] = useState<InteractiveSlide[]>([
    { title: '', body: '', formula: '', checkQuestion: '', checkAnswer: '', hint: '', audioUrl: '', audioName: '' },
  ]);
  const [uploadingMat, setUploadingMat] = useState(false);

  const isAudioLanguageSubject = (sub?: Subject | null) =>
    Boolean(
      sub &&
        (sub.id === 'sub-english' ||
          sub.id === 'sub-arabic' ||
          /\b(?:english|esl|ela|literacy|listening|phonics|arabic)\b|عرب/i.test(sub.name)),
    );
  const selectedMatTopic = topics.find((t) => t.id === matTopicId);
  const selectedMatSubject = selectedMatTopic ? subjects.find((s) => s.id === selectedMatTopic.subject_id) : null;
  const canAddAudio =
    isLeader ||
    isAudioLanguageSubject(selectedMatSubject) ||
    (!selectedMatTopic && subjects.some((s) => isAudioLanguageSubject(s)));

  // Create Virtual Lesson Form
  const [lesTitle, setLesTitle] = useState('');
  const [lesPlatform, setLesPlatform] = useState<VirtualPlatform>('zoom');
  const [lesUrl, setLesUrl] = useState('');
  const [lesDateTime, setLesDateTime] = useState('');
  const [lesDuration, setLesDuration] = useState(45);
  const [lesClassId, setLesClassId] = useState('');
  const [lesYearGroup, setLesYearGroup] = useState('');
  const [lesTopicId, setLesTopicId] = useState('');
  const [lesNotes, setLesNotes] = useState('');
  const [savingLesson, setSavingLesson] = useState(false);

  // Interactive Viewer / PDF Preview
  const [activeInteractive, setActiveInteractive] = useState<CourseMaterial | null>(null);
  const [slideIdx, setSlideIdx] = useState(0);
  const [slideCheckInput, setSlideCheckInput] = useState('');
  const [slideCheckStatus, setSlideCheckStatus] = useState<'idle' | 'ok' | 'bad'>('idle');
  const [showSlideHint, setShowSlideHint] = useState(false);
  const [previewPdfUrl, setPreviewPdfUrl] = useState<string | null>(null);
  const [expandedSeenId, setExpandedSeenId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [mRes, lRes] = await Promise.all([
        apiRequest<{ materials: CourseMaterial[] }>('/api/materials'),
        apiRequest<{ lessons: VirtualLesson[] }>('/api/lessons'),
      ]);
      setMaterials(mRes.materials || []);
      setLessons(lRes.lessons || []);
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  }, [onNotify]);

  useEffect(() => {
    loadData();
  }, [loadData, realtimeTick]);

  useEffect(() => {
    if (isTeacher) {
      if (!topics.some((t) => t.id === matTopicId)) {
        setMatTopicId(topics[0]?.id || '');
      }
      if (!topics.some((t) => t.id === lesTopicId)) {
        setLesTopicId(topics[0]?.id || '');
      }
    }
  }, [isTeacher, lesTopicId, matTopicId, topics]);

  const handleAddSlideRow = () => {
    setSlidesDraft((prev) => [
      ...prev,
      { title: '', body: '', formula: '', checkQuestion: '', checkAnswer: '', hint: '', audioUrl: '', audioName: '' },
    ]);
  };

  const handleUpdateSlide = (idx: number, field: keyof InteractiveSlide, val: string) => {
    setSlidesDraft((prev) =>
      prev.map((s, i) => (i === idx ? { ...s, [field]: val } : s)),
    );
  };

  const handleUploadSlideAudio = async (idx: number, file: File | null) => {
    if (!file) return;
    setUploadingSlideAudioIdx(idx);
    try {
      const uploaded = await uploadFile(file);
      setSlidesDraft((prev) =>
        prev.map((s, i) =>
          i === idx ? { ...s, audioUrl: uploaded.url, audioName: uploaded.originalName } : s,
        ),
      );
      onNotify(ar ? 'تم رفع صوت الشريحة!' : 'Slide audio uploaded!', 'success');
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setUploadingSlideAudioIdx(null);
    }
  };

  const handleCreateMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadingMat(true);
    try {
      let fileUrl: string | undefined;
      let fileName: string | undefined;
      let audioUrl: string | undefined;
      let audioName: string | undefined;

      if (matType === 'pdf' || matType === 'ppt' || matType === 'audio') {
        if (!matFile) {
          throw new Error(
            matType === 'audio'
              ? (ar ? 'يرجى إرفاق ملف صوتي للاستماع (MP3, WAV, M4A, OGG, AAC).' : 'Please attach a listening audio file (MP3, WAV, M4A, OGG, or AAC).')
              : (ar ? `يرجى إرفاق ملف ${matType.toUpperCase()}.` : `Please attach a ${matType.toUpperCase()} file.`),
          );
        }
        const uploaded = await uploadFile(matFile);
        fileUrl = uploaded.url;
        fileName = uploaded.originalName;
        if (matType === 'audio') {
          audioUrl = uploaded.url;
          audioName = uploaded.originalName;
        }
      }

      if ((matType === 'pdf' || matType === 'ppt') && matAudioFile && canAddAudio) {
        const uploadedAudio = await uploadFile(matAudioFile);
        audioUrl = uploadedAudio.url;
        audioName = uploadedAudio.originalName;
      }

      const validSlides =
        matType === 'interactive'
          ? slidesDraft
              .filter((s) => s.title.trim() && s.body.trim())
              .map((s) => ({
                ...s,
                audioUrl: s.audioUrl || undefined,
                audioName: s.audioName || undefined,
              }))
          : undefined;
      if (matType === 'interactive' && (!validSlides || validSlides.length === 0)) {
        throw new Error(ar ? 'أضف شريحة تفاعلية واحدة على الأقل بعنوان ومحتوى.' : 'Add at least one interactive slide with a title and body.');
      }

      if (isTeacher && !matTopicId) {
        throw new Error(ar ? 'أنشئ أو اختر موضوعاً في مادتك المخصصة قبل نشر المواد.' : 'Create or select a topic in your assigned subject before publishing materials.');
      }

      await apiRequest('/api/materials', {
        method: 'POST',
        body: JSON.stringify({
          title: matTitle,
          description: matDesc,
          type: matType,
          class_id: matClassId || null,
          target_year_group: matYearGroup || null,
          topic_id: matTopicId || null,
          file_url: fileUrl,
          file_name: fileName,
          audio_url: audioUrl,
          audio_name: audioName,
          slides: validSlides,
        }),
      });

      onNotify(ar ? 'تم نشر المادة التعليمية!' : 'Course material published!', 'success');
      setMatTitle('');
      setMatDesc('');
      setMatYearGroup('');
      setMatFile(null);
      setMatAudioFile(null);
      setSlidesDraft([{ title: '', body: '', formula: '', checkQuestion: '', checkAnswer: '', hint: '', audioUrl: '', audioName: '' }]);
      await loadData();
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setUploadingMat(false);
    }
  };

  const handleCreateLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingLesson(true);
    try {
      if (isTeacher && !lesTopicId) {
        throw new Error(ar ? 'أنشئ أو اختر موضوعاً في مادتك المخصصة قبل جدولة درس مباشر.' : 'Create or select a topic in your assigned subject before scheduling a virtual lesson.');
      }
      await apiRequest('/api/lessons', {
        method: 'POST',
        body: JSON.stringify({
          title: lesTitle,
          platform: lesPlatform,
          meeting_url: lesUrl,
          scheduled_at: lesDateTime || new Date().toISOString(),
          duration_min: lesDuration,
          class_id: lesClassId || null,
          target_year_group: lesYearGroup || null,
          topic_id: lesTopicId || null,
          notes: lesNotes,
        }),
      });
      onNotify(ar ? 'تم ربط وجدولة الدرس الافتراضي!' : 'Virtual lesson linked and scheduled!', 'success');
      setLesTitle('');
      setLesUrl('');
      setLesYearGroup('');
      setLesNotes('');
      await loadData();
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setSavingLesson(false);
    }
  };

  const handleDeleteMaterial = async (id: string) => {
    try {
      await apiRequest(`/api/materials/${id}`, { method: 'DELETE' });
      onNotify(ar ? 'تم حذف المادة.' : 'Material deleted.', 'info');
      await loadData();
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const handleDeleteLesson = async (id: string) => {
    try {
      await apiRequest(`/api/lessons/${id}`, { method: 'DELETE' });
      onNotify(ar ? 'تمت إزالة الدرس.' : 'Lesson removed.', 'info');
      await loadData();
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const matchesSelectedSubject = (topicId?: string | null) => {
    if (selectedSubjectFilter === 'all') return true;
    const topic = topics.find((t) => t.id === topicId);
    return topic?.subject_id === selectedSubjectFilter;
  };

  const filteredLessons = lessons.filter((l) => matchesSelectedSubject(l.topic_id));

  const filteredMaterials = materials.filter((m) => {
    if (filterType !== 'all' && m.type !== filterType) return false;
    return matchesSelectedSubject(m.topic_id);
  });

  const openInteractive = (m: CourseMaterial) => {
    if (currentUser.role === 'student' || currentUser.role === 'parent') {
      trackContentView('material', m.id);
    }
    setActiveInteractive(m);
    setSlideIdx(0);
    setSlideCheckInput('');
    setSlideCheckStatus('idle');
    setShowSlideHint(false);
  };

  const currentSlide = activeInteractive?.slides?.[slideIdx];

  const checkSlideAnswer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentSlide?.checkAnswer) return;
    const ok =
      slideCheckInput.trim().toLowerCase() === currentSlide.checkAnswer.trim().toLowerCase();
    setSlideCheckStatus(ok ? 'ok' : 'bad');
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 min-w-0">
        <div className="flex-1 min-w-[min(100%,240px)]">
          <h2 className="text-2xl font-bold text-slate-900 break-words">
            {ar ? 'المواد التعليمية والدروس الافتراضية' : 'Course Materials & Virtual Lessons'}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600 break-words">
            {ar
              ? 'تصفح ملفات PDF وعروض PowerPoint والدروس التفاعلية وجلسات Zoom وMicrosoft Teams وGoogle Classroom المباشرة.'
              : 'Access PDFs, PowerPoint decks, interactive lessons, and live Zoom, Microsoft Teams, or Google Classroom sessions.'}
          </p>
        </div>
        {subjects.length > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            <label htmlFor="materials-subject-select" className="text-xs font-semibold text-slate-600 whitespace-nowrap">
              {ar ? 'المادة:' : 'Subject:'}
            </label>
            <select
              id="materials-subject-select"
              value={selectedSubjectFilter}
              onChange={(e) => setSelectedSubjectFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-800 focus:border-teal-600 focus:outline-none"
            >
              <option value="all">{ar ? `كل المواد (${subjects.length})` : `All Subjects (${subjects.length})`}</option>
              {subjects.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.icon} {sub.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {isTeacher && subjects.length === 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <strong>{ar ? 'لم تُعيَّن مادة بعد.' : 'No subject assigned yet.'}</strong>{' '}
          {ar
            ? 'يمكن للمعلمين الوصول فقط للمواد والدروس الخاصة بمادتهم المخصصة. اطلب من مسؤول المدرسة أو المالك تعيين مادتك أولاً.'
            : 'Teachers only have access to materials and lessons inside their assigned subject. Ask your School Admin or Owner to assign your subject first.'}
        </div>
      )}

      {/* Virtual Lessons Section */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-lg font-bold text-slate-900">{ar ? 'الدروس الافتراضية المباشرة' : 'Live Virtual Lessons'}</h3>
          <span className="text-xs text-slate-500">
            {ar ? `${filteredLessons.length} مجدول` : `${filteredLessons.length} scheduled`}
          </span>
        </div>

        <div className="space-y-4">
          {canAddStaff && (
            <CollapsibleSection
              title={ar ? 'ربط جلسة فصل افتراضي جديدة' : 'Link a Virtual Classroom Session'}
              subtitle={
                ar
                  ? 'أضف رابط Zoom أو Teams أو Google Classroom وحدد الموعد والفصل.'
                  : 'Schedule a Zoom, Microsoft Teams, or Google Classroom session for students.'
              }
              icon={<Video className="h-4 w-4" />}
              tone="indigo"
              compact
              defaultOpen={false}
            >
              <form onSubmit={handleCreateLesson} className="space-y-3 min-w-0">
              <input
                type="text"
                required
                placeholder={ar ? 'عنوان الدرس (مثال: الزوايا مباشر للمرحلة ٥)' : 'Lesson Title (e.g. Stage 5 Angles Live)'}
                value={lesTitle}
                onChange={(e) => setLesTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={lesPlatform}
                  onChange={(e) => setLesPlatform(e.target.value as VirtualPlatform)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                >
                  <option value="zoom">{ar ? 'زوم (Zoom)' : 'Zoom'}</option>
                  <option value="teams">{ar ? 'مايكروسوفت تيمز' : 'Microsoft Teams'}</option>
                  <option value="google_classroom">{ar ? 'جوجل كلاس روم' : 'Google Classroom'}</option>
                </select>
                <input
                  type="number"
                  min={10}
                  max={240}
                  value={lesDuration}
                  onChange={(e) => setLesDuration(Number(e.target.value))}
                  placeholder={ar ? 'بالدقائق' : 'Minutes'}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <input
                type="url"
                required
                dir="ltr"
                placeholder="https://zoom.us/j/... or teams.microsoft.com/..."
                value={lesUrl}
                onChange={(e) => setLesUrl(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="datetime-local"
                  value={lesDateTime}
                  onChange={(e) => setLesDateTime(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
                <select
                  value={lesClassId}
                  onChange={(e) => setLesClassId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                >
                  <option value="">{ar ? 'جميع الفصول' : 'All Classes'}</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={lesTopicId}
                  onChange={(e) => setLesTopicId(e.target.value)}
                  required={isTeacher}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                >
                  {!isTeacher && <option value="">{ar ? 'أي مادة / موضوع' : 'Any Subject / Topic'}</option>}
                  {isTeacher && topics.length === 0 && (
                    <option value="">{ar ? 'أضف موضوعاً في الموضوعات وبنك الأسئلة أولاً' : 'Add a topic in Topics & Bank first'}</option>
                  )}
                  {topics.map((t) => {
                    const subName = subjects.find((s) => s.id === t.subject_id)?.name;
                    return (
                      <option key={t.id} value={t.id}>
                        {subName ? `${subName} — ${t.name}` : t.name}
                      </option>
                    );
                  })}
                </select>
                <select
                  value={lesYearGroup}
                  onChange={(e) => setLesYearGroup(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                >
                  <option value="">{ar ? 'جميع المراحل الدراسية' : 'All Year Groups'}</option>
                  {yearGroupOptions.map((yg) => (
                    <option key={yg} value={yg}>
                      {yg}
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="text"
                placeholder={ar ? 'ملاحظات أو جدول الأعمال (اختياري)' : 'Notes or agenda (optional)'}
                value={lesNotes}
                onChange={(e) => setLesNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
              <button
                type="submit"
                disabled={savingLesson || (isTeacher && topics.length === 0)}
                className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {savingLesson ? (ar ? 'جارٍ الجدولة…' : 'Scheduling…') : (ar ? 'جدولة الدرس الافتراضي' : 'Schedule Virtual Lesson')}
              </button>
              </form>
            </CollapsibleSection>
          )}

          <div className="space-y-3 min-w-0">
            {filteredLessons.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                {ar ? 'لا توجد دروس افتراضية مجدولة لهذا الفلتر بعد.' : 'No virtual lessons scheduled for this filter yet.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {filteredLessons.map((l) => (
                  <div
                    key={l.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 min-w-0"
                  >
                    <div className="min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-blue-700 break-words">
                          {platformLabels[l.platform]} · {ar ? `${l.duration_min} دقيقة` : `${l.duration_min} min`}
                          {l.target_year_group ? ` · ${l.target_year_group}` : ''}
                        </p>
                        {canDeleteStaff && (isLeader || l.teacher_id === currentUser.id) && (
                          <button
                            type="button"
                            onClick={() => handleDeleteLesson(l.id)}
                            className="text-slate-400 hover:text-rose-600 shrink-0"
                            aria-label={ar ? 'حذف الدرس' : 'Delete lesson'}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                      <h4 dir="auto" className="mt-1 text-base font-bold text-slate-900 break-words">{l.title}</h4>
                      <p className="mt-1 text-xs text-slate-500 break-words">
                        {new Date(l.scheduled_at).toLocaleString(ar ? 'ar-EG' : undefined)} · {l.class_name || (ar ? 'جميع الفصول' : 'All Classes')} ·{' '}
                        {l.teacher_name}
                      </p>
                      {l.notes && <p dir="auto" className="mt-2 text-xs text-slate-600 break-words">{l.notes}</p>}
                    </div>
                    <a
                      href={l.meeting_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      {ar ? 'انضمام إلى الجلسة' : 'Join Session'}
                    </a>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Course Materials Section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-bold text-slate-900 break-words">
            {ar ? 'المواد التعليمية (أوراق العمل، الدروس الصوتية، PPT والتفاعلية)' : 'Course Materials (Worksheets, Audio Lessons, PPT & Interactive)'}
          </h3>
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(['all', 'pdf', 'ppt', 'audio', 'interactive'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setFilterType(t)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                  filterType === t
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t === 'all'
                  ? (ar ? 'الكل' : 'All')
                  : t === 'audio'
                    ? (ar ? 'استماع صوتي' : 'Listening Audio')
                    : t === 'interactive'
                      ? (ar ? 'تفاعلي' : 'INTERACTIVE')
                      : t.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          {canAddStaff && (
            <CollapsibleSection
              title={ar ? 'إضافة مادة تعليمية / ورقة استماع' : 'Add Course Material / Listening Worksheet'}
              subtitle={
                ar
                  ? 'ارفع ملفات PDF أو عروض PowerPoint أو دروس استماع صوتية أو شرائح تفاعلية.'
                  : 'Upload PDF worksheets, PowerPoint decks, audio lessons, or interactive slides.'
              }
              icon={<BookOpen className="h-4 w-4" />}
              tone="amber"
              compact
              defaultOpen={false}
            >
              <form onSubmit={handleCreateMaterial} className="space-y-3 min-w-0">
              <input
                type="text"
                required
                placeholder={ar ? 'عنوان المادة' : 'Material Title'}
                value={matTitle}
                onChange={(e) => setMatTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
              <textarea
                rows={2}
                placeholder={ar ? 'وصف قصير للطلاب وأولياء الأمور' : 'Short description for students and parents'}
                value={matDesc}
                onChange={(e) => setMatDesc(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={matType}
                  onChange={(e) => {
                    const nextType = e.target.value as MaterialType;
                    setMatType(nextType);
                    setMatFile(null);
                    setMatAudioFile(null);
                  }}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                >
                  <option value="pdf">{ar ? 'PDF / ورقة عمل' : 'PDF / Worksheet'}</option>
                  <option value="ppt">{ar ? 'عرض باوربوينت (PPT/PPTX)' : 'PowerPoint (PPT/PPTX)'}</option>
                  {canAddAudio && <option value="audio">{ar ? 'درس استماع صوتي' : 'Listening Audio Lesson'}</option>}
                  <option value="interactive">{ar ? 'درس تفاعلي' : 'Interactive Lesson'}</option>
                </select>
                <select
                  value={matTopicId}
                  onChange={(e) => setMatTopicId(e.target.value)}
                  required={isTeacher}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                >
                  {!isTeacher && <option value="">{ar ? 'أي مادة / موضوع' : 'Any Subject / Topic'}</option>}
                  {isTeacher && topics.length === 0 && (
                    <option value="">{ar ? 'أضف موضوعاً في الموضوعات وبنك الأسئلة أولاً' : 'Add a topic in Topics & Bank first'}</option>
                  )}
                  {topics.map((t) => {
                    const subName = subjects.find((s) => s.id === t.subject_id)?.name;
                    return (
                      <option key={t.id} value={t.id}>
                        {subName ? `${subName} — ${t.name}` : t.name}
                      </option>
                    );
                  })}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={matClassId}
                  onChange={(e) => setMatClassId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                >
                  <option value="">{ar ? 'جميع الفصول' : 'All Classes'}</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={matYearGroup}
                  onChange={(e) => setMatYearGroup(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                >
                  <option value="">{ar ? 'جميع المراحل الدراسية' : 'All Year Groups'}</option>
                  {yearGroupOptions.map((yg) => (
                    <option key={yg} value={yg}>
                      {yg}
                    </option>
                  ))}
                </select>
              </div>

              {matType !== 'interactive' ? (
                <div className="space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {matType === 'audio'
                        ? (ar ? 'رفع ملف صوتي للاستماع (MP3, WAV, M4A, OGG, AAC)' : 'Upload Listening Audio File (MP3, WAV, M4A, OGG, AAC)')
                        : (ar ? `رفع ملف ${matType.toUpperCase()}` : `Upload ${matType.toUpperCase()} File`)}
                    </label>
                    <input
                      type="file"
                      accept={
                        matType === 'pdf'
                          ? '.pdf'
                          : matType === 'ppt'
                            ? '.ppt,.pptx'
                            : 'audio/*,.mp3,.wav,.m4a,.ogg,.aac,.webm,.opus'
                      }
                      onChange={(e) => setMatFile(e.target.files?.[0] || null)}
                      className="w-full text-xs text-slate-600"
                    />
                  </div>
                  {(matType === 'pdf' || matType === 'ppt') && canAddAudio && (
                    <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-3">
                      <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-teal-900">
                        <Headphones className="h-3.5 w-3.5 text-teal-700" />
                        {ar ? 'إرفاق مسار استماع صوتي (اختياري لأوراق عمل اللغات)' : 'Attach Listening Audio Track (Optional for English Worksheets)'}
                      </label>
                      <input
                        type="file"
                        accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.webm,.opus"
                        onChange={(e) => setMatAudioFile(e.target.files?.[0] || null)}
                        className="w-full text-xs text-slate-700"
                      />
                      {matAudioFile && (
                        <p className="mt-1 text-[11px] font-medium text-teal-800">
                          {ar ? 'الصوت المحدد:' : 'Selected audio:'} {matAudioFile.name}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3 border-t border-slate-200 pt-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700">{ar ? 'الشرائح التفاعلية' : 'Interactive Slides'}</span>
                    <button
                      type="button"
                      onClick={handleAddSlideRow}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
                    >
                      <Plus className="h-3.5 w-3.5" /> {ar ? 'إضافة شريحة' : 'Add Slide'}
                    </button>
                  </div>
                  {slidesDraft.map((s, idx) => (
                    <div key={idx} className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <input
                        type="text"
                        placeholder={ar ? `عنوان الشريحة ${idx + 1}` : `Slide ${idx + 1} Title`}
                        value={s.title}
                        onChange={(e) => handleUpdateSlide(idx, 'title', e.target.value)}
                        className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <textarea
                        rows={2}
                        placeholder={ar ? 'شرح المفهوم أو نص الاستماع' : 'Concept explanation or listening prompt'}
                        value={s.body}
                        onChange={(e) => handleUpdateSlide(idx, 'body', e.target.value)}
                        className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        placeholder={ar ? 'ملاحظة رئيسية / قانون (اختياري)' : 'Key note / formula (optional)'}
                        value={s.formula || ''}
                        onChange={(e) => handleUpdateSlide(idx, 'formula', e.target.value)}
                        className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      {canAddAudio && (
                        <div className="rounded border border-teal-200 bg-white p-2 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-900">
                              <Volume2 className="h-3.5 w-3.5 text-teal-700" />
                              {ar ? 'صوت استماع للشريحة (اختياري)' : 'Slide Listening Audio (Optional)'}
                            </span>
                            {s.audioUrl && (
                              <button
                                type="button"
                                onClick={() => {
                                  handleUpdateSlide(idx, 'audioUrl', '');
                                  handleUpdateSlide(idx, 'audioName', '');
                                }}
                                className="text-[11px] font-semibold text-rose-600 hover:underline"
                              >
                                {ar ? 'إزالة الصوت' : 'Remove Audio'}
                              </button>
                            )}
                          </div>
                          {s.audioUrl ? (
                            <audio controls preload="metadata" src={s.audioUrl} className="h-8 w-full" />
                          ) : (
                            <input
                              type="file"
                              disabled={uploadingSlideAudioIdx === idx}
                              accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.webm,.opus"
                              onChange={(e) => {
                                const file = e.target.files?.[0] || null;
                                void handleUploadSlideAudio(idx, file);
                              }}
                              className="w-full text-[11px] text-slate-600"
                            />
                          )}
                          {uploadingSlideAudioIdx === idx && (
                            <p className="text-[11px] text-teal-700">{ar ? 'جارٍ رفع الصوت…' : 'Uploading audio…'}</p>
                          )}
                        </div>
                      )}
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          placeholder={ar ? 'سؤال تحقق سريع' : 'Quick check question'}
                          value={s.checkQuestion || ''}
                          onChange={(e) => handleUpdateSlide(idx, 'checkQuestion', e.target.value)}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="text"
                          placeholder={ar ? 'الإجابة المتوقعة' : 'Expected answer'}
                          value={s.checkAnswer || ''}
                          onChange={(e) => handleUpdateSlide(idx, 'checkAnswer', e.target.value)}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <button
                type="submit"
                disabled={uploadingMat || uploadingSlideAudioIdx !== null || (isTeacher && topics.length === 0)}
                className="w-full rounded-lg bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {uploadingMat ? (ar ? 'جارٍ النشر…' : 'Publishing…') : (ar ? 'نشر المادة' : 'Publish Material')}
              </button>
              </form>
            </CollapsibleSection>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 min-w-0">
            {filteredMaterials.map((m) => {
              const attachedAudio = m.audio_url || (m.type === 'audio' ? m.file_url : undefined);
              return (
                <div
                  key={m.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 min-w-0"
                >
                  <div className="min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-600 min-w-0">
                        {m.type === 'pdf' && <FileText className="h-4 w-4 text-rose-600 shrink-0" />}
                        {m.type === 'ppt' && <Presentation className="h-4 w-4 text-amber-600 shrink-0" />}
                        {m.type === 'audio' && <Headphones className="h-4 w-4 text-teal-700 shrink-0" />}
                        {m.type === 'interactive' && <Layers className="h-4 w-4 text-blue-700 shrink-0" />}
                        <span>
                          {m.type === 'audio'
                            ? (ar ? 'استماع صوتي' : 'LISTENING AUDIO')
                            : m.type === 'interactive'
                              ? (ar ? 'تفاعلي' : 'INTERACTIVE')
                              : m.type.toUpperCase()}
                        </span>
                        <span>·</span>
                        <span className="truncate">{m.teacher_name}</span>
                        {m.target_year_group && (
                          <>
                            <span>·</span>
                            <span>{m.target_year_group}</span>
                          </>
                        )}
                      </div>
                      {canDeleteStaff && m.teacher_id !== 'system' && (isLeader || m.teacher_id === currentUser.id) && (
                        <button
                          type="button"
                          onClick={() => handleDeleteMaterial(m.id)}
                          className="text-slate-400 hover:text-rose-600 shrink-0"
                          aria-label={ar ? 'حذف المادة' : 'Delete material'}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    <h4 dir="auto" className="mt-2 text-base font-bold text-slate-900 break-words">{m.title}</h4>
                    <p dir="auto" className="mt-1 text-xs leading-relaxed text-slate-600 break-words">{m.description}</p>
                    {attachedAudio && (
                      <div className="mt-3 rounded-lg border border-teal-200 bg-teal-50/50 p-2.5">
                        <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-teal-900">
                          <Headphones className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                          <span className="truncate">{m.audio_name || (ar ? 'مسار الاستماع الصوتي' : 'Listening Audio Track')}</span>
                        </div>
                        <audio
                          controls
                          preload="metadata"
                          src={attachedAudio}
                          onPlay={() => {
                            if (currentUser.role === 'student' || currentUser.role === 'parent') {
                              trackContentView('material', m.id);
                            }
                          }}
                          className="h-9 w-full"
                        />
                      </div>
                    )}
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    {m.type === 'interactive' ? (
                      <button
                        type="button"
                        onClick={() => openInteractive(m)}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                      >
                        <Layers className="h-3.5 w-3.5" />
                        {ar
                          ? `تشغيل الدرس التفاعلي (${m.slides?.length || 0} شرائح)`
                          : `Launch Interactive Lesson (${m.slides?.length || 0} slides)`}
                      </button>
                    ) : (
                      <>
                        {m.type === 'pdf' && m.file_url && (
                          <button
                            type="button"
                            onClick={() => {
                              if (currentUser.role === 'student' || currentUser.role === 'parent') {
                                trackContentView('material', m.id);
                              }
                              setPreviewPdfUrl(m.file_url!);
                            }}
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            {ar ? 'عرض PDF' : 'View PDF'}
                          </button>
                        )}
                        {m.file_url && (
                          <a
                            href={m.file_url}
                            download={m.file_name || true}
                            onClick={() => {
                              if (currentUser.role === 'student' || currentUser.role === 'parent') {
                                trackContentView('material', m.id);
                              }
                            }}
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Download className="h-3.5 w-3.5" />
                            {ar ? 'تنزيل' : 'Download'}
                          </a>
                        )}
                      </>
                    )}
                  </div>

                  {isStaff && (
                    <div className="mt-3 border-t border-slate-100 pt-2.5">
                      <button
                        type="button"
                        onClick={() => setExpandedSeenId(expandedSeenId === m.id ? null : m.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5 text-teal-600" />
                        {ar ? `تمت المشاهدة بواسطة ${m.seen_by?.length || 0}` : `Seen by ${m.seen_by?.length || 0}`}
                      </button>
                      {expandedSeenId === m.id && (
                        <div className="mt-2 max-h-40 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50/70 p-2 space-y-1.5">
                          {!m.seen_by || m.seen_by.length === 0 ? (
                            <p className="text-[11px] text-slate-500 px-1">
                              {ar ? 'لم يفتح أي طالب أو ولي أمر هذه المادة بعد.' : 'No students or parents have opened this material yet.'}
                            </p>
                          ) : (
                            m.seen_by.map((v) => (
                              <div
                                key={v.viewer_id}
                                className="flex items-center justify-between gap-2 rounded-md bg-white px-2 py-1 text-[11px] border border-slate-100"
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="truncate font-semibold text-slate-800">{v.viewer_name}</span>
                                  <span
                                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                      v.viewer_role === 'parent'
                                        ? 'bg-indigo-100 text-indigo-800'
                                        : 'bg-emerald-100 text-emerald-800'
                                    }`}
                                  >
                                    {ar ? (v.viewer_role === 'parent' ? 'ولي أمر' : 'طالب') : v.viewer_role}
                                  </span>
                                </div>
                                <span className="shrink-0 text-[10px] text-slate-500 tabular-nums">
                                  {new Date(v.last_seen_at).toLocaleString(ar ? 'ar-EG' : [], {
                                    month: 'short',
                                    day: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                  {v.view_count > 1 ? ` (${v.view_count}×)` : ''}
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Interactive Lesson Modal */}
      {activeInteractive && currentSlide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-blue-700">
                  {ar
                    ? `الشريحة ${slideIdx + 1} من ${activeInteractive.slides?.length}`
                    : `Slide ${slideIdx + 1} of ${activeInteractive.slides?.length}`}
                </p>
                <h3 dir="auto" className="text-xl font-bold text-slate-900 break-words">{currentSlide.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveInteractive(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 shrink-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              {currentSlide.audioUrl && (
                <div className="rounded-xl border border-teal-200 bg-teal-50 p-3">
                  <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-teal-900">
                    <Headphones className="h-4 w-4 text-teal-700" />
                    <span>{currentSlide.audioName || (ar ? 'مسار الاستماع الصوتي' : 'Listening Audio Track')}</span>
                  </div>
                  <audio controls preload="metadata" src={currentSlide.audioUrl} className="w-full" />
                </div>
              )}

              <p dir="auto" className="text-base leading-relaxed text-slate-700 break-words">{currentSlide.body}</p>

              {currentSlide.formula && (
                <div dir="auto" className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-center font-mono-num text-lg font-bold text-blue-900">
                  {currentSlide.formula}
                </div>
              )}

              {currentSlide.checkQuestion && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <p dir="auto" className="text-sm font-semibold text-slate-900 break-words">
                    {ar ? 'تحقق سريع:' : 'Quick Check:'} {currentSlide.checkQuestion}
                  </p>
                  <form onSubmit={checkSlideAnswer} className="mt-2.5 flex gap-2">
                    <input
                      type="text"
                      value={slideCheckInput}
                      onChange={(e) => setSlideCheckInput(e.target.value)}
                      placeholder={ar ? 'إجابتك…' : 'Your answer…'}
                      className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                    >
                      {ar ? 'تحقق' : 'Check'}
                    </button>
                  </form>
                  {slideCheckStatus === 'ok' && (
                    <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" /> {ar ? 'إجابة صحيحة! أحسنت.' : 'Spot on! Well done.'}
                    </p>
                  )}
                  {slideCheckStatus === 'bad' && (
                    <div className="mt-2 text-xs text-rose-700">
                      {ar ? 'ليست دقيقة تماماً بعد.' : 'Not quite yet.'}{' '}
                      {currentSlide.hint && !showSlideHint && (
                        <button
                          type="button"
                          onClick={() => setShowSlideHint(true)}
                          className="font-semibold underline"
                        >
                          {ar ? 'عرض تلميح' : 'Show hint'}
                        </button>
                      )}
                      {showSlideHint && <span className="ms-1 text-slate-700">{currentSlide.hint}</span>}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="mt-6 flex items-center justify-between border-t border-slate-200 pt-4">
              <button
                type="button"
                disabled={slideIdx === 0}
                onClick={() => {
                  setSlideIdx((i) => i - 1);
                  setSlideCheckInput('');
                  setSlideCheckStatus('idle');
                  setShowSlideHint(false);
                }}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                {ar ? 'السابق' : 'Previous'}
              </button>
              <button
                type="button"
                disabled={!activeInteractive.slides || slideIdx >= activeInteractive.slides.length - 1}
                onClick={() => {
                  setSlideIdx((i) => i + 1);
                  setSlideCheckInput('');
                  setSlideCheckStatus('idle');
                  setShowSlideHint(false);
                }}
                className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-40"
              >
                {ar ? 'الشريحة التالية' : 'Next Slide'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PDF Preview Modal */}
      {previewPdfUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-sm">
          <div className="flex h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
              <span className="text-sm font-bold text-slate-900">{ar ? 'عارض مستندات PDF' : 'PDF Document Viewer'}</span>
              <button
                type="button"
                onClick={() => setPreviewPdfUrl(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <iframe src={previewPdfUrl} title={ar ? 'معاينة PDF للمادة' : 'Course PDF Preview'} className="h-full w-full border-0" />
          </div>
        </div>
      )}
    </div>
  );
};
