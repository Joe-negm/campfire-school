import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Grid3X3, Headphones, Ruler, Search, Swords, TriangleRight, Trophy, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { AntiCheatShield, ProtectedWatermarkOverlay } from './AntiCheatShield';
import {
  isMatchAnswerComplete,
  MatchQuestionPlayer,
  parseMatchAnswerMap,
} from './MatchQuestionPlayer';
import type {
  Challenge,
  CrosswordChallenge,
  MathQuestion,
  Subject,
  Topic,
  UserProfile,
} from '../types';

interface ChallengesViewProps {
  currentUser: UserProfile;
  users: UserProfile[];
  subjects?: Subject[];
  topics?: Topic[];
  questions: MathQuestion[];
  selectedSubjectId?: string;
  onSelectSubjectId?: (subjectId: string) => void;
  realtimeTick: number;
  onScoreUpdate: (newScore: number) => void;
  onOpenMeasure: (url: string, tool: 'protractor' | 'ruler', widthCm?: number | null) => void;
  onOpenZoom: (url: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  soloTrigger?: number;
}

export const ChallengesView: React.FC<ChallengesViewProps> = ({
  currentUser,
  users,
  subjects = [],
  topics = [],
  questions,
  selectedSubjectId: propSelectedSubjectId,
  onSelectSubjectId,
  realtimeTick,
  onScoreUpdate,
  onOpenMeasure,
  onOpenZoom,
  onNotify,
  soloTrigger = 0,
}) => {
  const { lang } = useI18n();
  const isAr = lang === 'ar';
  const [localSubjectId, setLocalSubjectId] = useState<string>('all');
  const selectedSubjectId = propSelectedSubjectId ?? localSubjectId;
  const setSelectedSubjectId = (val: string) => {
    setLocalSubjectId(val);
    onSelectSubjectId?.(val);
  };
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [crosswords, setCrosswords] = useState<CrosswordChallenge[]>([]);
  const [search, setSearch] = useState('');

  const topicSubjectMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of topics) {
      map.set(t.id, t.subject_id);
    }
    return map;
  }, [topics]);

  const subjectQuestions = useMemo(() => {
    if (selectedSubjectId === 'all') return questions;
    return questions.filter((q) => topicSubjectMap.get(q.topic_id) === selectedSubjectId);
  }, [questions, selectedSubjectId, topicSubjectMap]);

  const selectedSubject = useMemo(
    () => subjects.find((s) => s.id === selectedSubjectId) || null,
    [selectedSubjectId, subjects],
  );

  // 1v1 Room Modal
  const [activeChallengeId, setActiveChallengeId] = useState<string | null>(null);
  const [ownInputs, setOwnInputs] = useState<string[]>([]);
  const [stealInputs, setStealInputs] = useState<string[]>([]);
  const [challengeTimerText, setChallengeTimerText] = useState('01:00.0');
  const [challengeUrgent, setChallengeUrgent] = useState(false);

  // Crossword Modal (Race OR Solo Practice)
  const [activeCwId, setActiveCwId] = useState<string | null>(null);
  const [cwMode, setCwMode] = useState<'race' | 'solo'>('race');
  const [cwTimerText, setCwTimerText] = useState('02:00.0');
  const [cwUrgent, setCwUrgent] = useState(false);
  const [cwCellInputs, setCwCellInputs] = useState<Record<string, string>>({});

  // Solo Crossword State
  const [soloQIds, setSoloQIds] = useState<string[]>([]);
  const [soloSolved, setSoloSolved] = useState<Record<string, boolean>>({});
  const [soloStartedAt, setSoloStartedAt] = useState<number>(0);
  const [soloStatus, setSoloStatus] = useState<'active' | 'completed' | 'timeout'>('active');

  const loadChallenges = useCallback(async () => {
    try {
      const res = await apiRequest<{ challenges: Challenge[]; crosswords: CrosswordChallenge[] }>(
        '/api/challenges',
      );
      setChallenges(res.challenges || []);
      setCrosswords(res.crosswords || []);
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  }, [onNotify]);

  useEffect(() => {
    loadChallenges();
  }, [loadChallenges, realtimeTick]);

  const startSoloCrossword = useCallback(() => {
    if (subjectQuestions.length === 0) {
      onNotify(
        selectedSubject
          ? isAr
            ? `لا توجد أسئلة متاحة في مادة ${selectedSubject.name} حتى الآن.`
            : `No challenge questions are available yet for ${selectedSubject.name}.`
          : isAr
            ? 'لا توجد أسئلة متاحة حتى الآن.'
            : 'No questions available yet.',
        'error',
      );
      return;
    }
    const shuffled = [...subjectQuestions]
      .sort(() => Math.random() - 0.5)
      .slice(0, Math.min(9, subjectQuestions.length))
      .map((q) => q.id);
    setSoloQIds(shuffled);
    setSoloSolved({});
    setSoloStartedAt(Date.now());
    setSoloStatus('active');
    setCwCellInputs({});
    setCwMode('solo');
    setActiveCwId('solo');
  }, [isAr, onNotify, selectedSubject, subjectQuestions]);

  useEffect(() => {
    if (soloTrigger > 0) {
      startSoloCrossword();
    }
  }, [soloTrigger, startSoloCrossword]);

  const activeChallenge = challenges.find((c) => c.id === activeChallengeId) || null;
  const activeCrossword = crosswords.find((c) => c.id === activeCwId) || null;

  // 1v1 Timer Effect
  useEffect(() => {
    if (!activeChallenge || activeChallenge.status !== 'active') return;
    const timer = setInterval(() => {
      const started = new Date(activeChallenge.round_started_at).getTime();
      const duration = (activeChallenge.round_duration_sec || 60) * 1000;
      const rem = Math.max(0, duration - (Date.now() - started));
      const sec = Math.floor(rem / 1000);
      const mins = Math.floor(sec / 60);
      const secs = sec % 60;
      const tenths = Math.floor((rem % 1000) / 100);
      setChallengeTimerText(`${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`);
      setChallengeUrgent(rem <= 10000 && rem > 0);
      if (rem === 0) {
        apiRequest(`/api/challenges/${activeChallenge.id}/timeout`, { method: 'POST' })
          .then(() => loadChallenges())
          .catch(() => {});
      }
    }, 100);
    return () => clearInterval(timer);
  }, [activeChallenge, loadChallenges]);

  // Crossword Timer Effect
  useEffect(() => {
    if (!activeCwId) return;
    const timer = setInterval(() => {
      if (cwMode === 'solo') {
        if (soloStatus !== 'active') return;
        const rem = Math.max(0, 120000 - (Date.now() - soloStartedAt));
        const m = Math.floor(rem / 60000);
        const s = Math.floor((rem % 60000) / 1000);
        const t = Math.floor((rem % 1000) / 100);
        setCwTimerText(`${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${t}`);
        setCwUrgent(rem <= 10000 && rem > 0);
        if (rem === 0) {
          setSoloStatus('timeout');
        }
      } else if (activeCrossword && activeCrossword.status === 'active') {
        const started = new Date(activeCrossword.round_started_at).getTime();
        const duration = (activeCrossword.round_duration_sec || 120) * 1000;
        const rem = Math.max(0, duration - (Date.now() - started));
        const m = Math.floor(rem / 60000);
        const s = Math.floor((rem % 60000) / 1000);
        const t = Math.floor((rem % 1000) / 100);
        setCwTimerText(`${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${t}`);
        setCwUrgent(rem <= 10000 && rem > 0);
      }
    }, 100);
    return () => clearInterval(timer);
  }, [activeCwId, activeCrossword, cwMode, soloStartedAt, soloStatus]);

  const classmates = users.filter(
    (u) =>
      u.role === 'student' &&
      u.id !== currentUser.id &&
      (!search.trim() ||
        u.full_name.toLowerCase().includes(search.trim().toLowerCase()) ||
        (u.username || '').toLowerCase().includes(search.trim().toLowerCase())),
  );

  const send1v1 = async (opponentId: string) => {
    if (selectedSubjectId !== 'all' && subjectQuestions.length === 0) {
      onNotify(
        isAr
          ? `لا توجد أسئلة متاحة لتحدي مادة ${selectedSubject?.name || 'المحددة'} حتى الآن.`
          : `No challenge questions available yet for ${selectedSubject?.name || 'the selected subject'}.`,
        'error',
      );
      return;
    }
    try {
      await apiRequest('/api/challenges', {
        method: 'POST',
        body: JSON.stringify({
          opponent_id: opponentId,
          ...(selectedSubjectId !== 'all' ? { subject_id: selectedSubjectId } : {}),
        }),
      });
      onNotify(
        selectedSubject
          ? isAr
            ? `تم إرسال دعوة تحدي 1 ضد 1 في مادة ${selectedSubject.name}!`
            : `1v1 challenge invitation sent for ${selectedSubject.name}!`
          : isAr
            ? 'تم إرسال دعوة تحدي 1 ضد 1!'
            : '1v1 challenge invitation sent!',
        'success',
      );
      await loadChallenges();
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const sendCrossword = async (opponentId: string) => {
    if (selectedSubjectId !== 'all' && subjectQuestions.length === 0) {
      onNotify(
        isAr
          ? `لا توجد أسئلة متاحة لسباق الكلمات المتقاطعة في مادة ${selectedSubject?.name || 'المحددة'} حتى الآن.`
          : `No questions available yet for a Crossword Race in ${selectedSubject?.name || 'the selected subject'}.`,
        'error',
      );
      return;
    }
    try {
      await apiRequest('/api/crosswords', {
        method: 'POST',
        body: JSON.stringify({
          opponent_id: opponentId,
          ...(selectedSubjectId !== 'all' ? { subject_id: selectedSubjectId } : {}),
        }),
      });
      onNotify(
        selectedSubject
          ? isAr
            ? `تم إرسال دعوة سباق الكلمات المتقاطعة في مادة ${selectedSubject.name}!`
            : `Crossword Race invitation sent for ${selectedSubject.name}!`
          : isAr
            ? 'تم إرسال دعوة سباق الكلمات المتقاطعة!'
            : 'Crossword Race invitation sent!',
        'success',
      );
      await loadChallenges();
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const accept1v1 = async (id: string) => {
    try {
      await apiRequest(`/api/challenges/${id}/accept`, { method: 'POST' });
      await loadChallenges();
      setOwnInputs([]);
      setStealInputs([]);
      setActiveChallengeId(id);
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const decline1v1 = async (id: string) => {
    await apiRequest(`/api/challenges/${id}/decline`, { method: 'POST' });
    await loadChallenges();
  };

  const acceptCw = async (id: string) => {
    try {
      await apiRequest(`/api/crosswords/${id}/accept`, { method: 'POST' });
      await loadChallenges();
      setCwMode('race');
      setCwCellInputs({});
      setActiveCwId(id);
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const declineCw = async (id: string) => {
    await apiRequest(`/api/crosswords/${id}/decline`, { method: 'POST' });
    await loadChallenges();
  };

  const submitChallengeAnswer = async (e: React.FormEvent, steal: boolean) => {
    e.preventDefault();
    if (!activeChallenge) return;
    const isChallenger = activeChallenge.challenger_id === currentUser.id;
    const qId = steal
      ? isChallenger
        ? activeChallenge.opponent_question_id
        : activeChallenge.challenger_question_id
      : isChallenger
        ? activeChallenge.challenger_question_id
        : activeChallenge.opponent_question_id;
    const q = questions.find((x) => x.id === qId);
    const sourceArr = steal ? stealInputs : ownInputs;
    let payloadAnswer = '';
    if (q?.answer_mode === 'match') {
      const rawJson = sourceArr[0] || '{}';
      if (!isMatchAnswerComplete(q.match_left_items, rawJson)) {
        onNotify(
          isAr ? 'صِل كل عنصر على اليسار قبل الإرسال.' : 'Match every item on the left before submitting.',
          'error',
        );
        return;
      }
      payloadAnswer = rawJson;
    } else {
      const count = Math.max(1, q?.slot_count || 1);
      const answers = Array.from({ length: count }, (_, i) => (sourceArr[i] || '').trim());
      if (answers.some((a) => !a)) {
        onNotify(isAr ? 'املأ جميع خانات الإجابة.' : 'Fill in every answer box.', 'error');
        return;
      }
      payloadAnswer = JSON.stringify(answers);
    }

    try {
      const res = await apiRequest<{
        is_correct: boolean;
        points_awarded: number;
        new_score: number;
      }>(`/api/challenges/${activeChallenge.id}/answer`, {
        method: 'POST',
        body: JSON.stringify({ steal, answer: payloadAnswer, language: lang }),
      });
      if (res.is_correct) {
        onNotify(
          steal
            ? isAr
              ? `سرقة ناجحة! +${res.points_awarded} نقطة!`
              : `Stolen! +${res.points_awarded} points!`
            : isAr
              ? `إجابة صحيحة! +${res.points_awarded} نقطة!`
              : `Correct! +${res.points_awarded} points!`,
          'success',
        );
        onScoreUpdate(res.new_score);
      } else {
        onNotify(
          steal
            ? isAr ? 'محاولة السرقة غير صحيحة.' : 'Steal attempt incorrect.'
            : isAr ? 'خطأ — يمكن للخصم سرقة النقاط!' : 'Wrong — opponent may steal!',
          'error',
        );
      }
      await loadChallenges();
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const submitCrosswordCell = async (qid: string, overrideVal?: string) => {
    const val = (overrideVal !== undefined ? overrideVal : cwCellInputs[qid] || '').trim();
    if (!val) return;
    if (cwMode === 'solo') {
      try {
        const res = await apiRequest<{ is_correct: boolean }>('/api/crosswords/solo-check', {
          method: 'POST',
          body: JSON.stringify({ question_id: qid, answer: val }),
        });
        if (res.is_correct) {
          const next = { ...soloSolved, [qid]: true };
          setSoloSolved(next);
          if (Object.keys(next).length >= soloQIds.length) {
            setSoloStatus('completed');
            onNotify(
              isAr ? 'اكتملت الكلمات المتقاطعة الفردية! تدريب رائع.' : 'Solo Crossword Complete! Great practice.',
              'success',
            );
          }
        } else {
          onNotify(isAr ? 'إجابة غير صحيحة، حاول مجدداً.' : 'Incorrect answer, try again.', 'error');
        }
      } catch (err: any) {
        onNotify(err.message, 'error');
      }
      return;
    }

    if (!activeCrossword) return;
    try {
      const res = await apiRequest<{ is_correct: boolean; won_game: boolean; new_score: number }>(
        `/api/crosswords/${activeCrossword.id}/cell`,
        {
          method: 'POST',
          body: JSON.stringify({ question_id: qid, answer: val }),
        },
      );
      if (res.is_correct) {
        if (res.won_game) {
          onNotify(
            isAr ? 'أكملت سباق الكلمات المتقاطعة أولاً! +50 نقطة!' : 'You completed the Crossword Race first! +50 Points!',
            'success',
          );
          onScoreUpdate(res.new_score);
        }
        await loadChallenges();
      } else {
        onNotify(isAr ? 'إجابة غير صحيحة.' : 'Incorrect answer.', 'error');
      }
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const incoming1v1 = challenges.filter((c) => c.opponent_id === currentUser.id && c.status === 'pending');
  const active1v1 = challenges.filter((c) => c.status === 'active');
  const incomingCw = crosswords.filter((c) => c.opponent_id === currentUser.id && c.status === 'pending');
  const activeCw = crosswords.filter((c) => c.status === 'active');
  const past1v1 = challenges.filter((c) => ['completed', 'declined', 'cancelled'].includes(c.status));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            {isAr ? 'منافسات 1 ضد 1 وسباق الكلمات المتقاطعة' : '1v1 Duels & Crossword Race'}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600">
            {isAr
              ? 'اختر المادة وتحدَّ زميلك في مواجهة لمدة 60 ثانية أو سباق شبكة 3×3 لربح +50 نقطة.'
              : 'Choose a subject and challenge a classmate to a 60-second 1v1 duel with steals, or race a 3×3 Crossword Grid for +50 points.'}
          </p>
        </div>
        <button
          type="button"
          onClick={startSoloCrossword}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
        >
          <Grid3X3 className="h-4 w-4" />
          {selectedSubject
            ? isAr
              ? `كلمات متقاطعة فردية (${selectedSubject.name})`
              : `Solo Crossword (${selectedSubject.name})`
            : isAr
              ? 'كلمات متقاطعة فردية (دقيقتان)'
              : 'Play Solo Crossword (2 min)'}
        </button>
      </div>

      {/* Challenge Subject Selector */}
      {subjects.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50/50 px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <label
              htmlFor="challenge-subject-select"
              className="text-xs font-bold text-slate-800 whitespace-nowrap"
            >
              {isAr ? 'مادة التحدي:' : 'Challenge Subject:'}
            </label>
            <select
              id="challenge-subject-select"
              value={selectedSubjectId}
              onChange={(e) => setSelectedSubjectId(e.target.value)}
              className="w-full sm:w-auto sm:min-w-[220px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-900 focus:border-teal-600 focus:outline-none"
            >
              <option value="all">
                {isAr
                  ? `كل المواد المسندة (${questions.length} سؤال)`
                  : `All Assigned Subjects (${questions.length} questions)`}
              </option>
              {subjects.map((sub) => {
                const subQCount = questions.filter((q) => topicSubjectMap.get(q.topic_id) === sub.id).length;
                return (
                  <option key={sub.id} value={sub.id}>
                    {sub.icon} {sub.name} ({subQCount} {isAr ? 'سؤال' : 'Q'})
                  </option>
                );
              })}
            </select>
          </div>
          <p className="text-xs text-slate-600">
            {selectedSubject
              ? subjectQuestions.length > 0
                ? isAr
                  ? `ستقتصر أسئلة التحدي والسباق على مادة ${selectedSubject.name} فقط (${subjectQuestions.length} سؤال متاح).`
                  : `All 1v1 & Crossword questions will strictly come from ${selectedSubject.name} (${subjectQuestions.length} available).`
                : isAr
                  ? `لا توجد أسئلة مضافة لمادة ${selectedSubject.name} بعد.`
                  : `No questions added for ${selectedSubject.name} yet.`
              : isAr
                ? 'تشمل التحديات أسئلة من جميع المواد المسندة لك.'
                : 'Challenges pull questions across all subjects assigned to you.'}
          </p>
        </div>
      )}

      {/* Incoming Invites */}
      {(incoming1v1.length > 0 || incomingCw.length > 0) && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2.5">
          <h3 className="text-sm font-bold text-amber-900">
            {isAr ? 'دعوات التحدي الواردة' : 'Incoming Challenge Invitations'}
          </h3>
          {incoming1v1.map((c) => (
            <div
              key={c.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white p-3"
            >
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="text-sm font-semibold text-slate-900 break-words">
                  {isAr
                    ? `${c.challenger_name} يتحداك في مواجهة 1 ضد 1!`
                    : `${c.challenger_name} challenges you to a 1v1 Duel!`}
                </span>
                {c.subject_name && (
                  <span className="rounded bg-teal-50 border border-teal-200 px-2 py-0.5 text-[11px] font-bold text-teal-800">
                    {c.subject_name}
                  </span>
                )}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => accept1v1(c.id)}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  {isAr ? 'قبول' : 'Accept'}
                </button>
                <button
                  type="button"
                  onClick={() => decline1v1(c.id)}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  {isAr ? 'رفض' : 'Decline'}
                </button>
              </div>
            </div>
          ))}
          {incomingCw.map((c) => (
            <div
              key={c.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-white p-3"
            >
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="text-sm font-semibold text-slate-900 break-words">
                  {isAr
                    ? `${c.challenger_name} يتحداك في سباق الكلمات المتقاطعة (+50 نقطة)!`
                    : `${c.challenger_name} challenged you to a Crossword Race (+50 pts)!`}
                </span>
                {c.subject_name && (
                  <span className="rounded bg-teal-50 border border-teal-200 px-2 py-0.5 text-[11px] font-bold text-teal-800">
                    {c.subject_name}
                  </span>
                )}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => acceptCw(c.id)}
                  className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                >
                  {isAr ? 'قبول السباق' : 'Accept Race'}
                </button>
                <button
                  type="button"
                  onClick={() => declineCw(c.id)}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  {isAr ? 'رفض' : 'Decline'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Active Matches */}
      {(active1v1.length > 0 || activeCw.length > 0) && (
        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 space-y-2.5">
          <h3 className="text-sm font-bold text-blue-900">
            {isAr ? 'المباريات النشطة' : 'Active Matches'}
          </h3>
          {active1v1.map((c) => {
            const opp = c.challenger_id === currentUser.id ? c.opponent_name : c.challenger_name;
            return (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-white p-3"
              >
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="text-sm font-semibold text-slate-900 break-words">
                    {isAr ? `مواجهة 1 ضد 1 مع ${opp}` : `1v1 Duel vs ${opp}`}
                  </span>
                  {c.subject_name && (
                    <span className="rounded bg-teal-50 border border-teal-200 px-2 py-0.5 text-[11px] font-bold text-teal-800">
                      {c.subject_name}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setOwnInputs([]);
                    setStealInputs([]);
                    setActiveChallengeId(c.id);
                  }}
                  className="rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                >
                  {isAr ? 'دخول الغرفة' : 'Enter Room'}
                </button>
              </div>
            );
          })}
          {activeCw.map((c) => {
            const opp = c.challenger_id === currentUser.id ? c.opponent_name : c.challenger_name;
            return (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white p-3"
              >
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="text-sm font-semibold text-slate-900 break-words">
                    {isAr ? `سباق كلمات متقاطعة ضد ${opp}` : `Crossword Race vs ${opp}`}
                  </span>
                  {c.subject_name && (
                    <span className="rounded bg-teal-50 border border-teal-200 px-2 py-0.5 text-[11px] font-bold text-teal-800">
                      {c.subject_name}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCwMode('race');
                    setCwCellInputs({});
                    setActiveCwId(c.id);
                  }}
                  className="rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
                >
                  {isAr ? 'دخول الشبكة' : 'Enter Grid'}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Start a Challenge */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {isAr ? 'تحدَّ زميلاً' : 'Challenge a Classmate'}
            </h3>
            <p className="text-xs text-slate-500">
              {selectedSubject
                ? isAr
                  ? `اختر زميلاً لمواجهة 1 ضد 1 أو سباق في مادة ${selectedSubject.name}`
                  : `Pick a peer for a 1v1 Duel or 3×3 Crossword Race in ${selectedSubject.name}`
                : isAr
                  ? 'اختر زميلاً لمواجهة 1 ضد 1 أو سباق كلمات متقاطعة 3×3'
                  : 'Pick a peer for a 1v1 Duel or 3×3 Crossword Race'}
            </p>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="search"
              placeholder={isAr ? 'ابحث عن زميل…' : 'Search classmate…'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="rounded-lg border border-slate-200 py-2 ps-9 pe-3 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        {classmates.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            {isAr
              ? 'لا يوجد طلاب آخرون متاحون بعد. اطلب من معلمك تسجيل زملائك!'
              : 'No other students available yet. Ask your teacher to register classmates!'}
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {classmates.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5"
              >
                <div className="min-w-0">
                  <p dir="auto" className="truncate text-sm font-bold text-slate-900">{c.full_name}</p>
                  <p className="text-xs text-slate-500 tabular-nums truncate">
                    <span dir="ltr">{c.username}</span> · {c.score} {isAr ? 'نقطة' : 'pts'}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <button
                    type="button"
                    onClick={() => send1v1(c.id)}
                    title={isAr ? 'إرسال تحدي 1 ضد 1' : 'Send 1v1 Duel'}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                  >
                    <Swords className="h-3.5 w-3.5" />
                    1v1
                  </button>
                  <button
                    type="button"
                    onClick={() => sendCrossword(c.id)}
                    title={isAr ? 'إرسال سباق الكلمات المتقاطعة' : 'Send Crossword Race'}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
                  >
                    <Grid3X3 className="h-3.5 w-3.5" />
                    {isAr ? 'سباق' : 'Race'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* History */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="mb-3 text-base font-bold text-slate-900">
          {isAr ? 'سجل التحديات' : 'Challenge History'}
        </h3>
        {past1v1.length === 0 ? (
          <p className="text-sm text-slate-500">
            {isAr ? 'لا توجد تحديات مكتملة بعد.' : 'No completed challenges yet.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[580px] border-collapse text-start text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-3 py-2 whitespace-nowrap">{isAr ? 'التاريخ' : 'When'}</th>
                  <th className="px-3 py-2 whitespace-nowrap">{isAr ? 'المادة' : 'Subject'}</th>
                  <th className="px-3 py-2 whitespace-nowrap">{isAr ? 'المنافس' : 'Opponent'}</th>
                  <th className="px-3 py-2 whitespace-nowrap">{isAr ? 'نقاطك' : 'Your Pts'}</th>
                  <th className="px-3 py-2 whitespace-nowrap">{isAr ? 'نقاطه' : 'Their Pts'}</th>
                  <th className="px-3 py-2 whitespace-nowrap">{isAr ? 'النتيجة' : 'Result'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {past1v1.map((c) => {
                  const iAm = c.challenger_id === currentUser.id;
                  const opp = iAm ? c.opponent_name : c.challenger_name;
                  const myPts = iAm ? c.challenger_points : c.opponent_points;
                  const theirPts = iAm ? c.opponent_points : c.challenger_points;
                  const outcome =
                    c.status === 'declined'
                      ? (isAr ? 'مرفوض' : 'Declined')
                      : myPts > theirPts
                        ? (isAr ? 'فوز' : 'Win')
                        : theirPts > myPts
                          ? (isAr ? 'خسارة' : 'Loss')
                          : (isAr ? 'تعادل' : 'Draw');
                  return (
                    <tr key={c.id}>
                      <td className="px-3 py-2 text-xs text-slate-500">
                        {new Date(c.created_at).toLocaleDateString()}
                      </td>
                      <td className="px-3 py-2 text-xs font-semibold text-teal-800">
                        {c.subject_name || (isAr ? 'الكل' : 'All')}
                      </td>
                      <td dir="auto" className="px-3 py-2 font-medium text-slate-900">{opp}</td>
                      <td className="px-3 py-2 font-mono-num font-semibold">{myPts}</td>
                      <td className="px-3 py-2 font-mono-num text-slate-600">{theirPts}</td>
                      <td className="px-3 py-2 text-xs font-semibold">{outcome}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 1v1 Challenge Room Modal */}
      {activeChallenge && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-xs font-semibold text-slate-500">
                    {isAr ? 'مؤقت الجولة' : 'Round Timer'}
                  </p>
                  {activeChallenge.subject_name && (
                    <span className="rounded bg-teal-50 border border-teal-200 px-2 py-0.5 text-[11px] font-bold text-teal-800">
                      {activeChallenge.subject_name}
                    </span>
                  )}
                </div>
                <p
                  className={`font-mono-num text-2xl font-bold ${
                    challengeUrgent ? 'text-rose-600' : 'text-slate-900'
                  }`}
                >
                  {challengeTimerText}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveChallengeId(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label={isAr ? 'إغلاق' : 'Close'}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {(() => {
              const isChallenger = activeChallenge.challenger_id === currentUser.id;
              const myQ = questions.find(
                (q) =>
                  q.id ===
                  (isChallenger ? activeChallenge.challenger_question_id : activeChallenge.opponent_question_id),
              );
              const oppQ = questions.find(
                (q) =>
                  q.id ===
                  (isChallenger ? activeChallenge.opponent_question_id : activeChallenge.challenger_question_id),
              );
              const myResult = isChallenger ? activeChallenge.challenger_result : activeChallenge.opponent_result;
              const oppResult = isChallenger ? activeChallenge.opponent_result : activeChallenge.challenger_result;
              const mySteal = isChallenger
                ? activeChallenge.challenger_steal_result
                : activeChallenge.opponent_steal_result;
              const myPts = isChallenger ? activeChallenge.challenger_points : activeChallenge.opponent_points;
              const oppPts = isChallenger ? activeChallenge.opponent_points : activeChallenge.challenger_points;
              const oppName = isChallenger ? activeChallenge.opponent_name : activeChallenge.challenger_name;

              const canSteal =
                activeChallenge.status === 'active' &&
                Boolean(myResult) &&
                Boolean(oppResult && oppResult !== 'correct') &&
                !mySteal &&
                Boolean(oppQ);

              return (
                <AntiCheatShield
                  enabled={currentUser.role === 'student'}
                  blockPaste={true}
                  studentWatermark={`${currentUser.full_name} · ${currentUser.id.slice(-6)}`}
                  badgeLabel={
                    isAr
                      ? 'حماية التحدي — تم تعطيل النسخ واللصق والنقر الأيمن'
                      : 'Challenge Shield — Copy, right-click & paste disabled'
                  }
                  onWarn={(msg) => onNotify(msg, 'info')}
                >
                <div className="mt-4 space-y-5">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 items-center rounded-xl bg-slate-50 p-3 text-center">
                    <div>
                      <p className="text-xs text-slate-500">{isAr ? 'أنت' : 'You'}</p>
                      <p className="font-mono-num text-lg font-bold text-blue-700">
                        {myPts} {isAr ? 'نقطة' : 'pts'}
                      </p>
                    </div>
                    <p className="text-sm font-bold text-slate-400">{isAr ? 'ضد' : 'VS'}</p>
                    <div>
                      <p dir="auto" className="text-xs text-slate-500">{oppName}</p>
                      <p className="font-mono-num text-lg font-bold text-amber-600">
                        {oppPts} {isAr ? 'نقطة' : 'pts'}
                      </p>
                    </div>
                  </div>

                  {activeChallenge.status === 'completed' ? (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-center">
                      <Trophy className="mx-auto h-8 w-8 text-amber-500" />
                      <p className="mt-2 text-lg font-bold text-slate-900">
                        {activeChallenge.winner_id === currentUser.id
                          ? (isAr ? `لقد فزت! ${myPts} مقابل ${oppPts}` : `You Won! ${myPts} vs ${oppPts}`)
                          : !activeChallenge.winner_id
                            ? (isAr ? `تعادل — ${myPts} مقابل ${oppPts}` : `Draw — ${myPts} vs ${oppPts}`)
                            : (isAr ? `انتهت المباراة — ${myPts} مقابل ${oppPts}` : `Match Complete — ${myPts} vs ${oppPts}`)}
                      </p>
                    </div>
                  ) : myResult ? (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-sm font-semibold text-slate-800">
                      {isAr ? 'نتيجة سؤالك:' : 'Your question result:'}{' '}
                      <span className="uppercase">{myResult}</span>
                    </div>
                  ) : (
                    myQ && (
                      <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                        <div className="flex items-center justify-between text-xs text-slate-500">
                          <span dir="auto">{myQ.title}</span>
                          <span className="font-semibold text-amber-700">+{myQ.points} {isAr ? 'نقطة' : 'pts'}</span>
                        </div>
                        {myQ.image_url && (
                          <div className="relative overflow-hidden rounded bg-slate-50">
                            <img
                              src={myQ.image_url}
                              alt={myQ.title}
                              draggable={false}
                              referrerPolicy="no-referrer"
                              onClick={() => onOpenZoom(myQ.image_url)}
                              className="mx-auto max-h-52 cursor-zoom-in rounded object-contain select-none"
                            />
                            <ProtectedWatermarkOverlay
                              enabled={currentUser.role === 'student'}
                              label={`${currentUser.full_name} · ${currentUser.id.slice(-6)}`}
                            />
                          </div>
                        )}
                        {myQ.audio_url && (
                          <div className="rounded-lg border border-teal-200 bg-teal-50/70 p-2.5">
                            <div className="mb-1 flex items-center gap-1 text-xs font-semibold text-teal-900">
                              <Headphones className="h-3.5 w-3.5 text-teal-700" />
                              <span>{myQ.audio_name || (isAr ? 'مقطع صوتي للاستماع' : 'Listening Audio')}</span>
                            </div>
                            <audio controls preload="metadata" src={myQ.audio_url} className="h-8 w-full" />
                          </div>
                        )}
                        {myQ.image_url && (
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => onOpenMeasure(myQ.image_url, 'protractor', myQ.image_width_cm)}
                              className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-xs font-semibold cursor-pointer"
                            >
                              <TriangleRight className="h-3.5 w-3.5" /> {isAr ? 'منقلة' : 'Protractor'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenMeasure(myQ.image_url, 'ruler', myQ.image_width_cm)}
                              className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-xs font-semibold cursor-pointer"
                            >
                              <Ruler className="h-3.5 w-3.5" /> {isAr ? 'مسطرة' : 'Ruler'}
                            </button>
                          </div>
                        )}
                        <form onSubmit={(e) => submitChallengeAnswer(e, false)} className="space-y-2">
                          {myQ.answer_mode === 'match' &&
                          myQ.match_left_items &&
                          myQ.match_left_items.length > 0 &&
                          myQ.match_right_items &&
                          myQ.match_right_items.length > 0 ? (
                            <MatchQuestionPlayer
                              leftItems={myQ.match_left_items}
                              rightItems={myQ.match_right_items}
                              valueJson={ownInputs[0] || '{}'}
                              onChange={(nextJson) => setOwnInputs([nextJson])}
                            />
                          ) : myQ.answer_mode === 'mcq' && myQ.mcq_options && myQ.mcq_options.length > 0 ? (
                            <div className="space-y-1.5">
                              {myQ.mcq_options.map((opt, oIdx) => {
                                const selected = ownInputs[0] === opt;
                                return (
                                  <button
                                    key={oIdx}
                                    type="button"
                                    onClick={() => setOwnInputs([opt])}
                                    className={`w-full rounded-lg border px-3 py-2 text-start text-sm cursor-pointer ${
                                      selected
                                        ? 'border-blue-600 bg-blue-50 font-semibold text-blue-950'
                                        : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                                    }`}
                                  >
                                    {String.fromCharCode(65 + oIdx)}. <span dir="auto">{opt}</span>
                                  </button>
                                );
                              })}
                            </div>
                          ) : (
                            Array.from({ length: Math.max(1, myQ.slot_count || 1) }, (_, idx) => {
                              const slotPrompt = myQ.slot_prompts?.[idx]?.trim();
                              return (
                                <div key={idx}>
                                  {slotPrompt && (
                                    <label dir="auto" className="mb-1 block text-xs font-semibold text-slate-700">
                                      {myQ.slot_count > 1 ? `${idx + 1}. ` : ''}
                                      {slotPrompt}
                                    </label>
                                  )}
                                  <input
                                    type="text"
                                    dir="auto"
                                    required
                                    placeholder={
                                      slotPrompt
                                        ? (isAr ? 'اكتب إجابتك…' : 'Type your answer…')
                                        : (isAr ? `الإجابة ${myQ.slot_count > 1 ? `#${idx + 1}` : ''}` : `Answer ${myQ.slot_count > 1 ? `#${idx + 1}` : ''}`)
                                    }
                                    value={ownInputs[idx] || ''}
                                    onChange={(e) => {
                                      const next = [...ownInputs];
                                      next[idx] = e.target.value;
                                      setOwnInputs(next);
                                    }}
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                  />
                                </div>
                              );
                            })
                          )}
                          <button
                            type="submit"
                            className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                          >
                            {isAr ? 'إرسال الإجابة' : 'Submit Answer'}
                          </button>
                        </form>
                      </div>
                    )
                  )}

                  {canSteal && oppQ && (
                    <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
                      <h4 className="text-sm font-bold text-amber-900">
                        {isAr
                          ? `فرصة خطف النقاط! أخطأ ${oppName} — حل السؤال لخطف +${oppQ.points} نقطة`
                          : `Steal Opportunity! ${oppName} missed — solve to steal +${oppQ.points} pts`}
                      </h4>
                      {oppQ.image_url && (
                        <img
                          src={oppQ.image_url}
                          alt={oppQ.title}
                          referrerPolicy="no-referrer"
                          onClick={() => onOpenZoom(oppQ.image_url)}
                          className="mx-auto max-h-44 cursor-zoom-in rounded object-contain"
                        />
                      )}
                      {oppQ.audio_url && (
                        <audio controls preload="metadata" src={oppQ.audio_url} className="h-8 w-full" />
                      )}
                      <form onSubmit={(e) => submitChallengeAnswer(e, true)} className="space-y-2">
                        {oppQ.answer_mode === 'match' &&
                        oppQ.match_left_items &&
                        oppQ.match_left_items.length > 0 &&
                        oppQ.match_right_items &&
                        oppQ.match_right_items.length > 0 ? (
                          <MatchQuestionPlayer
                            accent="amber"
                            leftItems={oppQ.match_left_items}
                            rightItems={oppQ.match_right_items}
                            valueJson={stealInputs[0] || '{}'}
                            onChange={(nextJson) => setStealInputs([nextJson])}
                          />
                        ) : oppQ.answer_mode === 'mcq' && oppQ.mcq_options && oppQ.mcq_options.length > 0 ? (
                          <div className="space-y-1.5">
                            {oppQ.mcq_options.map((opt, oIdx) => {
                              const selected = stealInputs[0] === opt;
                              return (
                                <button
                                  key={oIdx}
                                  type="button"
                                  onClick={() => setStealInputs([opt])}
                                  className={`w-full rounded-lg border px-3 py-2 text-start text-sm cursor-pointer ${
                                    selected
                                      ? 'border-amber-600 bg-amber-100 font-semibold text-amber-950'
                                      : 'border-amber-200 bg-white text-slate-800 hover:bg-amber-50'
                                  }`}
                                >
                                  {String.fromCharCode(65 + oIdx)}. <span dir="auto">{opt}</span>
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          Array.from({ length: Math.max(1, oppQ.slot_count || 1) }, (_, idx) => {
                            const slotPrompt = oppQ.slot_prompts?.[idx]?.trim();
                            return (
                              <div key={idx}>
                                {slotPrompt && (
                                  <label dir="auto" className="mb-1 block text-xs font-semibold text-amber-950">
                                    {oppQ.slot_count > 1 ? `${idx + 1}. ` : ''}
                                    {slotPrompt}
                                  </label>
                                )}
                                <input
                                  type="text"
                                  dir="auto"
                                  required
                                  placeholder={
                                    slotPrompt
                                      ? (isAr ? 'اكتب إجابتك…' : 'Type your answer…')
                                      : (isAr ? `إجابة الخطف ${oppQ.slot_count > 1 ? `#${idx + 1}` : ''}` : `Steal Answer ${oppQ.slot_count > 1 ? `#${idx + 1}` : ''}`)
                                  }
                                  value={stealInputs[idx] || ''}
                                  onChange={(e) => {
                                    const next = [...stealInputs];
                                    next[idx] = e.target.value;
                                    setStealInputs(next);
                                  }}
                                  className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm"
                                />
                              </div>
                            );
                          })
                        )}
                        <button
                          type="submit"
                          className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
                        >
                          {isAr ? 'خطف النقاط' : 'Steal Points'}
                        </button>
                      </form>
                    </div>
                  )}
                </div>
                </AntiCheatShield>
              );
            })()}
          </div>
        </div>
      )}

      {/* Crossword Grid Modal (Race & Solo) */}
      {activeCwId && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/60 p-2 sm:p-4 backdrop-blur-sm">
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-4 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-xs font-semibold text-slate-500">
                    {cwMode === 'solo'
                      ? (isAr ? 'مؤقت التدريب الفردي' : 'Solo Practice Timer')
                      : (isAr ? 'مؤقت سباق الكلمات المتقاطعة' : 'Crossword Race Timer')}
                  </p>
                  {(cwMode === 'solo' ? selectedSubject?.name : activeCrossword?.subject_name) && (
                    <span className="rounded bg-teal-50 border border-teal-200 px-2 py-0.5 text-[11px] font-bold text-teal-800">
                      {cwMode === 'solo' ? selectedSubject?.name : activeCrossword?.subject_name}
                    </span>
                  )}
                </div>
                <p className={`font-mono-num text-2xl font-bold ${cwUrgent ? 'text-rose-600' : 'text-slate-900'}`}>
                  {cwTimerText}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveCwId(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label={isAr ? 'إغلاق' : 'Close'}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {(() => {
              const qIds = cwMode === 'solo' ? soloQIds : activeCrossword?.question_ids || [];
              const isChall = activeCrossword?.challenger_id === currentUser.id;
              const myProg =
                cwMode === 'solo'
                  ? soloSolved
                  : isChall
                    ? activeCrossword?.challenger_progress || {}
                    : activeCrossword?.opponent_progress || {};
              const oppProg =
                cwMode === 'solo'
                  ? {}
                  : isChall
                    ? activeCrossword?.opponent_progress || {}
                    : activeCrossword?.challenger_progress || {};
              const disabledGrid =
                cwMode === 'solo' ? soloStatus !== 'active' : activeCrossword?.status !== 'active';

              return (
                <AntiCheatShield
                  enabled={currentUser.role === 'student'}
                  blockPaste={true}
                  studentWatermark={`${currentUser.full_name} · ${currentUser.id.slice(-6)}`}
                  badgeLabel={
                    isAr
                      ? 'حماية الكلمات المتقاطعة — تم تعطيل النسخ واللصق والنقر الأيمن'
                      : 'Crossword Integrity Guard — Copy, right-click & paste disabled'
                  }
                  onWarn={(msg) => onNotify(msg, 'info')}
                >
                <div className="mt-4 space-y-4">
                  <div className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-2.5 text-sm font-semibold">
                    <span>
                      {isAr
                        ? `أنت: ${Object.keys(myProg).length}/${qIds.length} محلول`
                        : `You: ${Object.keys(myProg).length}/${qIds.length} Solved`}
                    </span>
                    {cwMode === 'race' && activeCrossword && (
                      <span className="text-amber-700">
                        {isAr
                          ? `المنافس: ${Object.keys(oppProg).length}/${qIds.length} محلول`
                          : `Opponent: ${Object.keys(oppProg).length}/${qIds.length} Solved`}
                      </span>
                    )}
                  </div>

                  {cwMode === 'solo' && soloStatus !== 'active' && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-center text-sm font-bold text-emerald-800">
                      {soloStatus === 'completed'
                        ? (isAr
                            ? `اكتمل التدريب الفردي! تم حل ${Object.keys(soloSolved).length}/${qIds.length}.`
                            : `Solo Practice Complete! ${Object.keys(soloSolved).length}/${qIds.length} solved.`)
                        : (isAr
                            ? `انتهى الوقت! حللت ${Object.keys(soloSolved).length}/${qIds.length}.`
                            : `Time's up! You solved ${Object.keys(soloSolved).length}/${qIds.length}.`)}
                    </div>
                  )}

                  {cwMode === 'race' && activeCrossword?.status === 'completed' && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-center text-sm font-bold text-amber-900">
                      {activeCrossword.winner_id === currentUser.id
                        ? (isAr ? 'فزت بسباق الكلمات المتقاطعة! +50 نقطة!' : 'You Won the Crossword Race! +50 Points!')
                        : (isAr ? 'أنهى المنافس الشبكة أولاً!' : 'Opponent finished the grid first!')}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
                    {qIds.map((qid) => {
                      const q = questions.find((x) => x.id === qid);
                      if (!q) return null;
                      const isSolvedByMe = myProg[qid] === true;
                      const isSolvedByOpp = oppProg[qid] === true;
                      return (
                        <div
                          key={qid}
                          className={`flex flex-col overflow-hidden rounded-xl border-2 ${
                            isSolvedByMe
                              ? 'border-emerald-400 bg-emerald-50'
                              : isSolvedByOpp
                                ? 'border-rose-300 bg-rose-50'
                                : 'border-slate-200 bg-white'
                          }`}
                        >
                          {q.image_url ? (
                            <div className="relative h-24 w-full overflow-hidden bg-slate-50">
                              <img
                                src={q.image_url}
                                alt={q.title}
                                draggable={false}
                                referrerPolicy="no-referrer"
                                onClick={() => onOpenZoom(q.image_url)}
                                className="h-24 w-full cursor-zoom-in object-contain p-1 select-none"
                              />
                              <ProtectedWatermarkOverlay
                                enabled={currentUser.role === 'student'}
                                label={`${currentUser.full_name} · ${currentUser.id.slice(-6)}`}
                              />
                            </div>
                          ) : (
                            <div className="flex h-24 w-full flex-col items-center justify-center gap-1 bg-teal-50/50 p-2 text-center">
                              <span dir="auto" className="text-[11px] font-semibold text-teal-900 line-clamp-1">{q.title}</span>
                              {q.audio_url && (
                                <audio controls preload="metadata" src={q.audio_url} className="h-8 w-full" />
                              )}
                            </div>
                          )}
                          <div className="flex border-t border-slate-200">
                            {q.answer_mode === 'match' &&
                            q.match_left_items &&
                            q.match_left_items.length > 0 &&
                            q.match_right_items &&
                            q.match_right_items.length > 0 ? (
                              <div className="w-full space-y-1 bg-white p-1.5">
                                {isSolvedByMe ? (
                                  <div className="py-1 text-center text-xs font-semibold text-emerald-700">
                                    {isAr ? 'تمت المطابقة ✓' : 'Matched ✓'}
                                  </div>
                                ) : (
                                  q.match_left_items.map((leftItem, lIdx) => {
                                    const currentMap = parseMatchAnswerMap(cwCellInputs[qid]);
                                    return (
                                      <div key={`${leftItem}-${lIdx}`} className="flex items-center gap-1">
                                        <span dir="auto" className="max-w-[45%] truncate text-[10px] font-semibold text-slate-700">
                                          {leftItem}
                                        </span>
                                        <select
                                          disabled={disabledGrid}
                                          value={currentMap[leftItem] || ''}
                                          onChange={(e) => {
                                            const nextMap = { ...currentMap };
                                            if (e.target.value) nextMap[leftItem] = e.target.value;
                                            else delete nextMap[leftItem];
                                            const serialized = JSON.stringify(nextMap);
                                            setCwCellInputs((prev) => ({ ...prev, [qid]: serialized }));
                                            if (isMatchAnswerComplete(q.match_left_items, serialized)) {
                                              submitCrosswordCell(qid, serialized);
                                            }
                                          }}
                                          className="min-w-0 flex-1 rounded border border-slate-200 bg-slate-50 px-1 py-0.5 text-[10px] focus:border-blue-600 focus:outline-none"
                                        >
                                          <option value="">{isAr ? 'طابق…' : 'Match…'}</option>
                                          {q.match_right_items!.map((rOpt, rIdx) => (
                                            <option key={`${rOpt}-${rIdx}`} value={rOpt}>
                                              {rOpt}
                                            </option>
                                          ))}
                                        </select>
                                      </div>
                                    );
                                  })
                                )}
                              </div>
                            ) : q.answer_mode === 'mcq' && q.mcq_options && q.mcq_options.length > 0 ? (
                              <select
                                disabled={isSolvedByMe || disabledGrid}
                                value={cwCellInputs[qid] || ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setCwCellInputs((prev) => ({ ...prev, [qid]: val }));
                                  if (val) submitCrosswordCell(qid, val);
                                }}
                                className="w-full px-1.5 py-1.5 text-center text-xs bg-white focus:bg-blue-50 focus:outline-none disabled:bg-transparent"
                              >
                                <option value="">
                                  {isSolvedByMe
                                    ? (isAr ? 'تم الحل ✓' : 'Solved ✓')
                                    : (isAr ? 'اختر إجابة…' : 'Pick choice…')}
                                </option>
                                {q.mcq_options.map((opt, oIdx) => (
                                  <option key={oIdx} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type="text"
                                dir="auto"
                                disabled={isSolvedByMe || disabledGrid}
                                value={cwCellInputs[qid] || ''}
                                onChange={(e) =>
                                  setCwCellInputs((prev) => ({ ...prev, [qid]: e.target.value }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    submitCrosswordCell(qid);
                                  }
                                }}
                                placeholder={
                                  isSolvedByMe
                                    ? (isAr ? 'تم الحل' : 'Solved')
                                    : (isAr ? 'الإجابة + Enter' : 'Answer + Enter')
                                }
                                className="w-full px-2 py-1.5 text-center text-xs focus:bg-blue-50 focus:outline-none disabled:bg-transparent"
                              />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                </AntiCheatShield>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
};
