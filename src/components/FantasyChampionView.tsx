import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Award,
  Check,
  Coins,
  Crown,
  Gift,
  HelpCircle,
  MinusCircle,
  Pencil,
  Search,
  Shield,
  TrendingUp,
  Trophy,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { UserAvatar } from './UserAvatar';
import type {
  FantasyChampionStateResponse,
  FantasyManagerView,
  FantasyPlayerMarketItem,
  FantasyPosition,
  FantasySlotId,
  FantasySquadSlotView,
  UserProfile,
} from '../types';

interface FantasyChampionViewProps {
  currentUser: UserProfile;
  realtimeTick: number;
  readOnly?: boolean;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const BANNER_IMG = '/src/assets/images/fantasy_champion_banner_1797979576963.jpg';
const EMBLEM_IMG = '/src/assets/images/fantasy_trophy_emblem_1797979577728.jpg';

const FORMATION_ROWS: ReadonlyArray<ReadonlyArray<{ slot_id: FantasySlotId; slot_role: FantasyPosition }>> = [
  [{ slot_id: 'str-1', slot_role: 'STR' }],
  [
    { slot_id: 'mid-1', slot_role: 'MID' },
    { slot_id: 'mid-2', slot_role: 'MID' },
  ],
  [{ slot_id: 'def-1', slot_role: 'DEF' }],
  [{ slot_id: 'gk-1', slot_role: 'GK' }],
];

function positionLabel(pos: FantasyPosition, ar: boolean): string {
  switch (pos) {
    case 'GK':
      return ar ? 'حارس' : 'GK';
    case 'DEF':
      return ar ? 'مدافع' : 'DEF';
    case 'MID':
      return ar ? 'وسط' : 'MID';
    case 'STR':
      return ar ? 'مهاجم' : 'STR';
  }
}

function positionFullLabel(pos: FantasyPosition, ar: boolean): string {
  switch (pos) {
    case 'GK':
      return ar ? 'حارس المرمى' : 'Goalkeeper';
    case 'DEF':
      return ar ? 'مدافع' : 'Defender';
    case 'MID':
      return ar ? 'خط الوسط' : 'Midfielder';
    case 'STR':
      return ar ? 'مهاجم' : 'Striker';
  }
}

function playFantasyChime(kind: 'sign' | 'claim' | 'sell'): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = kind === 'claim' ? [523.25, 659.25, 783.99] : kind === 'sign' ? [440, 587.33] : [392, 329.63];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.07);
      gain.gain.setValueAtTime(0.06, now + i * 0.07);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.07 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.07);
      osc.stop(now + i * 0.07 + 0.2);
    });
  } catch {
    // Ignore audio context blocks
  }
}

const PitchMarkings: React.FC = () => (
  <svg
    viewBox="0 0 400 520"
    preserveAspectRatio="none"
    aria-hidden="true"
    className="pointer-events-none absolute inset-0 h-full w-full opacity-35"
  >
    <rect x="14" y="14" width="372" height="492" rx="8" fill="none" stroke="#FFFFFF" strokeWidth="2.5" />
    <line x1="14" y1="260" x2="386" y2="260" stroke="#FFFFFF" strokeWidth="2" />
    <circle cx="200" cy="260" r="54" fill="none" stroke="#FFFFFF" strokeWidth="2" />
    <circle cx="200" cy="260" r="3.5" fill="#FFFFFF" />
    <rect x="108" y="14" width="184" height="78" fill="none" stroke="#FFFFFF" strokeWidth="2" />
    <rect x="150" y="14" width="100" height="32" fill="none" stroke="#FFFFFF" strokeWidth="2" />
    <path d="M164 92 A42 42 0 0 0 236 92" fill="none" stroke="#FFFFFF" strokeWidth="2" />
    <rect x="108" y="428" width="184" height="78" fill="none" stroke="#FFFFFF" strokeWidth="2" />
    <rect x="150" y="474" width="100" height="32" fill="none" stroke="#FFFFFF" strokeWidth="2" />
    <path d="M164 428 A42 42 0 0 1 236 428" fill="none" stroke="#FFFFFF" strokeWidth="2" />
  </svg>
);

