import zlib from 'node:zlib';
import * as XLSX from 'xlsx';
import {
  extractScheduleSlotsWithAi,
  hasAnyAiProviderConfigured,
} from './ai.ts';
import type { DayOfWeek } from './store.ts';

export interface ParsedScheduleSlotCandidate {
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

export interface ScheduleParseContext {
  className: string;
  subjects: Array<{ id: string; name: string }>;
  teachers: Array<{ id: string; full_name: string }>;
  language?: 'ar' | 'en';
}

const VALID_DAYS: DayOfWeek[] = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const DAY_ALIASES: Array<[RegExp, DayOfWeek]> = [
  [/^(?:sun|sunday|الأحد|الاحد|أحد|احد)$/i, 'Sunday'],
  [/^(?:mon|monday|الإثنين|الاثنين|إثنين|اثنين)$/i, 'Monday'],
  [/^(?:tue|tues|tuesday|الثلاثاء|ثلاثاء)$/i, 'Tuesday'],
  [/^(?:wed|weds|wednesday|الأربعاء|الاربعاء|أربعاء|اربعاء)$/i, 'Wednesday'],
  [/^(?:thu|thur|thurs|thursday|الخميس|خميس)$/i, 'Thursday'],
  [/^(?:fri|friday|الجمعة|الجمعه|جمعة|جمعه)$/i, 'Friday'],
  [/^(?:sat|saturday|السبت|سبت)$/i, 'Saturday'],
];

const SUBJECT_BILINGUAL_SYNONYMS: Array<[string[], string[]]> = [
  [['math', 'maths', 'mathematics', 'algebra', 'geometry', 'رياضيات', 'الرياضيات', 'حساب'], ['math', 'رياضيات']],
  [['science', 'sciences', 'physics', 'chemistry', 'biology', 'علوم', 'العلوم', 'فيزياء', 'كيمياء', 'أحياء'], ['science', 'علوم']],
  [['english', 'ela', 'esl', 'literacy', 'انجليزي', 'إنجليزي', 'لغة إنجليزية', 'اللغة الإنجليزية', 'اللغة الانجليزية'], ['english', 'إنجليزي', 'انجليزي']],
  [['arabic', 'عربي', 'لغة عربية', 'اللغة العربية'], ['arabic', 'عربي', 'العربية']],
  [['islamic', 'religion', 'quran', 'islamic studies', 'تربية إسلامية', 'تربية اسلامية', 'دين', 'قرآن'], ['islamic', 'إسلامية', 'اسلامية']],
  [['social', 'social studies', 'history', 'geography', 'دراسات', 'دراسات اجتماعية', 'تاريخ', 'جغرافيا'], ['social', 'history', 'دراسات']],
  [['ict', 'computer', 'computing', 'cs', 'it', 'حاسب', 'حاسوب', 'كمبيوتر', 'تقنية'], ['computer', 'ict', 'حاسب']],
  [['french', 'français', 'فرنسي', 'فرنسية', 'لغة فرنسية'], ['french', 'فرنس']],
  [['art', 'arts', 'drawing', 'فنية', 'تربية فنية', 'رسم'], ['art', 'فنية', 'رسم']],
  [['pe', 'p.e', 'physical education', 'sport', 'sports', 'رياضة', 'تربية رياضية', 'بدنية'], ['physical', 'pe', 'بدنية', 'رياضية']],
];

function normalizeDigits(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function normalizeLookup(raw: string): string {
  return normalizeDigits(raw)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\b(?:mr|mrs|ms|miss|dr|prof|teacher|ustadh|ustadha)\.?\s+/gi, '')
    .replace(/^(?:أ\.|ا\.|أ\/|م\.|د\.|أستاذة|أستاذ|استاذة|استاذ|معلم|معلمة)\s+/gi, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeDayOfWeek(raw?: string | null): DayOfWeek | null {
  const cleaned = normalizeDigits(String(raw || ''))
    .replace(/[:\-–—()\[\]]/g, ' ')
    .trim();
  if (!cleaned) return null;

  for (const [rx, day] of DAY_ALIASES) {
    if (rx.test(cleaned)) return day;
  }

  const tokens = cleaned.split(/\s+/);
  for (const tok of tokens) {
    for (const [rx, day] of DAY_ALIASES) {
      if (rx.test(tok)) return day;
    }
  }
  return null;
}

function formatHm(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, totalMinutes));
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function parseSingleClockTime(raw: string, assumePmIfSmall = false): number | null {
  const s = normalizeDigits(raw).trim();
  const m = /(\d{1,2})[:.](\d{2})(?:\s*(am|pm|ص|صباحا|صباحاً|م|مساء|مساءً))?/i.exec(s);
  if (!m) return null;
  let hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh > 23 || mm > 59) return null;
  const suffix = (m[3] || '').toLowerCase();
  if (suffix === 'pm' || suffix.startsWith('م')) {
    if (hh < 12) hh += 12;
  } else if (suffix === 'am' || suffix.startsWith('ص')) {
    if (hh === 12) hh = 0;
  } else if (assumePmIfSmall && hh >= 1 && hh <= 6) {
    hh += 12;
  }
  return hh * 60 + mm;
}

export function parseTimeRange(raw?: string | null): { start_time: string; end_time: string } | null {
  const s = normalizeDigits(String(raw || '')).trim();
  if (!s) return null;
  const rx = /(\d{1,2}[:.]\d{2}(?:\s*(?:am|pm|ص|صباحا|صباحاً|م|مساء|مساءً))?)\s*(?:-|–|—|to|إلى|الى|~|\/)\s*(\d{1,2}[:.]\d{2}(?:\s*(?:am|pm|ص|صباحا|صباحاً|م|مساء|مساءً))?)/i;
  const match = rx.exec(s);
  if (match) {
    let startMin = parseSingleClockTime(match[1], true);
    let endMin = parseSingleClockTime(match[2], true);
    if (startMin === null || endMin === null) return null;
    if (endMin <= startMin && endMin < 12 * 60) {
      endMin += 12 * 60;
    }
    if (endMin <= startMin) return null;
    return { start_time: formatHm(startMin), end_time: formatHm(endMin) };
  }
  const single = parseSingleClockTime(s, true);
  if (single !== null) {
    return { start_time: formatHm(single), end_time: formatHm(single + 45) };
  }
  return null;
}

function isBreakOrEmptyLabel(raw: string): boolean {
  const s = normalizeLookup(raw);
  if (!s) return true;
  return /^(?:break|recess|lunch|free|empty|holiday|off|none|n a|فسحة|فسحه|استراحة|استراحه|راحة|راحه|غداء|فراغ|-)$/i.test(
    s,
  );
}

export function matchSubject(
  rawSubject: string,
  subjects: Array<{ id: string; name: string }>,
): { subject_id: string | null; subject_label: string } {
  const cleaned = rawSubject.trim();
  if (!cleaned) return { subject_id: null, subject_label: 'General' };
  const norm = normalizeLookup(cleaned);

  // 1. Exact or normalized match
  for (const sub of subjects) {
    const subNorm = normalizeLookup(sub.name);
    if (subNorm === norm) {
      return { subject_id: sub.id, subject_label: sub.name };
    }
  }

  // 2. Substring match
  for (const sub of subjects) {
    const subNorm = normalizeLookup(sub.name);
    if (subNorm.length >= 3 && (norm.includes(subNorm) || subNorm.includes(norm))) {
      return { subject_id: sub.id, subject_label: sub.name };
    }
  }

  // 3. Bilingual synonym match
  for (const [keywords, targetHints] of SUBJECT_BILINGUAL_SYNONYMS) {
    if (
      keywords.some((kw) => {
        const k = normalizeLookup(kw);
        return k.length > 0 && (norm === k || norm.includes(k));
      })
    ) {
      const hit = subjects.find((sub) => {
        const subNorm = normalizeLookup(sub.name);
        return targetHints.some((h) => {
          const hn = normalizeLookup(h);
          return hn.length > 0 && subNorm.includes(hn);
        });
      });
      if (hit) {
        return { subject_id: hit.id, subject_label: hit.name };
      }
    }
  }

  return { subject_id: null, subject_label: cleaned.slice(0, 80) };
}

export function matchTeacher(
  rawTeacher: string | undefined | null,
  teachers: Array<{ id: string; full_name: string }>,
): { teacher_id: string | null; teacher_name: string } {
  const cleaned = String(rawTeacher || '').trim();
  if (!cleaned) return { teacher_id: null, teacher_name: '' };
  const norm = normalizeLookup(cleaned);
  if (!norm) return { teacher_id: null, teacher_name: '' };

  for (const t of teachers) {
    if (normalizeLookup(t.full_name) === norm) {
      return { teacher_id: t.id, teacher_name: t.full_name };
    }
  }
  for (const t of teachers) {
    const tNorm = normalizeLookup(t.full_name);
    if (tNorm.length >= 3 && (norm.includes(tNorm) || tNorm.includes(norm))) {
      return { teacher_id: t.id, teacher_name: t.full_name };
    }
  }
  // Match by two+ shared name tokens or distinct first/last token
  const tokens = norm.split(' ').filter((w) => w.length >= 3);
  if (tokens.length > 0) {
    let bestTeacher: { id: string; full_name: string } | null = null;
    let bestScore = 0;
    for (const t of teachers) {
      const tTokens = normalizeLookup(t.full_name).split(' ').filter((w) => w.length >= 3);
      const overlap = tokens.filter((w) => tTokens.includes(w)).length;
      if (overlap > bestScore) {
        bestScore = overlap;
        bestTeacher = t;
      }
    }
    if (bestTeacher && (bestScore >= 2 || (tokens.length === 1 && bestScore === 1))) {
      return { teacher_id: bestTeacher.id, teacher_name: bestTeacher.full_name };
    }
  }

  return { teacher_id: null, teacher_name: cleaned.slice(0, 80) };
}

function parseCellDetails(
  cellText: string,
  ctx: ScheduleParseContext,
): {
  subject_id: string | null;
  subject_label: string;
  teacher_id: string | null;
  teacher_name: string;
  room: string;
  notes: string;
} | null {
  const raw = cellText.trim();
  if (!raw || isBreakOrEmptyLabel(raw)) return null;

  // Split by newlines, pipe, slash, or dash separators
  const parts = raw
    .split(/\r?\n|\s+[|•]\s+|\s+[-–—]\s+|\s*\/\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  let room = '';
  const remainingParts: string[] = [];
  for (const part of parts) {
    if (/^(?:room|rm|lab|hall|قاعة|قاعه|فصل|معمل|مختبر)\b/i.test(part)) {
      room = room ? `${room}, ${part}` : part;
      continue;
    }
    // Check parenthesized room like "Math (Lab 1)" or teacher "Math (Mr. Ali)"
    const paren = /^(.+?)\s*\(([^)]+)\)\s*$/.exec(part);
    if (paren) {
      remainingParts.push(paren[1].trim());
      const inside = paren[2].trim();
      if (/^(?:room|rm|lab|hall|قاعة|قاعه|معمل|مختبر|\d{2,4})$/i.test(inside) || /\broom\b|\blab\b/i.test(inside)) {
        room = room ? `${room}, ${inside}` : inside;
      } else {
        remainingParts.push(inside);
      }
    } else {
      remainingParts.push(part);
    }
  }

  if (remainingParts.length === 0) return null;

  let matchedSub = matchSubject(remainingParts[0], ctx.subjects);
  let teacherCandidate = '';
  const noteParts: string[] = [];

  for (let i = 0; i < remainingParts.length; i++) {
    const p = remainingParts[i];
    if (i === 0) {
      // If first token wasn't matched as subject, also check if any other token matches a known subject
      if (!matchedSub.subject_id && remainingParts.length > 1) {
        const tHit = matchTeacher(p, ctx.teachers);
        if (tHit.teacher_id) {
          teacherCandidate = p;
          const nextSub = matchSubject(remainingParts[1], ctx.subjects);
          matchedSub = nextSub;
          remainingParts[1] = '';
          continue;
        }
      }
      continue;
    }
    if (!p) continue;
    const tHit = matchTeacher(p, ctx.teachers);
    if (tHit.teacher_id || /^(?:mr|mrs|ms|miss|dr|أ\.|ا\.|أستاذ|معلم)/i.test(p)) {
      if (!teacherCandidate) teacherCandidate = p;
      else noteParts.push(p);
    } else if (!room && /\d/.test(p) && p.length <= 16) {
      room = p;
    } else if (!teacherCandidate && remainingParts.length === 2) {
      teacherCandidate = p;
    } else {
      noteParts.push(p);
    }
  }

  const teacherMatch = matchTeacher(teacherCandidate, ctx.teachers);
  if (isBreakOrEmptyLabel(matchedSub.subject_label)) return null;

  return {
    subject_id: matchedSub.subject_id,
    subject_label: matchedSub.subject_label,
    teacher_id: teacherMatch.teacher_id,
    teacher_name: teacherMatch.teacher_name,
    room: room.slice(0, 60),
    notes: noteParts.join(' · ').slice(0, 160),
  };
}

function sheetToGridWithMerges(sheet: XLSX.WorkSheet): string[][] {
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: false,
    defval: '',
  });
  const grid = rows.map((row) =>
    (Array.isArray(row) ? row : []).map((cell) => String(cell ?? '').trim()),
  );
  const merges = sheet['!merges'] || [];
  for (const merge of merges) {
    const topVal = grid[merge.s.r]?.[merge.s.c] || '';
    if (!topVal) continue;
    for (let r = merge.s.r; r <= merge.e.r; r++) {
      if (!grid[r]) grid[r] = [];
      for (let c = merge.s.c; c <= merge.e.c; c++) {
        if (!grid[r][c]) {
          grid[r][c] = topVal;
        }
      }
    }
  }
  return grid.filter((r) => r.some((cell) => cell.length > 0));
}

