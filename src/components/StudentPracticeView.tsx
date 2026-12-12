import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, Headphones, HelpCircle, Ruler, Sparkles, TriangleRight } from 'lucide-react';
import { apiRequest, trackContentView, trackContentViewsBatch } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { AntiCheatShield, ProtectedWatermarkOverlay } from './AntiCheatShield';
import { FractionMathButtons, MathFormattedText } from './FractionMathButtons';
import { isMatchAnswerComplete, MatchQuestionPlayer } from './MatchQuestionPlayer';
import type { AttemptResult, MathQuestion, Subject, Topic, UserProfile } from '../types';

interface StudentPracticeViewProps {
  currentUser: UserProfile;
  subjects: Subject[];
  topics: Topic[];
  questions: MathQuestion[];
  solvedIds: Set<string>;
  selectedSubjectId?: string;
  onSelectSubjectId?: (subjectId: string) => void;
  onAttemptSuccess: (questionId: string, result: AttemptResult) => void;
  onOpenMeasure: (url: string, tool: 'protractor' | 'ruler', widthCm?: number | null) => void;
  onOpenZoom: (url: string) => void;
  onStartSoloCrossword: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export const StudentPracticeView: React.FC<StudentPracticeViewProps> = ({
  currentUser,
  subjects,
  topics,
  questions,
  solvedIds,
  selectedSubjectId: propSelectedSubjectId,
  onSelectSubjectId,
  onAttemptSuccess,
  onOpenMeasure,
  onOpenZoom,
  onStartSoloCrossword,
  onNotify,
}) => {
  const { lang, t } = useI18n();
  const [localSubjectId, setLocalSubjectId] = useState<string>('all');
  const selectedSubjectId = propSelectedSubjectId ?? localSubjectId;
  const setSelectedSubjectId = (val: string) => {
    setLocalSubjectId(val);
    onSelectSubjectId?.(val);
  };
  const [activeTopicId, setActiveTopicId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'unsolved' | 'solved'>('all');
  const [slotValues, setSlotValues] = useState<Record<string, string[]>>({});
  const [submittingAnswerId, setSubmittingAnswerId] = useState<string | null>(null);
  const [feedbackMap, setFeedbackMap] = useState<
    Record<string, { ok: boolean; text: string; tone?: 'success' | 'error' | 'warn' }>
  >({});

  // AI Hint state per question
  const [hintLevelMap, setHintLevelMap] = useState<Record<string, number>>({});
  const [hintContentMap, setHintContentMap] = useState<Record<string, { hint: string; encouragement: string }>>({});
  const [hintLoadingId, setHintLoadingId] = useState<string | null>(null);

  // AI Workings Grader state per question
  const [workingsOpenId, setWorkingsOpenId] = useState<string | null>(null);
  const [workingsText, setWorkingsText] = useState<Record<string, string>>({});
  const [gradingId, setGradingId] = useState<string | null>(null);
  const [gradeErrorMap, setGradeErrorMap] = useState<Record<string, string>>({});
  const [gradeResultMap, setGradeResultMap] = useState<
    Record<string, { score: number; maxScore: number; isCorrect: boolean; feedback: string; strengths: string; nextStep: string }>
  >({});

  const activeTopic = topics.find((t) => t.id === activeTopicId) || null;

  useEffect(() => {
    if (
      activeTopicId &&
      selectedSubjectId !== 'all' &&
      activeTopic &&
      activeTopic.subject_id !== selectedSubjectId
    ) {
      setActiveTopicId(null);
    }
  }, [activeTopic, activeTopicId, selectedSubjectId]);

  const getSlots = (q: MathQuestion): string[] => {
    const count = Math.max(1, q.slot_count || 1);
    const existing = slotValues[q.id];
    if (existing && existing.length === count) return existing;
    return Array.from({ length: count }, () => '');
  };

  const handleSlotChange = (q: MathQuestion, idx: number, val: string) => {
    const arr = [...getSlots(q)];
    arr[idx] = val;
    setSlotValues((prev) => ({ ...prev, [q.id]: arr }));
  };

  const handleSubmitAnswer = async (e: React.FormEvent, q: MathQuestion) => {
    e.preventDefault();
    let payloadAnswer = '';
    if (q.answer_mode === 'match') {
      const rawJson = slotValues[q.id]?.[0] || '{}';
      if (!isMatchAnswerComplete(q.match_left_items, rawJson)) {
        onNotify('Match every item on the left before checking your answer.', 'error');
        return;
      }
      payloadAnswer = rawJson;
    } else {
      const arr = getSlots(q).map((s) => s.trim());
      if (arr.some((x) => !x)) {
        onNotify('Please fill in every answer box.', 'error');
        return;
      }
      payloadAnswer = JSON.stringify(arr);
    }
    setSubmittingAnswerId(q.id);
    try {
      const result = await apiRequest<AttemptResult>('/api/attempts', {
        method: 'POST',
        body: JSON.stringify({
          question_id: q.id,
          answer: payloadAnswer,
          language: lang,
        }),
      });
      if (result.ai_unavailable) {
        setFeedbackMap((prev) => ({
          ...prev,
          [q.id]: {
            ok: false,
            tone: 'warn',
            text:
              result.ai_feedback ||
              (lang === 'ar'
                ? 'خدمة التحقق بالذكاء الاصطناعي مشغولة مؤقتاً. يرجى الانتظار 15 ثانية والمحاولة مرة أخرى.'
                : 'AI meaning check is temporarily busy. Please wait 15 seconds and click Check Answer again.'),
          },
        }));
      } else if (result.is_correct) {
        const baseText =
          result.points_awarded > 0
            ? lang === 'ar'
              ? `إجابة صحيحة! +${result.points_awarded} نقطة.`
              : `Correct! +${result.points_awarded} points earned.`
            : lang === 'ar'
              ? 'إجابة صحيحة! تم حل هذا السؤال مسبقاً.'
              : 'Correct! Already solved.';
        setFeedbackMap((prev) => ({
          ...prev,
          [q.id]: {
            ok: true,
            tone: 'success',
            text: result.ai_feedback ? `${baseText} ${result.ai_feedback}` : baseText,
          },
        }));
        if (result.points_awarded > 0) {
          onNotify(
            lang === 'ar' ? `+${result.points_awarded} نقطة!` : `+${result.points_awarded} points!`,
            'success',
          );
        }
        onAttemptSuccess(q.id, result);
      } else {
        setFeedbackMap((prev) => ({
          ...prev,
          [q.id]: {
            ok: false,
            tone: 'error',
            text:
              result.ai_feedback ||
              (lang === 'ar'
                ? 'الإجابة ليست دقيقة بعد — حاول مرة أخرى أو اطلب تلميحاً ذكياً.'
                : 'Not quite right yet — try another check or ask for an AI Hint.'),
          },
        }));
      }
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setSubmittingAnswerId(null);
    }
  };

  const handleRequestHint = async (q: MathQuestion) => {
    const nextLevel = Math.min(3, (hintLevelMap[q.id] || 0) + 1);
    setHintLoadingId(q.id);
    try {
      const attemptStr = getSlots(q).filter(Boolean).join(', ');
      const res = await apiRequest<{ hint: string; encouragement: string }>('/api/ai/hint', {
        method: 'POST',
        body: JSON.stringify({
          question_id: q.id,
          student_attempt: attemptStr || undefined,
          hint_level: nextLevel,
          language: lang,
        }),
      });
      setHintLevelMap((prev) => ({ ...prev, [q.id]: nextLevel }));
      setHintContentMap((prev) => ({ ...prev, [q.id]: res }));
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setHintLoadingId(null);
    }
  };

  const handleGradeWorkings = async (e: React.FormEvent, q: MathQuestion) => {
    e.preventDefault();
    const text = (workingsText[q.id] || '').trim();
    if (!text) {
      onNotify(
        lang === 'ar' ? 'اكتب خطوات الحل أو الشرح أولاً.' : 'Write out your steps or explanation first.',
        'error',
      );
      return;
    }
    setGradingId(q.id);
    setGradeErrorMap((prev) => {
      const next = { ...prev };
      delete next[q.id];
      return next;
    });
    try {
      const res = await apiRequest<{
        score: number;
        maxScore: number;
        isCorrect: boolean;
        feedback: string;
        strengths: string;
        nextStep: string;
      }>('/api/ai/grade', {
        method: 'POST',
        body: JSON.stringify({
          question_id: q.id,
          student_work: text,
          max_score: q.points,
          language: lang,
        }),
      });
      setGradeResultMap((prev) => ({ ...prev, [q.id]: res }));
    } catch (err: any) {
      const msg =
        err?.message ||
        (lang === 'ar'
          ? 'خدمة التصحيح بالذكاء الاصطناعي مشغولة مؤقتاً. يرجى المحاولة مرة أخرى.'
          : 'AI grading is temporarily unavailable. Please try again.');
      setGradeErrorMap((prev) => ({ ...prev, [q.id]: msg }));
      onNotify(msg, 'error');
    } finally {
      setGradingId(null);
    }
  };

  const filteredQuestions = questions.filter((q) => {
    if (q.topic_id !== activeTopicId) return false;
    const solved = solvedIds.has(q.id);
    if (filter === 'solved') return solved;
    if (filter === 'unsolved') return !solved;
    return true;
  });

  const trackedTopicBatchRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (
      (currentUser.role !== 'student' && currentUser.role !== 'parent') ||
      !activeTopicId ||
      filteredQuestions.length === 0
    ) {
      return;
    }
    const batchToTrack = filteredQuestions
      .filter((q) => !trackedTopicBatchRef.current.has(`${activeTopicId}:${q.id}`))
      .map((q) => {
        trackedTopicBatchRef.current.add(`${activeTopicId}:${q.id}`);
        return { content_type: 'question' as const, content_id: q.id };
      });
    if (batchToTrack.length > 0) {
      trackContentViewsBatch(batchToTrack);
    }
  }, [activeTopicId, currentUser.role, filteredQuestions]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            {lang === 'ar' ? 'التدريب التفاعلي والمعلّم الذكي' : 'Subject Practice & AI Tutor'}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600">
            {lang === 'ar'
              ? 'اختر المادة والدرس، واستخدم المنقلة والمسطرة، واطلب التلميحات وتصحيح الحل بالذكاء الاصطناعي.'
              : 'Choose a subject and topic, inspect diagrams with the Protractor & Ruler, and use AI Hints whenever you need a nudge.'}
          </p>
        </div>

        <div className="flex items-center gap-6 text-sm">
          <div>
            <span className="text-slate-500">{lang === 'ar' ? 'النقاط: ' : 'Score: '}</span>
            <strong className="font-mono-num text-lg text-blue-700">{currentUser.score} {t('pts', 'pts')}</strong>
          </div>
          <div>
            <span className="text-slate-500">{lang === 'ar' ? 'المحلولة: ' : 'Solved: '}</span>
            <strong className="font-mono-num text-lg text-emerald-700">{currentUser.questions_solved}</strong>
          </div>
        </div>
      </div>

      {!activeTopicId ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 min-w-0">
            <div className="flex-1 min-w-[min(100%,220px)]">
              <h3 className="text-sm font-bold text-slate-900 break-words">
                {lang === 'ar' ? 'تحمية سريعة: الكلمات المتقاطعة الفردية' : 'Quick Warm-Up: Solo Crossword Practice'}
              </h3>
              <p className="text-xs text-slate-500 break-words">
                {lang === 'ar'
                  ? 'حل حتى 9 أسئلة تفاعلية في شبكة مدتها دقيقتان.'
                  : 'Solve up to 9 visual questions in a 2-minute grid (practice mode).'}
              </p>
            </div>
            <button
              type="button"
              onClick={onStartSoloCrossword}
              className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer shrink-0"
            >
              {lang === 'ar' ? 'ابدأ الكلمات المتقاطعة' : 'Play Solo Crossword'}
            </button>
          </div>

          {/* Subject Dropdown for Students */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
            <div className="flex flex-wrap items-center gap-3">
              <label
                htmlFor="practice-subject-select"
                className="text-xs font-bold text-slate-700 whitespace-nowrap"
              >
                {lang === 'ar' ? 'اختر المادة:' : 'Choose Subject:'}
              </label>
              <select
                id="practice-subject-select"
                value={selectedSubjectId}
                onChange={(e) => setSelectedSubjectId(e.target.value)}
                className="w-full min-w-0 sm:w-auto sm:min-w-[220px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-teal-600 focus:outline-none"
              >
                <option value="all">
                  {lang === 'ar' ? `جميع المواد (${topics.length} درساً)` : `All Subjects (${topics.length} topics)`}
                </option>
                {subjects.map((sub) => {
                  const subTopicCount = topics.filter((t) => t.subject_id === sub.id).length;
                  return (
                    <option key={sub.id} value={sub.id}>
                      {sub.icon} {sub.name} ({subTopicCount} {lang === 'ar' ? 'دروس' : 'topics'})
                    </option>
                  );
                })}
              </select>
            </div>
            <p className="text-xs text-slate-500">
              {selectedSubjectId === 'all'
                ? lang === 'ar' ? 'عرض جميع الدروس في كل المواد' : 'Showing topics across all subjects'
                : lang === 'ar'
                  ? `عرض دروس ${subjects.find((s) => s.id === selectedSubjectId)?.name || 'المادة المحددة'}`
                  : `Showing only ${subjects.find((s) => s.id === selectedSubjectId)?.name || 'selected subject'} topics`}
            </p>
          </div>

          {(() => {
            const visibleTopics = topics.filter(
              (topic) => selectedSubjectId === 'all' || topic.subject_id === selectedSubjectId,
            );
            if (visibleTopics.length === 0) {
              return (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                  {lang === 'ar'
                    ? 'لا توجد دروس مضافة لهذه المادة حتى الآن.'
                    : 'No topics available for this subject yet.'}
                </div>
              );
            }
            return (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {visibleTopics.map((topic) => {
                  const sub = subjects.find((s) => s.id === topic.subject_id);
                  const topicQs = questions.filter((q) => q.topic_id === topic.id);
                  const solvedCount = topicQs.filter((q) => solvedIds.has(q.id)).length;
                  return (
                    <button
                      key={topic.id}
                      type="button"
                      onClick={() => setActiveTopicId(topic.id)}
                      className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 text-start transition-transform hover:-translate-y-0.5 hover:border-blue-300 cursor-pointer"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-3xl">{topic.icon}</span>
                          {sub && (
                            <span className="text-[11px] font-semibold text-teal-700">
                              {sub.icon} {sub.name}
                            </span>
                          )}
                        </div>
                        <h3 dir="auto" className="mt-3 text-lg font-bold text-slate-900">{topic.name}</h3>
                        <p dir="auto" className="mt-1 text-xs leading-relaxed text-slate-600">{topic.description || topic.stage_group}</p>
                      </div>
                      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs font-semibold text-slate-600">
                        <span>{topicQs.length} {lang === 'ar' ? 'أسئلة' : 'Questions'}</span>
                        <span className="text-emerald-700">{solvedCount} {t('solved', 'Solved')}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            );
          })()}
        </>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
            <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[min(100%,220px)]">
              <button
                type="button"
                onClick={() => setActiveTopicId(null)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
              >
                <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
                {lang === 'ar' ? 'كل الدروس' : 'All Topics'}
              </button>
              <h3 dir="auto" className="text-lg font-bold text-slate-900 min-w-0 break-words">
                {activeTopic?.icon} {activeTopic?.name}
              </h3>
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(['all', 'unsolved', 'solved'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold capitalize transition-colors cursor-pointer ${
                    filter === f ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f === 'all'
                    ? t('filter_all', 'all')
                    : f === 'unsolved'
                      ? t('filter_unsolved', 'unsolved')
                      : t('filter_solved', 'solved')}
                </button>
              ))}
            </div>
          </div>

          {filteredQuestions.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              {lang === 'ar' ? 'لا توجد أسئلة مطابقة لهذا الفلتر.' : 'No questions match this filter.'}
            </div>
          ) : (
            <AntiCheatShield
              enabled={currentUser.role === 'student'}
              blockPaste={currentUser.role === 'student'}
              studentWatermark={`${currentUser.full_name} · ${currentUser.id.slice(-6)}`}
              badgeLabel="Practice Integrity Guard — Copying questions & pasting external answers is disabled"
              onWarn={(msg) => onNotify(msg, 'info')}
            >
              <div className="grid gap-5 md:grid-cols-2">
                {filteredQuestions.map((q) => {
                  const solved = solvedIds.has(q.id);
                  const slots = getSlots(q);
                  const fb = feedbackMap[q.id];
                  const hintData = hintContentMap[q.id];
                  const hintLevel = hintLevelMap[q.id] || 0;
                  const gradeResult = gradeResultMap[q.id];
                  const qTopic = topics.find((t) => t.id === q.topic_id) || activeTopic;
                  const qSubject = subjects.find((s) => s.id === qTopic?.subject_id);
                  const isMathQuestion =
                    qTopic?.subject_id === 'sub-math' ||
                    /\b(?:math|mathematics|algebra|geometry|fraction|arithmetic|number|index|indices|power|exponent|ratio|percent)\b/i.test(
                      `${qSubject?.name || ''} ${qTopic?.name || ''} ${q.subject_name || ''} ${q.topic_name || ''} ${q.title || ''}`,
                    );

                  return (
                    <article
                      key={q.id}
                      className={`flex flex-col overflow-hidden rounded-xl border bg-white ${
                        solved ? 'border-emerald-300' : 'border-slate-200'
                      }`}
                    >
                      {q.image_url && (
                        <button
                          type="button"
                          onClick={() => {
                            trackContentView('question', q.id);
                            onOpenZoom(q.image_url);
                          }}
                          className="relative flex h-56 w-full items-center justify-center border-b border-slate-200 bg-slate-50 p-3 hover:bg-slate-100 overflow-hidden"
                        >
                          <img
                            src={q.image_url}
                            alt={q.title}
                            draggable={false}
                            referrerPolicy="no-referrer"
                            className="max-h-full max-w-full rounded object-contain select-none"
                          />
                          <ProtectedWatermarkOverlay
                            enabled={currentUser.role === 'student'}
                            label={`${currentUser.full_name} · ${currentUser.id.slice(-6)}`}
                          />
                        </button>
                      )}

                    <div className="flex flex-1 flex-col justify-between p-5">
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                          <span>
                            {q.stage} · {q.points} {lang === 'ar' ? 'نقطة' : 'pts'}
                            {q.slot_count > 1 ? (lang === 'ar' ? ` · ${q.slot_count} إجابات` : ` · ${q.slot_count} answers`) : ''}
                          </span>
                          {solved && (
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" /> {lang === 'ar' ? 'تم الحل' : 'Solved'}
                            </span>
                          )}
                        </div>

                        <h4 dir="auto" className="mt-1.5 text-base font-bold text-slate-900 break-words">
                          <MathFormattedText text={q.title} />
                        </h4>

                        {q.audio_url && (
                          <div className="mt-3 rounded-xl border border-teal-200 bg-teal-50/70 p-3">
                            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-teal-900">
                              <Headphones className="h-4 w-4 text-teal-700" />
                              <span>{q.audio_name || (lang === 'ar' ? 'ملف الاستماع' : 'Listening Exercise Audio')}</span>
                            </div>
                            <audio controls preload="metadata" src={q.audio_url} className="h-9 w-full" />
                          </div>
                        )}

                        <div className="mt-3 flex flex-wrap gap-2">
                          {q.image_url && (
                            <>
                              <button
                                type="button"
                                onClick={() => onOpenMeasure(q.image_url, 'protractor', q.image_width_cm)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                <TriangleRight className="h-3.5 w-3.5 text-blue-700" />
                                {lang === 'ar' ? 'المنقلة' : 'Protractor'}
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenMeasure(q.image_url, 'ruler', q.image_width_cm)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                <Ruler className="h-3.5 w-3.5 text-amber-600" />
                                {lang === 'ar' ? 'المسطرة' : 'Ruler'}
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            disabled={hintLoadingId === q.id}
                            onClick={() => handleRequestHint(q)}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
                          >
                            <HelpCircle className="h-3.5 w-3.5" />
                            {hintLoadingId === q.id
                              ? t('ai_thinking', 'Thinking…')
                              : hintLevel > 0 && hintLevel < 3
                                ? lang === 'ar' ? `التلميح التالي (${hintLevel}/3)` : `Next AI Hint (${hintLevel}/3)`
                                : t('ai_get_hint', 'Get AI Hint')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setWorkingsOpenId(workingsOpenId === q.id ? null : q.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            {lang === 'ar' ? 'تصحيح خطوات الحل بالذكاء الاصطناعي' : 'AI Workings Check'}
                          </button>
                        </div>

                        {hintData && (
                          <div dir="auto" className="mt-3 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs">
                            <p className="font-semibold text-amber-900">
                              {lang === 'ar'
                                ? `تلميح المعلّم الذكي (مستوى ${hintLevel}) — ${hintData.encouragement}`
                                : `AI Tutor Hint (Level ${hintLevel}) — ${hintData.encouragement}`}
                            </p>
                            <p className="mt-1 leading-relaxed text-slate-800">{hintData.hint}</p>
                          </div>
                        )}

                        {workingsOpenId === q.id && (
                          <form
                            onSubmit={(e) => handleGradeWorkings(e, q)}
                            className="mt-3 space-y-2 rounded-lg border border-blue-200 bg-blue-50/50 p-3"
                          >
                            <label className="block text-xs font-semibold text-slate-800">
                              {lang === 'ar'
                                ? 'اكتب خطوات الحل أو الشرح ليقوم الذكاء الاصطناعي بتقييمه:'
                                : 'Show your steps or reasoning for AI grading feedback:'}
                            </label>
                            <textarea
                              rows={2}
                              dir="auto"
                              placeholder={t('explain_steps_placeholder', 'e.g. Angles in a triangle sum to 180, so 180 - (55 + 65) = 60...')}
                              value={workingsText[q.id] || ''}
                              onChange={(e) =>
                                setWorkingsText((prev) => ({ ...prev, [q.id]: e.target.value }))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-blue-600 focus:outline-none"
                            />
                            <button
                              type="submit"
                              disabled={gradingId === q.id}
                              className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                            >
                              {gradingId === q.id
                                ? t('ai_grading', 'Grading…')
                                : t('ai_grade_steps', 'Grade My Workings')}
                            </button>
                            {gradeErrorMap[q.id] && (
                              <p className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs font-medium text-rose-800">
                                {gradeErrorMap[q.id]}
                              </p>
                            )}
                            {gradeResult && (
                              <div dir="auto" className="mt-2 space-y-1 rounded-lg border border-slate-200 bg-white p-2.5 text-xs">
                                <p className="font-bold text-slate-900">
                                  {lang === 'ar' ? 'التقييم بالذكاء الاصطناعي:' : 'AI Rubric Score:'} {gradeResult.score} / {gradeResult.maxScore}
                                </p>
                                <p className="text-slate-700">{gradeResult.feedback}</p>
                                <p className="text-emerald-700">
                                  <strong>{lang === 'ar' ? 'نقاط القوة:' : 'Strength:'}</strong> {gradeResult.strengths}
                                </p>
                                <p className="text-blue-700">
                                  <strong>{lang === 'ar' ? 'الخطوة التالية:' : 'Next step:'}</strong> {gradeResult.nextStep}
                                </p>
                              </div>
                            )}
                          </form>
                        )}
                      </div>

                      <form onSubmit={(e) => handleSubmitAnswer(e, q)} className="mt-4 space-y-2">
                        {q.answer_mode === 'explanation' && (
                          <p className="text-[11px] font-medium text-teal-800">
                            {lang === 'ar'
                              ? 'سؤال مقالي — اكتب بأسلوبك (يتحقق الذكاء الاصطناعي من صحة المعنى بالعربية أو الإنجليزية).'
                              : 'Explanation Question — write in your own words (AI checks that your meaning matches).'}
                          </p>
                        )}
                        {q.answer_mode === 'match' &&
                        q.match_left_items &&
                        q.match_left_items.length > 0 &&
                        q.match_right_items &&
                        q.match_right_items.length > 0 ? (
                          <MatchQuestionPlayer
                            leftItems={q.match_left_items}
                            rightItems={q.match_right_items}
                            valueJson={slotValues[q.id]?.[0] || '{}'}
                            disabled={solved || submittingAnswerId === q.id}
                            onChange={(nextJson) =>
                              setSlotValues((prev) => ({ ...prev, [q.id]: [nextJson] }))
                            }
                          />
                        ) : q.answer_mode === 'mcq' && q.mcq_options && q.mcq_options.length > 0 ? (
                          <div className="space-y-2">
                            <p className="text-xs font-semibold text-slate-700">
                              {lang === 'ar' ? 'اختر الإجابة الصحيحة:' : 'Choose the correct answer:'}
                            </p>
                            <div className="space-y-1.5">
                              {q.mcq_options.map((opt, oIdx) => {
                                const selected = slots[0] === opt;
                                return (
                                  <button
                                    key={oIdx}
                                    type="button"
                                    disabled={solved || submittingAnswerId === q.id}
                                    onClick={() => handleSlotChange(q, 0, opt)}
                                    className={`w-full flex items-center gap-2.5 rounded-lg border px-3 py-2 text-start text-sm transition-colors cursor-pointer disabled:cursor-not-allowed ${
                                      selected
                                        ? 'border-blue-600 bg-blue-50 font-semibold text-blue-950'
                                        : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                                    }`}
                                  >
                                    <span
                                      className={`inline-flex h-5 w-5 items-center justify-center rounded-full border text-xs font-bold shrink-0 ${
                                        selected
                                          ? 'border-blue-600 bg-blue-600 text-white'
                                          : 'border-slate-300 text-slate-600'
                                      }`}
                                    >
                                      {String.fromCharCode(65 + oIdx)}
                                    </span>
                                    <span dir="auto">
                                      <MathFormattedText text={opt} />
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ) : (
                          slots.map((val, idx) => {
                            const slotPrompt = q.slot_prompts?.[idx]?.trim();
                            const fallbackLabel =
                              slots.length > 1
                                ? q.answer_mode === 'explanation'
                                  ? lang === 'ar' ? `الجزء #${idx + 1}` : `Explanation Part #${idx + 1}`
                                  : lang === 'ar' ? `الإجابة #${idx + 1}` : `Answer #${idx + 1}`
                                : q.answer_mode === 'explanation'
                                  ? lang === 'ar' ? 'شرحك' : 'Your Explanation'
                                  : lang === 'ar' ? 'إجابتك' : 'Your Answer';
                            const labelText = slotPrompt
                              ? slots.length > 1
                                ? `${idx + 1}. ${slotPrompt}`
                                : slotPrompt
                              : fallbackLabel;
                            return (
                              <div key={idx}>
                                <label dir="auto" className="mb-1 block text-xs font-semibold text-slate-700">
                                  <MathFormattedText text={labelText} />
                                </label>
                                {q.answer_mode === 'explanation' ? (
                                  <textarea
                                    rows={3}
                                    dir="auto"
                                    disabled={solved || submittingAnswerId === q.id}
                                    value={val}
                                    onChange={(e) => handleSlotChange(q, idx, e.target.value)}
                                    placeholder={lang === 'ar' ? 'اشرح بأسلوبك…' : 'Explain in your own words…'}
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                                  />
                                ) : (
                                  <>
                                    <input
                                      type="text"
                                      dir="auto"
                                      disabled={solved || submittingAnswerId === q.id}
                                      value={val}
                                      onChange={(e) => handleSlotChange(q, idx, e.target.value)}
                                      placeholder={
                                        slotPrompt
                                          ? t('type_answer_placeholder', 'Type your answer…')
                                          : slots.length > 1
                                            ? lang === 'ar' ? `الإجابة ${idx + 1}` : `Answer ${idx + 1}`
                                            : t('type_answer_placeholder', 'Type your answer…')
                                      }
                                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                                    />
                                    {isMathQuestion && (
                                      <FractionMathButtons
                                        value={val}
                                        onChange={(next) => handleSlotChange(q, idx, next)}
                                        disabled={solved || submittingAnswerId === q.id}
                                        compact
                                      />
                                    )}
                                  </>
                                )}
                              </div>
                            );
                          })
                        )}

                        <button
                          type="submit"
                          disabled={solved || submittingAnswerId === q.id}
                          className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 disabled:bg-emerald-600 cursor-pointer"
                        >
                          {solved
                            ? t('filter_solved', 'Solved')
                            : submittingAnswerId === q.id
                              ? q.answer_mode === 'explanation'
                                ? lang === 'ar' ? 'جاري التحقق من المعنى…' : 'Checking meaning…'
                                : lang === 'ar' ? 'جاري التحقق…' : 'Checking…'
                              : t('check_answer', 'Check Answer')}
                        </button>

                        {fb && (
                          <p
                            className={`rounded-lg px-3 py-2 text-xs font-semibold ${
                              fb.ok
                                ? 'bg-emerald-50 text-emerald-800'
                                : fb.tone === 'warn'
                                  ? 'bg-amber-50 text-amber-900'
                                  : 'bg-rose-50 text-rose-800'
                            }`}
                          >
                            {fb.text}
                          </p>
                        )}
                      </form>
                    </div>
                  </article>
                );
              })}
              </div>
            </AntiCheatShield>
          )}
        </div>
      )}
    </div>
  );
};