export const FantasyChampionView: React.FC<FantasyChampionViewProps> = ({
  currentUser,
  realtimeTick,
  readOnly = false,
  onNotify,
}) => {
  const { lang } = useI18n();
  const ar = lang === 'ar';

  const [data, setData] = useState<FantasyChampionStateResponse | null>(null);
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [subTab, setSubTab] = useState<'squad' | 'league' | 'activity'>(
    currentUser.role === 'student' ? 'squad' : 'league',
  );
  const [selectedSlotId, setSelectedSlotId] = useState<FantasySlotId>('str-1');
  const [posFilter, setPosFilter] = useState<'ALL' | FantasyPosition>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'pts' | 'value' | 'form'>('pts');

  // Inline team rename
  const [editingTeamName, setEditingTeamName] = useState(false);
  const [teamNameDraft, setTeamNameDraft] = useState('');

  // Scout report modal & rival squad viewer
  const [scoutPlayer, setScoutPlayer] = useState<FantasyPlayerMarketItem | null>(null);
  const [viewedManager, setViewedManager] = useState<FantasyManagerView | null>(null);

  // Staff bonus coin drop
  const [dropAmount, setDropAmount] = useState('50');
  const [dropNote, setDropNote] = useState('');
  const [dropTargetMode, setDropTargetMode] = useState<'all' | 'selected'>('all');
  const [selectedDropTeamIds, setSelectedDropTeamIds] = useState<string[]>([]);

  // Staff point deduction (affects platform score, ranking, and ALL Fantasy teams containing the student)
  const [deductScope, setDeductScope] = useState<'student' | 'class'>('student');
  const [deductStudentId, setDeductStudentId] = useState('');
  const [deductClassId, setDeductClassId] = useState('');
  const [deductAmount, setDeductAmount] = useState('10');
  const [deductReason, setDeductReason] = useState('');

  // Image fallbacks
  const [bannerError, setBannerError] = useState(false);
  const [emblemError, setEmblemError] = useState(false);

  const isStudent = currentUser.role === 'student';
  const isOwner = currentUser.role === 'owner';
  const isStaff = currentUser.role === 'owner' || currentUser.role === 'admin' || currentUser.role === 'teacher';
  const canEditSquad = isStudent && !readOnly;

  const loadState = useCallback(async (schoolOverride?: string) => {
    try {
      const qs = schoolOverride ? `?school_id=${encodeURIComponent(schoolOverride)}` : '';
      const res = await apiRequest<FantasyChampionStateResponse>(`/api/fantasy/state${qs}`);
      setData(res);
      if (res.school_id && !schoolOverride) {
        setSelectedSchoolId((prev) => prev || res.school_id || '');
      }
      if (res.my_team) {
        setTeamNameDraft((prev) => prev || res.my_team?.team_name || '');
      }
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر تحميل دوري الفانتازي.' : 'Could not load Fantasy Champion.'), 'error');
    } finally {
      setLoading(false);
    }
  }, [ar, onNotify]);

  useEffect(() => {
    void loadState(selectedSchoolId || undefined);
  }, [loadState, selectedSchoolId, realtimeTick]);

  // Select first empty slot automatically when squad loads if current slot is empty or not set
  useEffect(() => {
    if (!data?.my_team) return;
    const filled = new Set(data.my_team.slots.map((s) => s.slot_id));
    if (filled.size < data.formation.length && filled.has(selectedSlotId)) {
      const firstEmpty = data.formation.find((f) => !filled.has(f.slot_id));
      if (firstEmpty) {
        setSelectedSlotId(firstEmpty.slot_id);
      }
    }
  }, [data?.my_team?.slots.length]);

  const myTeam = data?.my_team || null;
  const market = data?.market || [];
  const leaderboard = data?.leaderboard || [];
  const availableClasses = data?.available_classes || [];
  const recentDeductions = data?.recent_deductions || [];
  const deductibleMarket = useMemo(() => {
    if (!data?.deductible_student_ids) return market;
    const allowed = new Set(data.deductible_student_ids);
    return market.filter((p) => allowed.has(p.student_id));
  }, [market, data?.deductible_student_ids]);

  const slotMap = useMemo(() => {
    const map = new Map<FantasySlotId, FantasySquadSlotView>();
    for (const s of myTeam?.slots || []) {
      map.set(s.slot_id, s);
    }
    return map;
  }, [myTeam]);

  const ownedStudentIds = useMemo(
    () => new Set((myTeam?.slots || []).map((s) => s.student_id)),
    [myTeam],
  );

  const selectedSlotMeta = useMemo(
    () => data?.formation.find((f) => f.slot_id === selectedSlotId) || { slot_id: 'str-1' as FantasySlotId, slot_role: 'STR' as FantasyPosition },
    [data?.formation, selectedSlotId],
  );
  const selectedSlotFilled = slotMap.get(selectedSlotId) || null;

  const filteredMarket = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return market
      .filter((p) => {
        if (posFilter !== 'ALL' && p.position !== posFilter) return false;
        if (!q) return true;
        return (
          p.full_name.toLowerCase().includes(q) ||
          (p.class_name || '').toLowerCase().includes(q) ||
          (p.year_group || '').toLowerCase().includes(q) ||
          p.position.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'value') return b.market_value - a.market_value || b.fantasy_pts - a.fantasy_pts;
        if (sortBy === 'form') return b.form_pts - a.form_pts || b.fantasy_pts - a.fantasy_pts;
        return b.fantasy_pts - a.fantasy_pts || b.market_value - a.market_value;
      });
  }, [market, posFilter, searchQuery, sortBy]);

  const maxSpendForSlot = useMemo(() => {
    if (!myTeam) return 0;
    const refund = selectedSlotFilled ? selectedSlotFilled.current_value + selectedSlotFilled.pending_effective_pts * 2 : 0;
    return myTeam.coins + refund;
  }, [myTeam, selectedSlotFilled]);

  const handleSelectSlot = (slotId: FantasySlotId, role: FantasyPosition) => {
    setSelectedSlotId(slotId);
    const hasMatchInMarket = market.some((p) => p.position === role && !ownedStudentIds.has(p.student_id));
    if (!slotMap.has(slotId) && hasMatchInMarket) {
      setPosFilter(role);
    }
  };

  const handleSignPlayer = async (player: FantasyPlayerMarketItem) => {
    if (!canEditSquad || busyAction) return;
    setBusyAction(`sign:${player.student_id}`);
    try {
      const res = await apiRequest<FantasyChampionStateResponse & { bonus_awarded?: boolean }>('/api/fantasy/sign', {
        method: 'POST',
        body: JSON.stringify({
          slot_id: selectedSlotId,
          student_id: player.student_id,
        }),
      });
      setData(res);
      playFantasyChime('sign');
      if (res.bonus_awarded) {
        onNotify(
          ar
            ? `أكملت تشكيلتك! حصلت على مكافأة +75 عملة و +25 نقطة فانتازي!`
            : `Full 5-player squad complete! You earned +75 bonus coins & +25 starter pts!`,
          'success',
        );
      } else {
        onNotify(
          ar
            ? `تم التعاقد مع ${player.full_name} في مركز ${positionLabel(selectedSlotMeta.slot_role, true)}.`
            : `Signed ${player.full_name} to your ${selectedSlotMeta.slot_role} slot.`,
          'success',
        );
      }
      // Advance selection smoothly to next empty slot
      const filled = new Set((res.my_team?.slots || []).map((s) => s.slot_id));
      const nextEmpty = res.formation.find((f) => !filled.has(f.slot_id));
      if (nextEmpty) {
        setSelectedSlotId(nextEmpty.slot_id);
        setPosFilter('ALL');
      }
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر إتمام التعاقد.' : 'Could not sign player.'), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSellSlot = async (slot: FantasySquadSlotView) => {
    if (!canEditSquad || busyAction) return;
    setBusyAction(`sell:${slot.slot_id}`);
    try {
      const res = await apiRequest<FantasyChampionStateResponse>('/api/fantasy/sell', {
        method: 'POST',
        body: JSON.stringify({ slot_id: slot.slot_id }),
      });
      setData(res);
      playFantasyChime('sell');
      onNotify(
        ar
          ? `تم بيع ${slot.player?.full_name || 'اللاعب'} واسترداد ${slot.current_value} عملة.`
          : `Sold ${slot.player?.full_name || 'player'} for ${slot.current_value} coins.`,
        'info',
      );
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر بيع اللاعب.' : 'Could not sell player.'), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSetLeadership = async (studentId: string, role: 'captain' | 'vice_captain') => {
    if (!canEditSquad || busyAction) return;
    setBusyAction(`${role}:${studentId}`);
    try {
      const res = await apiRequest<FantasyChampionStateResponse>('/api/fantasy/captain', {
        method: 'POST',
        body: JSON.stringify({ student_id: studentId, role }),
      });
      setData(res);
      onNotify(
        role === 'captain'
          ? ar
            ? 'تم تعيين القائد بنجاح (نقاط مضاعفة ×2).'
            : 'Captain updated (2× performance points).'
          : ar
            ? 'تم تعيين نائب القائد.'
            : 'Vice-Captain updated.',
        'success',
      );
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر تحديث القيادة.' : 'Could not update captain.'), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleClaim = async () => {
    if (!canEditSquad || busyAction || !myTeam) return;
    setBusyAction('claim');
    try {
      const res = await apiRequest<FantasyChampionStateResponse & { claimed_pts: number; claimed_coins: number }>(
        '/api/fantasy/claim',
        { method: 'POST' },
      );
      setData(res);
      playFantasyChime('claim');
      onNotify(
        ar
          ? `جمعت +${res.claimed_coins} عملة و +${res.claimed_pts} نقطة من أداء تشكيلتك!`
          : `Collected +${res.claimed_coins} coins & +${res.claimed_pts} fantasy pts from your squad!`,
        'success',
      );
    } catch (err: any) {
      onNotify(err.message || (ar ? 'لا توجد نقاط جديدة لجمعها.' : 'Nothing to collect yet.'), 'info');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveTeamName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditSquad || busyAction) return;
    setBusyAction('rename');
    try {
      const res = await apiRequest<FantasyChampionStateResponse>('/api/fantasy/team-name', {
        method: 'POST',
        body: JSON.stringify({ team_name: teamNameDraft }),
      });
      setData(res);
      setEditingTeamName(false);
      onNotify(ar ? 'تم تحديث اسم الفريق.' : 'Club name updated.', 'success');
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر تغيير الاسم.' : 'Could not rename club.'), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const toggleDropTeamSelection = (teamId: string) => {
    setSelectedDropTeamIds((prev) =>
      prev.includes(teamId) ? prev.filter((id) => id !== teamId) : [...prev, teamId],
    );
  };

  const handleMatchdayDrop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isStaff || readOnly || busyAction) return;
    if (dropTargetMode === 'selected' && selectedDropTeamIds.length === 0) {
      onNotify(
        ar ? 'اختر فريقاً واحداً على الأقل لإرسال العملات.' : 'Select at least one team to send bonus coins to.',
        'error',
      );
      return;
    }
    setBusyAction('drop');
    try {
      const res = await apiRequest<
        FantasyChampionStateResponse & {
          awarded_count: number;
          awarded_coins: number;
          target_mode?: 'all' | 'selected';
          awarded_team_names?: string[];
        }
      >('/api/fantasy/matchday-drop', {
        method: 'POST',
        body: JSON.stringify({
          school_id: selectedSchoolId || data?.school_id,
          coins: Number(dropAmount) || 50,
          note: dropNote.trim() || undefined,
          target_mode: dropTargetMode,
          manager_ids: dropTargetMode === 'selected' ? selectedDropTeamIds : undefined,
        }),
      });
      setData(res);
      setDropNote('');
      if (dropTargetMode === 'selected') {
        setSelectedDropTeamIds([]);
      }
      const names = res.awarded_team_names || [];
      onNotify(
        res.target_mode === 'selected' && names.length === 1
          ? ar
            ? `تم إرسال +${res.awarded_coins} عملة إلى فريق «${names[0]}».`
            : `Awarded +${res.awarded_coins} bonus coins to ${names[0]}.`
          : ar
            ? `تم إرسال +${res.awarded_coins} عملة إلى ${res.awarded_count} فريق.`
            : `Awarded +${res.awarded_coins} bonus coins to ${res.awarded_count} team${res.awarded_count === 1 ? '' : 's'}.`,
        'success',
      );
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر توزيع العملات.' : 'Could not distribute bonus coins.'), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeductPoints = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isStaff || readOnly || busyAction) return;
    const pts = Math.round(Number(deductAmount));
    if (!Number.isFinite(pts) || pts <= 0) {
      onNotify(ar ? 'أدخل عدداً صحيحاً موجباً من النقاط للخصم.' : 'Enter a positive number of points to deduct.', 'error');
      return;
    }
    if (deductScope === 'student' && !deductStudentId) {
      onNotify(ar ? 'اختر طالباً لخصم النقاط منه.' : 'Select a student to deduct points from.', 'error');
      return;
    }
    if (deductScope === 'class' && !deductClassId) {
      onNotify(ar ? 'اختر فصلاً لخصم النقاط منه.' : 'Select a class to deduct points from.', 'error');
      return;
    }

    setBusyAction('deduct');
    try {
      const res = await apiRequest<{
        ok: boolean;
        deducted_students_count: number;
        total_affected_teams: number;
        points_deducted: number;
      }>('/api/points/deduct', {
        method: 'POST',
        body: JSON.stringify({
          scope: deductScope,
          student_id: deductScope === 'student' ? deductStudentId : undefined,
          class_id: deductScope === 'class' ? deductClassId : undefined,
          points: pts,
          reason: deductReason.trim() || undefined,
        }),
      });
      setDeductReason('');
      await loadState(selectedSchoolId || data?.school_id || undefined);
      onNotify(
        ar
          ? `تم خصم ${res.points_deducted} نقطة من ${res.deducted_students_count} طالب وتحديث ${res.total_affected_teams} فريق فانتازي.`
          : `Deducted ${res.points_deducted} pts from ${res.deducted_students_count} student${res.deducted_students_count === 1 ? '' : 's'} across ${res.total_affected_teams} Fantasy team${res.total_affected_teams === 1 ? '' : 's'}.`,
        'success',
      );
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر خصم النقاط.' : 'Could not deduct points.'), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const renderPitchCard = (
    slotDef: { slot_id: FantasySlotId; slot_role: FantasyPosition },
    slot: FantasySquadSlotView | null,
    isInteractive: boolean,
    isSelected: boolean,
    onClick?: () => void,
  ) => {
    if (!slot || !slot.player) {
      return (
        <button
          key={slotDef.slot_id}
          type="button"
          disabled={!isInteractive}
          onClick={onClick}
          className={`group flex w-28 sm:w-32 flex-col items-center justify-center gap-1 rounded-xl border border-dashed px-2.5 py-3 text-center transition ${
            isSelected
              ? 'border-amber-300 bg-amber-400/20 text-white shadow-md scale-[1.03]'
              : 'border-white/55 bg-[#0B192C]/40 text-white/90 hover:border-white hover:bg-[#0B192C]/55'
          } ${isInteractive ? 'cursor-pointer' : 'cursor-default'}`}
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-full border border-white/40 bg-white/10">
            <UserPlus className="h-4 w-4 text-white" />
          </div>
          <span className="text-xs font-bold tracking-tight whitespace-nowrap">
            {positionLabel(slotDef.slot_role, ar)}
          </span>
          {isInteractive && (
            <span className="text-[11px] text-white/80 whitespace-nowrap">
              {ar ? 'اختر طالباً' : 'Draft'}
            </span>
          )}
        </button>
      );
    }

    const p = slot.player;
    return (
      <button
        key={slotDef.slot_id}
        type="button"
        disabled={!isInteractive}
        onClick={onClick}
        className={`relative flex w-30 sm:w-36 flex-col items-center rounded-xl border px-2.5 py-2.5 text-center transition ${
          isSelected
            ? 'border-amber-300 bg-white text-slate-900 shadow-lg scale-[1.03]'
            : 'border-white/85 bg-white/96 text-slate-900 shadow-sm hover:border-amber-200'
        } ${isInteractive ? 'cursor-pointer' : 'cursor-default'}`}
      >
        {(slot.is_captain || slot.is_vice_captain) && (
          <span
            className={`absolute -top-2 end-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-md px-1 text-[10px] font-bold shadow-sm ${
              slot.is_captain ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-white'
            }`}
          >
            {slot.is_captain ? 'C' : 'VC'}
          </span>
        )}
        <UserAvatar name={p.full_name} avatarUrl={p.avatar_url} size="sm" />
        <p className="mt-1.5 w-full truncate text-xs font-bold text-slate-900">{p.full_name}</p>
        <p className="mt-0.5 text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
          {positionLabel(slotDef.slot_role, ar)}
          <span aria-hidden="true"> · </span>
          {slot.current_value}c
        </p>
        <p
          className={`mt-0.5 text-[11px] font-semibold tabular-nums whitespace-nowrap ${
            slot.pending_effective_pts > 0 ? 'text-emerald-700' : 'text-slate-500'
          }`}
        >
          {slot.pending_effective_pts > 0
            ? `+${slot.pending_effective_pts} ${ar ? 'جاهز' : 'ready'}`
            : `${p.fantasy_pts} ${ar ? 'نقطة' : 'pts'}`}
        </p>
      </button>
    );
  };

  if (loading && !data) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        {ar ? 'جارٍ تحميل دوري Fantasy Champion…' : 'Loading Fantasy Champion league…'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Stadium Hero Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-[#0B192C] text-white shadow-sm">
        {!bannerError && (
          <img
            src={BANNER_IMG}
            alt={ar ? 'ملعب Fantasy Champion' : 'Fantasy Champion stadium pitch'}
            referrerPolicy="no-referrer"
            onError={() => setBannerError(true)}
            className="absolute inset-0 h-full w-full object-cover object-center opacity-55"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-[#0B192C]/92 via-[#0B192C]/75 to-[#0F5132]/55" />

        <div className="relative flex flex-col gap-5 p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4 min-w-0">
            <div className="h-14 w-14 sm:h-16 sm:w-16 shrink-0 overflow-hidden rounded-xl border border-amber-400/40 bg-[#0B192C]">
              {!emblemError ? (
                <img
                  src={EMBLEM_IMG}
                  alt={ar ? 'شعار Fantasy Champion' : 'Fantasy Champion emblem'}
                  referrerPolicy="no-referrer"
                  onError={() => setEmblemError(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-[#0F5132] text-amber-300">
                  <Trophy className="h-7 w-7" />
                </div>
              )}
            </div>

            <div className="min-w-0">
              <h3 className="text-xl sm:text-2xl font-bold tracking-tight text-white font-['Outfit'] text-balance">
                {ar ? 'Fantasy Champion · دوري الطلاب' : 'Fantasy Champion'}
              </h3>
              <p className="mt-1 max-w-xl text-sm text-slate-200/95">
                {ar
                  ? 'كوّن تشكيلتك من زملائك، واجمع العملات والنقاط من أدائهم الحقيقي في الاختبارات والتدريبات والحضور.'
                  : 'Draft classmates into your 5-a-side squad. Earn coins and league points from their real quiz, practice, attendance, and arcade performance.'}
              </p>

              {isStudent && myTeam && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {editingTeamName ? (
                    <form onSubmit={handleSaveTeamName} className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={teamNameDraft}
                        onChange={(e) => setTeamNameDraft(e.target.value)}
                        maxLength={36}
                        className="rounded-lg border border-white/30 bg-white/10 px-3 py-1.5 text-sm font-semibold text-white placeholder:text-white/60 focus:border-amber-300 focus:outline-none"
                        placeholder={ar ? 'اسم فريقك' : 'Your club name'}
                      />
                      <button
                        type="submit"
                        disabled={busyAction === 'rename'}
                        className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer whitespace-nowrap"
                      >
                        {ar ? 'حفظ' : 'Save'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTeamName(false);
                          setTeamNameDraft(myTeam.team_name);
                        }}
                        className="rounded-lg border border-white/25 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer whitespace-nowrap"
                      >
                        {ar ? 'إلغاء' : 'Cancel'}
                      </button>
                    </form>
                  ) : (
                    <div className="flex items-center gap-2 text-sm text-amber-200 font-semibold">
                      <span>{myTeam.team_name}</span>
                      <span aria-hidden="true" className="text-white/40">·</span>
                      <span className="text-slate-200 font-normal">
                        {ar ? myTeam.division.label_ar : myTeam.division.label_en}
                      </span>
                      {canEditSquad && (
                        <button
                          type="button"
                          onClick={() => {
                            setTeamNameDraft(myTeam.team_name);
                            setEditingTeamName(true);
                          }}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-white/80 hover:bg-white/10 hover:text-white cursor-pointer"
                          aria-label={ar ? 'تعديل اسم الفريق' : 'Edit club name'}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {isOwner && (data?.available_schools?.length || 0) > 1 && (
              <select
                value={selectedSchoolId || data?.school_id || ''}
                onChange={(e) => {
                  setSelectedSchoolId(e.target.value);
                  setSelectedDropTeamIds([]);
                }}
                aria-label={ar ? 'اختر المدرسة' : 'Select school'}
                className="rounded-lg border border-white/25 bg-[#0B192C]/85 px-3 py-2 text-sm font-semibold text-white focus:border-amber-300 focus:outline-none"
              >
                {data?.available_schools.map((sch) => (
                  <option key={sch.id} value={sch.id} className="bg-slate-900 text-white">
                    {sch.name}
                  </option>
                ))}
              </select>
            )}

            {isStudent && myTeam && canEditSquad && (
              <button
                type="button"
                disabled={busyAction === 'claim' || myTeam.pending.total_pending_coins <= 0}
                onClick={() => void handleClaim()}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition whitespace-nowrap shrink-0 ${
                  myTeam.pending.total_pending_coins > 0
                    ? 'bg-amber-400 text-slate-950 hover:bg-amber-300 shadow-sm cursor-pointer'
                    : 'border border-white/20 bg-white/10 text-white/75 cursor-not-allowed'
                }`}
              >
                <Coins className="h-4 w-4" />
                {myTeam.pending.total_pending_coins > 0
                  ? ar
                    ? `اجمع +${myTeam.pending.total_pending_coins} عملة`
                    : `Collect +${myTeam.pending.total_pending_coins} Coins`
                  : ar
                    ? 'الأرباح محدّثة'
                    : 'Earnings Up to Date'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 4-Column KPI Strip for Students */}
      {isStudent && myTeam && (
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 lg:divide-x divide-slate-200 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500">{ar ? 'العملات المتاحة' : 'Coin Balance'}</p>
            <p className="mt-1 text-2xl font-bold text-slate-900 font-mono-num">
              {myTeam.coins.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              {myTeam.pending.total_pending_coins > 0
                ? ar
                  ? `+${myTeam.pending.total_pending_coins} جاهزة للجمع`
                  : `+${myTeam.pending.total_pending_coins} ready to collect`
                : ar
                  ? `الإنفاق المتاح للشراء`
                  : 'Available to buy players'}
            </p>
          </div>
          <div className="p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500">{ar ? 'قيمة التشكيلة' : 'Squad Value'}</p>
            <p className="mt-1 text-2xl font-bold text-slate-900 font-mono-num">
              {myTeam.squad_value.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              {myTeam.slots.length} / {data?.formation.length || 5} {ar ? 'لاعبين' : 'players'}
              <span aria-hidden="true"> · </span>
              {ar ? 'إجمالي الثروة' : 'Net'} {myTeam.net_worth.toLocaleString()}
            </p>
          </div>
          <div className="p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500">{ar ? 'نقاط الفانتازي' : 'Fantasy Points'}</p>
            <p className="mt-1 text-2xl font-bold text-slate-900 font-mono-num">
              {myTeam.total_fantasy_pts.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              {myTeam.pending.total_pending_pts > 0
                ? ar
                  ? `+${myTeam.pending.total_pending_pts} نقطة قيد الجمع`
                  : `+${myTeam.pending.total_pending_pts} pending claim`
                : ar
                  ? `انسجام المراكز ${myTeam.pending.chemistry_matches}/5`
                  : `Role match ${myTeam.pending.chemistry_matches}/5`}
            </p>
          </div>
          <div className="p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500">{ar ? 'الدرجة الحالية' : 'League Division'}</p>
            <p className="mt-1 text-xl font-bold text-slate-900">
              {ar ? myTeam.division.label_ar : myTeam.division.label_en}
            </p>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-[#0F5132] transition-transform duration-300 origin-left"
                style={{ transform: `scaleX(${myTeam.division.progress_pct / 100})` }}
              />
            </div>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              {myTeam.division.next_pts !== null
                ? `${myTeam.total_fantasy_pts} / ${myTeam.division.next_pts} ${ar ? 'نقطة' : 'pts'}`
                : ar
                  ? 'أعلى تصنيف في الدوري'
                  : 'Top division reached'}
            </p>
          </div>
        </div>
      )}

      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          {isStudent && (
            <button
              type="button"
              onClick={() => setSubTab('squad')}
              className={`rounded-md px-3.5 py-2 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                subTab === 'squad' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {ar ? 'تشكيلتي والسوق' : 'My Squad & Market'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setSubTab('league')}
            className={`rounded-md px-3.5 py-2 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
              subTab === 'league' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {ar ? `ترتيب الدوري (${leaderboard.length})` : `League Standings (${leaderboard.length})`}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('activity')}
            className={`rounded-md px-3.5 py-2 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
              subTab === 'activity' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {ar ? 'السجل والقواعد' : 'Activity & Rules'}
          </button>
        </div>

        <p className="text-xs text-slate-500 tabular-nums">
          {market.length} {ar ? 'طالب في سوق الانتقالات' : 'students on transfer market'}
        </p>
      </div>

      {/* TAB 1: MY SQUAD & TRANSFER MARKET */}
      {subTab === 'squad' && isStudent && myTeam && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* Pitch Column */}
          <div className="lg:col-span-6 space-y-4">
            <div className="relative overflow-hidden rounded-2xl border border-[#0B3B24] bg-gradient-to-b from-[#0E4F30] via-[#136940] to-[#0E4F30] p-4 sm:p-6 shadow-sm">
              {/* Subtle mowed grass stripes */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-15"
                style={{
                  backgroundImage:
                    'repeating-linear-gradient(0deg, #FFFFFF 0px, #FFFFFF 36px, transparent 36px, transparent 72px)',
                }}
              />
              <PitchMarkings />

              <div className="relative z-10 flex flex-col gap-6 py-2">
                {FORMATION_ROWS.map((row, rowIdx) => (
                  <div key={rowIdx} className="flex items-center justify-center gap-4 sm:gap-8">
                    {row.map((slotDef) => {
                      const slot = slotMap.get(slotDef.slot_id) || null;
                      return renderPitchCard(
                        slotDef,
                        slot,
                        true,
                        selectedSlotId === slotDef.slot_id,
                        () => handleSelectSlot(slotDef.slot_id, slotDef.slot_role),
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>

            {/* Selected Slot Action Bar */}
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-slate-500">
                    {ar ? 'المركز المحدد' : 'Selected slot'}
                    <span aria-hidden="true"> · </span>
                    {positionFullLabel(selectedSlotMeta.slot_role, ar)}
                  </p>
                  <h4 className="mt-0.5 truncate text-base font-bold text-slate-900">
                    {selectedSlotFilled?.player
                      ? selectedSlotFilled.player.full_name
                      : ar
                        ? 'مركز شاغر — اختر طالباً من السوق'
                        : 'Open slot — pick a student from the market'}
                  </h4>
                  {selectedSlotFilled?.player && (
                    <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                      {ar ? 'سعر الشراء' : 'Bought'} {selectedSlotFilled.signed_price}c
                      <span aria-hidden="true"> · </span>
                      {ar ? 'القيمة الحالية' : 'Now'} {selectedSlotFilled.current_value}c
                      {selectedSlotFilled.profit_coins !== 0 && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span
                            className={
                              selectedSlotFilled.profit_coins > 0
                                ? 'text-emerald-700 font-semibold'
                                : 'text-slate-600'
                            }
                          >
                            {selectedSlotFilled.profit_coins > 0 ? '+' : ''}
                            {selectedSlotFilled.profit_coins}c
                          </span>
                        </>
                      )}
                      {selectedSlotFilled.chemistry_match && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="text-emerald-700 font-semibold">
                            {ar ? 'توافق المركز' : 'Role match'}
                          </span>
                        </>
                      )}
                    </p>
                  )}
                </div>

                {selectedSlotFilled?.player && canEditSquad && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={selectedSlotFilled.is_captain || busyAction !== null}
                      onClick={() => void handleSetLeadership(selectedSlotFilled.student_id, 'captain')}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
                        selectedSlotFilled.is_captain
                          ? 'bg-amber-100 text-amber-900 cursor-default'
                          : 'border border-slate-200 bg-white text-slate-700 hover:bg-amber-50 hover:border-amber-300 cursor-pointer'
                      }`}
                    >
                      <Crown className="h-3.5 w-3.5" />
                      {selectedSlotFilled.is_captain ? (ar ? 'القائد (2×)' : 'Captain (2×)') : (ar ? 'تعيين قائد' : 'Make Captain')}
                    </button>
                    <button
                      type="button"
                      disabled={
                        selectedSlotFilled.is_captain ||
                        selectedSlotFilled.is_vice_captain ||
                        busyAction !== null
                      }
                      onClick={() => void handleSetLeadership(selectedSlotFilled.student_id, 'vice_captain')}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
                        selectedSlotFilled.is_vice_captain
                          ? 'bg-slate-800 text-white cursor-default'
                          : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50'
                      }`}
                    >
                      <Shield className="h-3.5 w-3.5" />
                      {selectedSlotFilled.is_vice_captain ? (ar ? 'نائب القائد' : 'Vice-Captain') : (ar ? 'تعيين نائب' : 'Make Vice')}
                    </button>
                    <button
                      type="button"
                      onClick={() => selectedSlotFilled.player && setScoutPlayer(selectedSlotFilled.player)}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                    >
                      {ar ? 'التفاصيل' : 'Stats'}
                    </button>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleSellSlot(selectedSlotFilled)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer whitespace-nowrap"
                    >
                      <UserMinus className="h-3.5 w-3.5" />
                      {ar ? `بيع (+${selectedSlotFilled.current_value})` : `Sell (+${selectedSlotFilled.current_value}c)`}
                    </button>
                  </div>
                )}
              </div>
              {!myTeam.squad_ready_bonus_claimed && (
                <p className="mt-3 border-t border-slate-100 pt-2.5 text-xs text-emerald-800">
                  {ar
                    ? `أكمل جميع المراكز الخمسة لتحصل فوراً على +75 عملة إضافية و +25 نقطة فانتازي.`
                    : `Fill all 5 slots to unlock a one-time +75 coin & +25 fantasy point squad bonus.`}
                </p>
              )}
            </div>
          </div>

          {/* Transfer Market Column */}
          <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-base font-bold text-slate-900">
                    {ar ? 'سوق انتقالات الطلاب' : 'Student Transfer Market'}
                  </h4>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {ar
                      ? `التعاقد لمركز ${positionLabel(selectedSlotMeta.slot_role, true)} · الميزانية المتاحة ${maxSpendForSlot} عملة`
                      : `Drafting for ${selectedSlotMeta.slot_role} slot · Budget ${maxSpendForSlot} coins`}
                  </p>
                </div>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'pts' | 'value' | 'form')}
                  aria-label={ar ? 'ترتيب اللاعبين' : 'Sort players'}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                >
                  <option value="pts">{ar ? 'الأعلى نقاطاً' : 'Sort: Points'}</option>
                  <option value="value">{ar ? 'الأعلى سعراً' : 'Sort: Price'}</option>
                  <option value="form">{ar ? 'الأفضل أداءً مؤخراً' : 'Sort: Form'}</option>
                </select>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={ar ? 'ابحث باسم الطالب أو الفصل…' : 'Search student or class…'}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 ps-9 pe-3 text-xs text-slate-900 focus:border-[#0F5132] focus:bg-white focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 shrink-0">
                  {(['ALL', 'GK', 'DEF', 'MID', 'STR'] as const).map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => setPosFilter(pos)}
                      className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        posFilter === pos ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {pos === 'ALL' ? (ar ? 'الكل' : 'All') : positionLabel(pos, ar)}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {filteredMarket.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                {ar ? 'لا يوجد طلاب يطابقون هذا البحث.' : 'No students match this filter.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
                {filteredMarket.map((player) => {
                  const alreadyInSquad = ownedStudentIds.has(player.student_id);
                  const isInSelectedSlot = selectedSlotFilled?.student_id === player.student_id;
                  const canAfford = maxSpendForSlot >= player.market_value;
                  const shortfall = Math.max(0, player.market_value - maxSpendForSlot);
                  const chemBonus = player.position === selectedSlotMeta.slot_role;

                  return (
                    <div
                      key={player.student_id}
                      className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50 transition"
                    >
                      <button
                        type="button"
                        onClick={() => setScoutPlayer(player)}
                        className="flex items-center gap-3 min-w-0 text-start cursor-pointer"
                      >
                        <UserAvatar name={player.full_name} avatarUrl={player.avatar_url} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900 hover:text-[#0F5132]">
                            {player.full_name}
                          </p>
                          <p className="truncate text-xs text-slate-500 tabular-nums">
                            {positionLabel(player.position, ar)}
                            <span aria-hidden="true"> · </span>
                            {ar ? `تقييم ${player.rating}` : `OVR ${player.rating}`}
                            <span aria-hidden="true"> · </span>
                            {player.fantasy_pts} {ar ? 'نقطة' : 'pts'}
                            {player.form_pts > 0 && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span className="text-emerald-700 font-medium">
                                  +{player.form_pts} {ar ? 'مؤخراً' : 'form'}
                                </span>
                              </>
                            )}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-end tabular-nums">
                          <p className="text-sm font-bold text-slate-900">{player.market_value}c</p>
                          {chemBonus && !alreadyInSquad && (
                            <p className="text-[11px] font-medium text-emerald-700">
                              {ar ? 'مطابق' : 'Match'}
                            </p>
                          )}
                        </div>

                        {isInSelectedSlot ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 whitespace-nowrap">
                            <Check className="h-3.5 w-3.5" />
                            {ar ? 'مختار' : 'Picked'}
                          </span>
                        ) : alreadyInSquad ? (
                          <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-500 whitespace-nowrap">
                            {ar ? 'في فريقك' : 'In Squad'}
                          </span>
                        ) : !canAfford ? (
                          <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-500 tabular-nums whitespace-nowrap">
                            {ar ? `ينقصك ${shortfall}` : `Need ${shortfall}c`}
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={!canEditSquad || busyAction !== null}
                            onClick={() => void handleSignPlayer(player)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F5132] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3B24] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                          >
                            {selectedSlotFilled ? (
                              <>
                                <ArrowLeftRight className="h-3.5 w-3.5" />
                                {ar ? 'تبديل' : 'Swap'}
                              </>
                            ) : (
                              <>
                                <UserPlus className="h-3.5 w-3.5" />
                                {ar ? 'تعاقد' : 'Sign'}
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: LEAGUE STANDINGS (+ Staff Matchday Bonus Drop + Player Market Overview) */}
      {subTab === 'league' && (
        <div className="space-y-6">
          {isStaff && !readOnly && (
            <form
              onSubmit={handleMatchdayDrop}
              className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-slate-900">
                    {ar ? 'توزيع مكافأة عملات على الفرق' : 'Send Bonus Coin Drop'}
                  </h4>
                  <p className="text-xs text-slate-500">
                    {ar
                      ? 'اختر إرسال المكافأة لكل فرق المدرسة أو لفرق محددة فقط.'
                      : 'Choose whether to reward every team in this school or pick specific teams.'}
                  </p>
                </div>

                <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start sm:self-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => setDropTargetMode('all')}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                      dropTargetMode === 'all'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {ar ? `كل الفرق (${leaderboard.length})` : `Every Team (${leaderboard.length})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDropTargetMode('selected')}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                      dropTargetMode === 'selected'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {ar
                      ? `فرق محددة${selectedDropTeamIds.length > 0 ? ` (${selectedDropTeamIds.length})` : ''}`
                      : `Selected Teams${selectedDropTeamIds.length > 0 ? ` (${selectedDropTeamIds.length})` : ''}`}
                  </button>
                </div>
              </div>

              {dropTargetMode === 'selected' && (
                <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-600 tabular-nums">
                      {ar
                        ? `تم اختيار ${selectedDropTeamIds.length} من ${leaderboard.length} فريق`
                        : `${selectedDropTeamIds.length} of ${leaderboard.length} teams selected`}
                    </span>
                    {leaderboard.length > 0 && (
                      <div className="flex items-center gap-3 text-xs font-semibold">
                        <button
                          type="button"
                          onClick={() => setSelectedDropTeamIds(leaderboard.map((m) => m.id))}
                          className="text-[#0F5132] hover:underline cursor-pointer whitespace-nowrap"
                        >
                          {ar ? 'تحديد الكل' : 'Select all'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedDropTeamIds([])}
                          className="text-slate-500 hover:text-slate-800 hover:underline cursor-pointer whitespace-nowrap"
                        >
                          {ar ? 'مسح' : 'Clear'}
                        </button>
                      </div>
                    )}
                  </div>

                  {leaderboard.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      {ar ? 'لا توجد فرق مشاركة بعد لاختيارها.' : 'No teams have joined this school league yet.'}
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 max-h-48 overflow-y-auto">
                      {leaderboard.map((m) => {
                        const checked = selectedDropTeamIds.includes(m.id);
                        return (
                          <label
                            key={m.id}
                            className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-xs transition cursor-pointer ${
                              checked
                                ? 'border-[#0F5132] bg-emerald-50/70 text-slate-900'
                                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleDropTeamSelection(m.id)}
                              className="h-4 w-4 rounded border-slate-300 accent-[#0F5132] shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-semibold text-slate-900">{m.team_name}</p>
                              <p className="truncate text-[11px] text-slate-500 tabular-nums">
                                {m.manager_name}
                                <span aria-hidden="true"> · </span>
                                {m.coins.toLocaleString()}c
                              </p>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="number"
                  min={10}
                  max={250}
                  step={5}
                  value={dropAmount}
                  onChange={(e) => setDropAmount(e.target.value)}
                  className="w-24 rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                  aria-label={ar ? 'عدد العملات' : 'Bonus coins amount'}
                />
                <input
                  type="text"
                  value={dropNote}
                  onChange={(e) => setDropNote(e.target.value)}
                  placeholder={ar ? 'سبب المكافأة (اختياري)' : 'Reason (optional)'}
                  className="flex-1 min-w-[180px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  disabled={
                    busyAction === 'drop' ||
                    leaderboard.length === 0 ||
                    (dropTargetMode === 'selected' && selectedDropTeamIds.length === 0)
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F5132] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3B24] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Gift className="h-4 w-4" />
                  {dropTargetMode === 'selected'
                    ? ar
                      ? `إرسال إلى ${selectedDropTeamIds.length} فريق`
                      : `Send to ${selectedDropTeamIds.length} Team${selectedDropTeamIds.length === 1 ? '' : 's'}`
                    : ar
                      ? 'إرسال لكل الفرق'
                      : 'Send to Every Team'}
                </button>
              </div>
            </form>
          )}

          {isStaff && !readOnly && (
            <form
              onSubmit={handleDeductPoints}
              className="space-y-4 rounded-xl border border-rose-200 bg-rose-50/35 p-4 sm:p-5"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-slate-900">
                    {ar ? 'خصم نقاط من طالب أو فصل' : 'Deduct Points (Student or Class)'}
                  </h4>
                  <p className="text-xs text-slate-600">
                    {ar
                      ? 'يؤثر الخصم فوراً على نقاط الطالب وترتيبه وعلى دوري Fantasy Champion في فريقه وجميع الفرق التي تملكه (×2 إذا كان القائد).'
                      : 'Updates platform score, ranking, and Fantasy Champion points across the student’s own team and every team that drafted them (2× if Captain).'}
                  </p>
                </div>

                <div className="inline-flex items-center gap-1 rounded-lg bg-white border border-rose-200/80 p-1 self-start sm:self-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => setDeductScope('student')}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                      deductScope === 'student'
                        ? 'bg-rose-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {ar ? 'طالب محدد' : 'Single Student'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeductScope('class')}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                      deductScope === 'class'
                        ? 'bg-rose-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {ar ? 'فصل كامل' : 'Whole Class'}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {deductScope === 'student' ? (
                  <select
                    value={deductStudentId}
                    onChange={(e) => setDeductStudentId(e.target.value)}
                    className="flex-1 min-w-[200px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    aria-label={ar ? 'اختر الطالب' : 'Select student'}
                  >
                    <option value="">{ar ? 'اختر طالباً…' : 'Select a student…'}</option>
                    {deductibleMarket.map((p) => (
                      <option key={p.student_id} value={p.student_id}>
                        {p.full_name} ({p.breakdown.platform_score} {ar ? 'نقطة' : 'pts'}
                        {p.owned_by_count > 0
                          ? ar
                            ? ` · في ${p.owned_by_count} فريق`
                            : ` · in ${p.owned_by_count} team${p.owned_by_count === 1 ? '' : 's'}`
                          : ''}
                        )
                      </option>
                    ))}
                  </select>
                ) : (
                  <select
                    value={deductClassId}
                    onChange={(e) => setDeductClassId(e.target.value)}
                    className="flex-1 min-w-[200px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    aria-label={ar ? 'اختر الفصل' : 'Select class'}
                  >
                    <option value="">{ar ? 'اختر فصلاً…' : 'Select a class…'}</option>
                    {availableClasses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.student_count} {ar ? 'طالب' : 'students'})
                      </option>
                    ))}
                  </select>
                )}

                <input
                  type="number"
                  min={1}
                  max={1000}
                  step={1}
                  value={deductAmount}
                  onChange={(e) => setDeductAmount(e.target.value)}
                  className="w-24 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums"
                  aria-label={ar ? 'النقاط المخصومة' : 'Points to deduct'}
                />
                <input
                  type="text"
                  value={deductReason}
                  onChange={(e) => setDeductReason(e.target.value)}
                  placeholder={ar ? 'سبب الخصم (اختياري)' : 'Reason (optional)'}
                  className="flex-1 min-w-[180px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  disabled={
                    busyAction === 'deduct' ||
                    (deductScope === 'student' ? !deductStudentId : !deductClassId)
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <MinusCircle className="h-4 w-4" />
                  {ar
                    ? `خصم ${deductAmount || 0} نقطة`
                    : `Deduct ${deductAmount || 0} pts`}
                </button>
              </div>
            </form>
          )}

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-4">
              <h4 className="text-base font-bold text-slate-900">
                {ar ? 'ترتيب دوري Fantasy Champion' : 'Fantasy Champion League Table'}
              </h4>
              <p className="text-xs text-slate-500">
                {ar ? 'اضغط على أي فريق لمشاهدة تشكيلته داخل الملعب.' : 'Select any club row to inspect their starting 5 lineup on the pitch.'}
              </p>
            </div>

            {leaderboard.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                {ar
                  ? 'لم يبدأ أي طالب بتكوين فريقه بعد.'
                  : 'No student managers have joined Fantasy Champion yet.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-start text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="px-4 py-3 text-start">{ar ? 'المركز' : 'Rank'}</th>
                      <th className="px-4 py-3 text-start">{ar ? 'الفريق / المدير' : 'Club / Manager'}</th>
                      <th className="px-4 py-3 text-start">{ar ? 'الدرجة' : 'Division'}</th>
                      <th className="px-4 py-3 text-start">{ar ? 'القائد' : 'Captain'}</th>
                      <th className="px-4 py-3 text-end">{ar ? 'القيمة' : 'Net Worth'}</th>
                      <th className="px-4 py-3 text-end">{ar ? 'النقاط' : 'Points'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {leaderboard.map((m, idx) => (
                      <tr
                        key={m.id}
                        onClick={() => setViewedManager(m)}
                        className={`cursor-pointer transition hover:bg-slate-50 ${
                          m.manager_id === currentUser.id ? 'bg-emerald-50/45' : ''
                        }`}
                      >
                        <td className="px-4 py-3 font-bold tabular-nums text-slate-900">{idx + 1}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <UserAvatar name={m.manager_name} avatarUrl={m.manager_avatar_url} size="sm" />
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-slate-900">{m.team_name}</p>
                              <p className="truncate text-xs text-slate-500">
                                {m.manager_name}
                                <span aria-hidden="true"> · </span>
                                {m.slots.length}/5 {ar ? 'لاعبين' : 'players'}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs font-medium text-slate-700 whitespace-nowrap">
                          {ar ? m.division.label_ar : m.division.label_en}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                          {m.captain_name || '—'}
                        </td>
                        <td className="px-4 py-3 text-end font-mono-num text-xs text-slate-700 whitespace-nowrap">
                          {m.net_worth.toLocaleString()}c
                        </td>
                        <td className="px-4 py-3 text-end font-mono-num font-bold text-[#0F5132] whitespace-nowrap">
                          {m.total_fantasy_pts.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Market Valuations Reference for Staff */}
          {isStaff && market.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-5 py-4">
                <h4 className="text-base font-bold text-slate-900">
                  {ar ? 'أسعار وقيم الطلاب في السوق' : 'Live Student Player Market'}
                </h4>
              </div>
              <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                {market.map((p) => (
                  <button
                    key={p.student_id}
                    type="button"
                    onClick={() => setScoutPlayer(p)}
                    className="flex w-full items-center justify-between gap-3 px-5 py-3 text-start hover:bg-slate-50 cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <UserAvatar name={p.full_name} avatarUrl={p.avatar_url} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900">{p.full_name}</p>
                        <p className="truncate text-xs text-slate-500 tabular-nums">
                          {positionLabel(p.position, ar)}
                          <span aria-hidden="true"> · </span>
                          {ar ? `مملوك بواسطة ${p.owned_by_count}` : `Owned by ${p.owned_by_count}`}
                          <span aria-hidden="true"> · </span>
                          {p.fantasy_pts} {ar ? 'نقطة' : 'pts'}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono-num text-sm font-bold text-slate-900">{p.market_value}c</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: ACTIVITY & SCORING RULES */}
      {subTab === 'activity' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center gap-2">
              <HelpCircle className="h-4 w-4 text-[#0F5132]" />
              <h4 className="text-base font-bold text-slate-900">
                {ar ? 'كيف تربح النقاط والعملات؟' : 'How Scoring & Coins Work'}
              </h4>
            </div>
            <div className="divide-y divide-slate-100 text-sm">
              {[
                { label: ar ? 'حل سؤال تدريب صحيح' : 'Correct practice answer', pts: ar ? '+2 نقطة' : '+2 pts' },
                { label: ar ? 'متوسط الاختبارات (وزن %)' : 'Quiz average performance', pts: ar ? 'حتى +40 نقطة' : 'Up to +40 pts' },
                { label: ar ? 'اختبار بنتيجة 80% فأكثر' : 'Quiz scored 80% or higher', pts: ar ? '+8 نقاط إضافية' : '+8 bonus pts' },
                { label: ar ? 'الحضور المدرسي المنتظم' : 'Attendance marked present', pts: ar ? '+4 نقاط' : '+4 pts' },
                { label: ar ? 'إتمام الواجب المنزلي' : 'Completed homework check', pts: ar ? '+5 نقاط' : '+5 pts' },
                { label: ar ? 'الفوز في ألعاب الصالة' : 'Game Arcade win', pts: ar ? '+6 نقاط' : '+6 pts' },
                { label: ar ? 'الفوز في تحدي ١ ضد ١' : '1v1 Quiz Challenge win', pts: ar ? '+8 نقاط' : '+8 pts' },
                { label: ar ? 'مضاعف القائد (C)' : 'Captain (C) multiplier', pts: ar ? '×2 نقاط + 10 عملات' : '2× pts + 10c bonus' },
                { label: ar ? 'تحويل النقاط إلى عملات' : 'Coin conversion rate', pts: ar ? '2 عملة لكل نقطة' : '2 coins per pt' },
                { label: ar ? 'توافق المراكز (GK/DEF/MID/STR)' : 'Matching position chemistry', pts: ar ? '+2% لكل لاعب مطابق' : '+2% per matched slot' },
              ].map((rule, idx) => (
                <div key={idx} className="flex items-center justify-between gap-4 py-2.5">
                  <span className="text-slate-700">{rule.label}</span>
                  <span className="font-mono-num font-semibold text-[#0F5132] whitespace-nowrap">{rule.pts}</span>
                </div>
              ))}
            </div>
            <p className="text-xs text-slate-500">
              {ar
                ? 'عندما يتحسن أداء طلاب تشكيلتك أو ترتفع نقاطك الشخصية، اضغط على زر «اجمع العملات» لاستلام الأرباح وتطوير فريقك.'
                : 'Whenever students in your squad (or you yourself) earn new platform performance points, click Collect Coins to claim coins, buy upgrades, and move up divisions.'}
            </p>
          </div>

          <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[#0F5132]" />
              <h4 className="text-base font-bold text-slate-900">
                {ar ? 'سجل الانتقالات والأرباح' : 'Club Transactions Log'}
              </h4>
            </div>
            {!myTeam || myTeam.transactions.length === 0 ? (
              <p className="text-sm text-slate-500">
                {ar
                  ? 'لا توجد حركات مسجلة بعد. ابدأ بالتعاقد مع طلاب في تشكيلتك.'
                  : 'No transfers or claims logged yet.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                {myTeam.transactions.map((tx) => (
                  <div key={tx.id} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900">{tx.note}</p>
                      <p className="mt-0.5 text-slate-500">
                        {new Date(tx.created_at).toLocaleString(ar ? 'ar-EG' : undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    </div>
                    <div className="text-end font-mono-num whitespace-nowrap shrink-0">
                      {tx.coins_delta !== 0 && (
                        <p className={tx.coins_delta > 0 ? 'font-semibold text-emerald-700' : 'font-semibold text-slate-700'}>
                          {tx.coins_delta > 0 ? '+' : ''}
                          {tx.coins_delta}c
                        </p>
                      )}
                      {tx.pts_delta !== 0 && (
                        <p className={tx.pts_delta < 0 ? 'text-rose-700 font-semibold' : 'text-amber-700 font-semibold'}>
                          {tx.pts_delta > 0 ? '+' : ''}
                          {tx.pts_delta} pts
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {recentDeductions.length > 0 && (
            <div className="lg:col-span-12 rounded-xl border border-rose-200 bg-white p-5 space-y-3">
              <div className="flex items-center gap-2">
                <MinusCircle className="h-4 w-4 text-rose-600" />
                <h4 className="text-base font-bold text-slate-900">
                  {ar ? 'سجل خصومات النقاط الأخيرة' : 'Recent Point Deductions'}
                </h4>
              </div>
              <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto text-xs">
                {recentDeductions.map((d) => (
                  <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900">
                        {d.student_name}
                        {d.class_name ? (
                          <span className="font-normal text-slate-500"> · {d.class_name}</span>
                        ) : null}
                      </p>
                      <p className="text-slate-500">
                        {d.reason || (ar ? 'خصم نقاط من المعلم' : 'Teacher point deduction')}
                        <span aria-hidden="true"> · </span>
                        {d.deducted_by_name}
                        {d.affected_teams_count > 0 ? (
                          <>
                            <span aria-hidden="true"> · </span>
                            {ar
                              ? `أثّر على ${d.affected_teams_count} فريق`
                              : `${d.affected_teams_count} Fantasy team${d.affected_teams_count === 1 ? '' : 's'} impacted`}
                          </>
                        ) : null}
                      </p>
                    </div>
                    <div className="text-end font-mono-num whitespace-nowrap shrink-0">
                      <p className="font-bold text-rose-700">-{d.points_deducted} pts</p>
                      <p className="text-[11px] text-slate-500">
                        {d.previous_score} → {d.new_score}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Scout Report Modal */}
      {scoutPlayer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={() => setScoutPlayer(null)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div className="flex items-center gap-3 min-w-0">
                <UserAvatar name={scoutPlayer.full_name} avatarUrl={scoutPlayer.avatar_url} size="md" />
                <div className="min-w-0">
                  <h4 className="truncate text-base font-bold text-slate-900">{scoutPlayer.full_name}</h4>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {positionFullLabel(scoutPlayer.position, ar)}
                    <span aria-hidden="true"> · </span>
                    {ar ? `تقييم ${scoutPlayer.rating}` : `OVR ${scoutPlayer.rating}`}
                    {scoutPlayer.class_name ? ` · ${scoutPlayer.class_name}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setScoutPlayer(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label={ar ? 'إغلاق' : 'Close'}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-3 divide-x divide-slate-200 rounded-xl border border-slate-200 bg-slate-50 text-center">
                <div className="p-3">
                  <p className="text-xs text-slate-500">{ar ? 'السعر' : 'Price'}</p>
                  <p className="mt-0.5 font-mono-num text-base font-bold text-slate-900">{scoutPlayer.market_value}c</p>
                </div>
                <div className="p-3">
                  <p className="text-xs text-slate-500">{ar ? 'النقاط' : 'Fantasy Pts'}</p>
                  <p className="mt-0.5 font-mono-num text-base font-bold text-[#0F5132]">{scoutPlayer.fantasy_pts}</p>
                </div>
                <div className="p-3">
                  <p className="text-xs text-slate-500">{ar ? 'الأداء الأخير' : 'Form (7d)'}</p>
                  <p className="mt-0.5 font-mono-num text-base font-bold text-amber-700">+{scoutPlayer.form_pts}</p>
                </div>
              </div>

              <div className="divide-y divide-slate-100 text-sm">
                <div className="flex justify-between py-2">
                  <span className="text-slate-600">{ar ? 'أسئلة التدريب الصحيحة' : 'Practice solved'}</span>
                  <span className="font-mono-num font-semibold text-slate-900">
                    {scoutPlayer.breakdown.practice_correct} / {scoutPlayer.breakdown.practice_attempts} ({scoutPlayer.breakdown.accuracy_pct}%)
                  </span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-slate-600">{ar ? 'متوسط الاختبارات' : 'Quiz average'}</span>
                  <span className="font-mono-num font-semibold text-slate-900">
                    {scoutPlayer.breakdown.quiz_avg_pct !== null
                      ? `${scoutPlayer.breakdown.quiz_avg_pct}% (${scoutPlayer.breakdown.quizzes_count})`
                      : '—'}
                  </span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-slate-600">{ar ? 'نسبة الحضور' : 'Attendance rate'}</span>
                  <span className="font-mono-num font-semibold text-slate-900">
                    {scoutPlayer.breakdown.attendance_rate !== null
                      ? `${scoutPlayer.breakdown.attendance_rate}%`
                      : '—'}
                  </span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-slate-600">{ar ? 'الواجبات المكتملة' : 'Homework completed'}</span>
                  <span className="font-mono-num font-semibold text-slate-900">{scoutPlayer.breakdown.homework_done}</span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-slate-600">{ar ? 'انتصارات الصالة / ١ ضد ١' : 'Arcade / 1v1 wins'}</span>
                  <span className="font-mono-num font-semibold text-slate-900">
                    {scoutPlayer.breakdown.arcade_wins} / {scoutPlayer.breakdown.challenge_wins}
                  </span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-slate-600">{ar ? 'عدد الفرق التي تملكه' : 'Picked by managers'}</span>
                  <span className="font-mono-num font-semibold text-slate-900">{scoutPlayer.owned_by_count}</span>
                </div>
                {(scoutPlayer.breakdown.penalty_pts || 0) > 0 && (
                  <div className="flex justify-between py-2 text-rose-700">
                    <span>{ar ? 'نقاط مخصومة' : 'Point deductions'}</span>
                    <span className="font-mono-num font-semibold">-{scoutPlayer.breakdown.penalty_pts} pts</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Viewed Rival / Student Manager Squad Modal */}
      {viewedManager && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={() => setViewedManager(null)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div className="flex items-center gap-3 min-w-0">
                <Award className="h-5 w-5 text-amber-600 shrink-0" />
                <div className="min-w-0">
                  <h4 className="truncate text-base font-bold text-slate-900">{viewedManager.team_name}</h4>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {viewedManager.manager_name}
                    <span aria-hidden="true"> · </span>
                    {viewedManager.total_fantasy_pts} {ar ? 'نقطة' : 'pts'}
                    <span aria-hidden="true"> · </span>
                    {ar ? viewedManager.division.label_ar : viewedManager.division.label_en}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewedManager(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label={ar ? 'إغلاق' : 'Close'}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4">
              <div className="relative overflow-hidden rounded-xl border border-[#0B3B24] bg-gradient-to-b from-[#0E4F30] via-[#136940] to-[#0E4F30] p-4">
                <PitchMarkings />
                <div className="relative z-10 flex flex-col gap-5 py-2">
                  {FORMATION_ROWS.map((row, rowIdx) => (
                    <div key={rowIdx} className="flex items-center justify-center gap-4">
                      {row.map((slotDef) => {
                        const slot = viewedManager.slots.find((s) => s.slot_id === slotDef.slot_id) || null;
                        return renderPitchCard(slotDef, slot, false, false);
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