function tryDeterministicExcelParse(
  grid: string[][],
  ctx: ScheduleParseContext,
): ParsedScheduleSlotCandidate[] {
  if (grid.length < 2) return [];
  const results: ParsedScheduleSlotCandidate[] = [];

  // 1. Try Layout A: Row-based list (Day | Time/Start | End | Subject | Teacher | Room)
  for (let r = 0; r < Math.min(grid.length, 6); r++) {
    const row = grid[r].map((c) => normalizeLookup(c));
    const dayCol = row.findIndex((c) => /^(?:day|weekday|day of week|اليوم|يوم)$/.test(c));
    const subCol = row.findIndex((c) => /^(?:subject|course|lesson|class|الماده|ماده|الحصه|حصه|المقرر)$/.test(c));
    const timeCol = row.findIndex((c) => /^(?:time|period|slot|hours|الوقت|التوقيت|الفتره|فتره|الحصه)$/.test(c));
    const startCol = row.findIndex((c) => /^(?:start|start time|from|من|بدايه|البدايه)$/.test(c));
    const endCol = row.findIndex((c) => /^(?:end|end time|to|الي|نهايه|النهايه)$/.test(c));
    if (dayCol >= 0 && subCol >= 0 && (timeCol >= 0 || (startCol >= 0 && endCol >= 0))) {
      const teacherCol = row.findIndex((c) =>
        /^(?:teacher|staff|instructor|المعلم|المعلمه|معلم|معلمه|المدرس|المدرسه|استاذ|استاذه)$/.test(c),
      );
      const roomCol = row.findIndex((c) =>
        /^(?:room|lab|location|قاعه|القاعه|الفصل|فصل|المعمل|معمل|مختبر)$/.test(c),
      );
      const notesCol = row.findIndex((c) => /^(?:notes|note|details|ملاحظات|ملاحظه)$/.test(c));

      for (let i = r + 1; i < grid.length; i++) {
        const line = grid[i];
        const day = normalizeDayOfWeek(line[dayCol]);
        if (!day) continue;
        const timeRange =
          startCol >= 0 && endCol >= 0
            ? parseTimeRange(`${line[startCol] || ''} - ${line[endCol] || ''}`)
            : parseTimeRange(line[timeCol] || '');
        if (!timeRange) continue;
        const rawSub = String(line[subCol] || '').trim();
        if (!rawSub || isBreakOrEmptyLabel(rawSub)) continue;

        const details = parseCellDetails(rawSub, ctx) || {
          ...matchSubject(rawSub, ctx.subjects),
          teacher_id: null,
          teacher_name: '',
          room: '',
          notes: '',
        };
        const explicitTeacher = teacherCol >= 0 ? String(line[teacherCol] || '').trim() : '';
        const teacherResolved = explicitTeacher
          ? matchTeacher(explicitTeacher, ctx.teachers)
          : { teacher_id: details.teacher_id, teacher_name: details.teacher_name };

        results.push({
          day_of_week: day,
          start_time: timeRange.start_time,
          end_time: timeRange.end_time,
          subject_id: details.subject_id,
          subject_label: details.subject_label,
          teacher_id: teacherResolved.teacher_id,
          teacher_name: teacherResolved.teacher_name,
          room: (roomCol >= 0 ? String(line[roomCol] || '').trim() : details.room).slice(0, 60),
          notes: (notesCol >= 0 ? String(line[notesCol] || '').trim() : details.notes).slice(0, 160),
        });
      }
      if (results.length > 0) return results;
    }
  }

  // 2. Try Layout B: Times as Columns (Header row has >= 2 time ranges), Days as Rows
  for (let r = 0; r < Math.min(grid.length, 6); r++) {
    if (normalizeDayOfWeek(grid[r][0])) continue;
    const timeCols: Array<{ col: number; start_time: string; end_time: string }> = [];
    for (let c = 0; c < grid[r].length; c++) {
      const combined = grid[r + 1] && !normalizeDayOfWeek(grid[r + 1][0])
        ? `${grid[r][c]} ${grid[r + 1][c]}`
        : grid[r][c];
      const tr = parseTimeRange(grid[r][c]) || parseTimeRange(combined);
      if (tr) timeCols.push({ col: c, ...tr });
    }
    if (timeCols.length >= 2) {
      for (let i = r + 1; i < grid.length; i++) {
        let day: DayOfWeek | null = null;
        for (let c = 0; c < Math.min(2, grid[i].length); c++) {
          day = normalizeDayOfWeek(grid[i][c]);
          if (day) break;
        }
        if (!day) continue;
        for (const tc of timeCols) {
          const cell = grid[i][tc.col] || '';
          const parsed = parseCellDetails(cell, ctx);
          if (!parsed) continue;
          results.push({
            day_of_week: day,
            start_time: tc.start_time,
            end_time: tc.end_time,
            ...parsed,
          });
        }
      }
      if (results.length > 0) return results;
    }
  }

  // 3. Try Layout C: Days as Columns (Header row has >= 2 Day names), Times as Rows
  for (let r = 0; r < Math.min(grid.length, 6); r++) {
    const dayCols: Array<{ col: number; day: DayOfWeek }> = [];
    for (let c = 0; c < grid[r].length; c++) {
      const d = normalizeDayOfWeek(grid[r][c]);
      if (d) dayCols.push({ col: c, day: d });
    }
    if (dayCols.length >= 2) {
      for (let i = r + 1; i < grid.length; i++) {
        let tr: { start_time: string; end_time: string } | null = null;
        for (let c = 0; c < Math.min(2, grid[i].length); c++) {
          tr = parseTimeRange(grid[i][c]);
          if (tr) break;
        }
        if (!tr) continue;
        for (const dc of dayCols) {
          const cell = grid[i][dc.col] || '';
          const parsed = parseCellDetails(cell, ctx);
          if (!parsed) continue;
          results.push({
            day_of_week: dc.day,
            start_time: tr.start_time,
            end_time: tr.end_time,
            ...parsed,
          });
        }
      }
      if (results.length > 0) return results;
    }
  }

  return [];
}

