import crypto from 'node:crypto';
import type { StoredDatabase, StoredUser } from './store.ts';

export type FantasyPosition = 'GK' | 'DEF' | 'MID' | 'STR';
export type FantasySlotId = 'gk-1' | 'def-1' | 'mid-1' | 'mid-2' | 'str-1';

export const FANTASY_STARTING_COINS = 550;
export const FANTASY_SQUAD_READY_BONUS_COINS = 75;
export const FANTASY_SQUAD_READY_BONUS_PTS = 25;
export const FANTASY_COINS_PER_PT = 2;
export const FANTASY_CAPTAIN_CLAIM_BONUS_COINS = 10;
export const FANTASY_MAX_TRANSACTIONS = 35;

export const FANTASY_FORMATION_SLOTS: ReadonlyArray<{ slot_id: FantasySlotId; slot_role: FantasyPosition }> = [
  { slot_id: 'gk-1', slot_role: 'GK' },
  { slot_id: 'def-1', slot_role: 'DEF' },
  { slot_id: 'mid-1', slot_role: 'MID' },
  { slot_id: 'mid-2', slot_role: 'MID' },
  { slot_id: 'str-1', slot_role: 'STR' },
];

export interface FantasyDivisionInfo {
  id: 'bronze' | 'silver' | 'gold' | 'platinum' | 'champion';
  label_en: string;
  label_ar: string;
  min_pts: number;
  next_pts: number | null;
  progress_pct: number;
}

const DIVISIONS: ReadonlyArray<{
  id: FantasyDivisionInfo['id'];
  label_en: string;
  label_ar: string;
  min_pts: number;
}> = [
  { id: 'bronze', label_en: 'Bronze', label_ar: 'برونزي', min_pts: 0 },
  { id: 'silver', label_en: 'Silver', label_ar: 'فضي', min_pts: 100 },
  { id: 'gold', label_en: 'Gold', label_ar: 'ذهبي', min_pts: 250 },
  { id: 'platinum', label_en: 'Platinum', label_ar: 'بلاتيني', min_pts: 500 },
  { id: 'champion', label_en: 'Champion', label_ar: 'بطل الدوري', min_pts: 850 },
];

export function computeFantasyDivision(totalPts: number): FantasyDivisionInfo {
  const safePts = Math.max(0, Math.round(totalPts));
  let idx = 0;
  for (let i = DIVISIONS.length - 1; i >= 0; i -= 1) {
    if (safePts >= DIVISIONS[i].min_pts) {
      idx = i;
      break;
    }
  }
  const cur = DIVISIONS[idx];
  const next = idx < DIVISIONS.length - 1 ? DIVISIONS[idx + 1] : null;
  const progress_pct = next
    ? Math.max(0, Math.min(100, Math.round(((safePts - cur.min_pts) / Math.max(1, next.min_pts - cur.min_pts)) * 100)))
    : 100;
  return {
    id: cur.id,
    label_en: cur.label_en,
    label_ar: cur.label_ar,
    min_pts: cur.min_pts,
    next_pts: next ? next.min_pts : null,
    progress_pct,
  };
}

export interface FantasyPlayerMarketItem {
  student_id: string;
  full_name: string;
  avatar_url: string | null;
  class_name: string | null;
  year_group: string | null;
  position: FantasyPosition;
  market_value: number;
  fantasy_pts: number;
  form_pts: number;
  rating: number;
  trend: 'up' | 'steady';
  owned_by_count: number;
  breakdown: {
    platform_score: number;
    practice_correct: number;
    practice_attempts: number;
    accuracy_pct: number;
    quizzes_count: number;
    quiz_avg_pct: number | null;
    attendance_present: number;
    attendance_total: number;
    attendance_rate: number | null;
    homework_done: number;
    arcade_wins: number;
    challenge_wins: number;
    eval_avg_pct: number | null;
    penalty_pts?: number;
  };
}

export type FantasyManagerDbRecord = NonNullable<StoredDatabase['fantasy_managers']>[number];
export type FantasySlotDbRecord = FantasyManagerDbRecord['slots'][number];
export type FantasyTxDbRecord = FantasyManagerDbRecord['transactions'][number];
export type PointDeductionDbRecord = NonNullable<StoredDatabase['point_deductions']>[number];

