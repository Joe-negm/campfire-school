import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Code2,
  Crown,
  Flag,
  Gamepad2,
  Maximize2,
  Minimize2,
  Play,
  Plus,
  Swords,
  Timer,
  Trash2,
  Trophy,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { UserAvatar } from './UserAvatar';
import type {
  ArcadeChallenge,
  ArcadeRun,
  DeployedGame,
  OnlinePresenceUser,
  UserProfile,
} from '../types';

interface GamesGalleryViewProps {
  currentUser: UserProfile;
  onlineUsers?: OnlinePresenceUser[];
  realtimeTick: number;
  readOnly?: boolean;
  onScoreUpdate?: (newScore: number) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

function formatDurationMs(ms?: number | null): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  const totalSec = Math.max(0, ms / 1000);
  if (totalSec < 60) return `${totalSec.toFixed(1)}s`;
  const mins = Math.floor(totalSec / 60);
  const rem = (totalSec % 60).toFixed(1).padStart(4, '0');
  return `${mins}:${rem}`;
}

export const GamesGalleryView: React.FC<GamesGalleryViewProps> = ({
  currentUser,
  onlineUsers = [],
  realtimeTick,
  readOnly = false,
  onScoreUpdate,
  onNotify,
}) => {
  const [games, setGames] = useState<DeployedGame[]>([]);
  const [runs, setRuns] = useState<ArcadeRun[]>([]);
  const [challenges, setChallenges] = useState<ArcadeChallenge[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeGame, setActiveGame] = useState<DeployedGame | null>(null);
  const [activeChallengeId, setActiveChallengeId] = useState<string | null>(null);
  const [soloStartedAtMs, setSoloStartedAtMs] = useState<number | null>(null);
  const [raceClockMs, setRaceClockMs] = useState<number>(0);
  const [submittingFinish, setSubmittingFinish] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  // Challenge & history UI state
  const [selectedChallengeGameId, setSelectedChallengeGameId] = useState<string>('');
  const [sendingChallengeId, setSendingChallengeId] = useState<string | null>(null);
  const [actingChallengeId, setActingChallengeId] = useState<string | null>(null);
  const [historyGameFilter, setHistoryGameFilter] = useState<string>('all');
  const [winnersOnlyFilter, setWinnersOnlyFilter] = useState<boolean>(false);

  // Owner deploy form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [inputMode, setInputMode] = useState<'file' | 'code'>('file');
  const [htmlFile, setHtmlFile] = useState<File | null>(null);
  const [htmlCode, setHtmlCode] = useState('');
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [deploying, setDeploying] = useState(false);

  const isOwner = currentUser.role === 'owner';
  const isStudent = currentUser.role === 'student';

  useEffect(() => {
    if (!coverFile) {
      setCoverPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(coverFile);
    setCoverPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [coverFile]);

  const loadArcade = useCallback(async () => {
    try {
      const [gamesRes, arcadeRes] = await Promise.all([
        apiRequest<{ games: DeployedGame[] }>('/api/games'),
        apiRequest<{ runs: ArcadeRun[]; challenges: ArcadeChallenge[] }>('/api/arcade/state'),
      ]);
      const list = gamesRes.games || [];
      setGames(list);
      setRuns(arcadeRes.runs || []);
      setChallenges(arcadeRes.challenges || []);
      setSelectedChallengeGameId((prev) =>
        prev && list.some((g) => g.id === prev) ? prev : list[0]?.id || '',
      );
    } catch (err: any) {
      onNotify(err.message || 'Could not load Game Arcade.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadArcade();
  }, [loadArcade, realtimeTick]);

  // Online classmates eligible for live Arcade challenge
  const onlineClassmates = useMemo(() => {
    return onlineUsers.filter(
      (u) => u.online && u.role === 'student' && u.id !== currentUser.id,
    );
  }, [onlineUsers, currentUser.id]);

  const myIncomingInvites = useMemo(
    () =>
      challenges.filter(
        (c) => c.status === 'pending' && c.opponent_id === currentUser.id,
      ),
    [challenges, currentUser.id],
  );

  const mySentInvites = useMemo(
    () =>
      challenges.filter(
        (c) => c.status === 'pending' && c.challenger_id === currentUser.id,
      ),
    [challenges, currentUser.id],
  );

  const myActiveMatches = useMemo(
    () =>
      challenges.filter(
        (c) =>
          c.status === 'active' &&
          (c.challenger_id === currentUser.id || c.opponent_id === currentUser.id),
      ),
    [challenges, currentUser.id],
  );

  const activeChallenge = useMemo(
    () =>
      activeChallengeId
        ? challenges.find((c) => c.id === activeChallengeId) || null
        : null,
    [activeChallengeId, challenges],
  );

  // Auto-open active race if challenger's invite was just accepted while waiting on gallery
  useEffect(() => {
    if (!isStudent || activeGame || activeChallengeId) return;
    if (myActiveMatches.length > 0) {
      const match = myActiveMatches[0];
      const g = games.find((x) => x.id === match.game_id);
      if (g) {
        setActiveChallengeId(match.id);
        setActiveGame(g);
      }
    }
  }, [isStudent, activeGame, activeChallengeId, myActiveMatches, games]);

  // Live stopwatch for Solo or Active Race
  useEffect(() => {
    if (!activeGame) return;
    const baseMs = activeChallenge?.started_at
      ? Date.parse(activeChallenge.started_at)
      : soloStartedAtMs;
    if (!baseMs || activeChallenge?.status === 'completed') return;
    const update = () => setRaceClockMs(Math.max(0, Date.now() - baseMs));
    update();
    const id = window.setInterval(update, 200);
    return () => window.clearInterval(id);
  }, [activeGame, activeChallenge?.started_at, activeChallenge?.status, soloStartedAtMs]);

  const handleFinishChallenge = useCallback(
    async (score?: number | null) => {
      if (!activeChallenge || activeChallenge.status !== 'active' || submittingFinish) return;
      setSubmittingFinish(true);
      try {
        const startedMs = activeChallenge.started_at
          ? Date.parse(activeChallenge.started_at)
          : Date.now();
        const elapsedMs = Math.max(0, Date.now() - startedMs);
        const res = await apiRequest<{
          challenge: ArcadeChallenge;
          won: boolean;
          already_finished: boolean;
          new_score?: number;
        }>(`/api/arcade/challenges/${activeChallenge.id}/finish`, {
          method: 'POST',
          body: JSON.stringify({ elapsed_ms: elapsedMs, score: score ?? null }),
        });
        if (typeof res.new_score === 'number' && onScoreUpdate) {
          onScoreUpdate(res.new_score);
        }
        if (res.won && !res.already_finished) {
          onNotify(`You finished ${res.challenge.game_title} first and WON (+25 pts)!`, 'success');
        } else if (!res.won) {
          onNotify(
            `${res.challenge.winner_name || 'Your opponent'} finished first and won this round!`,
            'info',
          );
        }
        await loadArcade();
      } catch (err: any) {
        onNotify(err.message || 'Could not record finish.', 'error');
      } finally {
        setSubmittingFinish(false);
      }
    },
    [activeChallenge, submittingFinish, onScoreUpdate, onNotify, loadArcade],
  );

  const handleRecordSoloRun = useCallback(
    async (won: boolean, score?: number | null) => {
      if (!activeGame || readOnly || submittingFinish) return;
      setSubmittingFinish(true);
      try {
        const elapsedMs = soloStartedAtMs ? Math.max(0, Date.now() - soloStartedAtMs) : null;
        const res = await apiRequest<{ run: ArcadeRun; new_score?: number }>('/api/arcade/runs', {
          method: 'POST',
          body: JSON.stringify({
            game_id: activeGame.id,
            won,
            score: score ?? null,
            elapsed_ms: elapsedMs,
          }),
        });
        if (won && typeof res.new_score === 'number' && onScoreUpdate) {
          onScoreUpdate(res.new_score);
        }
        onNotify(
          won
            ? `Recorded your win in ${activeGame.title}!${isStudent ? ' (+10 pts)' : ''}`
            : `Recorded your session in ${activeGame.title}.`,
          'success',
        );
        setSoloStartedAtMs(Date.now());
        await loadArcade();
      } catch (err: any) {
        onNotify(err.message || 'Could not save game result.', 'error');
      } finally {
        setSubmittingFinish(false);
      }
    },
    [activeGame, readOnly, submittingFinish, soloStartedAtMs, onScoreUpdate, isStudent, onNotify, loadArcade],
  );

  // Listen for postMessage events from HTML games inside the sandboxed iframe
  useEffect(() => {
    if (!activeGame) return;
    const onMessage = (ev: MessageEvent) => {
      if (iframeRef.current && ev.source !== iframeRef.current.contentWindow) return;
      const data = ev.data;
      if (!data || typeof data !== 'object') return;
      const msgType = String(data.type || '').toUpperCase();
      if (
        msgType === 'CAMPFIRE_GAME_FINISH' ||
        msgType === 'GAME_WIN' ||
        msgType === 'GAME_OVER' ||
        msgType === 'GAME_COMPLETE'
      ) {
        const rawScore = typeof data.score === 'number' ? data.score : null;
        if (activeChallenge && activeChallenge.status === 'active') {
          void handleFinishChallenge(rawScore);
        } else {
          const won = msgType === 'GAME_WIN' || Boolean(data.won);
          void handleRecordSoloRun(won, rawScore);
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [activeGame, activeChallenge, handleFinishChallenge, handleRecordSoloRun]);

  const handleSendChallenge = async (opponent: OnlinePresenceUser) => {
    if (!selectedChallengeGameId) {
      onNotify('Select an Arcade game first.', 'error');
      return;
    }
    setSendingChallengeId(opponent.id);
    try {
      const res = await apiRequest<{ challenge: ArcadeChallenge }>('/api/arcade/challenges', {
        method: 'POST',
        body: JSON.stringify({
          game_id: selectedChallengeGameId,
          opponent_id: opponent.id,
        }),
      });
      onNotify(
        `Sent Arcade challenge to ${opponent.full_name} for "${res.challenge.game_title}"!`,
        'success',
      );
      await loadArcade();
    } catch (err: any) {
      onNotify(err.message || 'Could not send challenge.', 'error');
    } finally {
      setSendingChallengeId(null);
    }
  };

  const handleAcceptChallenge = async (ch: ArcadeChallenge) => {
    setActingChallengeId(ch.id);
    try {
      const res = await apiRequest<{ challenge: ArcadeChallenge }>(
        `/api/arcade/challenges/${ch.id}/accept`,
        { method: 'POST' },
      );
      const g = games.find((x) => x.id === res.challenge.game_id) || null;
      await loadArcade();
      if (g) {
        setActiveChallengeId(res.challenge.id);
        setActiveGame(g);
      }
      onNotify(`Race started! First to finish "${res.challenge.game_title}" wins!`, 'success');
    } catch (err: any) {
      onNotify(err.message || 'Could not accept challenge.', 'error');
    } finally {
      setActingChallengeId(null);
    }
  };

  const handleDeclineChallenge = async (ch: ArcadeChallenge) => {
    setActingChallengeId(ch.id);
    try {
      await apiRequest(`/api/arcade/challenges/${ch.id}/decline`, { method: 'POST' });
      onNotify(
        ch.challenger_id === currentUser.id ? 'Challenge cancelled.' : 'Challenge declined.',
        'info',
      );
      await loadArcade();
    } catch (err: any) {
      onNotify(err.message || 'Could not update challenge.', 'error');
    } finally {
      setActingChallengeId(null);
    }
  };

  const handleDeploy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      onNotify('Enter a game title.', 'error');
      return;
    }
    if (inputMode === 'file' && !htmlFile) {
      onNotify('Choose an .html or .htm file to deploy.', 'error');
      return;
    }
    if (inputMode === 'code' && !htmlCode.trim()) {
      onNotify('Paste your HTML game code to deploy.', 'error');
      return;
    }

    setDeploying(true);
    try {
      const form = new FormData();
      form.append('title', title.trim());
      form.append('description', description.trim());
      if (inputMode === 'file' && htmlFile) {
        form.append('html_file', htmlFile);
      } else {
        form.append('html_code', htmlCode);
      }
      if (coverFile) {
        form.append('cover_file', coverFile);
      }
      const res = await apiRequest<{ game: DeployedGame }>('/api/games', {
        method: 'POST',
        body: form,
      });
      setTitle('');
      setDescription('');
      setHtmlFile(null);
      setHtmlCode('');
      setCoverFile(null);
      onNotify(`Deployed "${res.game.title}" to the Student Game Arcade!`, 'success');
      await loadArcade();
    } catch (err: any) {
      onNotify(err.message || 'Failed to deploy HTML game.', 'error');
    } finally {
      setDeploying(false);
    }
  };

  const handleDeleteGame = async (game: DeployedGame) => {
    try {
      await apiRequest(`/api/games/${game.id}`, { method: 'DELETE' });
      if (activeGame?.id === game.id) {
        setActiveGame(null);
        setActiveChallengeId(null);
      }
      onNotify(`Removed "${game.title}".`, 'info');
      await loadArcade();
    } catch (err: any) {
      onNotify(err.message || 'Could not remove game.', 'error');
    }
  };

  useEffect(() => {
    const onFsChange = () => {
      const docWithWebkit = document as Document & { webkitFullscreenElement?: Element | null };
      const fsEl = document.fullscreenElement || docWithWebkit.webkitFullscreenElement || null;
      if (fsEl) {
        setIsFullscreen(fsEl === playerContainerRef.current);
      } else {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen]);

  const closeActiveGame = useCallback(() => {
    const docWithWebkit = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    } else if (docWithWebkit.webkitFullscreenElement && docWithWebkit.webkitExitFullscreen) {
      Promise.resolve(docWithWebkit.webkitExitFullscreen()).catch(() => {});
    }
    setIsFullscreen(false);
    setActiveGame(null);
    setActiveChallengeId(null);
    setSoloStartedAtMs(null);
  }, []);

  const handleFullscreen = async () => {
    const el = playerContainerRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void })
      | null;
    if (!el) return;
    const docWithWebkit = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const activeFsEl = document.fullscreenElement || docWithWebkit.webkitFullscreenElement;

    if (activeFsEl) {
      try {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (docWithWebkit.webkitExitFullscreen) {
          await docWithWebkit.webkitExitFullscreen();
        }
      } catch {
        // ignore exit error
      }
      setIsFullscreen(false);
      return;
    }

    if (isFullscreen) {
      setIsFullscreen(false);
      return;
    }

    try {
      if (el.requestFullscreen) {
        await el.requestFullscreen();
        setIsFullscreen(true);
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
        setIsFullscreen(true);
      } else {
        setIsFullscreen(true);
      }
    } catch {
      setIsFullscreen(true);
    }
  };

  // Aggregated Arcade Winners Leaderboard
  const filteredRuns = useMemo(() => {
    return runs.filter((r) => {
      if (historyGameFilter !== 'all' && r.game_id !== historyGameFilter) return false;
      if (winnersOnlyFilter && !r.won) return false;
      return true;
    });
  }, [runs, historyGameFilter, winnersOnlyFilter]);

  const playerStandings = useMemo(() => {
    const map = new Map<
      string,
      { student_id: string; student_name: string; plays: number; wins: number; bestScore: number | null; lastGame: string }
    >();
    for (const r of runs) {
      if (historyGameFilter !== 'all' && r.game_id !== historyGameFilter) continue;
      const existing = map.get(r.student_id) || {
        student_id: r.student_id,
        student_name: r.student_name,
        plays: 0,
        wins: 0,
        bestScore: null,
        lastGame: r.game_title,
      };
      existing.plays += 1;
      if (r.won) existing.wins += 1;
      if (typeof r.score === 'number') {
        existing.bestScore = existing.bestScore === null ? r.score : Math.max(existing.bestScore, r.score);
      }
      map.set(r.student_id, existing);
    }
    return Array.from(map.values()).sort(
      (a, b) => b.wins - a.wins || (b.bestScore ?? -1) - (a.bestScore ?? -1) || b.plays - a.plays,
    );
  }, [runs, historyGameFilter]);

  if (activeGame) {
    const inRace = Boolean(activeChallenge);
    const raceCompleted = activeChallenge?.status === 'completed';
    const iWonRace = activeChallenge?.winner_id === currentUser.id;
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={closeActiveGame}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Arcade
            </button>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                {activeGame.title}
                {inRace && activeChallenge && (
                  <span className="ml-2 text-xs font-semibold text-amber-700">
                    · 1v1 Race: {activeChallenge.challenger_name} vs {activeChallenge.opponent_name}
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-500 truncate">
                {inRace
                  ? 'First student to finish the game wins (+25 pts)!'
                  : activeGame.description || 'Deployed interactive HTML game'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold tabular-nums text-slate-800">
              <Timer className="h-3.5 w-3.5 text-teal-600" />
              {formatDurationMs(raceClockMs)}
            </span>

            {!readOnly && inRace && !raceCompleted && (
              <button
                type="button"
                disabled={submittingFinish}
                onClick={() => void handleFinishChallenge()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
              >
                <Flag className="h-3.5 w-3.5" />
                {submittingFinish ? 'Submitting…' : 'Finished! Claim Win'}
              </button>
            )}

            {!readOnly && !inRace && (
              <>
                <button
                  type="button"
                  disabled={submittingFinish}
                  onClick={() => void handleRecordSoloRun(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  <Trophy className="h-3.5 w-3.5" />
                  Record Win
                </button>
                <button
                  type="button"
                  disabled={submittingFinish}
                  onClick={() => void handleRecordSoloRun(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-600" />
                  Save Play
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => void handleFullscreen()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer whitespace-nowrap shrink-0"
            >
              {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
            </button>
          </div>
        </div>

        {raceCompleted && activeChallenge && (
          <div
            className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
              iWonRace
                ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                : 'border-amber-300 bg-amber-50 text-amber-950'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Crown className={`h-5 w-5 shrink-0 ${iWonRace ? 'text-emerald-600' : 'text-amber-600'}`} />
              <div>
                <p className="text-sm font-bold">
                  {iWonRace
                    ? 'You finished first and WON the Arcade Challenge! (+25 pts)'
                    : `${activeChallenge.winner_name || 'Your opponent'} finished first and won the Arcade Challenge!`}
                </p>
                <p className="text-xs opacity-80">
                  Finished in{' '}
                  {formatDurationMs(
                    activeChallenge.winner_id === activeChallenge.challenger_id
                      ? activeChallenge.challenger_elapsed_ms
                      : activeChallenge.opponent_elapsed_ms,
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={closeActiveGame}
              className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              Return to Arcade
            </button>
          </div>
        )}

        <div
          ref={playerContainerRef}
          className={
            isFullscreen
              ? 'fixed inset-0 z-50 flex h-dvh w-screen flex-col overflow-hidden bg-white'
              : 'relative overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm [&:fullscreen]:flex [&:fullscreen]:h-screen [&:fullscreen]:w-screen [&:fullscreen]:flex-col [&:fullscreen]:rounded-none [&:fullscreen]:border-0'
          }
        >
          <iframe
            ref={iframeRef}
            key={`${activeGame.id}-${activeChallengeId || 'solo'}`}
            src={activeGame.entry_url}
            title={activeGame.title}
            allow="fullscreen"
            sandbox="allow-scripts allow-pointer-lock allow-forms"
            className={`block w-full border-0 bg-white ${
              isFullscreen ? 'h-full min-h-0 flex-1' : 'h-[58vh] sm:h-[68vh] lg:h-[74vh]'
            }`}
          />
          {isFullscreen && (
            <button
              type="button"
              onClick={() => void handleFullscreen()}
              className="absolute bottom-4 right-5 z-20 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-900/85 px-3 py-1.5 text-xs font-semibold text-white shadow-md backdrop-blur-xs hover:bg-slate-900 cursor-pointer whitespace-nowrap shrink-0"
              aria-label="Exit Fullscreen"
            >
              <Minimize2 className="h-3.5 w-3.5" />
              <span>Exit Fullscreen</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl sm:text-2xl font-bold text-slate-900 font-['Outfit']">
          {isOwner ? 'Deploy HTML Games & Student Arcade' : 'Campfire Game Arcade'}
        </h2>
        <p className="mt-0.5 text-sm text-slate-600">
          {isOwner
            ? 'Deploy standalone HTML games, monitor who played & won across your schools, and watch live student 1v1 Arcade races.'
            : isStudent
              ? 'Play educational Arcade games, challenge classmates who are online right now (first to finish wins!), and climb the Arcade winners board.'
              : 'Track which students played Arcade games, who won head-to-head races, and view top Arcade performers.'}
        </p>
      </div>

      {/* LIVE STUDENT-VS-STUDENT ARCADE CHALLENGES (Online Peers Only, First to Finish Wins) */}
      {isStudent && !readOnly && (
        <div className="rounded-2xl border border-teal-200 bg-white p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-600 text-white shrink-0">
                <Swords className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  Live 1v1 Arcade Challenge (First to Finish Wins!)
                </h3>
                <p className="text-xs text-slate-500">
                  Challenge any classmate who is online right now. Once accepted, whoever finishes the game first wins +25 points.
                </p>
              </div>
            </div>
            {games.length > 0 && (
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <label className="text-xs font-semibold text-slate-600 whitespace-nowrap">Game:</label>
                <select
                  value={selectedChallengeGameId}
                  onChange={(e) => setSelectedChallengeGameId(e.target.value)}
                  className="flex-1 min-w-0 sm:w-52 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                >
                  {games.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Incoming Challenge Requests */}
          {myIncomingInvites.length > 0 && (
            <div className="space-y-2">
              {myIncomingInvites.map((ch) => (
                <div
                  key={ch.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold text-emerald-950">
                      {ch.challenger_name} challenged you to &ldquo;{ch.game_title}&rdquo;!
                    </p>
                    <p className="text-[11px] text-emerald-800">
                      Accept to start the race immediately — first student to finish wins!
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={actingChallengeId === ch.id}
                      onClick={() => void handleAcceptChallenge(ch)}
                      className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                    >
                      {actingChallengeId === ch.id ? 'Starting…' : 'Accept & Race'}
                    </button>
                    <button
                      type="button"
                      disabled={actingChallengeId === ch.id}
                      onClick={() => void handleDeclineChallenge(ch)}
                      className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Decline
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Sent Pending Invites */}
          {mySentInvites.length > 0 && (
            <div className="space-y-2">
              {mySentInvites.map((ch) => (
                <div
                  key={ch.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs"
                >
                  <span className="font-semibold text-amber-950">
                    Waiting for <strong>{ch.opponent_name}</strong> to accept &ldquo;{ch.game_title}&rdquo;…
                  </span>
                  <button
                    type="button"
                    disabled={actingChallengeId === ch.id}
                    onClick={() => void handleDeclineChallenge(ch)}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
                  >
                    <X className="h-3 w-3" /> Cancel
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Active Live Races */}
          {myActiveMatches.length > 0 && (
            <div className="space-y-2">
              {myActiveMatches.map((ch) => {
                const gameObj = games.find((g) => g.id === ch.game_id);
                return (
                  <div
                    key={ch.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-300 bg-teal-50 px-4 py-3"
                  >
                    <span className="text-xs sm:text-sm font-bold text-teal-950">
                      Live Race Active: {ch.challenger_name} vs {ch.opponent_name} — {ch.game_title}
                    </span>
                    {gameObj && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveChallengeId(ch.id);
                          setActiveGame(gameObj);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-teal-700 cursor-pointer"
                      >
                        <Play className="h-3.5 w-3.5" /> Enter Live Race
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Online Classmates List */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <Users className="h-3.5 w-3.5 text-emerald-600" />
                Online Classmates Right Now ({onlineClassmates.length})
              </span>
            </div>
            {onlineClassmates.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-500">
                No classmates are online right now. Both students must be online at the same time to send an Arcade challenge.
              </p>
            ) : games.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-500">
                Deploy at least one Arcade game first to challenge online classmates.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {onlineClassmates.map((peer) => (
                  <div
                    key={peer.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <UserAvatar
                        name={peer.full_name}
                        avatarUrl={peer.avatar_url}
                        size="sm"
                        online={true}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-slate-900">{peer.full_name}</p>
                        <p className="truncate text-[11px] text-emerald-700 font-semibold">
                          Online{peer.class_name ? ` · ${peer.class_name}` : peer.year_group ? ` · ${peer.year_group}` : ''}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={sendingChallengeId === peer.id}
                      onClick={() => void handleSendChallenge(peer)}
                      className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                    >
                      <Swords className="h-3 w-3" />
                      {sendingChallengeId === peer.id ? 'Sending…' : 'Challenge'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Owner Game Deploy Form */}
      {isOwner && !readOnly && (
        <form
          onSubmit={handleDeploy}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">Deploy New HTML Game</h3>
              <p className="text-xs text-slate-500">
                Upload a self-contained HTML file (index.html) or paste HTML code with an optional thumbnail image.
              </p>
            </div>
            <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setInputMode('file')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 cursor-pointer ${
                  inputMode === 'file' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
                Upload .html File
              </button>
              <button
                type="button"
                onClick={() => setInputMode('code')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 cursor-pointer ${
                  inputMode === 'code' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <Code2 className="h-3.5 w-3.5" />
                Paste HTML
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Game Title</label>
              <input
                type="text"
                required
                placeholder="e.g. Fraction Dash"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Cover Image (optional — live index preview used if omitted)
              </label>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => setCoverFile(e.target.files?.[0] || null)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-600"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Short Description</label>
            <input
              type="text"
              placeholder="Explain how students play or what topic this game reinforces"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          {inputMode === 'file' ? (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                HTML Game Entry File (.html / .htm)
              </label>
              <input
                type="file"
                accept=".html,.htm,text/html"
                onChange={(e) => setHtmlFile(e.target.files?.[0] || null)}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-700"
              />
            </div>
          ) : (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                HTML Document Code (index.html)
              </label>
              <textarea
                rows={6}
                placeholder="<!doctype html><html>...</html>"
                value={htmlCode}
                onChange={(e) => setHtmlCode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
              />
            </div>
          )}

          {coverPreviewUrl && (
            <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
              <img
                src={coverPreviewUrl}
                alt="Cover preview"
                className="h-14 w-24 rounded-lg object-cover border border-slate-200"
              />
              <span className="text-xs font-medium text-slate-600">Cover thumbnail ready</span>
            </div>
          )}

          <button
            type="submit"
            disabled={deploying}
            className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            {deploying ? 'Deploying Game…' : 'Deploy HTML Game'}
          </button>
        </form>
      )}

      {/* Games Gallery Grid */}
      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Loading deployed games…
        </div>
      ) : games.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-teal-600">
            <Gamepad2 className="h-6 w-6" />
          </div>
          <h3 className="text-base font-bold text-slate-900">No HTML games deployed yet</h3>
          <p className="text-sm text-slate-500">
            {isOwner
              ? 'Use the form above to upload your first HTML game and publish it to the student arcade.'
              : 'When the Platform Owner deploys HTML games, they will appear here ready to play.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {games.map((game) => (
            <div
              key={game.id}
              className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs transition hover:border-teal-400"
            >
              <div className="relative aspect-video w-full overflow-hidden border-b border-slate-200 bg-slate-100">
                {game.cover_image_url ? (
                  <img
                    src={game.cover_image_url}
                    alt={game.title}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="relative h-full w-full overflow-hidden bg-white">
                    <iframe
                      src={game.entry_url}
                      title={`${game.title} preview`}
                      sandbox="allow-scripts"
                      loading="lazy"
                      tabIndex={-1}
                      className="pointer-events-none h-[200%] w-[200%] origin-top-left scale-50 border-0 bg-white"
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-1 flex-col justify-between p-4 space-y-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900 line-clamp-1">{game.title}</h3>
                  <p className="mt-1 text-xs text-slate-600 line-clamp-2">
                    {game.description || 'Interactive HTML game deployed on Campfire.'}
                  </p>
                  <p className="mt-2 text-[11px] text-slate-400 tabular-nums">
                    {game.file_name} · {new Date(game.created_at).toLocaleDateString()}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveChallengeId(null);
                      setSoloStartedAtMs(Date.now());
                      setActiveGame(game);
                    }}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Enter &amp; Play
                  </button>
                  {isOwner && !readOnly && (
                    <button
                      type="button"
                      onClick={() => handleDeleteGame(game)}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                      aria-label={`Delete ${game.title}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* WHO PLAYED & WON IN THE GAME ARCADE */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Player Win Standings */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3 min-w-0 lg:col-span-5">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-600 shrink-0" />
            <h3 className="text-sm sm:text-base font-bold text-slate-900">Arcade Winners Board</h3>
          </div>
          {playerStandings.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500">
              No Arcade games played yet. Win solo games or 1v1 live races to appear here!
            </p>
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {playerStandings.map((ps, idx) => (
                <div
                  key={ps.student_id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg font-bold tabular-nums ${
                        idx === 0
                          ? 'bg-amber-100 text-amber-800'
                          : idx === 1
                            ? 'bg-slate-200 text-slate-800'
                            : idx === 2
                              ? 'bg-orange-100 text-orange-800'
                              : 'bg-white text-slate-500 border border-slate-200'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-bold text-slate-900">{ps.student_name}</p>
                      <p className="truncate text-[11px] text-slate-500">
                        {ps.plays} play{ps.plays === 1 ? '' : 's'}
                        {ps.bestScore !== null ? ` · Best score ${ps.bestScore}` : ''}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 font-bold text-emerald-800 tabular-nums">
                    {ps.wins} win{ps.wins === 1 ? '' : 's'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Full History: Who Played Each Game & Won */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Who Played &amp; Won ({filteredRuns.length})
              </h3>
              <p className="text-xs text-slate-500">
                Live log of solo sessions and 1v1 First-to-Finish Arcade winners.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={historyGameFilter}
                onChange={(e) => setHistoryGameFilter(e.target.value)}
                aria-label="Filter Arcade history by game"
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="all">All Games</option>
                {games.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title}
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={winnersOnlyFilter}
                  onChange={(e) => setWinnersOnlyFilter(e.target.checked)}
                />
                Winners Only
              </label>
            </div>
          </div>

          {filteredRuns.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
              No Arcade activity matches this filter yet.
            </p>
          ) : (
            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full min-w-[560px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-3 py-2 font-bold whitespace-nowrap">Player / Winner</th>
                    <th className="px-3 py-2 font-bold whitespace-nowrap">Game</th>
                    <th className="px-3 py-2 font-bold whitespace-nowrap">Mode</th>
                    <th className="px-3 py-2 font-bold whitespace-nowrap">Time / Score</th>
                    <th className="px-3 py-2 font-bold whitespace-nowrap">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRuns.map((run) => (
                    <tr key={run.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-semibold text-slate-900 whitespace-nowrap">
                        {run.student_name}
                        {run.opponent_name && (
                          <span className="block text-[10px] font-normal text-slate-500">
                            vs {run.opponent_name}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-slate-700 whitespace-nowrap">{run.game_title}</td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                            run.mode === 'challenge'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {run.mode === 'challenge' ? '1v1 Race' : 'Solo'}
                        </span>
                      </td>
                      <td className="px-3 py-2 tabular-nums text-slate-700 whitespace-nowrap">
                        {formatDurationMs(run.elapsed_ms)}
                        {typeof run.score === 'number' ? ` · ${run.score} pts` : ''}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {run.won ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            <Crown className="h-3 w-3" /> Won
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-500">Played</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
