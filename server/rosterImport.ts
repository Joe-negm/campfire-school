import * as XLSX from 'xlsx';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { getDb } from './store.ts';

export interface ParsedRosterEntry {
  full_name: string;
  class_name?: string;
  year_group?: string;
  gender?: 'male' | 'female';
  username?: string;
  email?: string;
  password?: string;
  staff_title?: string;
  subjects?: string[];
  department?: string;
}

export function normalizeStudentGender(raw: unknown): 'male' | 'female' | null {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return null;
  if (
    s === 'm' ||
    s === 'male' ||
    s === 'boy' ||
    s === 'b' ||
    s === 'he' ||
    s === 'ذكر' ||
    s === 'ولد' ||
    s === 'بنين' ||
    s === 'طالب'
  ) {
    return 'male';
  }
  if (
    s === 'f' ||
    s === 'female' ||
    s === 'girl' ||
    s === 'g' ||
    s === 'she' ||
    s === 'أنثى' ||
    s === 'انثى' ||
    s === 'بنت' ||
    s === 'بنات' ||
    s === 'طالبة'
  ) {
    return 'female';
  }
  return null;
}

const ARABIC_TO_LATIN_MAP: Record<string, string> = {
  ا: 'a',
  أ: 'a',
  إ: 'i',
  آ: 'a',
  ٱ: 'a',
  ب: 'b',
  ت: 't',
  ث: 'th',
  ج: 'g',
  ح: 'h',
  خ: 'kh',
  د: 'd',
  ذ: 'dh',
  ر: 'r',
  ز: 'z',
  س: 's',
  ش: 'sh',
  ص: 's',
  ض: 'd',
  ط: 't',
  ظ: 'z',
  ع: 'a',
  غ: 'gh',
  ف: 'f',
  ق: 'q',
  ك: 'k',
  ل: 'l',
  م: 'm',
  ن: 'n',
  ه: 'h',
  ة: 'a',
  و: 'w',
  ؤ: 'o',
  ي: 'y',
  ى: 'a',
  ئ: 'y',
  ء: '',
};

export function transliterateToAsciiSlug(raw: string): string {
  const withoutDiacritics = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\u064B-\u065F\u0670\u0640]/g, '');

  let out = '';
  for (const ch of withoutDiacritics) {
    if (ch in ARABIC_TO_LATIN_MAP) {
      out += ARABIC_TO_LATIN_MAP[ch];
    } else {
      out += ch;
    }
  }
  return out.toLowerCase();
}

const HONORIFIC_PREFIXES = new Set(['dr', 'mr', 'mrs', 'ms', 'miss', 'prof', 'eng', 'ustadh', 'sir']);