function sameSchool(a?: string | null, b?: string | null): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a === b;
}

function roundToFive(val: number): number {
  return Math.round(val / 5) * 5;
}

function isWithinDays(iso: string | undefined | null, days: number, nowMs: number): boolean {
  if (!iso) return false;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return false;
  return nowMs - ts <= days * 24 * 60 * 60 * 1000;
}

/**
 * Computes real Fantasy Champion player stats, positions, form, and market prices
 * strictly from live platform records in the given school.
 */
export function computeSchoolFantasyMarket(
  db: StoredDatabase,
  schoolId: string | null,
): FantasyPlayerMarketItem[] {
  const nowMs = Date.now();
  const students = db.users.filter(
    (u) => u.role === 'student' && sameSchool(schoolId, u.school_id ?? null),
  );
  if (students.length === 0) return [];

  const classMap = new Map(db.classes.map((c) => [c.id, c.name]));
  const quizMap = new Map(db.quizzes.map((q) => [q.id, q]));

  // Count how many managers in this school own each student
  const ownershipCounts = new Map<string, number>();
  for (const m of db.fantasy_managers || []) {
    if (!sameSchool(schoolId, m.school_id ?? null)) continue;
    for (const s of m.slots || []) {
      ownershipCounts.set(s.student_id, (ownershipCounts.get(s.student_id) || 0) + 1);
    }
  }

  // Group activity collections once for O(students + records) efficiency
  const attemptsByStudent = new Map<string, StoredDatabase['attempts']>();
  for (const att of db.attempts || []) {
    const list = attemptsByStudent.get(att.student_id) || [];
    list.push(att);
    attemptsByStudent.set(att.student_id, list);
  }

  const quizSubsByStudent = new Map<string, StoredDatabase['quiz_submissions']>();
  for (const sub of db.quiz_submissions || []) {
    const list = quizSubsByStudent.get(sub.student_id) || [];
    list.push(sub);
    quizSubsByStudent.set(sub.student_id, list);
  }

  const quizMarksByStudent = new Map<string, StoredDatabase['quiz_marks']>();
  for (const qm of db.quiz_marks || []) {
    const list = quizMarksByStudent.get(qm.student_id) || [];
    list.push(qm);
    quizMarksByStudent.set(qm.student_id, list);
  }

  const attendanceByStudent = new Map<string, StoredDatabase['attendance']>();
  for (const rec of db.attendance || []) {
    const list = attendanceByStudent.get(rec.student_id) || [];
    list.push(rec);
    attendanceByStudent.set(rec.student_id, list);
  }

  const homeworkByStudent = new Map<string, StoredDatabase['homework_checks']>();
  for (const hc of db.homework_checks || []) {
    const list = homeworkByStudent.get(hc.student_id) || [];
    list.push(hc);
    homeworkByStudent.set(hc.student_id, list);
  }

  const evalsByStudent = new Map<string, StoredDatabase['student_evaluations']>();
  for (const ev of db.student_evaluations || []) {
    if (ev.max_score <= 0) continue;
    const list = evalsByStudent.get(ev.student_id) || [];
    list.push(ev);
    evalsByStudent.set(ev.student_id, list);
  }

  const arcadeWinsByStudent = new Map<string, { total: number; recent: number }>();
  for (const run of db.arcade_runs || []) {
    if (!run.won) continue;
    const cur = arcadeWinsByStudent.get(run.student_id) || { total: 0, recent: 0 };
    cur.total += 1;
    if (isWithinDays(run.finished_at, 7, nowMs)) cur.recent += 1;
    arcadeWinsByStudent.set(run.student_id, cur);
  }

  const challengeWinsByStudent = new Map<string, { total: number; recent: number }>();
  for (const ch of db.challenges || []) {
    if (ch.status !== 'completed' || !ch.winner_id) continue;
    const cur = challengeWinsByStudent.get(ch.winner_id) || { total: 0, recent: 0 };
    cur.total += 1;
    if (isWithinDays(ch.completed_at || ch.created_at, 7, nowMs)) cur.recent += 1;
    challengeWinsByStudent.set(ch.winner_id, cur);
  }

  const penaltyByStudent = new Map<string, number>();
  for (const pd of db.point_deductions || []) {
    const amt = Number(pd.fantasy_pts_deducted ?? pd.points_deducted ?? 0);
    if (amt > 0) {
      penaltyByStudent.set(pd.student_id, (penaltyByStudent.get(pd.student_id) || 0) + amt);
    }
  }

  interface RawStat {
    student: StoredUser;
    fantasy_pts: number;
    form_pts: number;
    attackScore: number;
    defenseScore: number;
    gkScore: number;
    midScore: number;
    breakdown: FantasyPlayerMarketItem['breakdown'];
  }

  const rawStats: RawStat[] = students.map((student) => {
    const atts = attemptsByStudent.get(student.id) || [];
    const correctAtts = atts.filter((a) => a.is_correct);
    const recentCorrectAtts = correctAtts.filter((a) => isWithinDays(a.created_at, 7, nowMs));
    const accuracyPct = atts.length > 0 ? Math.round((correctAtts.length / atts.length) * 100) : 0;

    // Quiz performance (merge submissions and manual marks without double counting same quiz)
    const quizPctByQuiz = new Map<string, { pct: number; recent: boolean }>();
    for (const sub of quizSubsByStudent.get(student.id) || []) {
      const maxMark = sub.max_mark > 0 ? sub.max_mark : quizMap.get(sub.quiz_id)?.max_mark || 0;
      if (maxMark <= 0) continue;
      const pct = Math.max(0, Math.min(100, (sub.total_score / maxMark) * 100));
      quizPctByQuiz.set(sub.quiz_id, { pct, recent: isWithinDays(sub.submitted_at, 7, nowMs) });
    }
    for (const qm of quizMarksByStudent.get(student.id) || []) {
      if (qm.mark === null || qm.mark === undefined) continue;
      const maxMark = quizMap.get(qm.quiz_id)?.max_mark || 0;
      if (maxMark <= 0) continue;
      const pct = Math.max(0, Math.min(100, (qm.mark / maxMark) * 100));
      const existing = quizPctByQuiz.get(qm.quiz_id);
      if (!existing || pct >= existing.pct) {
        quizPctByQuiz.set(qm.quiz_id, {
          pct,
          recent: existing?.recent || isWithinDays(qm.updated_at, 7, nowMs),
        });
      }
    }
    const quizEntries = Array.from(quizPctByQuiz.values());
    const quizAvgPct =
      quizEntries.length > 0
        ? Math.round(quizEntries.reduce((sum, e) => sum + e.pct, 0) / quizEntries.length)
        : null;
    const highQuizzesCount = quizEntries.filter((e) => e.pct >= 80).length;
    const recentQuizBonus = quizEntries.filter((e) => e.recent).reduce((sum, e) => sum + (e.pct >= 80 ? 12 : 6), 0);

    // Attendance consistency
    const attRows = attendanceByStudent.get(student.id) || [];
    const presentCount = attRows.filter((r) => r.status === 'present').length;
    const lateCount = attRows.filter((r) => r.status === 'late').length;
    const absentCount = attRows.filter((r) => r.status === 'absent').length;
    const recentPresentCount = attRows.filter(
      (r) => (r.status === 'present' || r.status === 'excused') && isWithinDays(r.updated_at || r.date, 7, nowMs),
    ).length;
    const attendanceRate =
      attRows.length > 0
        ? Math.round(((presentCount + lateCount * 0.7) / attRows.length) * 100)
        : null;
    const attendancePts = Math.max(0, presentCount * 4 + lateCount * 2 - absentCount * 2);

    // Homework consistency
    const hwRows = homeworkByStudent.get(student.id) || [];
    const hwDone = hwRows.filter((h) => h.status === 'completed').length;
    const hwMissing = hwRows.filter((h) => h.status === 'missing_pages').length;
    const recentHwDone = hwRows.filter((h) => h.status === 'completed' && isWithinDays(h.updated_at, 7, nowMs)).length;
    const hwPts = hwDone * 5 + hwMissing;

    // Teacher evaluations
    const evalRows = evalsByStudent.get(student.id) || [];
    const evalAvgPct =
      evalRows.length > 0
        ? Math.round(
            evalRows.reduce((sum, ev) => sum + Math.max(0, Math.min(100, (ev.score / ev.max_score) * 100)), 0) /
              evalRows.length,
          )
        : null;
    const evalPts = evalAvgPct !== null ? Math.round(evalAvgPct * 0.25) : 0;

    // Arcade & 1v1 Quiz wins
    const arcade = arcadeWinsByStudent.get(student.id) || { total: 0, recent: 0 };
    const chWins = challengeWinsByStudent.get(student.id) || { total: 0, recent: 0 };

    const platformScore = Math.max(0, Math.round(student.score || 0));
    const penaltyPts = Math.max(0, Math.round(penaltyByStudent.get(student.id) || 0));
    const practicePts = correctAtts.length * 2;
    const quizPts = (quizAvgPct !== null ? Math.round(quizAvgPct * 0.4) : 0) + highQuizzesCount * 8;
    const gamePts = arcade.total * 6 + chWins.total * 8;
    const xpPts = Math.round(platformScore * 0.15);

    const fantasy_pts = Math.max(0, practicePts + quizPts + attendancePts + hwPts + evalPts + gamePts + xpPts - penaltyPts);
    const form_pts = Math.max(
      0,
      recentCorrectAtts.length * 2 +
        recentQuizBonus +
        recentPresentCount * 4 +
        recentHwDone * 5 +
        arcade.recent * 6 +
        chWins.recent * 8,
    );

    // Role affinity scores for balanced football positioning
    const attackScore = practicePts * 1.4 + gamePts * 1.5 + xpPts + (quizAvgPct || 0) * 0.25;
    const defenseScore = attendancePts * 1.8 + (attendanceRate || 0) * 0.45 + hwPts * 1.2;
    const gkScore = accuracyPct * 0.8 + (evalAvgPct || 0) * 0.5 + (quizAvgPct || 0) * 0.35;
    const midScore = fantasy_pts + hwPts * 0.8 + (quizAvgPct || 0) * 0.2;

    return {
      student,
      fantasy_pts,
      form_pts,
      attackScore,
      defenseScore,
      gkScore,
      midScore,
      breakdown: {
        platform_score: platformScore,
        practice_correct: correctAtts.length,
        practice_attempts: atts.length,
        accuracy_pct: accuracyPct,
        quizzes_count: quizEntries.length,
        quiz_avg_pct: quizAvgPct,
        attendance_present: presentCount,
        attendance_total: attRows.length,
        attendance_rate: attendanceRate,
        homework_done: hwDone,
        arcade_wins: arcade.total,
        challenge_wins: chWins.total,
        eval_avg_pct: evalAvgPct,
        penalty_pts: penaltyPts,
      },
    };
  });

  // Deterministic balanced role assignment so schools always have GKs, DEFs, MIDs, and STRs
  const positionByStudentId = new Map<string, FantasyPosition>();
  const total = rawStats.length;
  const targetStr = Math.max(1, Math.round(total * 0.22));
  const targetDef = Math.max(total >= 3 ? 1 : 0, Math.round(total * 0.22));
  const targetGk = Math.max(total >= 2 ? 1 : 0, Math.round(total * 0.18));

  const assignBucket = (
    count: number,
    pos: FantasyPosition,
    scorer: (s: RawStat) => number,
  ) => {
    const remaining = rawStats
      .filter((r) => !positionByStudentId.has(r.student.id))
      .sort((a, b) => scorer(b) - scorer(a) || a.student.full_name.localeCompare(b.student.full_name));
    for (let i = 0; i < Math.min(count, remaining.length); i += 1) {
      positionByStudentId.set(remaining[i].student.id, pos);
    }
  };

  assignBucket(targetStr, 'STR', (r) => r.attackScore);
  assignBucket(targetGk, 'GK', (r) => r.gkScore);
  assignBucket(targetDef, 'DEF', (r) => r.defenseScore);
  for (const r of rawStats) {
    if (!positionByStudentId.has(r.student.id)) {
      positionByStudentId.set(r.student.id, 'MID');
    }
  }

  const maxPts = Math.max(1, ...rawStats.map((r) => r.fantasy_pts));
  const minPts = Math.min(...rawStats.map((r) => r.fantasy_pts));
  const spread = Math.max(1, maxPts - minPts);

  return rawStats
    .map((r): FantasyPlayerMarketItem => {
      const normalized = maxPts === minPts ? 0.35 : (r.fantasy_pts - minPts) / spread;
      const rawPrice = 65 + normalized * 145 + Math.min(30, r.form_pts * 0.8);
      const market_value = Math.max(60, Math.min(240, roundToFive(rawPrice)));
      const rating = Math.max(60, Math.min(99, Math.round(62 + normalized * 33 + (r.form_pts >= 10 ? 3 : 0))));
      return {
        student_id: r.student.id,
        full_name: r.student.full_name,
        avatar_url: r.student.avatar_url || null,
        class_name: r.student.class_id ? classMap.get(r.student.class_id) || null : null,
        year_group: r.student.year_group || null,
        position: positionByStudentId.get(r.student.id) || 'MID',
        market_value,
        fantasy_pts: r.fantasy_pts,
        form_pts: r.form_pts,
        rating,
        trend: r.form_pts >= 8 ? 'up' : 'steady',
        owned_by_count: ownershipCounts.get(r.student.id) || 0,
        breakdown: r.breakdown,
      };
    })
    .sort(
      (a, b) =>
        b.fantasy_pts - a.fantasy_pts ||
        b.form_pts - a.form_pts ||
        a.full_name.localeCompare(b.full_name),
    );
}