function extractTextFromPdfBufferBestEffort(buffer: Buffer): string {
  const raw = buffer.toString('latin1');
  const chunks: string[] = [];

  const collectTextOperators = (src: string) => {
    const literalRx = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*(?:Tj|'|")/g;
    let m: RegExpExecArray | null;
    while ((m = literalRx.exec(src)) !== null) {
      const text = m[1]
        .replace(/\\n/g, ' ')
        .replace(/\\r/g, ' ')
        .replace(/\\t/g, ' ')
        .replace(/\\([()\\])/g, '$1')
        .trim();
      if (text) chunks.push(text);
    }
    const arrayRx = /\[([^\]]+)\]\s*TJ/g;
    while ((m = arrayRx.exec(src)) !== null) {
      const inner = m[1];
      const parts: string[] = [];
      const itemRx = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
      let im: RegExpExecArray | null;
      while ((im = itemRx.exec(inner)) !== null) {
        parts.push(im[1].replace(/\\([()\\])/g, '$1'));
      }
      const joined = parts.join('').trim();
      if (joined) chunks.push(joined);
    }
  };

  collectTextOperators(raw);

  // Also decompress FlateDecode streams when present
  const streamRx = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let sm: RegExpExecArray | null;
  let inspected = 0;
  while ((sm = streamRx.exec(raw)) !== null && inspected < 40) {
    inspected++;
    try {
      const streamBytes = Buffer.from(sm[1], 'latin1');
      const inflated = zlib.inflateSync(streamBytes).toString('utf8');
      collectTextOperators(inflated);
    } catch {
      // Non-flate or image stream
    }
  }

  return chunks.join('\n').slice(0, 14000);
}