export function buildSchoolInitials(schoolName?: string | null): string {
  const cleaned = transliterateToAsciiSlug(schoolName || '')
    .replace(/['’]s\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'cf';
  if (words.length === 1) {
    const single = words[0];
    return single.length <= 4 ? single : single.slice(0, 3);
  }
  const initials = words
    .map((w) => w[0])
    .join('')
    .slice(0, 12);
  return initials || 'cf';
}

export function buildSchoolEmailDomain(schoolName?: string | null): string {
  return `${buildSchoolInitials(schoolName)}.com`;
}

export function sanitizeLoginHandle(raw: string): string {
  return transliterateToAsciiSlug(raw)
    .trim()
    .replace(/\s+/g, '.')
    .replace(/[^a-z0-9_.@-]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+|\.+$/g, '');
}

export function generateSchoolDomainUsername(
  fullName: string,
  schoolName?: string | null,
  usedIdentifiers?: Set<string>,
  fallbackPrefix = 'user',
): string {
  const domain = buildSchoolEmailDomain(schoolName);
  const rawWords = transliterateToAsciiSlug(fullName)
    .split(/[^a-z0-9]+/)
    .map((w) => w.trim())
    .filter(Boolean);
  const words =
    rawWords.length >= 2 && HONORIFIC_PREFIXES.has(rawWords[0])
      ? rawWords.slice(1)
      : rawWords;

  const first = words[0] || fallbackPrefix;
  const surname = words.length > 1 ? words[words.length - 1] : '';
  const localBase = surname ? `${first}.${surname}` : first;

  const db = getDb();
  const taken = new Set<string>();
  for (const u of db.users) {
    if (u.username) taken.add(u.username.trim().toLowerCase());
    if (u.email) taken.add(u.email.trim().toLowerCase());
  }
  if (usedIdentifiers) {
    for (const id of usedIdentifiers) {
      taken.add(id.trim().toLowerCase());
    }
  }

  let candidate = `${localBase}@${domain}`;
  let suffix = 2;
  while (taken.has(candidate)) {
    candidate = `${localBase}.${suffix}@${domain}`;
    suffix += 1;
  }
  if (usedIdentifiers) {
    usedIdentifiers.add(candidate);
  }
  return candidate;
}

function splitSubjectTokens(raw: string): string[] {
  return raw
    .split(/[,;|/&]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
}

function parseTableMatrix(rows: string[][], targetRole: 'student' | 'teacher'): ParsedRosterEntry[] {
  const cleanedRows = rows
    .map((r) => r.map((c) => String(c ?? '').trim()))
    .filter((r) => r.some(Boolean));

  if (cleanedRows.length === 0) return [];

  const headerNorm = (v: string) => v.toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ').trim();
  const firstRowJoined = cleanedRows[0].map(headerNorm).join(' | ');
  const looksLikeHeader =
    /(?:name|student|teacher|staff|email|username|class|grade|year|subject|role|title|password|الاسم|الطالب|المعلم|الفصل|المادة|البريد|المستخدم)/.test(
      firstRowJoined,
    );

  const headerCols = looksLikeHeader ? cleanedRows[0].map(headerNorm) : [];
  const dataRows = looksLikeHeader ? cleanedRows.slice(1) : cleanedRows;

  const findColIdx = (patterns: RegExp[]): number => {
    for (let i = 0; i < headerCols.length; i++) {
      if (patterns.some((p) => p.test(headerCols[i]))) return i;
    }
    return -1;
  };

  const nameIdx = findColIdx([/full\s*name/, /student\s*name/, /teacher\s*name/, /^name$/, /الاسم/, /اسم/]);
  const firstIdx = findColIdx([/first\s*name/, /الاسم\s*الأول/]);
  const lastIdx = findColIdx([/last\s*name/, /surname/, /family/, /اللقب/, /العائلة/]);
  const classIdx = findColIdx([/class/, /section/, /room/, /الفصل/, /الصف/]);
  const yearIdx = findColIdx([/year/, /grade/, /stage/, /level/, /المرحلة/]);
  const genderIdx = findColIdx([/gender/, /sex/, /boy.*girl/, /الجنس/, /النوع/]);
  const emailIdx = findColIdx([/email/, /mail/, /البريد/]);
  const userIdx = findColIdx([/username/, /user\s*id/, /login/, /اسم\s*المستخدم/]);
  const passIdx = findColIdx([/password/, /passcode/, /pin/, /كلمة\s*المرور/]);
  const titleIdx = findColIdx([/title/, /position/, /role/, /المسمى/, /الوظيفة/]);
  const subjectIdx = findColIdx([/subject/, /course/, /specialty/, /المادة/, /التخصص/]);
  const deptIdx = findColIdx([/department/, /dept/, /القسم/]);

  const results: ParsedRosterEntry[] = [];
  const seenNames = new Set<string>();

  for (const row of dataRows) {
    let fullName = '';
    if (nameIdx >= 0 && row[nameIdx]) {
      fullName = row[nameIdx];
    } else if (firstIdx >= 0 || lastIdx >= 0) {
      fullName = [firstIdx >= 0 ? row[firstIdx] : '', lastIdx >= 0 ? row[lastIdx] : '']
        .filter(Boolean)
        .join(' ')
        .trim();
    } else {
      // Fallback: pick first non-numeric cell that is not an email/index
      const candidate = row.find(
        (c) =>
          c.length >= 2 &&
          !/^\d+$/.test(c) &&
          !/@/.test(c) &&
          !/^(mr|mrs|ms|dr|prof)\.?$/i.test(c),
      );
      fullName = candidate || '';
    }

    fullName = fullName.replace(/\s+/g, ' ').trim();
    if (!fullName || fullName.length < 2) continue;
    if (/^(full\s*name|student\s*name|teacher\s*name|name|الاسم)$/i.test(fullName)) continue;

    // Avoid duplicate exact lines in noisy PDFs if single column
    const email = emailIdx >= 0 ? row[emailIdx] : row.find((c) => /@/.test(c)) || '';
    const username = userIdx >= 0 ? row[userIdx] : '';
    const dedupKey = `${fullName.toLowerCase()}|${(email || username).toLowerCase()}`;
    if (seenNames.has(dedupKey)) continue;
    seenNames.add(dedupKey);

    const entry: ParsedRosterEntry = {
      full_name: fullName,
    };

    if (classIdx >= 0 && row[classIdx]) entry.class_name = row[classIdx];
    if (yearIdx >= 0 && row[yearIdx]) entry.year_group = row[yearIdx];
    if (genderIdx >= 0 && row[genderIdx]) {
      const normalizedGender = normalizeStudentGender(row[genderIdx]);
      if (normalizedGender) entry.gender = normalizedGender;
    }
    if (email) entry.email = email.trim().toLowerCase();
    if (username) entry.username = username.trim().toLowerCase();
    if (passIdx >= 0 && row[passIdx]) entry.password = row[passIdx].trim();

    if (targetRole === 'teacher') {
      if (titleIdx >= 0 && row[titleIdx]) entry.staff_title = row[titleIdx];
      if (subjectIdx >= 0 && row[subjectIdx]) entry.subjects = splitSubjectTokens(row[subjectIdx]);
      if (deptIdx >= 0 && row[deptIdx]) entry.department = row[deptIdx];
    }

    results.push(entry);
  }

  return results;
}

export function parseSpreadsheetRoster(buffer: Buffer, targetRole: 'student' | 'teacher'): ParsedRosterEntry[] {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) return [];
  const sheet = wb.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json<(string | number | boolean | null)[]>(sheet, {
    header: 1,
    defval: '',
  }) as unknown[][];
  const stringRows = rows.map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '').trim()) : []));
  return parseTableMatrix(stringRows, targetRole);
}