export function ensureFantasyManagersArray(db: StoredDatabase): FantasyManagerDbRecord[] {
  if (!Array.isArray(db.fantasy_managers)) {
    db.fantasy_managers = [];
  }
  return db.fantasy_managers;
}

export function ensurePointDeductionsArray(db: StoredDatabase): PointDeductionDbRecord[] {
  if (!Array.isArray(db.point_deductions)) {
    db.point_deductions = [];
  }
  return db.point_deductions;
}

/**
 * Applies a teacher/admin/owner point deduction to a student's own Fantasy Champion
 * team AND every Fantasy Champion team across the platform that has drafted that student.
 * Captain (C) multiplier (2x) applies to penalties consistently with scoring.
 */
export function applyFantasyPenaltyForStudent(
  db: StoredDatabase,
  params: {
    student: StoredUser;
    pointsDeducted: number;
    previousMarketPts: number;
    newMarketPts: number;
    reason?: string | null;
    deductedByName: string;
  },
): {
  affectedTeams: Array<{
    id: string;
    team_name: string;
    pts_deducted: number;
    is_own_team: boolean;
    is_captain: boolean;
  }>;
  affectedCount: number;
  affectedTeamNames: string[];
} {
  const { student, pointsDeducted, previousMarketPts, newMarketPts, reason, deductedByName } = params;
  const managers = ensureFantasyManagersArray(db);
  const marketDrop = Math.max(0, previousMarketPts - newMarketPts);
  const cleanReason = (reason || '').trim();
  const reasonPrefix = cleanReason ? cleanReason : `Point deduction by ${deductedByName}`;
  const nowIso = new Date().toISOString();

  const affectedTeams: Array<{
    id: string;
    team_name: string;
    pts_deducted: number;
    is_own_team: boolean;
    is_captain: boolean;
  }> = [];

  for (const manager of managers) {
    const slot = (manager.slots || []).find((s) => s.student_id === student.id);
    const isOwnTeam = manager.manager_id === student.id;
    if (!slot && !isOwnTeam) continue;

    const isCaptain = Boolean(slot && manager.captain_id === student.id);
    const effectivePenalty = isCaptain ? pointsDeducted * 2 : pointsDeducted;
    const prevTotal = Math.max(0, Math.round(manager.total_fantasy_pts || 0));
    const nextTotal = Math.max(0, prevTotal - effectivePenalty);
    const actualDeducted = prevTotal - nextTotal;

    manager.total_fantasy_pts = nextTotal;
    manager.updated_at = nowIso;

    // Shift baselines by the market drop so pending unclaimed points are not double-deducted
    if (slot) {
      const nextBaseline = Math.max(0, Math.min(newMarketPts, (slot.signed_pts_baseline || 0) - marketDrop));
      slot.signed_pts_baseline = nextBaseline;
    }
    if (isOwnTeam) {
      const nextOwn = Math.max(0, Math.min(newMarketPts, (manager.own_claimed_pts || 0) - marketDrop));
      manager.own_claimed_pts = nextOwn;
    }

    const detailLabel = slot
      ? isCaptain
        ? `2× Captain penalty on ${student.full_name}`
        : `Penalty on ${student.full_name}`
      : 'Personal point deduction';

    pushFantasyTx(manager, {
      type: 'penalty',
      student_id: student.id,
      student_name: student.full_name,
      coins_delta: 0,
      pts_delta: -actualDeducted,
      note: `${reasonPrefix} — ${detailLabel} (-${actualDeducted} pts${actualDeducted < effectivePenalty ? ` of ${effectivePenalty}, clamped at 0` : ''})`,
    });

    affectedTeams.push({
      id: manager.id,
      team_name: manager.team_name,
      pts_deducted: actualDeducted,
      is_own_team: isOwnTeam,
      is_captain: isCaptain,
    });
  }

  return {
    affectedTeams,
    affectedCount: affectedTeams.length,
    affectedTeamNames: affectedTeams.map((t) => t.team_name),
  };
}