function normalizeAiSlots(
  aiSlots: Array<{
    day_of_week: string;
    start_time: string;
    end_time: string;
    subject: string;
    teacher?: string;
    room?: string;
    notes?: string;
  }>,
  ctx: ScheduleParseContext,
): ParsedScheduleSlotCandidate[] {
  const out: ParsedScheduleSlotCandidate[] = [];
  for (const s of aiSlots) {
    const day = normalizeDayOfWeek(s.day_of_week) ||
      (VALID_DAYS.includes(s.day_of_week as DayOfWeek) ? (s.day_of_week as DayOfWeek) : null);
    if (!day) continue;
    const range = parseTimeRange(`${s.start_time || ''} - ${s.end_time || ''}`);
    if (!range) continue;
    const rawSubject = String(s.subject || '').trim();
    if (!rawSubject || isBreakOrEmptyLabel(rawSubject)) continue;

    const subMatch = matchSubject(rawSubject, ctx.subjects);
    const teacherMatch = matchTeacher(s.teacher, ctx.teachers);
    out.push({
      day_of_week: day,
      start_time: range.start_time,
      end_time: range.end_time,
      subject_id: subMatch.subject_id,
      subject_label: subMatch.subject_label,
      teacher_id: teacherMatch.teacher_id,
      teacher_name: teacherMatch.teacher_name,
      room: String(s.room || '').trim().slice(0, 60),
      notes: String(s.notes || '').trim().slice(0, 160),
    });
  }
  return out;
}