interface PdfTextItem {
  str: string;
  x: number;
  y: number;
}

export async function extractPdfTableRows(buffer: Buffer): Promise<{ rows: string[][]; rawText: string }> {
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useWorkerFetch: false,
  });
  const doc = await loadingTask.promise;
  const allRows: string[][] = [];
  const pageTexts: string[] = [];

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const items: PdfTextItem[] = [];

    for (const raw of content.items as Array<{ str?: string; transform?: number[] }>) {
      const s = String(raw?.str ?? '').trim();
      if (!s) continue;
      const tr = Array.isArray(raw.transform) ? raw.transform : [1, 0, 0, 1, 0, 0];
      items.push({ str: s, x: Number(tr[4] ?? 0), y: Number(tr[5] ?? 0) });
    }

    // Group items into horizontal lines using y tolerance
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines: PdfTextItem[][] = [];
    for (const it of items) {
      const existing = lines.find((line) => Math.abs(line[0].y - it.y) <= 4.5);
      if (existing) {
        existing.push(it);
      } else {
        lines.push([it]);
      }
    }

    for (const line of lines) {
      line.sort((a, b) => a.x - b.x);
      // Merge adjacent tokens within the same column cell, split when horizontal gap > 14pt
      const cells: string[] = [];
      let current = line[0].str;
      let prevX = line[0].x;
      for (let i = 1; i < line.length; i++) {
        const gap = line[i].x - prevX;
        if (gap > 22) {
          cells.push(current.trim());
          current = line[i].str;
        } else {
          current += ` ${line[i].str}`;
        }
        prevX = line[i].x;
      }
      if (current.trim()) cells.push(current.trim());
      if (cells.length > 0) {
        allRows.push(cells);
        pageTexts.push(cells.join(' | '));
      }
    }
  }

  return { rows: allRows, rawText: pageTexts.join('\n') };
}

export async function parsePdfRoster(buffer: Buffer, targetRole: 'student' | 'teacher'): Promise<ParsedRosterEntry[]> {
  const { rows } = await extractPdfTableRows(buffer);
  const direct = parseTableMatrix(rows, targetRole);
  if (direct.length > 0) {
    return direct;
  }

  // Fallback for single-column line lists (e.g., "1. Ahmad Ali - Mathematics" or "Sara Hassan, Grade 5")
  const fallback: ParsedRosterEntry[] = [];
  for (const row of rows) {
    const line = row.join(' ').trim();
    if (!line || line.length < 3) continue;
    const cleaned = line.replace(/^\d+[.)\-:\s]+/, '').trim();
    if (!cleaned || /^(page\s+\d+|list|roster|school|teachers|students)/i.test(cleaned)) continue;
    const emailMatch = cleaned.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    const email = emailMatch ? emailMatch[0].toLowerCase() : undefined;
    const withoutEmail = email ? cleaned.replace(emailMatch![0], '').trim() : cleaned;
    const parts = withoutEmail.split(/\s*[-–|,]\s*/).map((s) => s.trim()).filter(Boolean);
    const fullName = parts[0] || '';
    if (fullName.length < 2 || /^\d+$/.test(fullName)) continue;

    const entry: ParsedRosterEntry = {
      full_name: fullName,
      ...(email ? { email } : {}),
    };
    if (targetRole === 'teacher' && parts[1]) {
      entry.subjects = splitSubjectTokens(parts[1]);
    } else if (targetRole === 'student' && parts[1]) {
      entry.class_name = parts[1];
    }
    fallback.push(entry);
  }

  return fallback;
}