export function getOrCreateFantasyManager(
  db: StoredDatabase,
  actor: StoredUser,
  schoolId: string | null,
  market: FantasyPlayerMarketItem[],
): { manager: FantasyManagerDbRecord; created: boolean } {
  const list = ensureFantasyManagersArray(db);
  const existing = list.find(
    (m) => m.manager_id === actor.id && sameSchool(schoolId, m.school_id ?? null),
  );
  if (existing) {
    return { manager: existing, created: false };
  }
  const firstName = (actor.full_name || 'Player').trim().split(/\s+/)[0] || 'Player';
  const myStat = market.find((p) => p.student_id === actor.id);
  const nowIso = new Date().toISOString();
  const created: FantasyManagerDbRecord = {
    id: `fman-${crypto.randomUUID()}`,
    manager_id: actor.id,
    school_id: schoolId,
    team_name: `${firstName} XI`,
    coins: FANTASY_STARTING_COINS,
    total_fantasy_pts: 0,
    own_claimed_pts: myStat ? myStat.fantasy_pts : 0,
    squad_ready_bonus_claimed: false,
    captain_id: null,
    vice_captain_id: null,
    slots: [],
    transactions: [
      {
        id: `ftx-${crypto.randomUUID()}`,
        type: 'bonus',
        student_id: null,
        student_name: null,
        coins_delta: FANTASY_STARTING_COINS,
        pts_delta: 0,
        note: 'Starter transfer budget awarded',
        created_at: nowIso,
      },
    ],
    last_claimed_at: null,
    created_at: nowIso,
    updated_at: nowIso,
  };
  list.push(created);
  return { manager: created, created: true };
}