export async function parseClassScheduleUpload(opts: {
  buffer: Buffer;
  originalName: string;
  mimeType: string;
  ctx: ScheduleParseContext;
}): Promise<{
  slots: ParsedScheduleSlotCandidate[];
  source_kind: 'excel' | 'pdf';
  used_ai: boolean;
}> {
  const ext = (opts.originalName.split('.').pop() || '').toLowerCase();
  const isPdf = ext === 'pdf' || opts.mimeType === 'application/pdf';

  if (isPdf) {
    const extractedText = extractTextFromPdfBufferBestEffort(opts.buffer);
    const aiSlots = await extractScheduleSlotsWithAi({
      pdfBase64: opts.buffer.toString('base64'),
      tableText: extractedText.length >= 20 ? extractedText : undefined,
      className: opts.ctx.className,
      availableSubjects: opts.ctx.subjects,
      availableTeachers: opts.ctx.teachers,
      language: opts.ctx.language,
    });
    const normalized = normalizeAiSlots(aiSlots, opts.ctx);
    return { slots: normalized, source_kind: 'pdf', used_ai: true };
  }

  // Excel / CSV
  const wb = XLSX.read(opts.buffer, { type: 'buffer' });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) {
    return { slots: [], source_kind: 'excel', used_ai: false };
  }
  const sheet = wb.Sheets[firstSheetName];
  const grid = sheetToGridWithMerges(sheet);
  const deterministic = tryDeterministicExcelParse(grid, opts.ctx);
  if (deterministic.length > 0) {
    return { slots: deterministic, source_kind: 'excel', used_ai: false };
  }

  // Fallback to AI if spreadsheet layout is unusual
  const tableText = grid.map((row) => row.join(' | ')).join('\n');
  if (tableText.trim().length > 0 && hasAnyAiProviderConfigured()) {
    const aiSlots = await extractScheduleSlotsWithAi({
      tableText,
      className: opts.ctx.className,
      availableSubjects: opts.ctx.subjects,
      availableTeachers: opts.ctx.teachers,
      language: opts.ctx.language,
    });
    return {
      slots: normalizeAiSlots(aiSlots, opts.ctx),
      source_kind: 'excel',
      used_ai: true,
    };
  }

  return { slots: [], source_kind: 'excel', used_ai: false };
}