export function pushFantasyTx(
  manager: FantasyManagerDbRecord,
  tx: Omit<FantasyTxDbRecord, 'id' | 'created_at'>,
): void {
  manager.transactions.unshift({
    ...tx,
    id: `ftx-${crypto.randomUUID()}`,
    created_at: new Date().toISOString(),
  });
  if (manager.transactions.length > FANTASY_MAX_TRANSACTIONS) {
    manager.transactions = manager.transactions.slice(0, FANTASY_MAX_TRANSACTIONS);
  }
}

export interface PendingEarningsSummary {
  total_pending_pts: number;
  total_pending_coins: number;
  self_pending_pts: number;
  captain_bonus_coins: number;
  chemistry_matches: number;
  chemistry_bonus_pts: number;
  per_slot: Array<{
    slot_id: string;
    student_id: string;
    pending_raw_pts: number;
    pending_effective_pts: number;
    is_captain: boolean;
    chemistry_match: boolean;
  }>;
}

export function computePendingEarnings(
  manager: FantasyManagerDbRecord,
  marketMap: Map<string, FantasyPlayerMarketItem>,
): PendingEarningsSummary {
  let squadPts = 0;
  let captainHasGain = false;
  let chemistryMatches = 0;
  const per_slot: PendingEarningsSummary['per_slot'] = [];

  for (const slot of manager.slots) {
    const player = marketMap.get(slot.student_id);
    if (!player) {
      per_slot.push({
        slot_id: slot.slot_id,
        student_id: slot.student_id,
        pending_raw_pts: 0,
        pending_effective_pts: 0,
        is_captain: manager.captain_id === slot.student_id,
        chemistry_match: false,
      });
      continue;
    }
    const isCaptain = manager.captain_id === slot.student_id;
    const chemMatch = player.position === slot.slot_role;
    if (chemMatch) chemistryMatches += 1;
    const rawDelta = Math.max(0, player.fantasy_pts - (slot.signed_pts_baseline || 0));
    const effective = isCaptain ? rawDelta * 2 : rawDelta;
    if (isCaptain && rawDelta > 0) captainHasGain = true;
    squadPts += effective;
    per_slot.push({
      slot_id: slot.slot_id,
      student_id: slot.student_id,
      pending_raw_pts: rawDelta,
      pending_effective_pts: effective,
      is_captain: isCaptain,
      chemistry_match: chemMatch,
    });
  }

  const ownPlayer = marketMap.get(manager.manager_id);
  const selfPendingPts = ownPlayer
    ? Math.max(0, ownPlayer.fantasy_pts - (manager.own_claimed_pts || 0))
    : 0;

  const basePts = squadPts + selfPendingPts;
  // +2% bonus per position-matched player (up to +10% for full 5/5 chemistry!)
  const chemBonusPts = basePts > 0 && chemistryMatches > 0 ? Math.round(basePts * (chemistryMatches * 0.02)) : 0;
  const total_pending_pts = basePts + chemBonusPts;
  const captain_bonus_coins = captainHasGain ? FANTASY_CAPTAIN_CLAIM_BONUS_COINS : 0;
  const total_pending_coins = total_pending_pts * FANTASY_COINS_PER_PT + captain_bonus_coins;

  return {
    total_pending_pts,
    total_pending_coins,
    self_pending_pts: selfPendingPts,
    captain_bonus_coins,
    chemistry_matches: chemistryMatches,
    chemistry_bonus_pts: chemBonusPts,
    per_slot,
  };
}

export function buildFantasyManagerView(
  manager: FantasyManagerDbRecord,
  managerUser: StoredUser | undefined,
  marketMap: Map<string, FantasyPlayerMarketItem>,
) {
  const pending = computePendingEarnings(manager, marketMap);
  const pendingBySlot = new Map(pending.per_slot.map((p) => [p.slot_id, p]));

  const slots = manager.slots.map((slot) => {
    const player = marketMap.get(slot.student_id) || null;
    const pInfo = pendingBySlot.get(slot.slot_id);
    const currentValue = player ? player.market_value : slot.signed_price;
    return {
      ...slot,
      current_value: currentValue,
      profit_coins: currentValue - slot.signed_price,
      is_captain: manager.captain_id === slot.student_id,
      is_vice_captain: manager.vice_captain_id === slot.student_id,
      chemistry_match: Boolean(player && player.position === slot.slot_role),
      pending_raw_pts: pInfo?.pending_raw_pts || 0,
      pending_effective_pts: pInfo?.pending_effective_pts || 0,
      player,
    };
  });

  const squad_value = slots.reduce((sum, s) => sum + s.current_value, 0);
  const captainPlayer = manager.captain_id ? marketMap.get(manager.captain_id) || null : null;

  return {
    id: manager.id,
    manager_id: manager.manager_id,
    manager_name: managerUser?.full_name || 'Student',
    manager_avatar_url: managerUser?.avatar_url || null,
    school_id: manager.school_id ?? null,
    team_name: manager.team_name,
    coins: manager.coins,
    squad_value,
    net_worth: manager.coins + squad_value,
    total_fantasy_pts: manager.total_fantasy_pts,
    division: computeFantasyDivision(manager.total_fantasy_pts),
    squad_ready_bonus_claimed: manager.squad_ready_bonus_claimed,
    captain_id: manager.captain_id,
    captain_name: captainPlayer?.full_name || null,
    vice_captain_id: manager.vice_captain_id,
    slots,
    pending,
    transactions: manager.transactions || [],
    last_claimed_at: manager.last_claimed_at || null,
    updated_at: manager.updated_at,
  };
}
