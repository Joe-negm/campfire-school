import 'dotenv/config';
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import {
  checkSemanticAnswerWithAi,
  containsArabicText,
  generateReportComment,
  generateStudentHint,
  gradeStudentWork,
  hasAnyAiProviderConfigured,
} from './server/ai.ts';
import { deleteCloudAsset, downloadCloudAsset, uploadCloudAsset } from './server/cloudSync.ts';
import {
  DEMO_SCHOOL_ID,
  DEMO_SEED_VERSION,
  ensureDemoSchoolSeeded,
  getDemoCredentialsGrouped,
  isDemoSchoolPresent,
  removeDemoSchool,
} from './server/demoSeed.ts';
import {
  buildBrandedPushMessage,
  getOrCreateVapidKeys,
  resolveSchoolForPushRecipient,
  sendDevicePushToUsers,
} from './server/push.ts';
import {
  YEAR_GROUP_PRESETS,
  inferYearGroupPresetFromNames,
  mapYearGroupNameForPreset,
  resolveYearGroupPresetId,
  type YearGroupPresetId,
} from './server/yearGroupPresets.ts';
import {
  FANTASY_COINS_PER_PT,
  FANTASY_FORMATION_SLOTS,
  FANTASY_SQUAD_READY_BONUS_COINS,
  FANTASY_SQUAD_READY_BONUS_PTS,
  applyFantasyPenaltyForStudent,
  buildFantasyManagerView,
  computePendingEarnings,
  computeSchoolFantasyMarket,
  ensureFantasyManagersArray,
  ensurePointDeductionsArray,
  getOrCreateFantasyManager,
  pushFantasyTx,
} from './server/fantasyChampion.ts';
import {
  generateSchoolDomainUsername,
  normalizeStudentGender,
  parsePdfRoster,
  parseSpreadsheetRoster,
  sanitizeLoginHandle,
} from './server/rosterImport.ts';
import { parseClassScheduleUpload } from './server/scheduleImport.ts';
import { buildSchoolPwaIconPng, type SchoolIconVariant } from './server/schoolIcons.ts';
import {
  checkAnswerGroups,
  checkMatchAnswer,
  checkMcqAnswer,
  createPersistentSession,
  evaluateMatchAnswer,
  flushCloudSync,
  formatMatchSubmission,
  getDb,
  hasActiveSubscription,
  hashIdentifierForRestriction,
  hashPassword,
  initStore,
  isTeacherActive,
  maskIdentifierHint,
  parseNumericOrWordValue,
  revokeAllUserSessions,
  revokePersistentSession,
  saveDb,
  shuffleStrings,
  toPublicUser,
  verifyPassword,
  verifyPersistentSessionToken,
  type AttendanceStatus,
  type DayOfWeek,
  type HomeworkStatus,
  type MaterialType,
  type OwnerAuditAlertRecord,
  type PromoAllowedRole,
  type PromoCodeRecord,
  type RestrictedAccountRecord,
  type SchoolCreationRequest,
  type StoredDatabase,
  type StoredUser,
  type SubscriptionOrderRecord,
  type TrackedContentType,
  type UserRole,
  type VirtualPlatform,
} from './server/store.ts';

function findParentsForStudent(studentId: string): StoredUser[] {
  const db = getDb();
  return db.users.filter(
    (u) => u.role === 'parent' && Array.isArray(u.child_ids) && u.child_ids.includes(studentId),
  );
}

interface AuthedRequest extends Request {
  authUser?: StoredUser;
  realAuthUser?: StoredUser;
  isReadOnlyView?: boolean;
  isAddOnlyStaffView?: boolean;
  ownerSchoolId?: string | null;
  sessionToken?: string;
  authSource?: 'bearer' | 'cookie';
}

const ownerSchoolStorage = new AsyncLocalStorage<string | null>();

function getActiveOwnerSchoolId(): string | null {
  return ownerSchoolStorage.getStore() ?? null;
}

function resolveCreateSchoolId(
  actor: StoredUser,
  explicitSchoolId?: string | null,
  fallbackSchoolId?: string | null,
): string | null {
  if (actor.role === 'owner') {
    const cleanExplicit = explicitSchoolId ? String(explicitSchoolId).trim() : '';
    if (cleanExplicit) return cleanExplicit;
    const activeSchool = getActiveOwnerSchoolId();
    if (activeSchool) return activeSchool;
    return actor.school_id ?? fallbackSchoolId ?? null;
  }
  return actor.school_id ?? fallbackSchoolId ?? null;
}

const PORT = Number(process.env.PORT || 3000);
const UPLOADS_DIR = path.resolve(process.cwd(), 'data', 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}
const GAMES_DIR = path.resolve(process.cwd(), 'data', 'games');
if (!fs.existsSync(GAMES_DIR)) {
  fs.mkdirSync(GAMES_DIR, { recursive: true });
}

const ALLOWED_AUDIO_EXTS = new Set(['.mp3', '.wav', '.m4a', '.ogg', '.aac', '.webm', '.opus']);
const ALLOWED_VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.ogv']);
const ALLOWED_UPLOAD_EXTS = new Set([
  '.pdf',
  '.ppt',
  '.pptx',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  ...ALLOWED_AUDIO_EXTS,
  ...ALLOWED_VIDEO_EXTS,
]);
const ALLOWED_UPLOAD_MIMES = new Set([
  'application/pdf',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/ogg',
  'audio/aac',
  'audio/webm',
  'audio/opus',
  'application/ogg',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-m4v',
  'video/ogg',
]);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      const safeExt = ALLOWED_UPLOAD_EXTS.has(ext) ? ext : '';
      cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${safeExt}`);
    },
  }),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mimeOk =
      ALLOWED_UPLOAD_MIMES.has(file.mimetype) ||
      (ALLOWED_AUDIO_EXTS.has(ext) && file.mimetype.startsWith('audio/')) ||
      (ALLOWED_VIDEO_EXTS.has(ext) && file.mimetype.startsWith('video/'));
    if (!ALLOWED_UPLOAD_EXTS.has(ext) || !mimeOk) {
      cb(
        new Error(
          'Only PDF, PPT, PPTX, image (PNG/JPG/WEBP/GIF), video (MP4/WEBM/MOV), and audio (MP3/WAV/M4A/OGG/AAC) files are allowed.',
        ),
      );
      return;
    }
    cb(null, true);
  },
});

const ALLOWED_GAME_HTML_EXTS = new Set(['.html', '.htm']);
const ALLOWED_COVER_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const ALLOWED_COVER_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const gameUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (file.fieldname === 'html_file') {
      if (!ALLOWED_GAME_HTML_EXTS.has(ext)) {
        cb(new Error('Game file must be an .html or .htm file.'));
        return;
      }
      cb(null, true);
      return;
    }
    if (file.fieldname === 'cover_file') {
      if (!ALLOWED_COVER_EXTS.has(ext) || !ALLOWED_COVER_MIMES.has(file.mimetype)) {
        cb(new Error('Cover image must be PNG, JPG, or WEBP.'));
        return;
      }
      cb(null, true);
      return;
    }
    cb(new Error('Unexpected upload field.'));
  },
});

const ALLOWED_SCHEDULE_IMPORT_EXTS = new Set(['.pdf', '.xlsx', '.xls', '.csv']);
const scheduleFileUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_SCHEDULE_IMPORT_EXTS.has(ext)) {
      cb(new Error('Schedule file must be a PDF (.pdf) or Excel/CSV (.xlsx, .xls, .csv) file.'));
      return;
    }
    cb(null, true);
  },
});

const rosterFileUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_SCHEDULE_IMPORT_EXTS.has(ext)) {
      cb(new Error('Roster file must be Excel/CSV (.xlsx, .xls, .csv) or PDF (.pdf).'));
      return;
    }
    cb(null, true);
  },
});

function isIdentifierRestricted(db: StoredDatabase, rawIdentifier?: string | null): boolean {
  const clean = (rawIdentifier || '').trim().toLowerCase();
  if (!clean) return false;
  const hmac = hashIdentifierForRestriction(clean);
  return (db.restricted_accounts || []).some(
    (r) => r.status === 'restricted' && Array.isArray(r.blocked_identifiers_hmac) && r.blocked_identifiers_hmac.includes(hmac),
  );
}

function generateSecureTempPassword(length = 8): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const all = upper + lower + digits;
  const chars: string[] = [
    upper[crypto.randomInt(0, upper.length)],
    lower[crypto.randomInt(0, lower.length)],
    digits[crypto.randomInt(0, digits.length)],
  ];
  while (chars.length < length) {
    chars.push(all[crypto.randomInt(0, all.length)]);
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

function sanitizeHttpUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function sanitizeMediaOrUploadUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (/^\/uploads\/[a-zA-Z0-9._-]+$/.test(trimmed)) {
    return trimmed;
  }
  return sanitizeHttpUrl(trimmed);
}

function normalizeStandardsList(raw: unknown): string[] {
  const arr = Array.isArray(raw)
    ? raw.map((x) => String(x || '').trim())
    : typeof raw === 'string'
      ? raw.split(',').map((x) => x.trim())
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of arr) {
    if (!item) continue;
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

const presenceLastSeen = new Map<string, number>();

function getUserLastSeenMs(user: StoredUser): number | null {
  const memTs = presenceLastSeen.get(user.id);
  if (typeof memTs === 'number' && Number.isFinite(memTs)) return memTs;
  if (user.last_seen_at) {
    const parsed = Date.parse(user.last_seen_at);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function recordUserPresence(userId: string): void {
  if (!userId) return;
  const nowMs = Date.now();
  presenceLastSeen.set(userId, nowMs);
  const db = getDb();
  const user = db.users.find((u) => u.id === userId);
  if (user) {
    const prevSavedMs = user.last_seen_at ? Date.parse(user.last_seen_at) : 0;
    if (!user.last_seen_at || !Number.isFinite(prevSavedMs) || nowMs - prevSavedMs > 60_000) {
      user.last_seen_at = new Date(nowMs).toISOString();
      saveDb();
    }
  }
}

const SESSION_COOKIE_NAME = 'campfire_session';
// 400 days (browser maximum); refreshed automatically on every /api/auth/me check so users stay signed in until explicit Sign Out
const SESSION_COOKIE_MAX_AGE_SEC = 400 * 24 * 60 * 60;

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

function setSessionCookie(res: Response, token: string): void {
  const cookieVal = `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${SESSION_COOKIE_MAX_AGE_SEC}; HttpOnly; Secure; SameSite=None; Partitioned`;
  res.append('Set-Cookie', cookieVal);
}

function clearSessionCookie(res: Response): void {
  const cookieVal = `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=None; Partitioned`;
  res.append('Set-Cookie', cookieVal);
}

function getBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

function getSessionTokenFromRequest(req: Request): { token: string; source: 'bearer' | 'cookie' } | null {
  const bearer = getBearerToken(req);
  if (bearer) return { token: bearer, source: 'bearer' };
  const cookies = parseCookies(req);
  const cookieToken = cookies[SESSION_COOKIE_NAME]?.trim();
  if (cookieToken) return { token: cookieToken, source: 'cookie' };
  return null;
}

function passesCookieCsrfCheck(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const xrw = String(req.headers['x-requested-with'] || '').trim();
  if (xrw === 'CampfireClient' || xrw === 'XMLHttpRequest') return true;
  const originHeader = String(req.headers.origin || '').trim();
  const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (originHeader && expectedHost) {
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      if (originHost === expectedHost) return true;
    } catch {
      return false;
    }
  }
  return false;
}

const ADD_ONLY_EXACT_POST_PATHS = new Set<string>([
  '/api/uploads',
  '/api/uploads/batch',
  '/api/year-groups',
  '/api/classes',
  '/api/users',
  '/api/users/bulk-students',
  '/api/users/bulk-teachers',
  '/api/users/parse-roster-file',
  '/api/departments',
  '/api/subjects',
  '/api/topics',
  '/api/questions',
  '/api/questions/batch',
  '/api/schedule',
  '/api/materials',
  '/api/lessons',
  '/api/quizzes',
  '/api/student-notes',
  '/api/student-evaluations',
  '/api/standards-assessments',
  '/api/attendance/mark',
  '/api/homework',
  '/api/tasks',
  '/api/weekly-plans',
  '/api/certificates/generate',
  '/api/certificates/issue',
  '/api/posts',
  '/api/ai/hint',
  '/api/ai/grade',
  '/api/ai/report-comment',
]);

function isAddOnlyAllowedMutation(method: string, reqPath: string): boolean {
  if (method !== 'POST') return false;
  if (ADD_ONLY_EXACT_POST_PATHS.has(reqPath)) return true;
  if (/^\/api\/users\/[^/]+\/credentials$/.test(reqPath)) return true;
  if (/^\/api\/quizzes\/[^/]+\/marks$/.test(reqPath)) return true;
  if (/^\/api\/homework\/[^/]+\/check$/.test(reqPath)) return true;
  return false;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const extracted = getSessionTokenFromRequest(req);
  if (!extracted) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (extracted.source === 'cookie' && !passesCookieCsrfCheck(req)) {
    res.status(403).json({ error: 'Cross-site state-changing request blocked.' });
    return;
  }
  const verified = verifyPersistentSessionToken(extracted.token);
  if (!verified) {
    if (extracted.source === 'cookie') {
      clearSessionCookie(res);
    }
    res.status(401).json({ error: 'Invalid or expired session.' });
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.id === verified.uid);
  if (!user) {
    if (extracted.source === 'cookie') {
      clearSessionCookie(res);
    }
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  if ((user.session_version ?? 1) !== (verified.sv ?? 1)) {
    if (extracted.source === 'cookie') {
      clearSessionCookie(res);
    }
    res.status(401).json({ error: 'Session revoked. Please sign in again.' });
    return;
  }
  req.sessionToken = extracted.token;
  req.authSource = extracted.source;
  req.realAuthUser = user;
  req.isReadOnlyView = false;
  req.isAddOnlyStaffView = false;
  req.authUser = user;
  req.ownerSchoolId = null;

  // Record real authenticated user's online activity
  recordUserPresence(user.id);

  const viewAsRaw = req.headers['x-view-as-user'];
  const viewAsId = typeof viewAsRaw === 'string' ? viewAsRaw.trim() : '';
  if (viewAsId && viewAsId !== user.id) {
    const target = db.users.find((u) => u.id === viewAsId);
    if (!target || !getSupervisedStaffIds(user).has(target.id)) {
      res.status(403).json({ error: 'You do not have hierarchy permission to view this staff account.' });
      return;
    }
    const reqPath = (req.originalUrl || req.path || '').split('?')[0];
    const isSelfSessionRoute = reqPath === '/api/presence/ping' || reqPath === '/api/auth/logout';
    if (!isSelfSessionRoute && req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      if (!isAddOnlyAllowedMutation(req.method, reqPath)) {
        res.status(403).json({
          error:
            req.method === 'DELETE' || req.method === 'PUT' || req.method === 'PATCH'
              ? 'Add-only staff view: editing or deleting anything on this staff account is disabled.'
              : 'Add-only staff view: only adding new items is allowed on this staff account.',
        });
        return;
      }
    }
    req.authUser = target;
    req.isReadOnlyView = true;
    req.isAddOnlyStaffView = true;
  }

  let scopedOwnerSchoolId: string | null = null;
  if (user.role === 'owner' && req.authUser.role === 'owner') {
    const rawSchoolHeader = req.headers['x-owner-school-id'];
    const requestedSchoolId = typeof rawSchoolHeader === 'string' ? rawSchoolHeader.trim() : '';
    if (requestedSchoolId) {
      const validSchool = db.schools.find((s) => s.id === requestedSchoolId);
      if (!validSchool) {
        res.status(404).json({ error: 'Selected school system was not found.' });
        return;
      }
      scopedOwnerSchoolId = validSchool.id;
      req.ownerSchoolId = validSchool.id;
    }
  }

  ownerSchoolStorage.run(scopedOwnerSchoolId, () => next());
}

function requireRole(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser || !roles.includes(req.authUser.role)) {
      res.status(403).json({ error: 'Insufficient permissions for this action.' });
      return;
    }
    next();
  };
}

function getHierarchyRank(user: StoredUser): number {
  const db = getDb();
  if (user.role === 'owner') return 5;
  if (user.role === 'admin') {
    return user.staff_title === 'Principal' ? 4 : 3;
  }
  if (user.role !== 'teacher') return -1;
  if (db.departments.some((d) => d.head_user_id === user.id) || user.staff_title === 'Head of Department') {
    return 2;
  }
  if (db.subjects.some((s) => s.head_user_id === user.id) || user.staff_title === 'Head of Subject') {
    return 1;
  }
  return 0;
}

function getTitleHierarchyRank(role: UserRole, staffTitle?: string): number {
  if (role === 'owner') return 5;
  if (role === 'admin') return staffTitle === 'Principal' ? 4 : 3;
  if (role !== 'teacher') return -1;
  if (staffTitle === 'Head of Department') return 2;
  if (staffTitle === 'Head of Subject') return 1;
  return 0;
}

function getHierarchyLabelForUser(user: StoredUser): string {
  const rank = getHierarchyRank(user);
  switch (rank) {
    case 5:
      return 'Platform Owner';
    case 4:
      return 'Principal';
    case 3:
      return user.staff_title || 'School Admin';
    case 2:
      return 'Head of Department';
    case 1:
      return 'Head of Subject';
    case 0:
      return user.staff_title || 'Teacher';
    default:
      return user.role === 'parent' ? 'Parent / Guardian' : 'Student';
  }
}

function isSameSchool(schoolA?: string | null, schoolB?: string | null): boolean {
  return Boolean(schoolA && schoolB && schoolA === schoolB);
}

function getHeadedDepartments(user: StoredUser) {
  const db = getDb();
  return db.departments.filter(
    (d) => d.head_user_id === user.id && (!d.school_id || !user.school_id || d.school_id === user.school_id),
  );
}

function getHeadedSubjects(user: StoredUser) {
  const db = getDb();
  const explicit = db.subjects.filter((s) => s.head_user_id === user.id);
  if (explicit.length > 0) return explicit;
  if (user.role === 'teacher' && user.staff_title === 'Head of Subject') {
    const subSet = new Set(user.subject_ids || []);
    return db.subjects.filter((s) => subSet.has(s.id));
  }
  return [];
}

function getDepartmentSubjectIds(dept: { id: string; school_id?: string | null; staff_ids: string[]; subject_ids?: string[] }): Set<string> {
  const db = getDb();
  const ids = new Set<string>(dept.subject_ids || []);
  const staffSet = new Set(dept.staff_ids || []);
  for (const u of db.users) {
    if (dept.school_id && u.school_id && u.school_id !== dept.school_id) continue;
    if (u.department_id === dept.id || staffSet.has(u.id)) {
      for (const sid of u.subject_ids || []) ids.add(sid);
      for (const s of db.subjects) {
        if (s.head_user_id === u.id) ids.add(s.id);
      }
    }
  }
  return ids;
}

function getTeacherSubjectIds(teacher: StoredUser): Set<string> {
  const db = getDb();
  const ids = new Set<string>(teacher.subject_ids || []);
  for (const s of db.subjects) {
    if (s.head_user_id === teacher.id) {
      ids.add(s.id);
    }
  }
  if (teacher.role === 'teacher') {
    for (const dept of getHeadedDepartments(teacher)) {
      for (const sid of getDepartmentSubjectIds(dept)) {
        ids.add(sid);
      }
    }
  }
  return ids;
}

function getSupervisedStaffIds(actor: StoredUser): Set<string> {
  const db = getDb();
  const ids = new Set<string>();
  const actorRank = getHierarchyRank(actor);
  if (actorRank <= 0) return ids;

  if (actor.role === 'owner') {
    const activeSchoolId = getActiveOwnerSchoolId();
    for (const u of db.users) {
      if (
        u.id !== actor.id &&
        (u.role === 'admin' || u.role === 'teacher') &&
        (!activeSchoolId || isSameSchool(activeSchoolId, u.school_id))
      ) {
        ids.add(u.id);
      }
    }
    return ids;
  }

  if (actor.role === 'admin') {
    for (const u of db.users) {
      if (u.id === actor.id || (u.role !== 'teacher' && u.role !== 'admin')) continue;
      if (!isSameSchool(actor.school_id, u.school_id)) continue;
      if (getHierarchyRank(u) < actorRank || (actorRank === 3 && u.role === 'teacher')) {
        ids.add(u.id);
      }
    }
    return ids;
  }

  const headedDepts = getHeadedDepartments(actor);
  const headedDeptIds = new Set(headedDepts.map((d) => d.id));
  const headedDeptStaffIds = new Set(headedDepts.flatMap((d) => d.staff_ids || []));
  const headedDeptSubjectIds = new Set<string>();
  for (const d of headedDepts) {
    for (const sid of getDepartmentSubjectIds(d)) headedDeptSubjectIds.add(sid);
  }
  const headedSubjectIds = new Set(getHeadedSubjects(actor).map((s) => s.id));

  for (const u of db.users) {
    if (u.id === actor.id || u.role !== 'teacher') continue;
    if (!isSameSchool(actor.school_id, u.school_id)) continue;
    if (getHierarchyRank(u) >= actorRank) continue;

    if (
      headedDepts.length > 0 &&
      ((u.department_id && headedDeptIds.has(u.department_id)) ||
        headedDeptStaffIds.has(u.id) ||
        (u.subject_ids || []).some((sid) => headedDeptSubjectIds.has(sid)) ||
        db.subjects.some((s) => headedDeptSubjectIds.has(s.id) && s.head_user_id === u.id))
    ) {
      ids.add(u.id);
      continue;
    }

    if (headedSubjectIds.size > 0 && (u.subject_ids || []).some((sid) => headedSubjectIds.has(sid))) {
      ids.add(u.id);
    }
  }
  return ids;
}

function getAccessibleTeacherIds(actor: StoredUser): Set<string> {
  const ids = getSupervisedStaffIds(actor);
  ids.add(actor.id);
  return ids;
}

function canAssignTeachers(actor: StoredUser): boolean {
  if (actor.role === 'owner' || actor.role === 'admin') return true;
  if (actor.role !== 'teacher') return false;
  return getHeadedDepartments(actor).length > 0 || getHeadedSubjects(actor).length > 0;
}

function getTeacherClassIds(actor: StoredUser): Set<string> {
  const db = getDb();
  const ids = new Set<string>();
  if (actor.role === 'owner') {
    const activeSchoolId = getActiveOwnerSchoolId();
    for (const c of db.classes) {
      if (!activeSchoolId || isSameSchool(activeSchoolId, c.school_id)) {
        ids.add(c.id);
      }
    }
    return ids;
  }
  if (actor.role === 'admin') {
    for (const c of db.classes) {
      if (isSameSchool(actor.school_id, c.school_id)) ids.add(c.id);
    }
    return ids;
  }
  if (actor.role !== 'teacher') return ids;

  const accessibleTeachers = getAccessibleTeacherIds(actor);
  for (const c of db.classes) {
    const classSchoolOk = !actor.school_id ? !c.school_id : isSameSchool(actor.school_id, c.school_id);
    if (!classSchoolOk) continue;
    const ownsClass =
      accessibleTeachers.has(c.teacher_id) ||
      (Array.isArray(c.teacher_ids) && c.teacher_ids.some((tid) => accessibleTeachers.has(tid)));
    const teachesScheduleInClass = db.schedule.some(
      (sc) => sc.class_id === c.id && sc.teacher_id && accessibleTeachers.has(sc.teacher_id),
    );
    const hasAssignedStudentInClass = db.users.some(
      (st) =>
        st.role === 'student' &&
        isSameSchool(actor.school_id, st.school_id) &&
        st.class_id === c.id &&
        ((st.teacher_id && accessibleTeachers.has(st.teacher_id)) ||
          (Array.isArray(st.assigned_teacher_ids) &&
            st.assigned_teacher_ids.some((tid) => accessibleTeachers.has(tid)))),
    );
    if (ownsClass || teachesScheduleInClass || hasAssignedStudentInClass) {
      ids.add(c.id);
    }
  }
  return ids;
}

function canAccessStudent(actor: StoredUser, student: StoredUser): boolean {
  if (actor.role === 'owner') {
    const activeSchoolId = getActiveOwnerSchoolId();
    return !activeSchoolId || isSameSchool(activeSchoolId, student.school_id);
  }
  if (actor.role === 'admin') return isSameSchool(actor.school_id, student.school_id);
  if (actor.role === 'teacher') {
    if (!isSameSchool(actor.school_id, student.school_id)) return false;
    const accessibleTeachers = getAccessibleTeacherIds(actor);
    if (student.teacher_id && accessibleTeachers.has(student.teacher_id)) return true;
    if (
      Array.isArray(student.assigned_teacher_ids) &&
      student.assigned_teacher_ids.some((tid) => accessibleTeachers.has(tid))
    ) {
      return true;
    }
    const teacherClassIds = getTeacherClassIds(actor);
    if (student.class_id && teacherClassIds.has(student.class_id)) return true;
    return false;
  }
  if (actor.role === 'student') return actor.id === student.id;
  if (actor.role === 'parent') return Boolean(actor.child_ids?.includes(student.id));
  return false;
}

function getStudentTeacherIds(student: StoredUser): Set<string> {
  const db = getDb();
  const ids = new Set<string>();
  const addIfSameSchool = (tid?: string | null) => {
    if (!tid || tid === 'system') return;
    const teacher = db.users.find((u) => u.id === tid);
    if (teacher && (!student.school_id || teacher.role === 'owner' || isSameSchool(student.school_id, teacher.school_id))) {
      ids.add(tid);
    }
  };
  addIfSameSchool(student.teacher_id);
  for (const tid of student.assigned_teacher_ids || []) {
    addIfSameSchool(tid);
  }
  if (student.class_id) {
    const cls = db.classes.find((c) => c.id === student.class_id);
    if (cls?.teacher_id) addIfSameSchool(cls.teacher_id);
    for (const tid of cls?.teacher_ids || []) {
      addIfSameSchool(tid);
    }
    for (const sc of db.schedule) {
      if (sc.class_id === student.class_id && sc.teacher_id) {
        addIfSameSchool(sc.teacher_id);
      }
    }
  }
  return ids;
}

function normalizeSubjectToken(raw?: string | null): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ')
    .trim();
}

const SUBJECT_ALIAS_GROUPS: string[][] = [
  ['math', 'maths', 'mathematics', 'arithmetic', 'algebra', 'geometry', 'رياضيات', 'الرياضيات', 'حساب', 'ماث'],
  ['english', 'eng', 'ela', 'english language', 'لغة انجليزية', 'انجليزي', 'الانجليزية', 'اللغه الانجليزيه'],
  ['science', 'sci', 'sciences', 'biology', 'chemistry', 'physics', 'علوم', 'العلوم', 'ساينس'],
  ['arabic', 'arab', 'arabic language', 'لغة عربية', 'عربي', 'العربية', 'اللغه العربيه'],
  ['islamic', 'religion', 're', 'islam', 'تربية اسلامية', 'دين', 'اسلامية', 'التربيه الاسلاميه'],
  ['social', 'social studies', 'history', 'geography', 'دراسات', 'دراسات اجتماعية', 'تاريخ', 'جغرافيا'],
  ['ict', 'cs', 'computer', 'computing', 'technology', 'it', 'حاسب', 'حاسوب', 'تكنولوجيا', 'كمبيوتر'],
  ['art', 'arts', 'drawing', 'فن', 'فنية', 'رسم', 'التربيه الفنيه'],
  ['pe', 'sport', 'sports', 'physical education', 'رياضة', 'تربية رياضية', 'بدنية'],
  ['music', 'موسيقى', 'موسيقي'],
  ['french', 'fr', 'francais', 'فرنسي', 'لغة فرنسية'],
  ['german', 'de', 'الماني', 'لغة المانية'],
];

function subjectTokensMatch(labelA: string, labelB: string): boolean {
  const a = normalizeSubjectToken(labelA);
  const b = normalizeSubjectToken(labelB);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a))) return true;
  for (const group of SUBJECT_ALIAS_GROUPS) {
    const aIn = group.some((alias) => a === alias || (alias.length >= 4 && a.includes(alias)));
    const bIn = group.some((alias) => b === alias || (alias.length >= 4 && b.includes(alias)));
    if (aIn && bIn) return true;
  }
  return false;
}

function doesTeacherTeachScheduleSubject(
  user: StoredUser,
  entry: { subject_id?: string | null; subject_label?: string },
  subjects: StoredDatabase['subjects'],
): boolean {
  const teacherSubjectIds = new Set<string>(user.subject_ids || []);
  for (const s of subjects) {
    if (s.head_user_id === user.id) teacherSubjectIds.add(s.id);
  }
  if (teacherSubjectIds.size === 0) return false;

  if (entry.subject_id && teacherSubjectIds.has(entry.subject_id)) {
    return true;
  }

  const label = String(
    entry.subject_label || (entry.subject_id ? subjects.find((s) => s.id === entry.subject_id)?.name || '' : ''),
  ).trim();
  if (!label) return false;

  for (const sid of teacherSubjectIds) {
    const sub = subjects.find((s) => s.id === sid);
    if (sub?.name && subjectTokensMatch(label, sub.name)) {
      return true;
    }
  }
  return false;
}

function teacherHasConfiguredSubjects(user: StoredUser, subjects: StoredDatabase['subjects']): boolean {
  if (Array.isArray(user.subject_ids) && user.subject_ids.length > 0) return true;
  return subjects.some((s) => s.head_user_id === user.id);
}

function getMatchedTeacherIdsForScheduleEntry(
  entry: {
    entry_type?: 'lesson' | 'duty';
    class_id?: string | null;
    subject_id?: string | null;
    subject_label?: string;
    teacher_id?: string | null;
    teacher_auto_assigned?: boolean;
    school_id?: string | null;
  },
): string[] {
  // Explicit manual teacher assignment always wins
  if (entry.teacher_id && !entry.teacher_auto_assigned) return [entry.teacher_id];
  if (entry.entry_type === 'duty' || !entry.class_id) {
    return entry.teacher_id ? [entry.teacher_id] : [];
  }
  const db = getDb();
  const cls = db.classes.find((c) => c.id === entry.class_id);
  if (!cls) return entry.teacher_id ? [entry.teacher_id] : [];

  const classSchoolId = entry.school_id || cls.school_id || null;
  const classTeacherIdSet = new Set<string>();
  for (const tid of cls.teacher_ids || []) {
    if (tid && tid !== 'system') classTeacherIdSet.add(tid);
  }
  if (cls.teacher_id && cls.teacher_id !== 'system') {
    classTeacherIdSet.add(cls.teacher_id);
  }

  const classTeachers = db.users.filter(
    (u) =>
      classTeacherIdSet.has(u.id) &&
      (u.role === 'teacher' || u.role === 'admin') &&
      (!classSchoolId || isSameSchool(classSchoolId, u.school_id)),
  );
  const classTeachingStaff = classTeachers.filter((u) => u.role === 'teacher');
  const pool = classTeachingStaff.length > 0 ? classTeachingStaff : classTeachers;

  const hasSubjectInfo = Boolean(entry.subject_id || (entry.subject_label && entry.subject_label.trim()));

  if (hasSubjectInfo) {
    // 1. Strict match: class teacher(s) who actually teach THIS lesson's subject
    const classSubMatches = pool.filter((u) => doesTeacherTeachScheduleSubject(u, entry, db.subjects));
    if (classSubMatches.length > 0) {
      return classSubMatches.map((u) => u.id);
    }

    // 2. Only when the class has no teachers assigned yet, check if the school has a unique teacher for this subject
    if (classSchoolId && pool.length === 0) {
      const schoolSubMatches = db.users.filter(
        (u) =>
          u.role === 'teacher' &&
          isSameSchool(classSchoolId, u.school_id) &&
          doesTeacherTeachScheduleSubject(u, entry, db.subjects),
      );
      if (schoolSubMatches.length === 1) {
        return [schoolSubMatches[0].id];
      }
    }

    // 3. Only treat as homeroom lesson if the sole teacher assigned to the class has NO specific subjects configured at all
    if (pool.length === 1 && !teacherHasConfiguredSubjects(pool[0], db.subjects)) {
      return [pool[0].id];
    }

    // Never assign unrelated subjects to a specialist teacher (e.g. Science/English to a Math teacher)!
    return [];
  }

  // No subject label or ID on the slot: only auto-match if there is a homeroom teacher without specialist subject restriction
  if (pool.length === 1 && !teacherHasConfiguredSubjects(pool[0], db.subjects)) {
    return [pool[0].id];
  }
  return [];
}

function syncAutoTeachersForClass(classId: string): number {
  const db = getDb();
  let updated = 0;
  for (const entry of db.schedule) {
    if (entry.class_id !== classId || entry.entry_type === 'duty') continue;
    // Never overwrite an explicitly assigned teacher; re-evaluate unassigned or previously auto-assigned slots
    if (entry.teacher_id && !entry.teacher_auto_assigned) continue;
    const matched = getMatchedTeacherIdsForScheduleEntry({ ...entry, teacher_id: null, teacher_auto_assigned: true });
    if (matched.length === 1) {
      if (entry.teacher_id !== matched[0] || !entry.teacher_auto_assigned) {
        entry.teacher_id = matched[0];
        entry.teacher_auto_assigned = true;
        updated += 1;
      }
    } else if (entry.teacher_auto_assigned) {
      entry.teacher_id = null;
      entry.teacher_auto_assigned = false;
      updated += 1;
    }
  }
  return updated;
}

function getStudentAllowedSubjectIds(student: StoredUser): {
  hasScope: boolean;
  subjectIds: Set<string>;
  isCustomOverride: boolean;
} {
  const db = getDb();
  const validSubjectIds = new Set(db.subjects.map((s) => s.id));
  if (Array.isArray(student.subject_ids) && student.subject_ids.length > 0) {
    const filtered = student.subject_ids.filter((id) => validSubjectIds.has(id));
    if (filtered.length > 0) {
      return { hasScope: true, subjectIds: new Set(filtered), isCustomOverride: true };
    }
  }
  if (student.class_id) {
    const cls = db.classes.find((c) => c.id === student.class_id);
    if (cls && Array.isArray(cls.subject_ids) && cls.subject_ids.length > 0) {
      const filtered = cls.subject_ids.filter((id) => validSubjectIds.has(id));
      if (filtered.length > 0) {
        return { hasScope: true, subjectIds: new Set(filtered), isCustomOverride: false };
      }
    }
  }
  return { hasScope: false, subjectIds: new Set(), isCustomOverride: false };
}

function isSubjectAllowedForStudent(student: StoredUser, subjectId?: string | null): boolean {
  const scope = getStudentAllowedSubjectIds(student);
  if (!scope.hasScope) return true;
  if (!subjectId) return false;
  return scope.subjectIds.has(subjectId);
}

function isTopicAllowedForStudent(student: StoredUser, topicId?: string | null): boolean {
  const scope = getStudentAllowedSubjectIds(student);
  if (!scope.hasScope) return true;
  if (!topicId) return false;
  const topic = getDb().topics.find((t) => t.id === topicId);
  return Boolean(topic && scope.subjectIds.has(topic.subject_id));
}

function canTeacherAccessTopic(teacher: StoredUser, topicId: string | null | undefined): boolean {
  if (!topicId) return false;
  const db = getDb();
  const topic = db.topics.find((t) => t.id === topicId);
  if (!topic) return false;
  return getTeacherSubjectIds(teacher).has(topic.subject_id);
}

function hasTeacherQuestionShare(teacherId: string, questionId: string): boolean {
  const db = getDb();
  return (db.question_teacher_shares || []).some(
    (s) => s.question_id === questionId && s.target_teacher_id === teacherId,
  );
}

function canActorAssignQuestion(
  actor: StoredUser,
  question: { id: string; topic_id: string; created_by?: string | null },
): { ok: true } | { ok: false; error: string } {
  if (actor.role === 'owner') return { ok: true };
  const db = getDb();
  const hasDirectShare = actor.role === 'teacher' && hasTeacherQuestionShare(actor.id, question.id);
  const qCreator = question.created_by ? db.users.find((u) => u.id === question.created_by) : null;
  if (!hasDirectShare && qCreator && qCreator.role !== 'owner' && !isSameSchool(actor.school_id, qCreator.school_id)) {
    return { ok: false, error: 'You can only assign questions within your school.' };
  }
  if (actor.role === 'teacher' && !hasDirectShare && !canTeacherAccessTopic(actor, question.topic_id)) {
    return { ok: false, error: 'You can only assign questions within your assigned subjects.' };
  }
  return { ok: true };
}

function isEnglishSubjectRecord(subject: { id: string; name: string } | undefined | null): boolean {
  if (!subject) return false;
  return subject.id === 'sub-english' || /\b(?:english|esl|ela|literacy|listening|phonics)\b/i.test(subject.name);
}

function canActorAttachAudio(actor: StoredUser, topicId?: string | null): boolean {
  if (actor.role === 'owner' || actor.role === 'admin') return true;
  if (actor.role !== 'teacher') return false;
  const db = getDb();
  if (topicId) {
    const topic = db.topics.find((t) => t.id === topicId);
    const subject = topic ? db.subjects.find((s) => s.id === topic.subject_id) : null;
    if (isEnglishSubjectRecord(subject)) return true;
  }
  const teacherSubjectIds = getTeacherSubjectIds(actor);
  return db.subjects.some((s) => teacherSubjectIds.has(s.id) && isEnglishSubjectRecord(s));
}

function resolveUserYearGroup(user: { year_group?: string | null; class_id?: string | null }): string | null {
  const explicit = user.year_group?.trim();
  if (explicit) return explicit;
  if (user.class_id) {
    const db = getDb();
    const cls = db.classes.find((c) => c.id === user.class_id);
    const clsYg = cls?.year_group?.trim() || cls?.stage?.trim();
    if (clsYg) return clsYg;
  }
  return null;
}

function matchesStudentYearGroup(student: StoredUser, targetYearGroup?: string | null): boolean {
  const target = targetYearGroup?.trim();
  if (!target || target.toLowerCase() === 'all') return true;
  const studentYg = resolveUserYearGroup(student);
  if (!studentYg) return false;
  return studentYg.toLowerCase() === target.toLowerCase();
}

function toEnrichedPublicUser(user: StoredUser) {
  const pub = toPublicUser(user);
  if (user.role === 'student' && !pub.year_group) {
    const resolved = resolveUserYearGroup(user);
    if (resolved) {
      return { ...pub, year_group: resolved };
    }
  }
  return pub;
}

function canStudentAccessQuestion(
  student: StoredUser,
  question: { id: string; topic_id?: string; created_by?: string | null; target_year_group?: string | null },
  teacherIds?: Set<string>,
): boolean {
  if (question.topic_id && !isTopicAllowedForStudent(student, question.topic_id)) {
    return false;
  }
  if (!matchesStudentYearGroup(student, question.target_year_group)) {
    return false;
  }
  const db = getDb();
  const creator = question.created_by
    ? db.users.find((u) => u.id === question.created_by)
    : null;
  const tIds = teacherIds || getStudentTeacherIds(student);

  const hasExplicitGrant = db.question_assignments.some((a) => {
    if (a.question_id !== question.id) return false;
    const assigningActor = db.users.find((u) => u.id === a.teacher_id);
    const actorCanReachStudent =
      tIds.has(a.teacher_id) ||
      Boolean(assigningActor && canAccessStudent(assigningActor, student));
    if (!actorCanReachStudent) return false;

    if (
      assigningActor &&
      assigningActor.role !== 'owner' &&
      creator &&
      creator.role !== 'owner' &&
      !isSameSchool(assigningActor.school_id, creator.school_id)
    ) {
      if (!hasTeacherQuestionShare(assigningActor.id, question.id)) {
        return false;
      }
    }

    if (a.scope === 'selected') {
      return a.student_ids.includes(student.id);
    }
    if (a.scope === 'class') {
      return Boolean(a.class_id && student.class_id === a.class_id);
    }
    if (a.scope === 'year_group') {
      return Boolean(a.year_group && matchesStudentYearGroup(student, a.year_group));
    }
    if (a.scope === 'all') {
      return true;
    }
    return false;
  });

  if (hasExplicitGrant) {
    return true;
  }

  if (creator && creator.role !== 'owner' && !isSameSchool(student.school_id, creator.school_id)) {
    return false;
  }

  // Built-in, Owner-created, and Admin-created questions remain visible to teachers only until assigned.
  if (!question.created_by || creator?.role === 'owner' || creator?.role === 'admin') {
    return false;
  }

  // If the authoring teacher explicitly scoped this question (selected/class/year_group), do not leak it outside that target.
  const creatorAssignment = db.question_assignments.find(
    (a) => a.question_id === question.id && a.teacher_id === question.created_by,
  );
  if (creatorAssignment && creatorAssignment.scope !== 'all') {
    return false;
  }

  return tIds.has(question.created_by);
}

function canStudentAccessQuiz(
  student: StoredUser,
  quiz: {
    teacher_id: string;
    school_id?: string | null;
    topic_id?: string | null;
    assignment_scope?: 'all' | 'class' | 'year_group' | 'selected';
    class_id?: string | null;
    target_year_group?: string | null;
    student_ids?: string[];
    published?: boolean;
    questions?: unknown[];
  },
): boolean {
  if (!quiz.published || !Array.isArray(quiz.questions) || quiz.questions.length === 0) {
    return false;
  }
  if (quiz.topic_id && !isTopicAllowedForStudent(student, quiz.topic_id)) {
    return false;
  }
  if (!matchesStudentYearGroup(student, quiz.target_year_group)) {
    return false;
  }
  if (quiz.class_id && quiz.class_id !== student.class_id) {
    return false;
  }
  const hasSelectedList =
    quiz.assignment_scope === 'selected' ||
    (Array.isArray(quiz.student_ids) && quiz.student_ids.length > 0);
  if (hasSelectedList) {
    if (!Array.isArray(quiz.student_ids) || !quiz.student_ids.includes(student.id)) {
      return false;
    }
  }
  const db = getDb();
  const creator = db.users.find((u) => u.id === quiz.teacher_id);
  const quizSchoolId = quiz.school_id ?? creator?.school_id ?? null;
  if (creator?.role !== 'owner' && !isSameSchool(quizSchoolId, student.school_id)) {
    return false;
  }
  const tIds = getStudentTeacherIds(student);
  if (tIds.has(quiz.teacher_id)) return true;
  if (!creator) return false;
  if (creator.role === 'owner') return true;
  if (creator.role === 'admin') {
    return isSameSchool(quizSchoolId, student.school_id);
  }
  if (hasSelectedList && quiz.student_ids?.includes(student.id)) {
    return canAccessStudent(creator, student);
  }
  return false;
}

function computeStudentReport(student: StoredUser, allowedSubjectIds?: Set<string> | null) {
  const db = getDb();
  const cls = db.classes.find((c) => c.id === student.class_id);
  const myAttempts = db.attempts.filter((a) => a.student_id === student.id);
  const correctAttempts = myAttempts.filter((a) => a.is_correct);
  const distinctAttempted = new Set(myAttempts.map((a) => a.question_id));
  const distinctSolved = new Set(correctAttempts.map((a) => a.question_id));
  const lastActive =
    myAttempts.length > 0
      ? myAttempts.reduce((latest, a) => (a.created_at > latest ? a.created_at : latest), myAttempts[0].created_at)
      : null;

  const attRows = db.attendance.filter((a) => a.student_id === student.id);
  const present = attRows.filter((a) => a.status === 'present').length;
  const late = attRows.filter((a) => a.status === 'late').length;
  const absent = attRows.filter((a) => a.status === 'absent').length;
  const excused = attRows.filter((a) => a.status === 'excused').length;
  const attRate = attRows.length > 0 ? ((present + late) / attRows.length) * 100 : null;

  const visibleTopicList = allowedSubjectIds
    ? db.topics.filter((t) => allowedSubjectIds.has(t.subject_id))
    : db.topics;

  const topics = visibleTopicList
    .map((topic) => {
      const qIds = new Set(db.questions.filter((q) => q.topic_id === topic.id).map((q) => q.id));
      const tAtt = myAttempts.filter((a) => qIds.has(a.question_id));
      if (tAtt.length === 0) return null;
      const tCorr = tAtt.filter((a) => a.is_correct);
      return {
        id: topic.id,
        name: topic.name,
        icon: topic.icon,
        attempts: tAtt.length,
        correct: tCorr.length,
        distinct_solved: new Set(tCorr.map((a) => a.question_id)).size,
        distinct_attempted: new Set(tAtt.map((a) => a.question_id)).size,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  // Weekly 8 buckets
  const weeklyMap = new Map<string, { attempts: number; correct: number }>();
  const nowMs = Date.now();
  for (let w = 7; w >= 0; w--) {
    const start = new Date(nowMs - w * 7 * 86400000);
    start.setUTCHours(0, 0, 0, 0);
    const key = start.toISOString().slice(0, 10);
    weeklyMap.set(key, { attempts: 0, correct: 0 });
  }
  const weekKeys = Array.from(weeklyMap.keys());
  for (const att of myAttempts) {
    const d = att.created_at.slice(0, 10);
    let targetKey = weekKeys[0];
    for (const k of weekKeys) {
      if (d >= k) targetKey = k;
    }
    const bucket = weeklyMap.get(targetKey);
    if (bucket) {
      bucket.attempts += 1;
      if (att.is_correct) bucket.correct += 1;
    }
  }
  const weekly = weekKeys.map((week) => ({ week, ...weeklyMap.get(week)! }));

  const myMarks = db.quiz_marks.filter((m) => m.student_id === student.id && m.mark !== null);
  const quizzes = myMarks
    .map((m) => {
      const quiz = db.quizzes.find((q) => q.id === m.quiz_id);
      if (!quiz) return null;
      if (allowedSubjectIds && quiz.topic_id) {
        const quizTopic = db.topics.find((t) => t.id === quiz.topic_id);
        if (!quizTopic || !allowedSubjectIds.has(quizTopic.subject_id)) return null;
      }
      const allQuizMarks = db.quiz_marks.filter((x) => {
        if (x.quiz_id !== quiz.id || x.mark === null) return false;
        const peer = db.users.find((u) => u.id === x.student_id && u.role === 'student');
        if (!peer) return false;
        if (student.school_id && !isSameSchool(student.school_id, peer.school_id)) return false;
        if (student.class_id && peer.class_id !== student.class_id) return false;
        return true;
      });
      const classAvgPct =
        allQuizMarks.length > 0
          ? (allQuizMarks.reduce((s, x) => s + Number(x.mark), 0) / allQuizMarks.length / quiz.max_mark) * 100
          : null;
      return {
        id: quiz.id,
        title: quiz.title,
        quiz_date: quiz.quiz_date,
        mark: Number(m.mark),
        max_mark: quiz.max_mark,
        pct: (Number(m.mark) / quiz.max_mark) * 100,
        class_avg_pct: classAvgPct,
        note: m.note ?? null,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.quiz_date.localeCompare(b.quiz_date));

  const missedMap = new Map<
    string,
    { question_id: string; wrong_count: number; right_count: number; last_wrong_answer: string }
  >();
  for (const att of myAttempts) {
    const cur = missedMap.get(att.question_id) || {
      question_id: att.question_id,
      wrong_count: 0,
      right_count: 0,
      last_wrong_answer: '',
    };
    if (att.is_correct) {
      cur.right_count += 1;
    } else {
      cur.wrong_count += 1;
      cur.last_wrong_answer = att.answer;
    }
    missedMap.set(att.question_id, cur);
  }
  const missed = Array.from(missedMap.values())
    .filter((m) => {
      if (m.wrong_count <= 0) return false;
      if (!allowedSubjectIds) return true;
      const q = db.questions.find((x) => x.id === m.question_id);
      const t = db.topics.find((x) => x.id === q?.topic_id);
      return Boolean(t && allowedSubjectIds.has(t.subject_id));
    })
    .sort((a, b) => b.wrong_count - a.wrong_count)
    .slice(0, 10)
    .map((m) => {
      const q = db.questions.find((x) => x.id === m.question_id);
      const t = db.topics.find((x) => x.id === q?.topic_id);
      return {
        ...m,
        title: q?.title || 'Question',
        topic_name: t?.name || 'General',
      };
    });

  const notes = db.student_notes
    .filter((n) => n.student_id === student.id)
    .map((n) => ({
      ...n,
      teacher_name: db.users.find((u) => u.id === n.teacher_id)?.full_name || 'Teacher',
    }))
    .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));

  const evaluations = db.student_evaluations
    .filter((ev) => ev.student_id === student.id && ev.max_score > 0)
    .map((ev) => ({
      ...ev,
      teacher_name: db.users.find((u) => u.id === ev.teacher_id)?.full_name || 'Teacher',
      pct: (ev.score / ev.max_score) * 100,
    }))
    .sort((a, b) => b.date.localeCompare(a.date) || b.updated_at.localeCompare(a.updated_at));

  const byCriterionMap = new Map<
    string,
    { criterion: string; sumPct: number; count: number; latest_score: number; latest_max: number }
  >();
  for (const ev of evaluations) {
    const key = ev.criterion.trim();
    const existing = byCriterionMap.get(key);
    if (!existing) {
      byCriterionMap.set(key, {
        criterion: key,
        sumPct: ev.pct,
        count: 1,
        latest_score: ev.score,
        latest_max: ev.max_score,
      });
    } else {
      existing.sumPct += ev.pct;
      existing.count += 1;
    }
  }
  const by_criterion = Array.from(byCriterionMap.values()).map((c) => ({
    criterion: c.criterion,
    avg_pct: c.sumPct / c.count,
    latest_score: c.latest_score,
    latest_max: c.latest_max,
    count: c.count,
  }));
  const evalAvgPct =
    evaluations.length > 0 ? evaluations.reduce((sum, ev) => sum + ev.pct, 0) / evaluations.length : null;

  return {
    student: {
      id: student.id,
      full_name: student.full_name,
      username: student.username,
      gender: student.gender ?? null,
      class_name: cls?.name,
      school_name: student.school_name,
      score: student.score,
      questions_solved: student.questions_solved,
    },
    totals: {
      attempts: myAttempts.length,
      correct: correctAttempts.length,
      distinct_solved: distinctSolved.size,
      distinct_attempted: distinctAttempted.size,
      last_active: lastActive,
    },
    attendance: {
      total: attRows.length,
      present,
      late,
      absent,
      excused,
      rate: attRate,
    },
    topics,
    weekly,
    quizzes,
    missed,
    notes,
    evaluations,
    evaluation_summary: {
      avg_pct: evalAvgPct,
      count: evaluations.length,
      by_criterion,
    },
  };
}

async function startServer(): Promise<void> {
  await initStore();
  {
    const bootDb = getDb() as StoredDatabase & {
      demo_school_initialized?: boolean;
      demo_school_version?: number;
      demo_school_removed?: boolean;
    };
    const demoPresent = isDemoSchoolPresent(bootDb);
    if (!bootDb.demo_school_removed && (!demoPresent || (bootDb.demo_school_version || 1) < DEMO_SEED_VERSION)) {
      ensureDemoSchoolSeeded({ reset: demoPresent });
    }
  }
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      ai_configured: hasAnyAiProviderConfigured(),
      uptime_sec: Math.round(process.uptime()),
      ts: new Date().toISOString(),
    });
  });

  const server = http.createServer(app);
  let eventSeq = 0;
  const recentEvents: Array<{
    seq: number;
    type: string;
    payload: unknown;
    ts: number;
    predicate?: (clientUser: StoredUser) => boolean;
  }> = [];

  function broadcastEvent(
    eventType: string,
    payload: unknown,
    predicate?: (clientUser: StoredUser) => boolean,
  ): void {
    eventSeq += 1;
    recentEvents.push({
      seq: eventSeq,
      type: eventType,
      payload,
      ts: Date.now(),
      predicate,
    });
    if (recentEvents.length > 250) {
      recentEvents.splice(0, recentEvents.length - 250);
    }
  }

  function recordOwnerAuditAlert(
    db: StoredDatabase,
    input: {
      event_type: OwnerAuditAlertRecord['event_type'];
      actor_id: string;
      actor_name: string;
      actor_role: string;
      summary: string;
      school_id?: string | null;
      school_name?: string | null;
      target_id?: string | null;
      target_name?: string | null;
    },
  ): OwnerAuditAlertRecord {
    if (!Array.isArray(db.owner_audit_alerts)) {
      db.owner_audit_alerts = [];
    }
    const alert: OwnerAuditAlertRecord = {
      id: `audit-${crypto.randomUUID()}`,
      event_type: input.event_type,
      actor_id: input.actor_id,
      actor_name: input.actor_name,
      actor_role: input.actor_role,
      summary: input.summary,
      school_id: input.school_id ?? null,
      school_name: input.school_name ?? null,
      target_id: input.target_id ?? null,
      target_name: input.target_name ?? null,
      created_at: new Date().toISOString(),
    };
    db.owner_audit_alerts.unshift(alert);
    if (db.owner_audit_alerts.length > 300) {
      db.owner_audit_alerts.length = 300;
    }
    const ownerIds = db.users.filter((u) => u.role === 'owner').map((u) => u.id);
    broadcastEvent('owner:audit', { alert }, (u) => u.role === 'owner');
    if (ownerIds.length > 0) {
      void sendDevicePushToUsers(ownerIds, {
        title: 'Owner Security Alert',
        body: alert.summary,
        tag: `owner-audit-${alert.event_type}`,
        schoolId: alert.school_id ?? null,
      });
    }
    return alert;
  }

  app.get('/api/events/poll', requireAuth, (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const rawSince = req.query.since;
    if (rawSince === undefined || rawSince === '') {
      res.json({ seq: eventSeq, events: [] });
      return;
    }
    const since = Number(rawSince);
    if (!Number.isFinite(since)) {
      res.json({ seq: eventSeq, events: [] });
      return;
    }
    const matched = recentEvents
      .filter((ev) => ev.seq > since && (!ev.predicate || ev.predicate(actor)))
      .map((ev) => ({
        seq: ev.seq,
        type: ev.type,
        payload: ev.payload,
        ts: ev.ts,
      }));
    res.json({ seq: eventSeq, events: matched });
  });

  // --- ONLINE PRESENCE & WORKSPACE SCOPING HELPERS ---
  const ONLINE_WINDOW_MS = 45_000;

  function isUserOnlineNow(userId: string): boolean {
    const db = getDb();
    const user = db.users.find((u) => u.id === userId);
    if (!user) return false;
    const ts = getUserLastSeenMs(user);
    return Boolean(ts && Date.now() - ts <= ONLINE_WINDOW_MS);
  }

  function getScopedPresenceUsers(actor: StoredUser) {
    const db = getDb();
    const nowMs = Date.now();
    const actorRank = getHierarchyRank(actor);

    let visibleUsers: StoredUser[] = [];
    if (actor.role === 'owner') {
      const activeSchoolId = getActiveOwnerSchoolId();
      visibleUsers = activeSchoolId
        ? db.users.filter((u) => u.id === actor.id || isSameSchool(activeSchoolId, u.school_id))
        : db.users;
    } else if (actor.role === 'admin' || actorRank >= 1) {
      // School Admins, Heads of Departments, Heads of Subjects see online users strictly within their school
      visibleUsers = db.users.filter(
        (u) => u.role !== 'owner' && isSameSchool(actor.school_id, u.school_id),
      );
    } else if (actor.role === 'teacher') {
      // Teachers see when their own students are online
      visibleUsers = db.users.filter((u) => u.role === 'student' && canAccessStudent(actor, u));
    } else if (actor.role === 'student') {
      // Students see active/online students in the same school and year group / class
      const myYg = resolveUserYearGroup(actor)?.toLowerCase() || '';
      visibleUsers = db.users.filter((u) => {
        if (u.role !== 'student') return false;
        if (!isSameSchool(actor.school_id, u.school_id)) return false;
        const theirYg = resolveUserYearGroup(u)?.toLowerCase() || '';
        if (myYg && theirYg) return theirYg === myYg;
        if (actor.class_id && u.class_id) return actor.class_id === u.class_id;
        return u.id === actor.id;
      });
    } else {
      visibleUsers = [];
    }

    return visibleUsers
      .map((u) => {
        const ts = getUserLastSeenMs(u);
        const online = Boolean(ts && nowMs - ts <= ONLINE_WINDOW_MS);
        const cls = u.class_id ? db.classes.find((c) => c.id === u.class_id) : null;
        return {
          id: u.id,
          full_name: u.full_name,
          role: u.role,
          staff_title: u.staff_title,
          class_id: u.class_id ?? null,
          class_name: cls?.name,
          year_group: resolveUserYearGroup(u),
          avatar_url: u.avatar_url ?? null,
          school_id: u.school_id ?? null,
          online,
          last_seen_at: ts ? new Date(ts).toISOString() : null,
          offline_duration_sec: !online && ts ? Math.max(0, Math.floor((nowMs - ts) / 1000)) : null,
        };
      })
      .sort((a, b) => Number(b.online) - Number(a.online) || a.full_name.localeCompare(b.full_name));
  }

  function getScopedSupervisedStaff(leader: StoredUser) {
    const db = getDb();
    const supervisedIds = getSupervisedStaffIds(leader);
    return db.users
      .filter((u) => supervisedIds.has(u.id))
      .sort((a, b) => getHierarchyRank(b) - getHierarchyRank(a) || a.full_name.localeCompare(b.full_name))
      .map(toEnrichedPublicUser);
  }

  function getScopedSchools(actor: StoredUser) {
    const db = getDb();
    if (actor.role === 'owner') return db.schools;
    if (actor.school_id) return db.schools.filter((s) => s.id === actor.school_id);
    if (actor.role === 'parent' && Array.isArray(actor.child_ids) && actor.child_ids.length > 0) {
      const childSchoolIds = new Set(
        db.users
          .filter((u) => actor.child_ids!.includes(u.id) && u.school_id)
          .map((u) => u.school_id as string),
      );
      if (childSchoolIds.size > 0) {
        return db.schools.filter((s) => childSchoolIds.has(s.id));
      }
    }
    return [];
  }

  function getScopedYearGroups(actor: StoredUser) {
    const db = getDb();
    const activeSchoolId = actor.role === 'owner' ? getActiveOwnerSchoolId() : actor.school_id ?? null;
    if (activeSchoolId) {
      const schoolScoped = db.year_groups.filter((yg) => yg.school_id === activeSchoolId);
      if (schoolScoped.length > 0) {
        return schoolScoped;
      }
      return db.year_groups.filter((yg) => !yg.school_id);
    }
    const globalDefaults = db.year_groups.filter((yg) => !yg.school_id);
    return globalDefaults.length > 0 ? globalDefaults : db.year_groups;
  }

  function applyYearGroupPresetToDb(
    db: StoredDatabase,
    targetSchoolId: string | null,
    presetId: YearGroupPresetId,
    actorId: string,
    opts?: { seedOnly?: boolean },
  ) {
    const preset = YEAR_GROUP_PRESETS[presetId];
    const now = new Date().toISOString();

    if (targetSchoolId) {
      const school = db.schools.find((s) => s.id === targetSchoolId);
      if (school) {
        school.curriculum_system = preset.system;
        school.year_group_preset = preset.id;
        school.updated_at = now;
      }

      if (!opts?.seedOnly) {
        const userSchoolById = (uid?: string | null) =>
          uid ? db.users.find((u) => u.id === uid)?.school_id ?? null : null;
        const mapVal = (val?: string | null) => mapYearGroupNameForPreset(val, preset.id);

        for (const u of db.users) {
          if (u.school_id === targetSchoolId && u.year_group) {
            const next = mapVal(u.year_group);
            if (next) u.year_group = next;
          }
        }
        for (const c of db.classes) {
          if (c.school_id === targetSchoolId) {
            const nextYg = mapVal(c.year_group);
            if (nextYg) c.year_group = nextYg;
            const nextStage = mapVal(c.stage);
            if (nextStage) c.stage = nextStage;
          }
        }
        for (const q of db.questions) {
          if (userSchoolById(q.created_by) === targetSchoolId) {
            const nextYg = mapVal(q.target_year_group);
            if (nextYg) q.target_year_group = nextYg;
            const nextStage = mapVal(q.stage);
            if (nextStage) q.stage = nextStage;
          }
        }
        for (const qz of db.quizzes) {
          const qzSchool = qz.school_id ?? userSchoolById(qz.teacher_id);
          if (qzSchool === targetSchoolId && qz.target_year_group) {
            const next = mapVal(qz.target_year_group);
            if (next) qz.target_year_group = next;
          }
        }
        for (const m of db.materials) {
          if (m.school_id === targetSchoolId && m.target_year_group) {
            const next = mapVal(m.target_year_group);
            if (next) m.target_year_group = next;
          }
        }
        for (const l of db.lessons) {
          if (l.school_id === targetSchoolId && l.target_year_group) {
            const next = mapVal(l.target_year_group);
            if (next) l.target_year_group = next;
          }
        }
        for (const p of db.posts) {
          const pSchool = p.school_id ?? userSchoolById(p.author_id);
          if (pSchool === targetSchoolId && p.target_year_group) {
            const next = mapVal(p.target_year_group);
            if (next) p.target_year_group = next;
          }
        }
        for (const wp of db.weekly_plans || []) {
          if (wp.school_id === targetSchoolId && wp.target_year_group) {
            const next = mapVal(wp.target_year_group);
            if (next) wp.target_year_group = next;
          }
        }
        for (const cert of db.certificates || []) {
          if (cert.school_id === targetSchoolId && cert.year_group) {
            const next = mapVal(cert.year_group);
            if (next) cert.year_group = next;
          }
        }
      }

      db.year_groups = (db.year_groups || []).filter((yg) => yg.school_id !== targetSchoolId);
    } else {
      db.year_groups = (db.year_groups || []).filter((yg) => Boolean(yg.school_id));
    }

    const created = preset.names.map((name) => ({
      id: `yg-${crypto.randomUUID()}`,
      school_id: targetSchoolId,
      name,
      created_by: actorId,
      created_at: now,
    }));
    db.year_groups.push(...created);
    return created;
  }

  function syncSchoolCustomPresetTag(db: StoredDatabase, schoolId: string | null) {
    if (!schoolId) return;
    const school = db.schools.find((s) => s.id === schoolId);
    if (!school) return;
    const names = db.year_groups.filter((yg) => yg.school_id === schoolId).map((yg) => yg.name);
    const inferred = inferYearGroupPresetFromNames(names);
    if (inferred) {
      school.year_group_preset = inferred;
      school.curriculum_system = YEAR_GROUP_PRESETS[inferred].system;
    } else {
      school.year_group_preset = 'custom';
      school.curriculum_system = 'custom';
    }
  }

  function getScopedClasses(actor: StoredUser) {
    const db = getDb();
    let classes = db.classes;
    if (actor.role === 'owner') {
      const activeSchoolId = getActiveOwnerSchoolId();
      if (activeSchoolId) {
        classes = classes.filter((c) => isSameSchool(activeSchoolId, c.school_id));
      }
    } else if (actor.role === 'teacher') {
      const teacherClassIds = getTeacherClassIds(actor);
      classes = classes.filter((c) => teacherClassIds.has(c.id));
    } else if (actor.role === 'admin') {
      classes = classes.filter((c) => isSameSchool(actor.school_id, c.school_id));
    } else if (actor.role === 'student') {
      classes = classes.filter((c) => c.id === actor.class_id && (!c.school_id || isSameSchool(actor.school_id, c.school_id)));
    } else if (actor.role === 'parent') {
      const childClassIds = new Set(
        db.users.filter((u) => actor.child_ids?.includes(u.id)).map((u) => u.class_id),
      );
      classes = classes.filter((c) => childClassIds.has(c.id));
    }
    return classes;
  }

  function getScopedUsers(actor: StoredUser) {
    const db = getDb();
    let list = db.users;
    if (actor.role === 'owner') {
      const activeSchoolId = getActiveOwnerSchoolId();
      if (activeSchoolId) {
        list = list.filter((u) => u.id === actor.id || isSameSchool(activeSchoolId, u.school_id));
      }
    } else if (actor.role === 'admin') {
      list = list.filter((u) => u.role !== 'owner' && isSameSchool(actor.school_id, u.school_id));
    } else if (actor.role === 'teacher') {
      const accessibleTeachers = getAccessibleTeacherIds(actor);
      list = list.filter(
        (u) =>
          u.id === actor.id ||
          accessibleTeachers.has(u.id) ||
          (u.role === 'admin' && isSameSchool(actor.school_id, u.school_id)) ||
          (u.role === 'student' && canAccessStudent(actor, u)) ||
          (u.role === 'parent' &&
            Boolean(
              u.child_ids?.some((cid) => {
                const st = db.users.find((s) => s.id === cid && s.role === 'student');
                return Boolean(st && canAccessStudent(actor, st));
              }),
            )),
      );
    } else if (actor.role === 'student') {
      const teacherIds = getStudentTeacherIds(actor);
      const myYg = resolveUserYearGroup(actor)?.toLowerCase() || '';
      list = list.filter(
        (u) =>
          (u.role === 'student' &&
            isSameSchool(actor.school_id, u.school_id) &&
            (myYg
              ? resolveUserYearGroup(u)?.toLowerCase() === myYg
              : !actor.class_id || u.class_id === actor.class_id)) ||
          teacherIds.has(u.id),
      );
    } else if (actor.role === 'parent') {
      const childTeacherIds = new Set<string>();
      for (const cid of actor.child_ids || []) {
        const ch = db.users.find((s) => s.id === cid && s.role === 'student');
        if (ch) {
          for (const tid of getStudentTeacherIds(ch)) childTeacherIds.add(tid);
        }
      }
      list = list.filter(
        (u) =>
          u.id === actor.id ||
          actor.child_ids?.includes(u.id) ||
          childTeacherIds.has(u.id) ||
          (u.role === 'admin' && isSameSchool(actor.school_id, u.school_id)),
      );
    }
    return list.map(toEnrichedPublicUser);
  }

  function getScopedDepartments(actor: StoredUser) {
    const db = getDb();
    if (actor.role === 'owner') {
      const activeSchoolId = getActiveOwnerSchoolId();
      return activeSchoolId
        ? db.departments.filter((d) => isSameSchool(activeSchoolId, d.school_id))
        : db.departments;
    }
    return db.departments.filter((d) => isSameSchool(actor.school_id, d.school_id));
  }

  function getStudentVisibleTopicIds(actor: StoredUser) {
    const db = getDb();
    const teacherIds = getStudentTeacherIds(actor);
    const visibleTopicIds = new Set<string>();
    for (const q of db.questions) {
      if (canStudentAccessQuestion(actor, q, teacherIds)) visibleTopicIds.add(q.topic_id);
    }
    for (const m of db.materials) {
      if (
        m.topic_id &&
        teacherIds.has(m.teacher_id) &&
        (!m.class_id || m.class_id === actor.class_id) &&
        matchesStudentYearGroup(actor, m.target_year_group) &&
        isTopicAllowedForStudent(actor, m.topic_id)
      ) {
        visibleTopicIds.add(m.topic_id);
      }
    }
    for (const l of db.lessons) {
      if (
        l.topic_id &&
        teacherIds.has(l.teacher_id) &&
        (!l.class_id || l.class_id === actor.class_id) &&
        matchesStudentYearGroup(actor, l.target_year_group) &&
        isTopicAllowedForStudent(actor, l.topic_id)
      ) {
        visibleTopicIds.add(l.topic_id);
      }
    }
    for (const qz of db.quizzes) {
      if (qz.topic_id && canStudentAccessQuiz(actor, qz)) {
        visibleTopicIds.add(qz.topic_id);
      }
    }
    return { visibleTopicIds, teacherIds };
  }

  function getScopedSubjects(actor: StoredUser) {
    const db = getDb();
    if (actor.role === 'teacher') {
      const allowedSubjects = getTeacherSubjectIds(actor);
      return db.subjects.filter((s) => allowedSubjects.has(s.id));
    }
    if (actor.role !== 'student') {
      return db.subjects;
    }
    const studentScope = getStudentAllowedSubjectIds(actor);
    if (studentScope.hasScope) {
      return db.subjects.filter((s) => studentScope.subjectIds.has(s.id));
    }
    const { visibleTopicIds, teacherIds } = getStudentVisibleTopicIds(actor);
    const visibleSubjectIds = new Set(
      db.topics.filter((t) => visibleTopicIds.has(t.id)).map((t) => t.subject_id),
    );
    for (const sc of db.schedule) {
      if (
        sc.entry_type !== 'duty' &&
        sc.subject_id &&
        sc.teacher_id &&
        teacherIds.has(sc.teacher_id) &&
        (!actor.class_id || sc.class_id === actor.class_id)
      ) {
        visibleSubjectIds.add(sc.subject_id);
      }
    }
    return db.subjects.filter((s) => visibleSubjectIds.has(s.id));
  }

  function getScopedTopics(actor: StoredUser) {
    const db = getDb();
    if (actor.role === 'teacher') {
      const allowedSubjects = getTeacherSubjectIds(actor);
      return db.topics.filter((t) => allowedSubjects.has(t.subject_id));
    }
    if (actor.role !== 'student') {
      return db.topics;
    }
    const { visibleTopicIds } = getStudentVisibleTopicIds(actor);
    return db.topics.filter((t) => visibleTopicIds.has(t.id));
  }

  function sanitizeMatchPairsInput(
    rawPairs: unknown,
  ): { ok: true; pairs: Array<{ left: string; right: string }> } | { ok: false; error: string } {
    if (!Array.isArray(rawPairs)) {
      return { ok: false, error: 'Match questions require at least 2 matching pairs.' };
    }
    const pairs: Array<{ left: string; right: string }> = [];
    const seenLeft = new Set<string>();
    for (const item of rawPairs) {
      const left = String((item as { left?: unknown })?.left ?? '').trim();
      const right = String((item as { right?: unknown })?.right ?? '').trim();
      if (!left && !right) continue;
      if (!left || !right) {
        return { ok: false, error: 'Every matching row must include both a left prompt and a right match.' };
      }
      const key = left.toLowerCase();
      if (seenLeft.has(key)) {
        return { ok: false, error: `Duplicate left-column item "${left}" is not allowed in Match questions.` };
      }
      seenLeft.add(key);
      pairs.push({ left, right });
    }
    if (pairs.length < 2) {
      return { ok: false, error: 'Match questions require at least 2 complete pairs.' };
    }
    if (pairs.length > 10) {
      return { ok: false, error: 'Match questions support up to 10 pairs.' };
    }
    return { ok: true, pairs };
  }

  function sanitizeAnswerGroupsInput(rawGroups: unknown): Array<{ values: string[]; prompt?: string }> {
    if (!Array.isArray(rawGroups)) return [];
    const cleaned: Array<{ values: string[]; prompt?: string }> = [];
    for (const g of rawGroups) {
      const values = Array.isArray((g as { values?: unknown })?.values)
        ? (g as { values: unknown[] }).values.map((v) => String(v ?? '').trim()).filter(Boolean)
        : [];
      if (values.length === 0) continue;
      const rawPrompt = (g as { prompt?: unknown })?.prompt;
      const prompt = typeof rawPrompt === 'string' ? rawPrompt.trim().slice(0, 240) : '';
      cleaned.push(prompt ? { values, prompt } : { values });
    }
    return cleaned;
  }

  function extractSlotPrompts(groups: Array<{ values: string[]; prompt?: string }>): string[] | undefined {
    if (!Array.isArray(groups) || groups.length === 0) return undefined;
    const prompts = groups.map((g) => (g.prompt ? String(g.prompt).trim() : ''));
    return prompts.some(Boolean) ? prompts : undefined;
  }

  function getScopedQuestions(actor: StoredUser) {
    const db = getDb();
    const canSeeAnswers = actor.role === 'owner' || actor.role === 'admin' || actor.role === 'teacher';
    const sharesList = db.question_teacher_shares || [];
    let sourceQuestions = db.questions;
    if (actor.role === 'owner') {
      const activeSchoolId = getActiveOwnerSchoolId();
      if (activeSchoolId) {
        sourceQuestions = sourceQuestions.filter((q) => {
          const creator = q.created_by ? db.users.find((u) => u.id === q.created_by) : null;
          if (!creator || creator.role === 'owner') return true;
          return isSameSchool(activeSchoolId, creator.school_id);
        });
      }
    } else if (actor.role === 'student') {
      const teacherIds = getStudentTeacherIds(actor);
      sourceQuestions = sourceQuestions.filter((q) => canStudentAccessQuestion(actor, q, teacherIds));
    } else if (actor.role === 'teacher' || actor.role === 'admin') {
      const allowedTopicIds =
        actor.role === 'teacher'
          ? new Set(
              db.topics.filter((t) => getTeacherSubjectIds(actor).has(t.subject_id)).map((t) => t.id),
            )
          : null;
      sourceQuestions = sourceQuestions.filter((q) => {
        if (actor.role === 'teacher' && hasTeacherQuestionShare(actor.id, q.id)) {
          return true;
        }
        if (allowedTopicIds && !allowedTopicIds.has(q.topic_id)) return false;
        const creator = q.created_by ? db.users.find((u) => u.id === q.created_by) : null;
        if (creator && creator.role !== 'owner' && !isSameSchool(actor.school_id, creator.school_id)) {
          return false;
        }
        return true;
      });
    }
    return sourceQuestions.map((q) => {
      const creator = q.created_by ? db.users.find((u) => u.id === q.created_by) : null;
      const creatorSchool = creator?.school_id
        ? db.schools.find((s) => s.id === creator.school_id)
        : null;
      const topic = db.topics.find((t) => t.id === q.topic_id);
      const subject = topic ? db.subjects.find((s) => s.id === topic.subject_id) : null;
      const mode = q.answer_mode || 'short';
      const pairs = mode === 'match' && Array.isArray(q.match_pairs) ? q.match_pairs : [];
      const slotPrompts = extractSlotPrompts(q.answer_groups);
      const directShareForTeacher =
        actor.role === 'teacher'
          ? sharesList.find((s) => s.question_id === q.id && s.target_teacher_id === actor.id) || null
          : null;
      const sharedToTeachers =
        actor.role === 'owner'
          ? sharesList
              .filter((s) => s.question_id === q.id)
              .map((s) => {
                const targetTeacher = db.users.find((u) => u.id === s.target_teacher_id);
                if (!targetTeacher) return null;
                const targetSchool = targetTeacher.school_id
                  ? db.schools.find((sc) => sc.id === targetTeacher.school_id)
                  : null;
                return {
                  teacher_id: targetTeacher.id,
                  teacher_name: targetTeacher.full_name,
                  school_id: targetTeacher.school_id ?? null,
                  school_name: targetSchool?.name ?? null,
                  shared_at: s.created_at,
                };
              })
              .filter((x): x is NonNullable<typeof x> => Boolean(x))
          : undefined;
      return {
        id: q.id,
        topic_id: q.topic_id,
        ...(topic ? { topic_name: topic.name } : {}),
        ...(subject ? { subject_name: subject.name } : {}),
        title: q.title,
        stage: q.stage,
        target_year_group: q.target_year_group ?? null,
        image_url: q.image_url,
        audio_url: q.audio_url ?? null,
        audio_name: q.audio_name ?? null,
        points: q.points,
        slot_count: q.answer_groups.length,
        ...(slotPrompts ? { slot_prompts: slotPrompts } : {}),
        image_width_cm: q.image_width_cm,
        require_multi: q.require_multi,
        answer_mode: mode,
        ...(Array.isArray(q.mcq_options) && q.mcq_options.length > 0 ? { mcq_options: q.mcq_options } : {}),
        ...(pairs.length > 0
          ? {
              match_left_items: pairs.map((p) => p.left),
              match_right_items: shuffleStrings(pairs.map((p) => p.right)),
            }
          : {}),
        ...(Array.isArray(q.standards) && q.standards.length > 0 ? { standards: q.standards } : {}),
        created_by: q.created_by ?? null,
        created_by_name: creator?.full_name ?? q.created_by_name ?? null,
        created_by_role: creator?.role ?? null,
        ...(canSeeAnswers
          ? {
              created_by_school_id: creator?.school_id ?? null,
              created_by_school_name: creatorSchool?.name ?? null,
            }
          : {}),
        ...(directShareForTeacher
          ? {
              shared_by_owner: true,
              shared_at: directShareForTeacher.created_at,
            }
          : {}),
        ...(sharedToTeachers && sharedToTeachers.length > 0
          ? { shared_to_teachers: sharedToTeachers }
          : {}),
        ...(canSeeAnswers ? { seen_by: getScopedContentViewers(actor, 'question', q.id) } : {}),
        created_at: q.created_at,
        ...(canSeeAnswers
          ? {
              answer_groups: q.answer_groups,
              ...(pairs.length > 0 ? { match_pairs: pairs } : {}),
            }
          : {}),
      };
    });
  }

  function canStaffSeeViewer(actor: StoredUser, viewer: StoredUser): boolean {
    if (viewer.role !== 'student' && viewer.role !== 'parent') return false;
    if (actor.role === 'owner') {
      const activeSchoolId = getActiveOwnerSchoolId();
      if (!activeSchoolId) return true;
      if (isSameSchool(activeSchoolId, viewer.school_id)) return true;
      if (viewer.role === 'parent') {
        const db = getDb();
        return Boolean(
          viewer.child_ids?.some((cid) => {
            const st = db.users.find((u) => u.id === cid && u.role === 'student');
            return Boolean(st && isSameSchool(activeSchoolId, st.school_id));
          }),
        );
      }
      return false;
    }
    const db = getDb();
    if (actor.role === 'admin') {
      return isSameSchool(actor.school_id, viewer.school_id);
    }
    if (actor.role === 'teacher') {
      if (viewer.role === 'student') {
        return canAccessStudent(actor, viewer);
      }
      const childIds = Array.isArray(viewer.child_ids) ? viewer.child_ids : [];
      if (childIds.length > 0) {
        return childIds.some((cid) => {
          const child = db.users.find((u) => u.id === cid && u.role === 'student');
          return Boolean(child && canAccessStudent(actor, child));
        });
      }
      return isSameSchool(actor.school_id, viewer.school_id);
    }
    return false;
  }

  function getScopedContentViewers(
    actor: StoredUser,
    contentType: TrackedContentType,
    contentId: string,
  ) {
    if (actor.role !== 'owner' && actor.role !== 'admin' && actor.role !== 'teacher') {
      return [];
    }
    const db = getDb();
    const list: Array<{
      viewer_id: string;
      viewer_name: string;
      viewer_role: 'student' | 'parent';
      first_seen_at: string;
      last_seen_at: string;
      view_count: number;
    }> = [];
    for (const v of db.content_views || []) {
      if (v.content_type !== contentType || v.content_id !== contentId) continue;
      const viewer = db.users.find((u) => u.id === v.viewer_id);
      if (!viewer || (viewer.role !== 'student' && viewer.role !== 'parent')) continue;
      if (!canStaffSeeViewer(actor, viewer)) continue;
      list.push({
        viewer_id: viewer.id,
        viewer_name: viewer.full_name,
        viewer_role: viewer.role,
        first_seen_at: v.first_seen_at,
        last_seen_at: v.last_seen_at,
        view_count: v.view_count || 1,
      });
    }
    return list.sort((a, b) => b.last_seen_at.localeCompare(a.last_seen_at));
  }

  function canViewerAccessMaterial(actor: StoredUser, m: StoredDatabase['materials'][number]): boolean {
    const db = getDb();
    const author = m.teacher_id !== 'system' ? db.users.find((u) => u.id === m.teacher_id) : null;
    const matSchoolId = m.school_id ?? author?.school_id ?? null;
    if (actor.role === 'student') {
      const studentTeacherIds = getStudentTeacherIds(actor);
      if (m.teacher_id !== 'system' && !isSameSchool(actor.school_id, matSchoolId)) return false;
      if (!m.teacher_id || !studentTeacherIds.has(m.teacher_id)) return false;
      if (m.topic_id && !isTopicAllowedForStudent(actor, m.topic_id)) return false;
      if (!matchesStudentYearGroup(actor, m.target_year_group)) return false;
      if (m.class_id && actor.class_id && m.class_id !== actor.class_id) return false;
      if (m.class_id && !actor.class_id) return false;
      return true;
    }
    if (actor.role === 'parent') {
      if (m.teacher_id === 'system') return true;
      if (isSameSchool(actor.school_id, matSchoolId)) return true;
      const childIds = Array.isArray(actor.child_ids) ? actor.child_ids : [];
      return childIds.some((cid) => {
        const child = db.users.find((u) => u.id === cid && u.role === 'student');
        return Boolean(child && canViewerAccessMaterial(child, m));
      });
    }
    return true;
  }

  function upsertContentView(
    actor: StoredUser,
    contentType: TrackedContentType,
    contentId: string,
  ): boolean {
    if (actor.role !== 'student' && actor.role !== 'parent') return false;
    const db = getDb();
    if (!Array.isArray(db.content_views)) db.content_views = [];
    const nowIso = new Date().toISOString();
    const existing = db.content_views.find(
      (v) =>
        v.content_type === contentType &&
        v.content_id === contentId &&
        v.viewer_id === actor.id,
    );
    if (existing) {
      existing.last_seen_at = nowIso;
      existing.view_count = (existing.view_count || 1) + 1;
      existing.viewer_role = actor.role;
      return true;
    }
    db.content_views.push({
      id: `cv-${crypto.randomUUID()}`,
      content_type: contentType,
      content_id: contentId,
      viewer_id: actor.id,
      viewer_role: actor.role,
      school_id: actor.school_id ?? null,
      first_seen_at: nowIso,
      last_seen_at: nowIso,
      view_count: 1,
    });
    return true;
  }

  function getScopedQuestionAssignments(actor: StoredUser) {
    const db = getDb();
    let list = db.question_assignments;
    if (actor.role === 'owner') {
      const activeSchoolId = getActiveOwnerSchoolId();
      if (activeSchoolId) {
        list = list.filter((a) => {
          const t = db.users.find((u) => u.id === a.teacher_id);
          const cls = a.class_id ? db.classes.find((c) => c.id === a.class_id) : null;
          return isSameSchool(activeSchoolId, cls?.school_id ?? t?.school_id);
        });
      }
    } else if (actor.role === 'teacher') {
      const accessibleTeachers = getAccessibleTeacherIds(actor);
      list = list.filter((a) => accessibleTeachers.has(a.teacher_id));
    } else if (actor.role === 'admin') {
      list = list.filter((a) => {
        const t = db.users.find((u) => u.id === a.teacher_id);
        return Boolean(t && isSameSchool(actor.school_id, t.school_id));
      });
    }
    return list.map((a) => ({
      ...a,
      class_name: a.class_id
        ? db.classes.find((c) => c.id === a.class_id)?.name || undefined
        : undefined,
    }));
  }

  function getScopedTasks(actor: StoredUser) {
    const db = getDb();
    if (actor.role === 'student' || actor.role === 'parent') return [];
    const supervised = getSupervisedStaffIds(actor);
    let list = db.tasks || [];
    if (actor.role === 'owner') {
      const activeSchoolId = getActiveOwnerSchoolId();
      if (activeSchoolId) {
        list = list.filter((t) => {
          const assignee = db.users.find((u) => u.id === t.assigned_to);
          return isSameSchool(activeSchoolId, t.school_id ?? assignee?.school_id);
        });
      }
    } else if (actor.role === 'admin') {
      list = list.filter((t) => {
        const assignee = db.users.find((u) => u.id === t.assigned_to);
        return isSameSchool(actor.school_id, t.school_id ?? assignee?.school_id);
      });
    } else if (actor.role === 'teacher') {
      list = list.filter(
        (t) =>
          t.assigned_to === actor.id ||
          t.created_by === actor.id ||
          supervised.has(t.assigned_to),
      );
    }

    const urgencyWeight: Record<string, number> = {
      urgent: 0,
      high: 1,
      medium: 2,
      low: 3,
    };

    return [...list].sort((a, b) => {
      if (a.status === 'completed' && b.status !== 'completed') return 1;
      if (a.status !== 'completed' && b.status === 'completed') return -1;
      const uw = (urgencyWeight[a.urgency] ?? 2) - (urgencyWeight[b.urgency] ?? 2);
      if (uw !== 0) return uw;
      return a.due_date.localeCompare(b.due_date) || b.created_at.localeCompare(a.created_at);
    });
  }

  function getScopedSolvedQuestionIds(actor: StoredUser) {
    const db = getDb();
    return Array.from(
      new Set(
        db.attempts
          .filter((a) => a.student_id === actor.id && a.is_correct)
          .map((a) => a.question_id),
      ),
    );
  }

  function getUnreadMessageCount(actor: StoredUser) {
    const db = getDb();
    return db.messages.filter((m) => m.recipient_id === actor.id && !m.read).length;
  }

  app.post('/api/presence/ping', requireAuth, (req: AuthedRequest, res: Response) => {
    const realActor = req.realAuthUser || req.authUser!;
    recordUserPresence(realActor.id);
    res.json({ ok: true, ts: Date.now(), users: getScopedPresenceUsers(req.authUser!) });
  });

  app.get('/api/presence', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ users: getScopedPresenceUsers(req.authUser!) });
  });

  app.get('/api/workspace/bootstrap', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const leader = req.realAuthUser || actor;
    const isStaff = actor.role !== 'student' && actor.role !== 'parent';
    const visibleSchoolRequests =
      actor.role === 'owner'
        ? db.school_creation_requests || []
        : isStaff
          ? (db.school_creation_requests || []).filter((r) => r.requested_by === actor.id)
          : [];
    const restrictedAccounts =
      actor.role === 'owner'
        ? (db.restricted_accounts || []).map(({ blocked_identifiers_hmac: _h, ...rest }) => rest)
        : [];
    res.json({
      schools: getScopedSchools(actor),
      classes: getScopedClasses(actor),
      year_groups: getScopedYearGroups(actor),
      departments: getScopedDepartments(actor),
      users: getScopedUsers(actor),
      subjects: getScopedSubjects(actor),
      topics: getScopedTopics(actor),
      questions: getScopedQuestions(actor),
      unread_count: getUnreadMessageCount(actor),
      question_assignments: isStaff ? getScopedQuestionAssignments(actor) : [],
      staff: getScopedSupervisedStaff(leader),
      tasks: isStaff ? getScopedTasks(actor) : [],
      presence_users: getScopedPresenceUsers(actor),
      solved_question_ids: actor.role === 'student' ? getScopedSolvedQuestionIds(actor) : [],
      school_creation_requests: visibleSchoolRequests,
      owner_audit_alerts: actor.role === 'owner' ? (db.owner_audit_alerts || []).slice(0, 100) : [],
      restricted_accounts: restrictedAccounts,
      demo_school_present: isDemoSchoolPresent(db),
      ...(actor.role === 'owner' ? { demo_credentials: getDemoCredentialsGrouped() } : {}),
    });
  });

  // --- SCHEDULE EXPIRY & 5-MINUTE LESSON/DUTY REMINDER WORKER ---
  const sentScheduleReminders = new Set<string>();
  const WEEKDAY_NAMES: DayOfWeek[] = [
    'Sunday',
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
  ];

  function getClockForOffset(tzOffsetMin = 0): {
    dateStr: string;
    dayName: DayOfWeek;
    hhmm: string;
    minutesOfDay: number;
  } {
    const shifted = new Date(Date.now() - tzOffsetMin * 60_000);
    const yyyy = shifted.getUTCFullYear();
    const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(shifted.getUTCDate()).padStart(2, '0');
    const hh = shifted.getUTCHours();
    const min = shifted.getUTCMinutes();
    return {
      dateStr: `${yyyy}-${mm}-${dd}`,
      dayName: WEEKDAY_NAMES[shifted.getUTCDay()],
      hhmm: `${String(hh).padStart(2, '0')}:${String(min).padStart(2, '0')}`,
      minutesOfDay: hh * 60 + min,
    };
  }

  function parseHhmmToMinutes(hhmm: string): number | null {
    const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return h * 60 + min;
  }

  function pruneExpiredOneTimeScheduleEntries(): boolean {
    const db = getDb();
    const before = db.schedule.length;
    db.schedule = db.schedule.filter((entry) => {
      if (entry.recurrence !== 'one_time' || !entry.one_time_date) return true;
      const tzOff = typeof (entry as { tz_offset_min?: number }).tz_offset_min === 'number'
        ? (entry as { tz_offset_min?: number }).tz_offset_min!
        : 0;
      const clock = getClockForOffset(tzOff);
      if (entry.one_time_date < clock.dateStr) return false;
      if (entry.one_time_date === clock.dateStr && entry.end_time <= clock.hhmm) return false;
      return true;
    });
    if (db.schedule.length !== before) {
      saveDb();
      broadcastEvent('schedule:updated', { expired_cleaned: true });
      return true;
    }
    return false;
  }

  function checkScheduleReminders(): void {
    const db = getDb();
    for (const entry of db.schedule) {
      if (!entry.teacher_id) continue;
      const tzOff = typeof (entry as { tz_offset_min?: number }).tz_offset_min === 'number'
        ? (entry as { tz_offset_min?: number }).tz_offset_min!
        : 0;
      const clock = getClockForOffset(tzOff);
      const isToday =
        entry.recurrence === 'one_time'
          ? entry.one_time_date === clock.dateStr
          : entry.day_of_week === clock.dayName;
      if (!isToday) continue;

      const startMin = parseHhmmToMinutes(entry.start_time);
      if (startMin === null) continue;
      const diff = startMin - clock.minutesOfDay;
      if (diff >= 1 && diff <= 5) {
        const reminderKey = `${entry.id}:${clock.dateStr}:${entry.start_time}`;
        if (!sentScheduleReminders.has(reminderKey)) {
          sentScheduleReminders.add(reminderKey);
          if (sentScheduleReminders.size > 500) {
            const first = sentScheduleReminders.values().next().value;
            if (first) sentScheduleReminders.delete(first);
          }
          const enriched = {
            ...entry,
            class_name: entry.class_id
              ? db.classes.find((c) => c.id === entry.class_id)?.name || 'Class'
              : entry.entry_type === 'duty'
                ? 'Duty'
                : 'All Classes',
            subject_name: entry.subject_id
              ? db.subjects.find((s) => s.id === entry.subject_id)?.name || entry.subject_label || 'General'
              : entry.subject_label || (entry.entry_type === 'duty' ? 'Teacher Duty' : 'General'),
            teacher_name: db.users.find((u) => u.id === entry.teacher_id)?.full_name || 'Teacher',
          };
          broadcastEvent(
            'schedule:reminder',
            { entry: enriched, minutes_until: diff },
            (u) => u.id === entry.teacher_id,
          );
          const isDutyRem = entry.entry_type === 'duty';
          void sendDevicePushToUsers([entry.teacher_id], {
            title: isDutyRem
              ? `Upcoming Duty in ${diff} min`
              : `Upcoming Lesson in ${diff} min: ${enriched.subject_name}`,
            body: `${entry.start_time}–${entry.end_time}${!isDutyRem ? ` · ${enriched.class_name}` : ''}${entry.room ? ` · Room ${entry.room}` : ''}`,
            tag: `schedule-${entry.id}-${clock.dateStr}`,
          });
        }
      }
    }
  }

  const scheduleWorkerTimer = setInterval(() => {
    try {
      pruneExpiredOneTimeScheduleEntries();
      checkScheduleReminders();
    } catch {
      // Non-fatal periodic tick
    }
  }, 30_000);
  scheduleWorkerTimer.unref?.();

  // Safe file serving from uploads directory (with Supabase Storage fallback after container wake)
  app.get('/uploads/:filename', async (req, res) => {
    const rawName = path.basename(req.params.filename || '');
    const resolved = path.resolve(UPLOADS_DIR, rawName);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    if (!fs.existsSync(resolved)) {
      const cloudBuf = await downloadCloudAsset(`uploads/${rawName}`);
      if (!cloudBuf) {
        res.status(404).json({ error: 'File not found.' });
        return;
      }
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      fs.writeFileSync(resolved, cloudBuf);
    }
    res.sendFile(resolved);
  });

  // Sandboxed HTML game serving (isolated opaque origin without allow-same-origin)
  const serveDeployedGame = async (req: Request, res: Response) => {
    const rawId = String(req.params.gameId || '');
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(rawId)) {
      res.status(404).send('Game not found.');
      return;
    }
    const gameDir = path.resolve(GAMES_DIR, rawId);
    const targetFile = path.resolve(gameDir, 'index.html');
    if (!targetFile.startsWith(GAMES_DIR + path.sep)) {
      res.status(404).send('Game not found.');
      return;
    }
    if (!fs.existsSync(targetFile)) {
      const cloudBuf = await downloadCloudAsset(`games/${rawId}/index.html`);
      if (!cloudBuf) {
        res.status(404).send('Game not found.');
        return;
      }
      fs.mkdirSync(gameDir, { recursive: true });
      fs.writeFileSync(targetFile, cloudBuf);
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox allow-scripts allow-pointer-lock allow-forms;');
    res.sendFile(targetFile);
  };
  app.get('/games/:gameId', serveDeployedGame);
  app.get('/games/:gameId/index.html', serveDeployedGame);

  // Deployed HTML Games (Owner deploys; Students & Staff view/play)
  app.get('/api/games', requireAuth, (_req: AuthedRequest, res: Response) => {
    const db = getDb();
    const games = db.deployed_games
      .map((g) => ({
        ...g,
        deployed_by_name: db.users.find((u) => u.id === g.deployed_by)?.full_name || 'Platform Owner',
      }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    res.json({ games });
  });

  app.post('/api/games', requireAuth, requireRole('owner'), (req: AuthedRequest, res: Response) => {
    const handleDeploy = async () => {
      const db = getDb();
      const actor = req.authUser!;
      const title = String(req.body?.title || '').trim();
      const description = String(req.body?.description || '').trim();
      const filesMap = (req.files as Record<string, Express.Multer.File[]> | undefined) || {};
      const htmlFile = filesMap.html_file?.[0];
      const coverFile = filesMap.cover_file?.[0];
      const htmlCode = typeof req.body?.html_code === 'string' ? req.body.html_code : '';

      if (!title) {
        res.status(400).json({ error: 'Game title is required.' });
        return;
      }
      if (!htmlFile && !htmlCode.trim()) {
        res.status(400).json({ error: 'Upload an .html file or paste valid HTML game code.' });
        return;
      }

      const gameId = `game-${crypto.randomUUID().slice(0, 12)}`;
      if (!/^[a-zA-Z0-9_-]{4,64}$/.test(gameId)) {
        res.status(400).json({ error: 'Invalid game identifier.' });
        return;
      }
      const gameDir = path.resolve(GAMES_DIR, gameId);
      const indexPath = path.resolve(gameDir, 'index.html');
      if (!gameDir.startsWith(GAMES_DIR + path.sep) || !indexPath.startsWith(gameDir + path.sep)) {
        res.status(400).json({ error: 'Invalid destination path.' });
        return;
      }

      fs.mkdirSync(gameDir, { recursive: true });
      const htmlBuffer = htmlFile ? htmlFile.buffer : Buffer.from(htmlCode, 'utf8');
      fs.writeFileSync(indexPath, htmlBuffer);
      await uploadCloudAsset(`games/${gameId}/index.html`, htmlBuffer, 'text/html; charset=utf-8');

      let coverUrl: string | null = null;
      if (coverFile) {
        const ext = path.extname(coverFile.originalname || '').toLowerCase();
        const safeExt = ALLOWED_COVER_EXTS.has(ext) ? ext : '.png';
        const coverName = `game-cover-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`;
        const coverPath = path.resolve(UPLOADS_DIR, coverName);
        if (coverPath.startsWith(UPLOADS_DIR + path.sep)) {
          fs.writeFileSync(coverPath, coverFile.buffer);
          await uploadCloudAsset(`uploads/${coverName}`, coverFile.buffer, coverFile.mimetype || 'image/png');
          coverUrl = `/uploads/${coverName}`;
        }
      }

      const game = {
        id: gameId,
        title,
        description,
        cover_image_url: coverUrl,
        entry_url: `/games/${gameId}/index.html`,
        file_name: htmlFile?.originalname || 'index.html',
        deployed_by: actor.id,
        created_at: new Date().toISOString(),
      };
      db.deployed_games.unshift(game);
      saveDb();
      const enriched = { ...game, deployed_by_name: actor.full_name };
      broadcastEvent('games:updated', { game: enriched });
      res.json({ game: enriched });
    };

    if (req.is('multipart/form-data')) {
      gameUpload.fields([
        { name: 'html_file', maxCount: 1 },
        { name: 'cover_file', maxCount: 1 },
      ])(req, res, (err) => {
        if (err) {
          res.status(400).json({ error: err.message || 'Game upload failed.' });
          return;
        }
        void handleDeploy();
      });
      return;
    }

    void handleDeploy();
  });

  app.delete('/api/games/:id', requireAuth, requireRole('owner'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const gameId = String(req.params.id || '');
    const game = db.deployed_games.find((g) => g.id === gameId);
    if (!game) {
      res.status(404).json({ error: 'Deployed game not found.' });
      return;
    }
    if (/^[a-zA-Z0-9_-]{4,64}$/.test(gameId)) {
      const gameDir = path.resolve(GAMES_DIR, gameId);
      if (gameDir.startsWith(GAMES_DIR + path.sep) && fs.existsSync(gameDir)) {
        fs.rmSync(gameDir, { recursive: true, force: true });
      }
      void deleteCloudAsset(`games/${gameId}/index.html`);
      if (game.cover_image_url?.startsWith('/uploads/')) {
        void deleteCloudAsset(`uploads/${path.basename(game.cover_image_url)}`);
      }
    }
    db.deployed_games = db.deployed_games.filter((g) => g.id !== gameId);
    saveDb();
    broadcastEvent('games:updated', { deleted_id: gameId });
    res.json({ ok: true });
  });

  // --- GAME ARCADE: PLAY HISTORY, WINNERS & LIVE ONLINE STUDENT CHALLENGES ---
  function enrichArcadeChallenge(c: StoredDatabase['arcade_challenges'][number]) {
    const db = getDb();
    const challenger = db.users.find((u) => u.id === c.challenger_id);
    const opponent = db.users.find((u) => u.id === c.opponent_id);
    const winner = c.winner_id ? db.users.find((u) => u.id === c.winner_id) : null;
    return {
      ...c,
      challenger_name: challenger?.full_name || 'Student',
      opponent_name: opponent?.full_name || 'Student',
      winner_name: winner?.full_name || null,
      challenger_online: isUserOnlineNow(c.challenger_id),
      opponent_online: isUserOnlineNow(c.opponent_id),
    };
  }

  app.get('/api/arcade/state', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const runs = db.arcade_runs
      .filter((r) => {
        if (actor.role === 'owner') return true;
        const player = db.users.find((u) => u.id === r.student_id);
        const runSchool = r.school_id ?? player?.school_id ?? null;
        return isSameSchool(actor.school_id, runSchool);
      })
      .sort((a, b) => b.finished_at.localeCompare(a.finished_at))
      .slice(0, 120);

    const challenges = db.arcade_challenges
      .filter((c) => {
        if (actor.role === 'owner') return true;
        const chall = db.users.find((u) => u.id === c.challenger_id);
        const matchSchool = c.school_id ?? chall?.school_id ?? null;
        if (!isSameSchool(actor.school_id, matchSchool)) return false;
        if (actor.role === 'student') {
          return c.challenger_id === actor.id || c.opponent_id === actor.id || c.status === 'completed';
        }
        return true;
      })
      .map(enrichArcadeChallenge)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 80);

    res.json({ runs, challenges });
  });

  app.post('/api/arcade/runs', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const gameId = String(req.body?.game_id || '').trim();
    const game = db.deployed_games.find((g) => g.id === gameId);
    if (!game) {
      res.status(404).json({ error: 'Arcade game not found.' });
      return;
    }
    const rawScore = req.body?.score !== undefined && req.body?.score !== null ? Number(req.body.score) : null;
    const rawElapsed = req.body?.elapsed_ms !== undefined && req.body?.elapsed_ms !== null ? Number(req.body.elapsed_ms) : null;
    const won = Boolean(req.body?.won);

    const run = {
      id: `arun-${crypto.randomUUID()}`,
      game_id: game.id,
      game_title: game.title,
      student_id: actor.id,
      student_name: actor.full_name,
      school_id: actor.school_id ?? null,
      mode: 'solo' as const,
      score: rawScore !== null && Number.isFinite(rawScore) ? Math.max(0, Math.round(rawScore)) : null,
      elapsed_ms: rawElapsed !== null && Number.isFinite(rawElapsed) ? Math.max(0, Math.round(rawElapsed)) : null,
      won,
      finished_at: new Date().toISOString(),
    };
    db.arcade_runs.unshift(run);
    if (won && actor.role === 'student') {
      actor.score = (actor.score || 0) + 10;
    }
    saveDb();
    broadcastEvent('arcade:updated', { run_id: run.id });
    if (won && actor.role === 'student') {
      broadcastEvent('leaderboard:updated', { student_id: actor.id });
    }
    res.json({ run, new_score: actor.score });
  });

  app.post('/api/arcade/challenges', requireAuth, requireRole('student'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const gameId = String(req.body?.game_id || '').trim();
    const opponentId = String(req.body?.opponent_id || '').trim();
    const game = db.deployed_games.find((g) => g.id === gameId);
    if (!game) {
      res.status(404).json({ error: 'Select a valid Arcade game to challenge with.' });
      return;
    }
    if (!opponentId || opponentId === actor.id) {
      res.status(400).json({ error: 'Choose an online classmate to challenge.' });
      return;
    }
    const opponent = db.users.find((u) => u.id === opponentId && u.role === 'student');
    if (!opponent || !isSameSchool(actor.school_id, opponent.school_id)) {
      res.status(403).json({ error: 'You can only challenge students in your own school.' });
      return;
    }
    // Both challenger and opponent MUST be online right now
    const challengerTs = getUserLastSeenMs(actor);
    const opponentTs = getUserLastSeenMs(opponent);
    const nowMs = Date.now();
    if (!challengerTs || nowMs - challengerTs > ONLINE_WINDOW_MS || !opponentTs || nowMs - opponentTs > ONLINE_WINDOW_MS) {
      res.status(400).json({
        error: `${opponent.full_name} must be online right now (along with you) to start a live Arcade challenge.`,
      });
      return;
    }

    const existingActiveOrPending = db.arcade_challenges.find(
      (c) =>
        (c.status === 'pending' || c.status === 'active') &&
        ((c.challenger_id === actor.id && c.opponent_id === opponent.id) ||
          (c.challenger_id === opponent.id && c.opponent_id === actor.id)),
    );
    if (existingActiveOrPending) {
      res.status(409).json({ error: `You already have an open Arcade challenge with ${opponent.full_name}.` });
      return;
    }

    const challenge = {
      id: `ach-${crypto.randomUUID()}`,
      game_id: game.id,
      game_title: game.title,
      school_id: actor.school_id ?? opponent.school_id ?? null,
      challenger_id: actor.id,
      opponent_id: opponent.id,
      status: 'pending' as const,
      winner_id: null,
      started_at: null,
      finished_at: null,
      challenger_elapsed_ms: null,
      opponent_elapsed_ms: null,
      challenger_score: null,
      opponent_score: null,
      created_at: new Date().toISOString(),
    };
    db.arcade_challenges.unshift(challenge);
    saveDb();
    const enriched = enrichArcadeChallenge(challenge);
    broadcastEvent('arcade:updated', { challenge: enriched });
    res.json({ challenge: enriched });
  });

  app.post('/api/arcade/challenges/:id/accept', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const ch = db.arcade_challenges.find((c) => c.id === req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'Arcade challenge not found.' });
      return;
    }
    if (ch.opponent_id !== actor.id) {
      res.status(403).json({ error: 'Only the challenged student can accept this Arcade match.' });
      return;
    }
    if (ch.status !== 'pending') {
      res.status(400).json({ error: 'This Arcade challenge is no longer pending.' });
      return;
    }
    const challenger = db.users.find((u) => u.id === ch.challenger_id);
    const challengerTs = challenger ? getUserLastSeenMs(challenger) : null;
    if (!challengerTs || Date.now() - challengerTs > 65_000) {
      ch.status = 'cancelled';
      saveDb();
      broadcastEvent('arcade:updated', { challenge: enrichArcadeChallenge(ch) });
      res.status(400).json({ error: 'Challenger went offline before the match started.' });
      return;
    }
    ch.status = 'active';
    ch.started_at = new Date().toISOString();
    saveDb();
    const enriched = enrichArcadeChallenge(ch);
    broadcastEvent('arcade:updated', { challenge: enriched });
    res.json({ challenge: enriched });
  });

  app.post('/api/arcade/challenges/:id/decline', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const ch = db.arcade_challenges.find((c) => c.id === req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'Arcade challenge not found.' });
      return;
    }
    if (ch.challenger_id !== actor.id && ch.opponent_id !== actor.id) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    if (ch.status === 'pending') {
      ch.status = ch.challenger_id === actor.id ? 'cancelled' : 'declined';
      saveDb();
      broadcastEvent('arcade:updated', { challenge: enrichArcadeChallenge(ch) });
    }
    res.json({ challenge: enrichArcadeChallenge(ch) });
  });

  app.post('/api/arcade/challenges/:id/finish', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const ch = db.arcade_challenges.find((c) => c.id === req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'Arcade challenge not found.' });
      return;
    }
    if (ch.challenger_id !== actor.id && ch.opponent_id !== actor.id) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    const rawScore = req.body?.score !== undefined && req.body?.score !== null ? Number(req.body.score) : null;
    const rawElapsed = req.body?.elapsed_ms !== undefined && req.body?.elapsed_ms !== null ? Number(req.body.elapsed_ms) : null;
    const computedElapsed =
      rawElapsed !== null && Number.isFinite(rawElapsed) && rawElapsed >= 0
        ? Math.round(rawElapsed)
        : ch.started_at
          ? Math.max(0, Date.now() - Date.parse(ch.started_at))
          : null;
    const cleanScore = rawScore !== null && Number.isFinite(rawScore) ? Math.max(0, Math.round(rawScore)) : null;

    if (actor.id === ch.challenger_id) {
      if (computedElapsed !== null) ch.challenger_elapsed_ms = computedElapsed;
      if (cleanScore !== null) ch.challenger_score = cleanScore;
    } else {
      if (computedElapsed !== null) ch.opponent_elapsed_ms = computedElapsed;
      if (cleanScore !== null) ch.opponent_score = cleanScore;
    }

    // First student to finish wins!
    if (ch.status !== 'active' || ch.winner_id) {
      saveDb();
      res.json({
        challenge: enrichArcadeChallenge(ch),
        won: ch.winner_id === actor.id,
        already_finished: true,
        new_score: actor.score,
      });
      return;
    }

    const nowIso = new Date().toISOString();
    ch.status = 'completed';
    ch.winner_id = actor.id;
    ch.finished_at = nowIso;

    const opponentUserId = actor.id === ch.challenger_id ? ch.opponent_id : ch.challenger_id;
    const opponentUser = db.users.find((u) => u.id === opponentUserId);

    actor.score = (actor.score || 0) + 25;

    db.arcade_runs.unshift({
      id: `arun-${crypto.randomUUID()}`,
      game_id: ch.game_id,
      game_title: ch.game_title,
      student_id: actor.id,
      student_name: actor.full_name,
      school_id: ch.school_id ?? actor.school_id ?? null,
      mode: 'challenge',
      score: cleanScore,
      elapsed_ms: computedElapsed,
      won: true,
      opponent_id: opponentUserId,
      opponent_name: opponentUser?.full_name || 'Opponent',
      challenge_id: ch.id,
      finished_at: nowIso,
    });

    saveDb();
    const enriched = enrichArcadeChallenge(ch);
    broadcastEvent('arcade:updated', { challenge: enriched });
    broadcastEvent('leaderboard:updated', { student_id: actor.id });
    res.json({
      challenge: enriched,
      won: true,
      already_finished: false,
      new_score: actor.score,
    });
  });

  // --- FANTASY CHAMPION (Student Squad League under Game Arcade) ---
  function resolveFantasyTargetSchoolId(req: AuthedRequest): string | null {
    const actor = req.authUser!;
    if (actor.role === 'owner') {
      const requested = String(req.query?.school_id || req.body?.school_id || '').trim();
      if (requested && requested !== 'all') {
        const match = getDb().schools.find((s) => s.id === requested);
        if (match) return match.id;
      }
      const firstSchool = getDb().schools[0];
      return firstSchool ? firstSchool.id : null;
    }
    return actor.school_id ?? null;
  }

  function buildFantasyStatePayload(req: AuthedRequest, targetSchoolId: string | null) {
    const db = getDb();
    const actor = req.authUser!;
    const market = computeSchoolFantasyMarket(db, targetSchoolId);
    const marketMap = new Map(market.map((p) => [p.student_id, p]));
    const canManage = actor.role === 'student' || actor.role === 'owner';

    let myManagerCreated = false;
    let myManagerView: ReturnType<typeof buildFantasyManagerView> | null = null;
    if (actor.role === 'student') {
      const got = getOrCreateFantasyManager(db, actor, targetSchoolId, market);
      myManagerCreated = got.created;
      myManagerView = buildFantasyManagerView(got.manager, actor, marketMap);
    }

    const managersList = ensureFantasyManagersArray(db).filter((m) =>
      isSameSchool(targetSchoolId, m.school_id ?? null),
    );
    const userById = new Map(db.users.map((u) => [u.id, u]));
    const leaderboard = managersList
      .map((m) => buildFantasyManagerView(m, userById.get(m.manager_id), marketMap))
      .sort(
        (a, b) =>
          b.total_fantasy_pts - a.total_fantasy_pts ||
          b.net_worth - a.net_worth ||
          a.team_name.localeCompare(b.team_name),
      );

    const availableSchools =
      actor.role === 'owner'
        ? db.schools.map((s) => ({ id: s.id, name: s.name }))
        : targetSchoolId
          ? db.schools.filter((s) => s.id === targetSchoolId).map((s) => ({ id: s.id, name: s.name }))
          : [];

    if (myManagerCreated) {
      saveDb();
    }

    const accessibleClassIds = getTeacherClassIds(actor);
    const availableClasses =
      actor.role === 'owner' || actor.role === 'admin' || actor.role === 'teacher'
        ? db.classes
            .filter(
              (c) =>
                isSameSchool(targetSchoolId, c.school_id ?? null) &&
                (actor.role !== 'teacher' || accessibleClassIds.has(c.id)),
            )
            .map((c) => ({
              id: c.id,
              name: c.name,
              student_count: db.users.filter(
                (u) =>
                  u.role === 'student' &&
                  u.class_id === c.id &&
                  isSameSchool(targetSchoolId, u.school_id ?? null),
              ).length,
            }))
        : [];

    const studentById = new Map(db.users.filter((u) => u.role === 'student').map((u) => [u.id, u]));
    const recentDeductions = ensurePointDeductionsArray(db)
      .filter((d) => {
        if (!isSameSchool(targetSchoolId, d.school_id ?? null)) return false;
        if (actor.role === 'owner' || actor.role === 'admin') return true;
        if (actor.role === 'teacher') {
          const st = studentById.get(d.student_id);
          return st ? canAccessStudent(actor, st) : d.deducted_by === actor.id;
        }
        if (actor.role === 'student') return d.student_id === actor.id;
        if (actor.role === 'parent') return Boolean(actor.child_ids?.includes(d.student_id));
        return false;
      })
      .slice(0, 20);

    const deductibleStudentIds =
      actor.role === 'owner' || actor.role === 'admin' || actor.role === 'teacher'
        ? db.users
            .filter(
              (u) =>
                u.role === 'student' &&
                isSameSchool(targetSchoolId, u.school_id ?? null) &&
                canAccessStudent(actor, u),
            )
            .map((u) => u.id)
        : [];

    return {
      school_id: targetSchoolId,
      available_schools: availableSchools,
      available_classes: availableClasses,
      deductible_student_ids: deductibleStudentIds,
      can_manage: canManage && actor.role === 'student',
      is_staff_viewer: actor.role !== 'student',
      formation: FANTASY_FORMATION_SLOTS,
      my_team: myManagerView,
      market,
      leaderboard,
      recent_deductions: recentDeductions,
    };
  }

  app.get('/api/fantasy/state', requireAuth, (req: AuthedRequest, res: Response) => {
    const targetSchoolId = resolveFantasyTargetSchoolId(req);
    res.json(buildFantasyStatePayload(req, targetSchoolId));
  });

  app.post('/api/fantasy/team-name', requireAuth, requireRole('student'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const schoolId = actor.school_id ?? null;
    const rawName = String(req.body?.team_name || '').trim().replace(/\s+/g, ' ');
    if (rawName.length < 2 || rawName.length > 36) {
      res.status(400).json({ error: 'Team name must be between 2 and 36 characters.' });
      return;
    }
    const market = computeSchoolFantasyMarket(db, schoolId);
    const { manager } = getOrCreateFantasyManager(db, actor, schoolId, market);
    manager.team_name = rawName;
    manager.updated_at = new Date().toISOString();
    pushFantasyTx(manager, {
      type: 'rename',
      coins_delta: 0,
      pts_delta: 0,
      note: `Renamed club to "${rawName}"`,
    });
    saveDb();
    broadcastEvent('fantasy:updated', { school_id: schoolId, manager_id: actor.id });
    res.json(buildFantasyStatePayload(req, schoolId));
  });

  app.post('/api/fantasy/sign', requireAuth, requireRole('student'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const schoolId = actor.school_id ?? null;
    const studentId = String(req.body?.student_id || '').trim();
    const requestedSlotId = String(req.body?.slot_id || '').trim();

    const slotMeta = FANTASY_FORMATION_SLOTS.find((s) => s.slot_id === requestedSlotId);
    if (!slotMeta) {
      res.status(400).json({ error: 'Select a valid pitch slot.' });
      return;
    }

    const market = computeSchoolFantasyMarket(db, schoolId);
    const marketMap = new Map(market.map((p) => [p.student_id, p]));
    const targetPlayer = marketMap.get(studentId);
    if (!targetPlayer) {
      res.status(404).json({ error: 'Student player not found in your school market.' });
      return;
    }

    const { manager } = getOrCreateFantasyManager(db, actor, schoolId, market);
    const existingSamePlayer = manager.slots.find((s) => s.student_id === studentId);
    if (existingSamePlayer && existingSamePlayer.slot_id !== slotMeta.slot_id) {
      res.status(409).json({ error: `${targetPlayer.full_name} is already in your starting squad.` });
      return;
    }
    if (existingSamePlayer && existingSamePlayer.slot_id === slotMeta.slot_id) {
      res.json(buildFantasyStatePayload(req, schoolId));
      return;
    }

    const occupiedIdx = manager.slots.findIndex((s) => s.slot_id === slotMeta.slot_id);
    let refundCoins = 0;
    let autoBankedPts = 0;
    let autoBankedCoins = 0;
    let replacedName: string | null = null;
    let wasCaptain = false;
    let wasVice = false;

    if (occupiedIdx >= 0) {
      const oldSlot = manager.slots[occupiedIdx];
      const oldPlayer = marketMap.get(oldSlot.student_id);
      refundCoins = oldPlayer ? oldPlayer.market_value : oldSlot.signed_price;
      replacedName = oldPlayer?.full_name || 'Player';
      wasCaptain = manager.captain_id === oldSlot.student_id;
      wasVice = manager.vice_captain_id === oldSlot.student_id;

      // Auto-bank any unclaimed points from the outgoing player so managers never lose earned points
      if (oldPlayer) {
        const rawDelta = Math.max(0, oldPlayer.fantasy_pts - (oldSlot.signed_pts_baseline || 0));
        if (rawDelta > 0) {
          autoBankedPts = wasCaptain ? rawDelta * 2 : rawDelta;
          autoBankedCoins = autoBankedPts * FANTASY_COINS_PER_PT;
        }
      }
    }

    const availableCoins = manager.coins + refundCoins + autoBankedCoins;
    if (availableCoins < targetPlayer.market_value) {
      const shortfall = targetPlayer.market_value - availableCoins;
      res.status(400).json({
        error: `Not enough coins to sign ${targetPlayer.full_name}. You need ${shortfall} more coins.`,
      });
      return;
    }

    const nowIso = new Date().toISOString();
    if (occupiedIdx >= 0) {
      const oldSlot = manager.slots[occupiedIdx];
      manager.coins = availableCoins;
      manager.total_fantasy_pts += autoBankedPts;
      pushFantasyTx(manager, {
        type: 'sell',
        student_id: oldSlot.student_id,
        student_name: replacedName,
        coins_delta: refundCoins + autoBankedCoins,
        pts_delta: autoBankedPts,
        note:
          autoBankedPts > 0
            ? `Released ${replacedName} (+${refundCoins} value, +${autoBankedPts} pts banked)`
            : `Released ${replacedName} (+${refundCoins} coins)`,
      });
      manager.slots.splice(occupiedIdx, 1);
    }

    manager.coins -= targetPlayer.market_value;
    manager.slots.push({
      slot_id: slotMeta.slot_id,
      slot_role: slotMeta.slot_role,
      student_id: targetPlayer.student_id,
      signed_price: targetPlayer.market_value,
      signed_pts_baseline: targetPlayer.fantasy_pts,
      signed_at: nowIso,
    });

    if (wasCaptain || !manager.captain_id) {
      manager.captain_id = targetPlayer.student_id;
    }
    if (wasVice && manager.vice_captain_id !== manager.captain_id) {
      manager.vice_captain_id = targetPlayer.student_id;
    }
    if (manager.vice_captain_id === manager.captain_id) {
      const other = manager.slots.find((s) => s.student_id !== manager.captain_id);
      manager.vice_captain_id = other ? other.student_id : null;
    }

    pushFantasyTx(manager, {
      type: 'buy',
      student_id: targetPlayer.student_id,
      student_name: targetPlayer.full_name,
      coins_delta: -targetPlayer.market_value,
      pts_delta: 0,
      note: `Signed ${targetPlayer.full_name} to ${slotMeta.slot_role} slot`,
    });

    // One-time bonus when manager completes their first 5-player squad
    if (manager.slots.length === FANTASY_FORMATION_SLOTS.length && !manager.squad_ready_bonus_claimed) {
      manager.squad_ready_bonus_claimed = true;
      manager.coins += FANTASY_SQUAD_READY_BONUS_COINS;
      manager.total_fantasy_pts += FANTASY_SQUAD_READY_BONUS_PTS;
      pushFantasyTx(manager, {
        type: 'bonus',
        coins_delta: FANTASY_SQUAD_READY_BONUS_COINS,
        pts_delta: FANTASY_SQUAD_READY_BONUS_PTS,
        note: 'First full 5-player squad bonus!',
      });
    }

    manager.updated_at = nowIso;
    saveDb();
    broadcastEvent('fantasy:updated', { school_id: schoolId, manager_id: actor.id });
    res.json({
      ...buildFantasyStatePayload(req, schoolId),
      bonus_awarded:
        manager.slots.length === FANTASY_FORMATION_SLOTS.length &&
        manager.transactions[0]?.type === 'bonus',
    });
  });

  app.post('/api/fantasy/sell', requireAuth, requireRole('student'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const schoolId = actor.school_id ?? null;
    const slotId = String(req.body?.slot_id || '').trim();
    const market = computeSchoolFantasyMarket(db, schoolId);
    const marketMap = new Map(market.map((p) => [p.student_id, p]));
    const { manager } = getOrCreateFantasyManager(db, actor, schoolId, market);

    const idx = manager.slots.findIndex((s) => s.slot_id === slotId);
    if (idx < 0) {
      res.status(404).json({ error: 'Pitch slot is already empty.' });
      return;
    }

    const oldSlot = manager.slots[idx];
    const oldPlayer = marketMap.get(oldSlot.student_id);
    const refundCoins = oldPlayer ? oldPlayer.market_value : oldSlot.signed_price;
    const wasCaptain = manager.captain_id === oldSlot.student_id;
    let bankedPts = 0;
    let bankedCoins = 0;
    if (oldPlayer) {
      const rawDelta = Math.max(0, oldPlayer.fantasy_pts - (oldSlot.signed_pts_baseline || 0));
      if (rawDelta > 0) {
        bankedPts = wasCaptain ? rawDelta * 2 : rawDelta;
        bankedCoins = bankedPts * FANTASY_COINS_PER_PT;
      }
    }

    manager.slots.splice(idx, 1);
    manager.coins += refundCoins + bankedCoins;
    manager.total_fantasy_pts += bankedPts;

    if (wasCaptain) {
      manager.captain_id = manager.slots[0]?.student_id || null;
    }
    if (manager.vice_captain_id === oldSlot.student_id || manager.vice_captain_id === manager.captain_id) {
      const other = manager.slots.find((s) => s.student_id !== manager.captain_id);
      manager.vice_captain_id = other ? other.student_id : null;
    }

    pushFantasyTx(manager, {
      type: 'sell',
      student_id: oldSlot.student_id,
      student_name: oldPlayer?.full_name || 'Player',
      coins_delta: refundCoins + bankedCoins,
      pts_delta: bankedPts,
      note:
        bankedPts > 0
          ? `Sold ${oldPlayer?.full_name || 'Player'} (+${refundCoins} value, +${bankedPts} pts banked)`
          : `Sold ${oldPlayer?.full_name || 'Player'} (+${refundCoins} coins)`,
    });

    manager.updated_at = new Date().toISOString();
    saveDb();
    broadcastEvent('fantasy:updated', { school_id: schoolId, manager_id: actor.id });
    res.json(buildFantasyStatePayload(req, schoolId));
  });

  app.post('/api/fantasy/captain', requireAuth, requireRole('student'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const schoolId = actor.school_id ?? null;
    const studentId = String(req.body?.student_id || '').trim();
    const roleType = req.body?.role === 'vice_captain' ? 'vice_captain' : 'captain';

    const market = computeSchoolFantasyMarket(db, schoolId);
    const marketMap = new Map(market.map((p) => [p.student_id, p]));
    const { manager } = getOrCreateFantasyManager(db, actor, schoolId, market);

    const slot = manager.slots.find((s) => s.student_id === studentId);
    if (!slot) {
      res.status(400).json({ error: 'Pick a student currently in your starting squad.' });
      return;
    }

    const playerName = marketMap.get(studentId)?.full_name || 'Player';
    if (roleType === 'captain') {
      if (manager.vice_captain_id === studentId) {
        manager.vice_captain_id = manager.captain_id && manager.captain_id !== studentId ? manager.captain_id : null;
      }
      manager.captain_id = studentId;
      pushFantasyTx(manager, {
        type: 'captain',
        student_id: studentId,
        student_name: playerName,
        coins_delta: 0,
        pts_delta: 0,
        note: `Set ${playerName} as Captain (2× points)`,
      });
    } else {
      if (manager.captain_id === studentId) {
        res.status(400).json({ error: 'Captain and Vice-Captain must be different players.' });
        return;
      }
      manager.vice_captain_id = studentId;
      pushFantasyTx(manager, {
        type: 'vice_captain',
        student_id: studentId,
        student_name: playerName,
        coins_delta: 0,
        pts_delta: 0,
        note: `Set ${playerName} as Vice-Captain`,
      });
    }

    manager.updated_at = new Date().toISOString();
    saveDb();
    broadcastEvent('fantasy:updated', { school_id: schoolId, manager_id: actor.id });
    res.json(buildFantasyStatePayload(req, schoolId));
  });

  app.post('/api/fantasy/claim', requireAuth, requireRole('student'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const schoolId = actor.school_id ?? null;
    const market = computeSchoolFantasyMarket(db, schoolId);
    const marketMap = new Map(market.map((p) => [p.student_id, p]));
    const { manager } = getOrCreateFantasyManager(db, actor, schoolId, market);

    const pending = computePendingEarnings(manager, marketMap);
    if (pending.total_pending_pts <= 0 && pending.total_pending_coins <= 0) {
      res.status(400).json({ error: 'No new squad points to collect yet. Complete quizzes, practice, or win Arcade races!' });
      return;
    }

    for (const slot of manager.slots) {
      const player = marketMap.get(slot.student_id);
      if (player && player.fantasy_pts > slot.signed_pts_baseline) {
        slot.signed_pts_baseline = player.fantasy_pts;
      }
    }
    const own = marketMap.get(actor.id);
    if (own && own.fantasy_pts > manager.own_claimed_pts) {
      manager.own_claimed_pts = own.fantasy_pts;
    }

    const nowIso = new Date().toISOString();
    manager.coins += pending.total_pending_coins;
    manager.total_fantasy_pts += pending.total_pending_pts;
    manager.last_claimed_at = nowIso;
    manager.updated_at = nowIso;

    pushFantasyTx(manager, {
      type: 'claim',
      coins_delta: pending.total_pending_coins,
      pts_delta: pending.total_pending_pts,
      note: `Collected +${pending.total_pending_pts} pts & +${pending.total_pending_coins} coins${
        pending.chemistry_bonus_pts > 0 ? ` (incl. +${pending.chemistry_bonus_pts} chemistry)` : ''
      }`,
    });

    saveDb();
    broadcastEvent('fantasy:updated', { school_id: schoolId, manager_id: actor.id });
    res.json({
      ...buildFantasyStatePayload(req, schoolId),
      claimed_pts: pending.total_pending_pts,
      claimed_coins: pending.total_pending_coins,
    });
  });

  app.post('/api/fantasy/matchday-drop', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const targetSchoolId = resolveFantasyTargetSchoolId(req);
    const rawAmount = Number(req.body?.coins ?? 50);
    const coins = Number.isFinite(rawAmount) ? Math.max(10, Math.min(250, Math.round(rawAmount))) : 50;
    const note = String(req.body?.note || '').trim() || 'Matchday coin bonus drop';
    const rawTargetMode = String(req.body?.target_mode || '').trim().toLowerCase();
    const rawManagerIds: string[] = Array.isArray(req.body?.manager_ids)
      ? req.body.manager_ids.map((v: unknown) => String(v || '').trim()).filter(Boolean)
      : [];
    const targetMode: 'all' | 'selected' =
      rawTargetMode === 'selected' || (rawTargetMode !== 'all' && rawManagerIds.length > 0)
        ? 'selected'
        : 'all';

    const schoolManagers = ensureFantasyManagersArray(db).filter((m) =>
      isSameSchool(targetSchoolId, m.school_id ?? null),
    );
    const selectedSet = new Set(rawManagerIds);
    const list =
      targetMode === 'selected'
        ? schoolManagers.filter((m) => selectedSet.has(m.id) || selectedSet.has(m.manager_id))
        : schoolManagers;

    if (targetMode === 'selected' && list.length === 0) {
      res.status(400).json({ error: 'Select at least one team to send bonus coins to.' });
      return;
    }

    const nowIso = new Date().toISOString();
    for (const m of list) {
      m.coins += coins;
      m.updated_at = nowIso;
      pushFantasyTx(m, {
        type: 'bonus',
        coins_delta: coins,
        pts_delta: 0,
        note: `${note} (+${coins} coins)`,
      });
    }
    saveDb();
    broadcastEvent('fantasy:updated', { school_id: targetSchoolId });
    res.json({
      ...buildFantasyStatePayload(req, targetSchoolId),
      awarded_count: list.length,
      awarded_coins: coins,
      target_mode: targetMode,
      awarded_team_names: list.map((m) => m.team_name),
    });
  });

  // --- POINT DEDUCTIONS (affects platform score, ranking, and ALL Fantasy Champion teams containing the student) ---
  app.get('/api/points/deductions', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const filterStudentId = String(req.query?.student_id || '').trim();
    const filterClassId = String(req.query?.class_id || '').trim();
    const rawLimit = Number(req.query?.limit ?? 50);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(200, Math.round(rawLimit))) : 50;

    const studentMap = new Map(db.users.filter((u) => u.role === 'student').map((u) => [u.id, u]));
    const rows = ensurePointDeductionsArray(db).filter((d) => {
      if (filterStudentId && d.student_id !== filterStudentId) return false;
      if (filterClassId && d.class_id !== filterClassId) return false;
      if (actor.role === 'owner') {
        const activeSchoolId = getActiveOwnerSchoolId();
        return !activeSchoolId || isSameSchool(activeSchoolId, d.school_id ?? null);
      }
      if (actor.role === 'admin') {
        return isSameSchool(actor.school_id, d.school_id ?? null);
      }
      if (actor.role === 'teacher') {
        const st = studentMap.get(d.student_id);
        return st ? canAccessStudent(actor, st) : isSameSchool(actor.school_id, d.school_id ?? null) && d.deducted_by === actor.id;
      }
      if (actor.role === 'student') {
        return d.student_id === actor.id;
      }
      if (actor.role === 'parent') {
        return Boolean(actor.child_ids?.includes(d.student_id));
      }
      return false;
    });

    res.json({ deductions: rows.slice(0, limit) });
  });

  app.post('/api/points/deduct', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    if (actor.role === 'teacher' && !isTeacherActive(actor)) {
      res.status(403).json({ error: 'Your subscription or trial has expired. Redeem a gift code or renew to continue.' });
      return;
    }

    const rawScope = String(req.body?.scope || '').trim().toLowerCase();
    const scope: 'student' | 'class' = rawScope === 'class' ? 'class' : rawScope === 'student' ? 'student' : 'student';
    if (rawScope !== 'student' && rawScope !== 'class') {
      res.status(400).json({ error: 'Select whether to deduct from a student or a class.' });
      return;
    }

    const rawPoints = Number(req.body?.points);
    if (!Number.isFinite(rawPoints) || rawPoints <= 0) {
      res.status(400).json({ error: 'Enter a positive number of points to deduct.' });
      return;
    }
    const points = Math.max(1, Math.min(1000, Math.round(rawPoints)));
    const reason = String(req.body?.reason || '').trim().slice(0, 200) || null;

    let targetStudents: StoredUser[] = [];
    let targetClass: StoredDatabase['classes'][number] | null = null;

    if (scope === 'student') {
      const studentId = String(req.body?.student_id || '').trim();
      const student = db.users.find((u) => u.id === studentId && u.role === 'student');
      if (!student) {
        res.status(404).json({ error: 'Student not found.' });
        return;
      }
      if (!canAccessStudent(actor, student)) {
        res.status(403).json({ error: 'You do not have permission to deduct points from this student.' });
        return;
      }
      targetStudents = [student];
      if (student.class_id) {
        targetClass = db.classes.find((c) => c.id === student.class_id) || null;
      }
    } else {
      const classId = String(req.body?.class_id || '').trim();
      const cls = db.classes.find((c) => c.id === classId);
      if (!cls) {
        res.status(404).json({ error: 'Class not found.' });
        return;
      }
      const allowedClasses = getTeacherClassIds(actor);
      if (!allowedClasses.has(cls.id)) {
        res.status(403).json({ error: 'You do not have permission to deduct points from this class.' });
        return;
      }
      targetClass = cls;
      targetStudents = db.users.filter(
        (u) =>
          u.role === 'student' &&
          u.class_id === cls.id &&
          isSameSchool(cls.school_id ?? null, u.school_id ?? null) &&
          (actor.role !== 'teacher' || canAccessStudent(actor, u)),
      );
      if (targetStudents.length === 0) {
        res.status(400).json({ error: 'This class has no students to deduct points from.' });
        return;
      }
    }

    const deductionsArr = ensurePointDeductionsArray(db);
    const nowIso = new Date().toISOString();
    const createdRecords: NonNullable<StoredDatabase['point_deductions']> = [];
    const affectedTeamIdsSet = new Set<string>();
    const affectedTeamNamesSet = new Set<string>();
    const impactedSchoolIds = new Set<string | null>();

    // Snapshot pre-deduction Fantasy market points per school so pending baselines stay accurate
    const preMarketBySchool = new Map<string, Map<string, number>>();
    for (const student of targetStudents) {
      const sKey = student.school_id ?? '__none__';
      if (!preMarketBySchool.has(sKey)) {
        const m = computeSchoolFantasyMarket(db, student.school_id ?? null);
        preMarketBySchool.set(sKey, new Map(m.map((p) => [p.student_id, p.fantasy_pts])));
      }
    }

    for (const student of targetStudents) {
      const sKey = student.school_id ?? '__none__';
      const previousMarketPts = preMarketBySchool.get(sKey)?.get(student.id) || 0;
      const previousScore = Math.max(0, Math.round(student.score || 0));
      const newScore = Math.max(0, previousScore - points);
      student.score = newScore;

      const record: NonNullable<StoredDatabase['point_deductions']>[number] = {
        id: `pded-${crypto.randomUUID()}`,
        school_id: student.school_id ?? null,
        scope,
        class_id: targetClass?.id ?? student.class_id ?? null,
        class_name: targetClass?.name ?? null,
        student_id: student.id,
        student_name: student.full_name,
        points_deducted: points,
        previous_score: previousScore,
        new_score: newScore,
        fantasy_pts_deducted: points,
        affected_teams_count: 0,
        affected_team_names: [],
        reason,
        deducted_by: actor.id,
        deducted_by_name: actor.full_name,
        deducted_by_role: actor.role,
        created_at: nowIso,
      };
      deductionsArr.unshift(record);

      // Recompute market for this student's school now that the deduction record is present
      const postMarket = computeSchoolFantasyMarket(db, student.school_id ?? null);
      const newMarketPts = postMarket.find((p) => p.student_id === student.id)?.fantasy_pts ?? 0;

      // Apply deduction across the student's own Fantasy team AND every team that drafted this student
      const penaltyRes = applyFantasyPenaltyForStudent(db, {
        student,
        pointsDeducted: points,
        previousMarketPts,
        newMarketPts,
        reason,
        deductedByName: actor.full_name,
      });

      record.affected_teams_count = penaltyRes.affectedCount;
      record.affected_team_names = penaltyRes.affectedTeamNames;
      for (const team of penaltyRes.affectedTeams) {
        affectedTeamIdsSet.add(team.id);
        affectedTeamNamesSet.add(team.team_name);
      }
      impactedSchoolIds.add(student.school_id ?? null);
      createdRecords.push(record);
    }

    // Keep history bounded to latest 1000 records
    if (deductionsArr.length > 1000) {
      db.point_deductions = deductionsArr.slice(0, 1000);
    }

    saveDb();

    for (const sId of impactedSchoolIds) {
      broadcastEvent('fantasy:updated', { school_id: sId });
    }
    broadcastEvent('leaderboard:updated', {
      student_ids: targetStudents.map((s) => s.id),
    });

    res.json({
      ok: true,
      scope,
      class_id: targetClass?.id ?? null,
      class_name: targetClass?.name ?? null,
      points_deducted: points,
      reason,
      deducted_students_count: targetStudents.length,
      total_affected_teams: affectedTeamIdsSet.size,
      affected_team_names: Array.from(affectedTeamNamesSet),
      deductions: createdRecords,
      updated_students: targetStudents.map((s) => ({
        id: s.id,
        full_name: s.full_name,
        score: s.score,
      })),
    });
  });

  // Upload endpoint
  app.post('/api/uploads', requireAuth, (req: AuthedRequest, res: Response) => {
    upload.single('file')(req, res, async (err) => {
      if (err) {
        res.status(400).json({ error: err.message || 'Upload failed.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'No file provided.' });
        return;
      }
      try {
        const fileBuf = fs.readFileSync(req.file.path);
        await uploadCloudAsset(`uploads/${req.file.filename}`, fileBuf, req.file.mimetype);
      } catch {
        // Local file already written; best-effort cloud backup
      }
      res.json({
        url: `/uploads/${req.file.filename}`,
        originalName: req.file.originalname,
        mimeType: req.file.mimetype,
      });
    });
  });

  app.post('/api/uploads/batch', requireAuth, (req: AuthedRequest, res: Response) => {
    upload.array('files', 25)(req, res, async (err) => {
      if (err) {
        res.status(400).json({ error: err.message || 'Batch upload failed.' });
        return;
      }
      const files = (req.files as Express.Multer.File[] | undefined) || [];
      if (files.length === 0) {
        res.status(400).json({ error: 'Select at least one image or file to upload.' });
        return;
      }
      const out: Array<{ url: string; originalName: string; mimeType: string }> = [];
      for (const f of files) {
        try {
          const fileBuf = fs.readFileSync(f.path);
          await uploadCloudAsset(`uploads/${f.filename}`, fileBuf, f.mimetype);
        } catch {
          // Best-effort cloud backup
        }
        out.push({
          url: `/uploads/${f.filename}`,
          originalName: f.originalname,
          mimeType: f.mimetype,
        });
      }
      res.json({ files: out });
    });
  });

  // --- SUBSCRIPTIONS, INSTAPAY & GIFT PROMO CODES ---
  function normalizePromoCodeInput(raw: unknown): string {
    return String(raw || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '');
  }

  function validatePromoCodeEligibility(
    promo: PromoCodeRecord | undefined,
    role: PromoAllowedRole,
    userId?: string,
  ): { ok: true; promo: PromoCodeRecord } | { ok: false; status: number; error: string } {
    if (!promo) {
      return { ok: false, status: 404, error: 'Promo code not found. Check the spelling and try again.' };
    }
    if (!promo.active) {
      return { ok: false, status: 400, error: 'This promo code has been deactivated.' };
    }
    if (promo.expires_at && Date.parse(promo.expires_at) <= Date.now()) {
      return { ok: false, status: 400, error: 'This promo code has expired.' };
    }
    if (promo.used_count >= promo.max_uses) {
      return { ok: false, status: 400, error: 'This promo code has already reached its maximum number of gift uses.' };
    }
    if (!Array.isArray(promo.allowed_roles) || !promo.allowed_roles.includes(role)) {
      return {
        ok: false,
        status: 403,
        error: `This gift promo code is reserved for ${promo.allowed_roles.join(' / ')} accounts.`,
      };
    }
    if (userId && promo.redeemed_by.some((r) => r.user_id === userId)) {
      return { ok: false, status: 409, error: 'You have already redeemed this promo code.' };
    }
    return { ok: true, promo };
  }

  function applyPromoToStoredUser(
    user: StoredUser,
    promo: PromoCodeRecord,
    studentLimitOverride?: number | null,
  ): void {
    const nowIso = new Date().toISOString();
    promo.used_count += 1;
    promo.redeemed_by.push({
      user_id: user.id,
      user_name: user.full_name,
      role: user.role,
      redeemed_at: nowIso,
    });

    if (promo.duration_type === 'lifetime') {
      user.subscription_waived = true;
      user.waiver_expires_at = null;
      user.subscription_status = 'waived';
      user.subscription_expires_at = null;
      user.trial_ends_at = null;
    } else {
      const days = Math.max(1, Math.min(3650, Math.round(Number(promo.duration_days || 30))));
      const baseMs = Math.max(
        Date.now(),
        user.subscription_expires_at ? Date.parse(user.subscription_expires_at) || 0 : 0,
        user.trial_ends_at ? Date.parse(user.trial_ends_at) || 0 : 0,
      );
      const nextEndIso = new Date(baseMs + days * 86400000).toISOString();
      user.subscription_waived = true;
      user.waiver_expires_at = nextEndIso;
      user.subscription_status = 'waived';
      user.subscription_expires_at = nextEndIso;
      user.trial_ends_at = nextEndIso;
    }
    user.redeemed_promo_code = promo.code;

    if (user.role === 'teacher') {
      user.subscription_plan = 'teacher_annual';
      if (studentLimitOverride && studentLimitOverride > 0) {
        user.subscription_student_limit = studentLimitOverride;
      } else if (!user.subscription_student_limit) {
        user.subscription_student_limit = getDb().billing_settings.teacher_min_students || 20;
      }
    } else if (user.role === 'parent') {
      user.subscription_plan = 'parent_annual';
      user.subscription_student_limit = 1;
    }
  }

  app.get('/api/billing/public-info', (_req, res) => {
    const db = getDb();
    const s = db.billing_settings;
    res.json({
      instapay_handle: s.instapay_handle || '',
      instapay_link: s.instapay_link || '',
      instapay_account_name: s.instapay_account_name || 'Campfire Education',
      teacher_annual_fee_per_student: s.teacher_annual_fee_per_student,
      teacher_min_students: s.teacher_min_students,
      parent_annual_fee: s.parent_annual_fee,
      currency: s.currency || 'EGP',
    });
  });

  app.post('/api/billing/promo/validate', (req, res) => {
    const db = getDb();
    const cleanCode = normalizePromoCodeInput(req.body?.code);
    const rawRole = String(req.body?.role || 'parent').trim().toLowerCase();
    const role: PromoAllowedRole =
      rawRole === 'teacher' || rawRole === 'student' ? rawRole : 'parent';
    if (!cleanCode) {
      res.status(400).json({ error: 'Enter a promo code to validate.' });
      return;
    }
    const promo = (db.promo_codes || []).find((p) => p.code.toUpperCase() === cleanCode);
    const check = validatePromoCodeEligibility(promo, role);
    if (!check.ok) {
      res.status(check.status).json({ error: check.error });
      return;
    }
    res.json({
      valid: true,
      code: check.promo.code,
      duration_type: check.promo.duration_type,
      duration_days: check.promo.duration_days,
      allowed_roles: check.promo.allowed_roles,
      gift_note: check.promo.gift_note || '',
      remaining_uses: Math.max(0, check.promo.max_uses - check.promo.used_count),
    });
  });

  app.post('/api/billing/subscribe', (req, res) => {
    const db = getDb();
    const settings = db.billing_settings;
    const planType = req.body?.plan_type === 'teacher_annual' ? 'teacher_annual' : 'parent_annual';
    const subscriberRole: PromoAllowedRole = planType === 'teacher_annual' ? 'teacher' : 'parent';

    const fullName = String(req.body?.full_name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (fullName.length < 2 || !email.includes('@') || password.length < 6) {
      res.status(400).json({ error: 'Enter your full name, a valid email, and a password (min 6 characters).' });
      return;
    }
    if (isIdentifierRestricted(db, email)) {
      res.status(403).json({
        error:
          'These credentials were removed and restricted by the administrator until the Platform Owner re-establishes them.',
      });
      return;
    }
    if (db.users.some((u) => u.email?.toLowerCase() === email)) {
      res.status(409).json({
        error: 'An account with this email already exists. Sign in first, then apply a gift code or manage your subscription.',
      });
      return;
    }

    let studentCount = 1;
    let unitPrice = settings.parent_annual_fee;
    let schoolId: string | null = null;
    let schoolName = '';
    let pendingSchoolRequest: SchoolCreationRequest | null = null;
    const childIds: string[] = [];
    let newChildUser: StoredUser | null = null;
    let childLabelName = '';
    let childLabelUsername = '';

    if (planType === 'teacher_annual') {
      const requestedSchool = String(req.body?.school_name || '').trim();
      if (requestedSchool.length < 2) {
        res.status(400).json({ error: 'Enter your school or academy name.' });
        return;
      }
      const rawCount = Math.round(Number(req.body?.student_count || 0));
      if (!Number.isFinite(rawCount) || rawCount < settings.teacher_min_students) {
        res.status(400).json({
          error: `Teacher annual subscriptions require at least ${settings.teacher_min_students} students (${settings.teacher_min_students * settings.teacher_annual_fee_per_student} ${settings.currency}/year minimum).`,
        });
        return;
      }
      if (rawCount > 5000) {
        res.status(400).json({ error: 'Maximum 5,000 students per online subscription order.' });
        return;
      }
      studentCount = rawCount;
      unitPrice = settings.teacher_annual_fee_per_student;
      const existingSchool = db.schools.find((s) => s.name.toLowerCase() === requestedSchool.toLowerCase()) || null;
      if (existingSchool) {
        schoolId = existingSchool.id;
        schoolName = existingSchool.name;
      } else {
        schoolId = null;
        schoolName = `${requestedSchool} (Pending Approval)`;
        pendingSchoolRequest = {
          id: `sreq-${crypto.randomUUID()}`,
          name: requestedSchool,
          notes: 'Submitted during Teacher annual subscription signup',
          requested_by: '',
          requested_by_name: fullName,
          requested_by_role: 'teacher',
          requested_by_email: email,
          status: 'pending',
          created_at: new Date().toISOString(),
        };
      }
    } else {
      studentCount = 1;
      unitPrice = settings.parent_annual_fee;
      const childMode = String(req.body?.child_mode || 'later');
      if (childMode === 'existing') {
        const existingChildUsername = String(req.body?.student_username || '').trim().toLowerCase();
        if (!existingChildUsername) {
          res.status(400).json({ error: 'Enter your child’s existing student username, or switch to creating a new student profile.' });
          return;
        }
        const child = db.users.find(
          (u) => u.role === 'student' && u.username?.toLowerCase() === existingChildUsername,
        );
        if (!child) {
          res.status(404).json({
            error: `No student found with username "${existingChildUsername}". If your child does not have an account yet, choose "Child is not on the system yet".`,
          });
          return;
        }
        childIds.push(child.id);
        schoolId = child.school_id ?? null;
        schoolName = child.school_name ?? '';
        childLabelName = child.full_name;
        childLabelUsername = child.username || '';
      } else if (childMode === 'create') {
        const childFullName = String(req.body?.child_full_name || '').trim();
        const childUsername = sanitizeLoginHandle(String(req.body?.child_username || ''));
        const childPassword = String(req.body?.child_password || '');
        if (childFullName.length < 2) {
          res.status(400).json({ error: 'Enter your child’s full name (at least 2 characters).' });
          return;
        }
        if (childUsername.length < 3) {
          res.status(400).json({ error: 'Choose a student username for your child (at least 3 letters/numbers).' });
          return;
        }
        if (childPassword.length < 6) {
          res.status(400).json({ error: 'Choose a password for your child (at least 6 characters).' });
          return;
        }
        if (isIdentifierRestricted(db, childUsername)) {
          res.status(403).json({
            error:
              'These student credentials were removed and restricted until the Platform Owner re-establishes them.',
          });
          return;
        }
        if (db.users.some((u) => u.username?.toLowerCase() === childUsername)) {
          res.status(409).json({ error: `Student username "${childUsername}" is already taken.` });
          return;
        }
        const childHashed = hashPassword(childPassword);
        const childId = `usr-${crypto.randomUUID()}`;
        newChildUser = {
          id: childId,
          role: 'student',
          full_name: childFullName,
          username: childUsername,
          password_salt: childHashed.salt,
          password_hash: childHashed.hash,
          school_id: null,
          school_name: 'Family Subscription',
          teacher_id: null,
          class_id: null,
          year_group: req.body?.child_year_group ? String(req.body.child_year_group).trim() || null : null,
          child_ids: [],
          score: 0,
          questions_solved: 0,
          trial_ends_at: null,
          subscription_waived: false,
          subscription_status: 'pending_payment',
          subscription_plan: 'parent_annual',
          session_version: 1,
          created_by: 'self_signup',
          created_by_name: fullName,
          created_by_role: 'parent',
          created_at: new Date().toISOString(),
        };
        childIds.push(childId);
        schoolName = 'Family Subscription';
        childLabelName = childFullName;
        childLabelUsername = childUsername;
      } else {
        schoolName = 'Family Subscription';
      }
    }

    const baseAmount = studentCount * unitPrice;
    const rawPromo = normalizePromoCodeInput(req.body?.promo_code);
    let appliedPromo: PromoCodeRecord | null = null;
    if (rawPromo) {
      const foundPromo = (db.promo_codes || []).find((p) => p.code.toUpperCase() === rawPromo);
      const check = validatePromoCodeEligibility(foundPromo, subscriberRole);
      if (!check.ok) {
        res.status(check.status).json({ error: check.error });
        return;
      }
      appliedPromo = check.promo;
    }

    const instapaySender = String(req.body?.instapay_sender || '').trim().slice(0, 120);
    const instapayReference = String(req.body?.instapay_reference || '').trim().slice(0, 120);

    if (!appliedPromo) {
      if (instapayReference.length < 3) {
        res.status(400).json({
          error: 'Enter your InstaPay transfer reference number (or apply a valid gift promo code).',
        });
        return;
      }
    }

    const { salt, hash } = hashPassword(password);
    const nowIso = new Date().toISOString();
    const subscriberId = `usr-${crypto.randomUUID()}`;
    const subscriber: StoredUser = {
      id: subscriberId,
      role: subscriberRole,
      full_name: fullName,
      email,
      password_salt: salt,
      password_hash: hash,
      school_id: schoolId,
      school_name: schoolName || (subscriberRole === 'parent' ? 'Family Subscription' : 'School'),
      child_ids: childIds,
      score: 0,
      questions_solved: 0,
      trial_ends_at: null,
      subscription_waived: false,
      subscription_status: appliedPromo ? 'active' : 'pending_payment',
      subscription_plan: planType,
      subscription_student_limit: studentCount,
      subscription_expires_at: null,
      session_version: 1,
      created_by: subscriberId,
      created_by_name: fullName,
      created_by_role: 'self_signup',
      created_at: nowIso,
    };

    if (appliedPromo) {
      applyPromoToStoredUser(subscriber, appliedPromo, studentCount);
      if (newChildUser) {
        newChildUser.subscription_waived = Boolean(subscriber.subscription_waived);
        newChildUser.waiver_expires_at = subscriber.waiver_expires_at ?? null;
        newChildUser.subscription_status = subscriber.subscription_status;
        newChildUser.subscription_expires_at = subscriber.subscription_expires_at ?? null;
        newChildUser.trial_ends_at = subscriber.trial_ends_at ?? null;
        newChildUser.redeemed_promo_code = appliedPromo.code;
      }
    }

    if (newChildUser) {
      db.users.push(newChildUser);
    }
    db.users.push(subscriber);

    if (pendingSchoolRequest) {
      pendingSchoolRequest.requested_by = subscriber.id;
      if (!Array.isArray(db.school_creation_requests)) {
        db.school_creation_requests = [];
      }
      db.school_creation_requests.unshift(pendingSchoolRequest);
      recordOwnerAuditAlert(db, {
        event_type: 'school_requested',
        actor_id: subscriber.id,
        actor_name: subscriber.full_name,
        actor_role: 'teacher',
        summary: `${subscriber.full_name} requested approval to create new school "${pendingSchoolRequest.name}"`,
        target_id: pendingSchoolRequest.id,
        target_name: pendingSchoolRequest.name,
      });
      broadcastEvent('schools:requests_updated', { request: pendingSchoolRequest }, (u) => u.role === 'owner');
    } else if (subscriberRole === 'teacher' && schoolId) {
      recordOwnerAuditAlert(db, {
        event_type: 'teacher_added',
        actor_id: subscriber.id,
        actor_name: subscriber.full_name,
        actor_role: 'self_signup',
        summary: `Teacher "${subscriber.full_name}" subscribed under ${schoolName}`,
        school_id: schoolId,
        school_name: schoolName,
        target_id: subscriber.id,
        target_name: subscriber.full_name,
      });
    }

    const order: SubscriptionOrderRecord = {
      id: `sub-${crypto.randomUUID()}`,
      subscriber_id: subscriber.id,
      subscriber_name: subscriber.full_name,
      subscriber_email: subscriber.email,
      subscriber_role: subscriberRole,
      plan_type: planType,
      student_count: studentCount,
      unit_price: unitPrice,
      base_amount: baseAmount,
      total_amount: appliedPromo ? 0 : baseAmount,
      promo_code: appliedPromo ? appliedPromo.code : null,
      discount_type: appliedPromo ? appliedPromo.duration_type : 'none',
      duration_days: appliedPromo?.duration_days ?? null,
      instapay_sender: appliedPromo ? undefined : instapaySender || undefined,
      instapay_reference: appliedPromo ? undefined : instapayReference || undefined,
      status: appliedPromo ? 'active' : 'pending_verification',
      child_name: childLabelName || undefined,
      child_username: childLabelUsername || undefined,
      created_at: nowIso,
      verified_at: appliedPromo ? nowIso : null,
      verified_by: appliedPromo ? 'promo_code' : null,
    };
    db.subscription_orders.unshift(order);
    saveDb();
    broadcastEvent('billing:updated', { order_id: order.id });

    const token = createPersistentSession(subscriber, String(req.headers['user-agent'] || ''));
    setSessionCookie(res, token);
    res.status(201).json({
      token,
      user: toEnrichedPublicUser(subscriber),
      order,
      child_created: newChildUser ? toEnrichedPublicUser(newChildUser) : null,
      ...(pendingSchoolRequest ? { pending_approval: true, pending_school_request: pendingSchoolRequest } : {}),
    });
  });

  app.post('/api/billing/promo/redeem', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.realAuthUser || req.authUser!;
    if (actor.role !== 'teacher' && actor.role !== 'parent' && actor.role !== 'student') {
      res.status(403).json({ error: 'Only teacher, parent, and student accounts redeem gift promo codes.' });
      return;
    }
    const cleanCode = normalizePromoCodeInput(req.body?.code);
    if (!cleanCode) {
      res.status(400).json({ error: 'Enter a gift promo code.' });
      return;
    }
    const promo = (db.promo_codes || []).find((p) => p.code.toUpperCase() === cleanCode);
    const check = validatePromoCodeEligibility(promo, actor.role, actor.id);
    if (!check.ok) {
      res.status(check.status).json({ error: check.error });
      return;
    }
    applyPromoToStoredUser(actor, check.promo);

    // If a parent redeems a gift code, also activate their linked child account if pending
    if (actor.role === 'parent' && Array.isArray(actor.child_ids)) {
      for (const cid of actor.child_ids) {
        const child = db.users.find((u) => u.id === cid && u.role === 'student');
        if (child) {
          child.subscription_waived = Boolean(actor.subscription_waived);
          child.waiver_expires_at = actor.waiver_expires_at ?? null;
          child.subscription_status = actor.subscription_status;
          child.subscription_expires_at = actor.subscription_expires_at ?? null;
          child.trial_ends_at = actor.trial_ends_at ?? null;
          child.redeemed_promo_code = check.promo.code;
        }
      }
    }

    // Mark any open pending order for this user as active via gift promo
    const pendingOrder = (db.subscription_orders || []).find(
      (o) => o.subscriber_id === actor.id && o.status === 'pending_verification',
    );
    if (pendingOrder) {
      pendingOrder.status = 'active';
      pendingOrder.promo_code = check.promo.code;
      pendingOrder.discount_type = check.promo.duration_type;
      pendingOrder.duration_days = check.promo.duration_days;
      pendingOrder.total_amount = 0;
      pendingOrder.verified_at = new Date().toISOString();
      pendingOrder.verified_by = 'promo_code';
    }

    saveDb();
    broadcastEvent('billing:updated', { user_id: actor.id });
    res.json({
      user: toEnrichedPublicUser(actor),
      promo: {
        code: check.promo.code,
        duration_type: check.promo.duration_type,
        duration_days: check.promo.duration_days,
        gift_note: check.promo.gift_note || '',
      },
    });
  });

  app.post('/api/parent/create-child', requireAuth, requireRole('parent'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const parent = req.authUser!;
    const maxChildren = Math.max(1, Number(parent.subscription_student_limit || 1));
    const currentChildren = Array.isArray(parent.child_ids) ? parent.child_ids.length : 0;
    if (currentChildren >= maxChildren) {
      res.status(403).json({
        error: `Your parent plan includes ${maxChildren} student account${maxChildren === 1 ? '' : 's'}.`,
      });
      return;
    }

    const childFullName = String(req.body?.full_name || '').trim();
    const childUsername = String(req.body?.username || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_.]/g, '');
    const childPassword = String(req.body?.password || '');
    if (childFullName.length < 2 || childUsername.length < 3 || childPassword.length < 6) {
      res.status(400).json({
        error: 'Enter child name (2+ chars), username (3+ chars), and password (6+ chars).',
      });
      return;
    }
    if (db.users.some((u) => u.username?.toLowerCase() === childUsername)) {
      res.status(409).json({ error: `Username "${childUsername}" is already taken.` });
      return;
    }

    const { salt, hash } = hashPassword(childPassword);
    const child: StoredUser = {
      id: `usr-${crypto.randomUUID()}`,
      role: 'student',
      full_name: childFullName,
      username: childUsername,
      password_salt: salt,
      password_hash: hash,
      school_id: parent.school_id ?? null,
      school_name: parent.school_name || 'Family Subscription',
      teacher_id: null,
      class_id: null,
      year_group: req.body?.year_group ? String(req.body.year_group).trim() || null : null,
      gender: normalizeStudentGender(req.body?.gender),
      child_ids: [],
      score: 0,
      questions_solved: 0,
      trial_ends_at: parent.trial_ends_at ?? null,
      subscription_waived: Boolean(parent.subscription_waived),
      waiver_expires_at: parent.waiver_expires_at ?? null,
      subscription_status: parent.subscription_status || 'active',
      subscription_expires_at: parent.subscription_expires_at ?? null,
      subscription_plan: 'parent_annual',
      created_at: new Date().toISOString(),
    };
    db.users.push(child);
    parent.child_ids = Array.from(new Set([...(parent.child_ids || []), child.id]));
    saveDb();
    broadcastEvent('users:updated', { user_id: child.id });
    res.status(201).json({ user: toEnrichedPublicUser(parent), child: toEnrichedPublicUser(child) });
  });

  app.get('/api/owner/billing/overview', requireAuth, requireRole('owner'), (_req: AuthedRequest, res: Response) => {
    const db = getDb();
    const activeSchoolId = getActiveOwnerSchoolId();
    const allOrders = db.subscription_orders || [];
    const orders = activeSchoolId
      ? allOrders.filter((ord) => {
          const sub = db.users.find((u) => u.id === ord.subscriber_id);
          return Boolean(sub && isSameSchool(activeSchoolId, sub.school_id));
        })
      : allOrders;
    res.json({
      settings: db.billing_settings,
      promo_codes: db.promo_codes || [],
      orders,
    });
  });

  app.put('/api/owner/billing/settings', requireAuth, requireRole('owner'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const handle = String(req.body?.instapay_handle ?? '').trim().slice(0, 120);
    const accountName = String(req.body?.instapay_account_name ?? '').trim().slice(0, 120) || 'Campfire Education';
    const rawLink = String(req.body?.instapay_link ?? '').trim();
    let safeLink = '';
    if (rawLink) {
      const sanitized = sanitizeHttpUrl(rawLink);
      if (!sanitized) {
        res.status(400).json({ error: 'InstaPay payment link must be a valid https:// or http:// URL.' });
        return;
      }
      safeLink = sanitized;
    }
    db.billing_settings.instapay_handle = handle;
    db.billing_settings.instapay_link = safeLink;
    db.billing_settings.instapay_account_name = accountName;
    saveDb();
    broadcastEvent('billing:updated', { settings_updated: true });
    res.json({ settings: db.billing_settings });
  });

  app.post('/api/owner/billing/orders/:id/verify', requireAuth, requireRole('owner'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const order = (db.subscription_orders || []).find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Subscription order not found.' });
      return;
    }
    const decision = req.body?.decision === 'reject' ? 'reject' : 'approve';
    const nowIso = new Date().toISOString();
    const subscriber = db.users.find((u) => u.id === order.subscriber_id);

    if (decision === 'approve') {
      const oneYearIso = new Date(Date.now() + 365 * 86400000).toISOString();
      order.status = 'active';
      order.verified_at = nowIso;
      order.verified_by = actor.id;
      if (subscriber) {
        subscriber.subscription_status = 'active';
        subscriber.subscription_plan = order.plan_type;
        subscriber.subscription_student_limit = order.student_count;
        subscriber.subscription_expires_at = oneYearIso;
        subscriber.trial_ends_at = oneYearIso;
        if (subscriber.role === 'parent' && Array.isArray(subscriber.child_ids)) {
          for (const cid of subscriber.child_ids) {
            const child = db.users.find((u) => u.id === cid && u.role === 'student');
            if (child && child.subscription_status === 'pending_payment') {
              child.subscription_status = 'active';
              child.subscription_expires_at = oneYearIso;
            }
          }
        }
      }
    } else {
      order.status = 'rejected';
      order.verified_at = nowIso;
      order.verified_by = actor.id;
      if (subscriber && subscriber.subscription_status === 'pending_payment') {
        subscriber.subscription_status = 'expired';
      }
    }

    saveDb();
    broadcastEvent('billing:updated', { order_id: order.id });
    res.json({ order, subscriber: subscriber ? toEnrichedPublicUser(subscriber) : null });
  });

  app.post('/api/owner/billing/promo-codes', requireAuth, requireRole('owner'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    let code = normalizePromoCodeInput(req.body?.code);
    if (!code) {
      code = `GIFT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    }
    if (code.length < 4 || code.length > 32) {
      res.status(400).json({ error: 'Promo code must be 4 to 32 letters/numbers.' });
      return;
    }
    if ((db.promo_codes || []).some((p) => p.code.toUpperCase() === code)) {
      res.status(409).json({ error: `Promo code "${code}" already exists.` });
      return;
    }

    const durationType = req.body?.duration_type === 'lifetime' ? 'lifetime' : 'timed';
    let durationDays: number | null = null;
    if (durationType === 'timed') {
      const parsedDays = Math.round(Number(req.body?.duration_days || 0));
      if (!Number.isFinite(parsedDays) || parsedDays < 1 || parsedDays > 3650) {
        res.status(400).json({ error: 'Enter a valid free duration between 1 and 3,650 days.' });
        return;
      }
      durationDays = parsedDays;
    }

    const rawRoles: unknown[] = Array.isArray(req.body?.allowed_roles)
      ? req.body.allowed_roles
      : ['teacher', 'parent', 'student'];
    const allowedRoles: PromoAllowedRole[] = Array.from(
      new Set<PromoAllowedRole>(
        rawRoles
          .map((r: unknown) => String(r).trim().toLowerCase())
          .filter((r: string): r is PromoAllowedRole => r === 'teacher' || r === 'parent' || r === 'student'),
      ),
    );
    if (allowedRoles.length === 0) {
      res.status(400).json({ error: 'Select at least one recipient role (Teacher, Parent, or Student).' });
      return;
    }

    const maxUses = Math.max(1, Math.min(10000, Math.round(Number(req.body?.max_uses || 1))));
    const giftNote = String(req.body?.gift_note || '').trim().slice(0, 200);
    let expiresAt: string | null = null;
    if (req.body?.expires_at) {
      const parsedExp = Date.parse(String(req.body.expires_at));
      if (!Number.isFinite(parsedExp)) {
        res.status(400).json({ error: 'Invalid code expiration date.' });
        return;
      }
      expiresAt = new Date(parsedExp).toISOString();
    }

    const promo: PromoCodeRecord = {
      id: `prm-${crypto.randomUUID()}`,
      code,
      duration_type: durationType,
      duration_days: durationDays,
      allowed_roles: allowedRoles,
      max_uses: maxUses,
      used_count: 0,
      redeemed_by: [],
      gift_note: giftNote || undefined,
      active: true,
      expires_at: expiresAt,
      created_by: actor.id,
      created_at: new Date().toISOString(),
    };
    db.promo_codes.unshift(promo);
    saveDb();
    res.status(201).json({ promo });
  });

  app.patch('/api/owner/billing/promo-codes/:id', requireAuth, requireRole('owner'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const promo = (db.promo_codes || []).find((p) => p.id === req.params.id);
    if (!promo) {
      res.status(404).json({ error: 'Promo code not found.' });
      return;
    }
    if (req.body?.active !== undefined) {
      promo.active = Boolean(req.body.active);
    }
    saveDb();
    res.json({ promo });
  });

  app.delete('/api/owner/billing/promo-codes/:id', requireAuth, requireRole('owner'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const before = (db.promo_codes || []).length;
    db.promo_codes = (db.promo_codes || []).filter((p) => p.id !== req.params.id);
    if (db.promo_codes.length === before) {
      res.status(404).json({ error: 'Promo code not found.' });
      return;
    }
    saveDb();
    res.json({ ok: true });
  });

  // --- AUTH ---
  app.get('/api/auth/status', (_req, res) => {
    const db = getDb();
    const hasOwner = db.users.some((u) => u.role === 'owner');
    const hasOwnerPasscodeEnv = Boolean(process.env.OWNER_PASSCODE?.trim());
    res.json({
      needsOwnerSetup: !hasOwner && !hasOwnerPasscodeEnv,
      hasOwnerPasscodeEnv,
      schools: db.schools,
    });
  });

  app.post('/api/auth/claim-owner', (req, res) => {
    const db = getDb();
    const hasOwner = db.users.some((u) => u.role === 'owner');
    if (hasOwner || process.env.OWNER_PASSCODE?.trim()) {
      res.status(409).json({ error: 'Platform Owner account has already been claimed.' });
      return;
    }
    const fullName = String(req.body?.full_name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (fullName.length < 2 || !email.includes('@') || password.length < 6) {
      res.status(400).json({ error: 'Enter a valid name, email, and password (min 6 chars).' });
      return;
    }
    const { salt, hash } = hashPassword(password);
    const owner: StoredUser = {
      id: `usr-${crypto.randomUUID()}`,
      role: 'owner',
      full_name: fullName,
      email,
      password_salt: salt,
      password_hash: hash,
      school_id: null,
      school_name: 'Platform Owner',
      score: 0,
      questions_solved: 0,
      subscription_waived: true,
      created_at: new Date().toISOString(),
    };
    db.users.push(owner);
    saveDb();
    const token = createPersistentSession(owner, String(req.headers['user-agent'] || ''));
    setSessionCookie(res, token);
    res.json({ token, user: toPublicUser(owner) });
  });

  app.post('/api/auth/register-teacher', (req, res) => {
    const db = getDb();
    const fullName = String(req.body?.full_name || '').trim();
    const schoolName = String(req.body?.school_name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (fullName.length < 2 || schoolName.length < 2 || !email.includes('@') || password.length < 6) {
      res.status(400).json({ error: 'Please complete all fields (password min 6 characters).' });
      return;
    }
    if (isIdentifierRestricted(db, email)) {
      res.status(403).json({
        error:
          'These credentials were removed and restricted by the administrator until the Platform Owner re-establishes them.',
      });
      return;
    }
    if (db.users.some((u) => u.email?.toLowerCase() === email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const existingSchool = db.schools.find((s) => s.name.toLowerCase() === schoolName.toLowerCase()) || null;
    const nowIso = new Date().toISOString();
    const { salt, hash } = hashPassword(password);
    const trialEnds = new Date(Date.now() + 30 * 86400000).toISOString();
    const teacherId = `usr-${crypto.randomUUID()}`;
    const teacher: StoredUser = {
      id: teacherId,
      role: 'teacher',
      full_name: fullName,
      email,
      password_salt: salt,
      password_hash: hash,
      school_id: existingSchool ? existingSchool.id : null,
      school_name: existingSchool ? existingSchool.name : `${schoolName} (Pending Approval)`,
      score: 0,
      questions_solved: 0,
      trial_ends_at: trialEnds,
      subscription_waived: false,
      session_version: 1,
      created_by: teacherId,
      created_by_name: fullName,
      created_by_role: 'self_signup',
      created_at: nowIso,
    };
    db.users.push(teacher);

    let pendingSchoolRequest: SchoolCreationRequest | null = null;
    if (!existingSchool) {
      if (!Array.isArray(db.school_creation_requests)) {
        db.school_creation_requests = [];
      }
      pendingSchoolRequest = {
        id: `sreq-${crypto.randomUUID()}`,
        name: schoolName,
        notes: 'Submitted during Teacher self-registration',
        requested_by: teacher.id,
        requested_by_name: teacher.full_name,
        requested_by_role: 'teacher',
        requested_by_email: teacher.email,
        status: 'pending',
        created_at: nowIso,
      };
      db.school_creation_requests.unshift(pendingSchoolRequest);
      recordOwnerAuditAlert(db, {
        event_type: 'school_requested',
        actor_id: teacher.id,
        actor_name: teacher.full_name,
        actor_role: 'teacher',
        summary: `${teacher.full_name} requested approval to create new school "${schoolName}"`,
        target_id: pendingSchoolRequest.id,
        target_name: schoolName,
      });
      broadcastEvent('schools:requests_updated', { request: pendingSchoolRequest }, (u) => u.role === 'owner');
    } else {
      recordOwnerAuditAlert(db, {
        event_type: 'teacher_added',
        actor_id: teacher.id,
        actor_name: teacher.full_name,
        actor_role: 'self_signup',
        summary: `Teacher "${teacher.full_name}" registered under ${existingSchool.name}`,
        school_id: existingSchool.id,
        school_name: existingSchool.name,
        target_id: teacher.id,
        target_name: teacher.full_name,
      });
    }

    saveDb();
    const token = createPersistentSession(teacher, String(req.headers['user-agent'] || ''));
    setSessionCookie(res, token);
    res.json({
      token,
      user: toPublicUser(teacher),
      ...(pendingSchoolRequest ? { pending_school_request: pendingSchoolRequest } : {}),
    });
  });

  app.post('/api/auth/register-parent', (req, res) => {
    const db = getDb();
    const fullName = String(req.body?.full_name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const studentUsername = String(req.body?.student_username || '').trim().toLowerCase();
    if (fullName.length < 2 || !email.includes('@') || password.length < 6) {
      res.status(400).json({ error: 'Please enter name, email, and password (min 6 characters).' });
      return;
    }
    if (isIdentifierRestricted(db, email)) {
      res.status(403).json({
        error:
          'These credentials were removed and restricted by the administrator until the Platform Owner re-establishes them.',
      });
      return;
    }
    if (db.users.some((u) => u.email?.toLowerCase() === email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const childIds: string[] = [];
    const requestedSchoolId = req.body?.school_id ? String(req.body.school_id).trim() : '';
    const portalSchoolObj = requestedSchoolId
      ? db.schools.find((s) => s.id === requestedSchoolId) || null
      : null;
    let schoolId: string | null = portalSchoolObj?.id ?? null;
    let schoolName = portalSchoolObj?.name ?? '';
    if (studentUsername) {
      const child = db.users.find((u) => u.role === 'student' && u.username?.toLowerCase() === studentUsername);
      if (!child) {
        res.status(404).json({ error: `No student found with username "${studentUsername}".` });
        return;
      }
      if (portalSchoolObj && child.school_id && child.school_id !== portalSchoolObj.id) {
        res.status(403).json({ error: `Student "${studentUsername}" does not belong to ${portalSchoolObj.name}.` });
        return;
      }
      childIds.push(child.id);
      schoolId = child.school_id ?? schoolId;
      schoolName = child.school_name ?? schoolName;
    }

    const { salt, hash } = hashPassword(password);
    const parent: StoredUser = {
      id: `usr-${crypto.randomUUID()}`,
      role: 'parent',
      full_name: fullName,
      email,
      password_salt: salt,
      password_hash: hash,
      school_id: schoolId,
      school_name: schoolName || 'Parent Portal',
      child_ids: childIds,
      score: 0,
      questions_solved: 0,
      session_version: 1,
      created_at: new Date().toISOString(),
    };
    db.users.push(parent);
    saveDb();
    const token = createPersistentSession(parent, String(req.headers['user-agent'] || ''));
    setSessionCookie(res, token);
    res.json({ token, user: toPublicUser(parent) });
  });

  app.post('/api/auth/login', (req, res) => {
    const db = getDb();
    const mode = String(req.body?.mode || 'staff');
    const password = String(req.body?.password || '');

    if (mode === 'student') {
      const username = String(req.body?.username || '').trim().toLowerCase();
      if (username && isIdentifierRestricted(db, username)) {
        res.status(403).json({
          error:
            'Your credentials were removed and restricted. Access remains blocked until the Platform Owner re-establishes your account.',
        });
        return;
      }
      const user = username
        ? db.users.find((u) => u.role === 'student' && u.username?.toLowerCase() === username)
        : undefined;
      if (
        !user ||
        !user.username ||
        !user.password_salt ||
        !user.password_hash ||
        !verifyPassword(password, user.password_salt, user.password_hash)
      ) {
        res.status(401).json({ error: 'Invalid student username or password.' });
        return;
      }
      recordUserPresence(user.id);
      const token = createPersistentSession(user, String(req.headers['user-agent'] || ''));
      setSessionCookie(res, token);
      res.json({ token, user: toPublicUser(user) });
      return;
    }

    const email = String(req.body?.email || '').trim().toLowerCase();
    if (email && isIdentifierRestricted(db, email)) {
      res.status(403).json({
        error:
          'Your credentials were removed and restricted. Access remains blocked until the Platform Owner re-establishes your account.',
      });
      return;
    }
    const envOwnerPass = process.env.OWNER_PASSCODE?.trim();
    const anyExistingOwner = db.users.find((u) => u.role === 'owner');

    // Enforce strictly ONE owner account: only auto-provision when ZERO owners exist on the platform
    if (!anyExistingOwner && envOwnerPass && password === envOwnerPass && email.includes('@')) {
      const { salt, hash } = hashPassword(password);
      const nowIso = new Date().toISOString();
      const owner: StoredUser = {
        id: `usr-${crypto.randomUUID()}`,
        role: 'owner',
        full_name: 'Platform Owner',
        email,
        password_salt: salt,
        password_hash: hash,
        school_id: null,
        school_name: 'Platform Owner',
        score: 0,
        questions_solved: 0,
        subscription_waived: true,
        session_version: 1,
        last_seen_at: nowIso,
        created_at: nowIso,
      };
      db.users.push(owner);
      saveDb();
      recordUserPresence(owner.id);
      const token = createPersistentSession(owner, String(req.headers['user-agent'] || ''));
      setSessionCookie(res, token);
      res.json({ token, user: toPublicUser(owner) });
      return;
    }

    const user = db.users.find((u) => u.role !== 'student' && u.email?.toLowerCase() === email);
    if (!user) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const envOverrideOk = user.role === 'owner' && envOwnerPass && password === envOwnerPass;
    if (!envOverrideOk && !verifyPassword(password, user.password_salt, user.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    recordUserPresence(user.id);
    const token = createPersistentSession(user, String(req.headers['user-agent'] || ''));
    setSessionCookie(res, token);
    res.json({ token, user: toPublicUser(user) });
  });

  app.post('/api/auth/logout', (req: AuthedRequest, res: Response) => {
    const extracted = getSessionTokenFromRequest(req);
    if (extracted) {
      if (extracted.source === 'cookie' && !passesCookieCsrfCheck(req)) {
        res.status(403).json({ error: 'Cross-site logout request blocked.' });
        return;
      }
      const verified = verifyPersistentSessionToken(extracted.token);
      if (verified) {
        const db = getDb();
        const actor = db.users.find((u) => u.id === verified.uid);
        if (actor) {
          const offlineTs = Date.now() - ONLINE_WINDOW_MS - 1_000;
          presenceLastSeen.set(actor.id, offlineTs);
          actor.last_seen_at = new Date(offlineTs).toISOString();
          saveDb();
        }
      }
      revokePersistentSession(extracted.token);
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
    // Slide persistent session cookie forward whenever user visits so they stay signed in until explicit Sign Out
    if (req.authSource === 'cookie' && req.sessionToken) {
      setSessionCookie(res, req.sessionToken);
    }
    res.json({
      user: toEnrichedPublicUser(req.authUser!),
      read_only_view: Boolean(req.isReadOnlyView),
      viewer: req.realAuthUser ? toEnrichedPublicUser(req.realAuthUser) : null,
    });
  });

  app.patch('/api/profile/avatar', requireAuth, (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const rawUrl = req.body?.avatar_url;
    if (rawUrl === null || rawUrl === '') {
      actor.avatar_url = null;
      saveDb();
      broadcastEvent('users:updated', { user_id: actor.id });
      res.json({ user: toEnrichedPublicUser(actor) });
      return;
    }
    if (typeof rawUrl !== 'string') {
      res.status(400).json({ error: 'Invalid avatar URL.' });
      return;
    }
    const cleanUrl = rawUrl.trim();
    const isSafeUploadImg = /^\/uploads\/[a-zA-Z0-9._-]+\.(?:png|jpe?g|webp|gif)$/i.test(cleanUrl);
    const safeUrl = isSafeUploadImg ? cleanUrl : sanitizeHttpUrl(cleanUrl);
    if (!safeUrl) {
      res.status(400).json({ error: 'Avatar must be a valid uploaded image (PNG, JPG, WEBP, GIF).' });
      return;
    }
    actor.avatar_url = safeUrl;
    saveDb();
    broadcastEvent('users:updated', { user_id: actor.id });
    res.json({ user: toEnrichedPublicUser(actor) });
  });

  app.get('/api/hierarchy/staff', requireAuth, (req: AuthedRequest, res: Response) => {
    const leader = req.realAuthUser || req.authUser!;
    res.json({ staff: getScopedSupervisedStaff(leader) });
  });

  // --- SCHOOLS & OWNER APPROVAL GATE ---
  app.get('/api/schools', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ schools: getScopedSchools(req.authUser!) });
  });

  app.post('/api/schools', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const name = String(req.body?.name || '').trim();
    const district = String(req.body?.district || '').trim();
    const notes = String(req.body?.notes || '').trim();
    const requestedPresetId =
      resolveYearGroupPresetId({
        preset: req.body?.year_group_preset ?? req.body?.preset,
        system: req.body?.curriculum_system ?? req.body?.system,
        americanStyle: req.body?.american_style,
        nationalSecondaryStyle: req.body?.national_secondary_style,
      }) || 'y1_12';
    const requestedSystem = YEAR_GROUP_PRESETS[requestedPresetId].system;

    if (!name || name.length < 2) {
      res.status(400).json({ error: 'School name is required (min 2 characters).' });
      return;
    }
    if (db.schools.some((s) => s.name.trim().toLowerCase() === name.toLowerCase())) {
      res.status(409).json({ error: `School "${name}" already exists.` });
      return;
    }

    const now = new Date().toISOString();
    if (actor.role !== 'owner') {
      if (!Array.isArray(db.school_creation_requests)) {
        db.school_creation_requests = [];
      }
      const reqObj: SchoolCreationRequest = {
        id: `sreq-${crypto.randomUUID()}`,
        name,
        district: district || undefined,
        notes: notes || undefined,
        curriculum_system: requestedSystem,
        year_group_preset: requestedPresetId,
        requested_by: actor.id,
        requested_by_name: actor.full_name,
        requested_by_role: actor.role,
        requested_by_email: actor.email || actor.username,
        status: 'pending',
        created_at: now,
      };
      db.school_creation_requests.unshift(reqObj);
      recordOwnerAuditAlert(db, {
        event_type: 'school_requested',
        actor_id: actor.id,
        actor_name: actor.full_name,
        actor_role: actor.role,
        summary: `${actor.full_name} (${actor.role}) requested permission to create school "${name}"`,
        target_id: reqObj.id,
        target_name: name,
      });
      saveDb();
      broadcastEvent('schools:requests_updated', { request: reqObj }, (u) => u.role === 'owner' || u.id === actor.id);
      res.status(202).json({ pending_approval: true, request: reqObj });
      return;
    }

    const school: StoredDatabase['schools'][number] = {
      id: `sch-${crypto.randomUUID()}`,
      name,
      district: district || undefined,
      logo_url: null,
      curriculum_system: requestedSystem,
      year_group_preset: requestedPresetId,
      created_by: actor.id,
      created_by_name: actor.full_name,
      created_by_role: actor.role,
      approved_by: actor.id,
      approved_by_name: actor.full_name,
      approved_at: now,
      created_at: now,
    };
    db.schools.push(school);
    applyYearGroupPresetToDb(db, school.id, requestedPresetId, actor.id, { seedOnly: true });
    recordOwnerAuditAlert(db, {
      event_type: 'school_added',
      actor_id: actor.id,
      actor_name: actor.full_name,
      actor_role: actor.role,
      summary: `${actor.full_name} created school "${school.name}"`,
      school_id: school.id,
      school_name: school.name,
      target_id: school.id,
      target_name: school.name,
    });
    saveDb();
    broadcastEvent('schools:updated', { school });
    broadcastEvent('year_groups:updated', { school_id: school.id });
    res.json({ school });
  });

  app.get('/api/owner/school-requests', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const list =
      actor.role === 'owner'
        ? db.school_creation_requests || []
        : (db.school_creation_requests || []).filter((r) => r.requested_by === actor.id);
    res.json({ requests: list });
  });

  app.post('/api/owner/school-requests/:id/approve', requireAuth, requireRole('owner'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const reqItem = (db.school_creation_requests || []).find((r) => r.id === req.params.id);
    if (!reqItem) {
      res.status(404).json({ error: 'School approval request not found.' });
      return;
    }
    if (reqItem.status !== 'pending') {
      res.status(400).json({ error: `Request is already ${reqItem.status}.` });
      return;
    }
    if (db.schools.some((s) => s.name.trim().toLowerCase() === reqItem.name.trim().toLowerCase())) {
      res.status(409).json({ error: `A school named "${reqItem.name}" already exists.` });
      return;
    }
    const now = new Date().toISOString();
    const approvedPresetId =
      resolveYearGroupPresetId({
        preset: reqItem.year_group_preset,
        system: reqItem.curriculum_system,
      }) || 'y1_12';
    const school: StoredDatabase['schools'][number] = {
      id: `sch-${crypto.randomUUID()}`,
      name: reqItem.name,
      district: reqItem.district,
      logo_url: null,
      curriculum_system: YEAR_GROUP_PRESETS[approvedPresetId].system,
      year_group_preset: approvedPresetId,
      created_by: reqItem.requested_by,
      created_by_name: reqItem.requested_by_name,
      created_by_role: reqItem.requested_by_role,
      approved_by: actor.id,
      approved_by_name: actor.full_name,
      approved_at: now,
      created_at: now,
    };
    db.schools.push(school);
    applyYearGroupPresetToDb(db, school.id, approvedPresetId, actor.id, { seedOnly: true });
    reqItem.status = 'approved';
    reqItem.reviewed_by = actor.id;
    reqItem.reviewed_by_name = actor.full_name;
    reqItem.reviewed_at = now;
    reqItem.created_school_id = school.id;

    // Attach requester if they signed up waiting for this school
    const requester = db.users.find((u) => u.id === reqItem.requested_by);
    if (requester && !requester.school_id) {
      requester.school_id = school.id;
      requester.school_name = school.name;
    }

    recordOwnerAuditAlert(db, {
      event_type: 'school_added',
      actor_id: reqItem.requested_by,
      actor_name: reqItem.requested_by_name,
      actor_role: reqItem.requested_by_role,
      summary: `Approved school "${school.name}" (requested by ${reqItem.requested_by_name})`,
      school_id: school.id,
      school_name: school.name,
      target_id: school.id,
      target_name: school.name,
    });
    saveDb();
    broadcastEvent('schools:updated', { school });
    broadcastEvent('year_groups:updated', { school_id: school.id });
    broadcastEvent('schools:requests_updated', { request: reqItem }, (u) => u.role === 'owner' || u.id === reqItem.requested_by);
    void sendDevicePushToUsers([reqItem.requested_by], {
      title: 'School Approved',
      body: `Your request to create "${school.name}" has been approved by ${actor.full_name}.`,
      tag: `school-approved-${school.id}`,
      schoolId: school.id,
    });
    res.json({ school, request: reqItem });
  });

  app.post('/api/owner/school-requests/:id/reject', requireAuth, requireRole('owner'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const reqItem = (db.school_creation_requests || []).find((r) => r.id === req.params.id);
    if (!reqItem) {
      res.status(404).json({ error: 'School approval request not found.' });
      return;
    }
    if (reqItem.status !== 'pending') {
      res.status(400).json({ error: `Request is already ${reqItem.status}.` });
      return;
    }
    reqItem.status = 'rejected';
    reqItem.reviewed_by = actor.id;
    reqItem.reviewed_by_name = actor.full_name;
    reqItem.reviewed_at = new Date().toISOString();
    reqItem.rejection_reason = String(req.body?.reason || '').trim().slice(0, 240) || null;
    saveDb();
    broadcastEvent('schools:requests_updated', { request: reqItem }, (u) => u.role === 'owner' || u.id === reqItem.requested_by);
    void sendDevicePushToUsers([reqItem.requested_by], {
      title: 'School Request Declined',
      body: `Your request for "${reqItem.name}" was declined.${reqItem.rejection_reason ? ` Reason: ${reqItem.rejection_reason}` : ''}`,
      tag: `school-rejected-${reqItem.id}`,
    });
    res.json({ request: reqItem });
  });

  app.get('/api/owner/audit-alerts', requireAuth, requireRole('owner'), (_req: AuthedRequest, res: Response) => {
    const db = getDb();
    res.json({ alerts: (db.owner_audit_alerts || []).slice(0, 150) });
  });

  app.post('/api/owner/demo-school/generate', requireAuth, requireRole('owner'), (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const reset = Boolean(req.body?.reset);
    const result = ensureDemoSchoolSeeded({
      reset,
      actor: { id: actor.id, full_name: actor.full_name, role: actor.role },
    });
    (getDb() as StoredDatabase & { demo_school_initialized?: boolean }).demo_school_initialized = true;
    saveDb();
    broadcastEvent('schools:updated', { demo_school_id: DEMO_SCHOOL_ID });
    res.json(result);
  });

  app.delete('/api/owner/demo-school', requireAuth, requireRole('owner'), (_req: AuthedRequest, res: Response) => {
    const result = removeDemoSchool();
    broadcastEvent('schools:updated', { deleted_demo_school_id: DEMO_SCHOOL_ID });
    res.json(result);
  });

  const schoolIconCache = new Map<string, Buffer>();

  function clearSchoolIconCache(schoolId: string): void {
    for (const key of schoolIconCache.keys()) {
      if (key.startsWith(`${schoolId}:`)) {
        schoolIconCache.delete(key);
      }
    }
  }

  function makeSchoolShortName(name: string): string {
    const clean = name.trim();
    if (!clean) return 'Campfire';
    if (clean.length <= 12) return clean;
    const words = clean.split(/\s+/).filter(Boolean);
    if (words.length > 1) {
      let acc = words[0];
      for (let i = 1; i < words.length; i++) {
        if (`${acc} ${words[i]}`.length <= 12) {
          acc = `${acc} ${words[i]}`;
        } else {
          break;
        }
      }
      if (acc.length <= 12) return acc;
    }
    return clean.slice(0, 12).trim();
  }

  function escapeHtmlAttr(raw: string): string {
    return raw
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeSchoolHexColor(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(trimmed)) return null;
    return trimmed.toUpperCase();
  }

  function sanitizeSchoolBackgroundUrl(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!/^\/uploads\/[a-zA-Z0-9._-]+\.(png|jpe?g|webp|gif)$/i.test(trimmed)) return null;
    return trimmed;
  }

  async function readSchoolLogoBuffer(logoUrl?: string | null): Promise<Buffer | null> {
    if (!logoUrl) return null;
    const m = /^\/uploads\/([a-zA-Z0-9._-]+\.png)$/i.exec(logoUrl.trim());
    if (!m) return null;
    const rawName = path.basename(m[1]);
    const resolved = path.resolve(UPLOADS_DIR, rawName);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return null;
    if (fs.existsSync(resolved)) {
      return fs.readFileSync(resolved);
    }
    const cloudBuf = await downloadCloudAsset(`uploads/${rawName}`);
    if (cloudBuf) {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      fs.writeFileSync(resolved, cloudBuf);
      return cloudBuf;
    }
    return null;
  }

  app.get('/api/schools/:id/public', (req, res) => {
    const schoolId = String(req.params.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{3,80}$/.test(schoolId)) {
      res.status(400).json({ error: 'Invalid school ID.' });
      return;
    }
    const school = getDb().schools.find((s) => s.id === schoolId);
    if (!school) {
      res.status(404).json({ error: 'School not found.' });
      return;
    }
    res.json({
      school: {
        id: school.id,
        name: school.name,
        district: school.district || undefined,
        logo_url: school.logo_url || null,
        logo_updated_at: school.logo_updated_at || null,
        background_url: school.background_url || null,
        theme_primary: normalizeSchoolHexColor(school.theme_primary) || null,
        theme_secondary: normalizeSchoolHexColor(school.theme_secondary) || null,
        theme_accent: normalizeSchoolHexColor(school.theme_accent) || null,
        curriculum_system: school.curriculum_system || null,
        year_group_preset: school.year_group_preset || null,
        updated_at: school.updated_at || school.logo_updated_at || null,
      },
    });
  });

  app.get('/api/schools/:id/manifest.webmanifest', (req, res) => {
    const schoolId = String(req.params.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{3,80}$/.test(schoolId)) {
      res.status(400).json({ error: 'Invalid school ID.' });
      return;
    }
    const school = getDb().schools.find((s) => s.id === schoolId);
    if (!school) {
      res.status(404).json({ error: 'School not found.' });
      return;
    }
    const ver = encodeURIComponent(school.updated_at || school.logo_updated_at || school.logo_url || '1');
    const shortName = makeSchoolShortName(school.name);
    const startUrl = `/s/${school.id}`;
    const themeColor =
      normalizeSchoolHexColor(school.theme_secondary) ||
      normalizeSchoolHexColor(school.theme_primary) ||
      '#0D9488';
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.json({
      id: startUrl,
      name: school.name,
      short_name: shortName,
      description: `${school.name} — Dedicated School & Classroom Application`,
      theme_color: themeColor,
      background_color: '#F8FAFC',
      display: 'standalone',
      orientation: 'any',
      start_url: startUrl,
      scope: startUrl,
      icons: [
        {
          src: `/api/schools/${school.id}/pwa-icon/192.png?v=${ver}`,
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: `/api/schools/${school.id}/pwa-icon/512.png?v=${ver}`,
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: `/api/schools/${school.id}/pwa-icon/maskable-512.png?v=${ver}`,
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ],
    });
  });

  app.get('/api/schools/:id/pwa-icon/:variantFile', async (req, res) => {
    const schoolId = String(req.params.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{3,80}$/.test(schoolId)) {
      res.status(400).json({ error: 'Invalid school ID.' });
      return;
    }
    const variantFile = String(req.params.variantFile || '').trim();
    const variantMap: Record<string, SchoolIconVariant> = {
      '180.png': '180',
      '192.png': '192',
      '512.png': '512',
      'maskable-512.png': 'maskable-512',
    };
    const variant = variantMap[variantFile];
    if (!variant) {
      res.status(404).json({ error: 'Icon variant not found.' });
      return;
    }
    const school = getDb().schools.find((s) => s.id === schoolId);
    if (!school) {
      res.status(404).json({ error: 'School not found.' });
      return;
    }

    const cacheKey = `${school.id}:${school.name}:${school.theme_primary || ''}:${school.theme_secondary || ''}:${school.logo_url || 'default'}:${school.logo_updated_at || ''}:${variant}`;
    let outPng = schoolIconCache.get(cacheKey) || null;
    if (!outPng) {
      const logoBuffer = await readSchoolLogoBuffer(school.logo_url);
      const publicFallbackDir = path.resolve(process.cwd(), 'public');
      const distFallbackDir = path.resolve(process.cwd(), 'dist');
      outPng = buildSchoolPwaIconPng({
        logoBuffer,
        fallbackPublicDir: fs.existsSync(publicFallbackDir) ? publicFallbackDir : distFallbackDir,
        variant,
        schoolName: school.name,
        themePrimary: school.theme_primary,
        themeSecondary: school.theme_secondary,
      });
      if (outPng) {
        if (schoolIconCache.size >= 200) {
          const oldest = schoolIconCache.keys().next().value;
          if (oldest) schoolIconCache.delete(oldest);
        }
        schoolIconCache.set(cacheKey, outPng);
      }
    }

    if (!outPng) {
      res.status(404).json({ error: 'Could not generate icon.' });
      return;
    }
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(outPng);
  });

  app.patch('/api/schools/:id/logo', requireAuth, requireRole('owner'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const school = db.schools.find((s) => s.id === req.params.id);
    if (!school) {
      res.status(404).json({ error: 'School not found.' });
      return;
    }
    const rawLogo = req.body?.logo_url;
    const nowIso = new Date().toISOString();
    if (rawLogo === null || rawLogo === '') {
      school.logo_url = null;
      school.logo_updated_at = nowIso;
      school.updated_at = nowIso;
      clearSchoolIconCache(school.id);
      saveDb();
      broadcastEvent('schools:updated', { school });
      res.json({ school });
      return;
    }
    if (typeof rawLogo !== 'string' || !/^\/uploads\/[a-zA-Z0-9._-]+\.png$/i.test(rawLogo.trim())) {
      res.status(400).json({ error: 'School logo must be a PNG image (.png).' });
      return;
    }
    school.logo_url = rawLogo.trim();
    school.logo_updated_at = nowIso;
    school.updated_at = nowIso;
    clearSchoolIconCache(school.id);
    saveDb();
    broadcastEvent('schools:updated', { school });
    res.json({ school });
  });

  app.patch('/api/schools/:id/appearance', requireAuth, requireRole('owner'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const school = db.schools.find((s) => s.id === req.params.id);
    if (!school) {
      res.status(404).json({ error: 'School not found.' });
      return;
    }

    const body = req.body || {};

    if ('background_url' in body) {
      if (body.background_url === null || body.background_url === '') {
        school.background_url = null;
      } else {
        const cleanBg = sanitizeSchoolBackgroundUrl(body.background_url);
        if (!cleanBg) {
          res.status(400).json({
            error: 'Background image must be an uploaded PNG, JPG, or WEBP image.',
          });
          return;
        }
        school.background_url = cleanBg;
      }
    }

    for (const colorField of ['theme_primary', 'theme_secondary', 'theme_accent'] as const) {
      if (colorField in body) {
        const raw = body[colorField];
        if (raw === null || raw === '') {
          school[colorField] = null;
        } else {
          const hex = normalizeSchoolHexColor(raw);
          if (!hex) {
            res.status(400).json({
              error: `Invalid hex color for ${colorField}. Expected #RRGGBB format.`,
            });
            return;
          }
          school[colorField] = hex;
        }
      }
    }

    const nowIso = new Date().toISOString();
    school.updated_at = nowIso;
    if (!school.logo_updated_at) {
      school.logo_updated_at = nowIso;
    }
    saveDb();
    broadcastEvent('schools:updated', { school });
    res.json({ school });
  });

  app.delete('/api/schools/:id', requireAuth, requireRole('owner'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    db.schools = db.schools.filter((s) => s.id !== req.params.id);
    clearSchoolIconCache(String(req.params.id || ''));
    for (const u of db.users) {
      if (u.school_id === req.params.id) {
        u.school_id = null;
      }
    }
    saveDb();
    res.json({ ok: true });
  });

  // --- CUSTOMIZABLE YEAR GROUPS & SCHOOL CURRICULUM SYSTEMS ---
  app.get('/api/year-groups', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ year_groups: getScopedYearGroups(req.authUser!) });
  });

  const handleApplyYearGroupPreset = (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const explicitSchoolId =
      req.params?.id
        ? String(req.params.id).trim()
        : req.body?.school_id
          ? String(req.body.school_id).trim()
          : undefined;

    let targetSchoolId: string | null = null;
    if (actor.role === 'owner') {
      targetSchoolId = explicitSchoolId || getActiveOwnerSchoolId() || null;
    } else {
      if (!actor.school_id) {
        res.status(403).json({ error: 'Only users assigned to a school can change its year group system.' });
        return;
      }
      if (explicitSchoolId && explicitSchoolId !== actor.school_id) {
        res.status(403).json({ error: 'You can only configure year groups for your own school.' });
        return;
      }
      targetSchoolId = actor.school_id;
    }

    if (targetSchoolId && !db.schools.some((s) => s.id === targetSchoolId)) {
      res.status(404).json({ error: 'School not found.' });
      return;
    }

    const presetId = resolveYearGroupPresetId({
      preset: req.body?.preset ?? req.body?.year_group_preset,
      system: req.body?.system ?? req.body?.curriculum_system,
      americanStyle: req.body?.american_style,
      nationalSecondaryStyle: req.body?.national_secondary_style,
    });
    if (!presetId) {
      res.status(400).json({ error: 'Select a valid school year group system preset.' });
      return;
    }

    applyYearGroupPresetToDb(db, targetSchoolId, presetId, actor.id);
    saveDb();
    broadcastEvent('year_groups:updated', { school_id: targetSchoolId, preset: presetId });
    broadcastEvent('schools:updated', { school_id: targetSchoolId, preset: presetId });

    const updatedSchool = targetSchoolId
      ? db.schools.find((s) => s.id === targetSchoolId) || null
      : null;
    res.json({
      ok: true,
      preset: presetId,
      school: updatedSchool,
      year_groups: getScopedYearGroups(actor),
    });
  };

  app.post('/api/year-groups/apply-preset', requireAuth, requireRole('owner', 'admin', 'teacher'), handleApplyYearGroupPreset);
  app.post('/api/schools/:id/year-groups-preset', requireAuth, requireRole('owner', 'admin', 'teacher'), handleApplyYearGroupPreset);

  app.post('/api/year-groups', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const name = String(req.body?.name || '').trim().slice(0, 80);
    if (!name) {
      res.status(400).json({ error: 'Year group name is required.' });
      return;
    }
    const schoolId = resolveCreateSchoolId(actor, req.body?.school_id);
    // If school currently relies on global defaults, materialise school-scoped copies before appending
    if (schoolId && !db.year_groups.some((yg) => yg.school_id === schoolId)) {
      const nowClone = new Date().toISOString();
      const globalTemplates = db.year_groups.filter((yg) => !yg.school_id);
      for (const tpl of globalTemplates) {
        db.year_groups.push({
          id: `yg-${crypto.randomUUID()}`,
          school_id: schoolId,
          name: tpl.name,
          created_by: actor.id,
          created_at: nowClone,
        });
      }
    }
    const duplicate = db.year_groups.find(
      (yg) =>
        yg.name.toLowerCase() === name.toLowerCase() &&
        (yg.school_id === schoolId || (!yg.school_id && !schoolId)),
    );
    if (duplicate) {
      res.status(409).json({ error: `Year group "${name}" already exists.` });
      return;
    }
    const yg = {
      id: `yg-${crypto.randomUUID()}`,
      school_id: schoolId,
      name,
      created_by: actor.id,
      created_at: new Date().toISOString(),
    };
    db.year_groups.push(yg);
    syncSchoolCustomPresetTag(db, schoolId ?? null);
    saveDb();
    broadcastEvent('year_groups:updated', { year_group: yg });
    res.json({ year_group: yg });
  });

  app.patch('/api/year-groups/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const yg = db.year_groups.find((x) => x.id === req.params.id);
    if (!yg) {
      res.status(404).json({ error: 'Year group not found.' });
      return;
    }
    if (actor.role !== 'owner' && yg.school_id && !isSameSchool(yg.school_id, actor.school_id)) {
      res.status(403).json({ error: 'You can only customize year groups for your school.' });
      return;
    }
    const nextName = String(req.body?.name || '').trim().slice(0, 80);
    if (!nextName) {
      res.status(400).json({ error: 'Year group name cannot be empty.' });
      return;
    }
    const oldName = yg.name;
    let targetSchoolId: string | null = yg.school_id ?? null;
    let resultYg = yg;

    // Non-owners customizing a shared default template create/update school-scoped copies instead of mutating other schools
    if (actor.role !== 'owner' && !yg.school_id) {
      if (!actor.school_id) {
        res.status(403).json({ error: 'You can only customize year groups assigned to your school.' });
        return;
      }
      targetSchoolId = actor.school_id;
      if (!db.year_groups.some((x) => x.school_id === actor.school_id)) {
        const nowClone = new Date().toISOString();
        for (const tpl of db.year_groups.filter((x) => !x.school_id)) {
          db.year_groups.push({
            id: `yg-${crypto.randomUUID()}`,
            school_id: actor.school_id,
            name: tpl.name,
            created_by: actor.id,
            created_at: nowClone,
          });
        }
      }
      const existingSchoolCopy = db.year_groups.find(
        (x) => x.school_id === actor.school_id && x.name.toLowerCase() === oldName.toLowerCase(),
      );
      if (existingSchoolCopy) {
        existingSchoolCopy.name = nextName;
        resultYg = existingSchoolCopy;
      } else {
        resultYg = {
          id: `yg-${crypto.randomUUID()}`,
          school_id: actor.school_id,
          name: nextName,
          created_by: actor.id,
          created_at: new Date().toISOString(),
        };
        db.year_groups.push(resultYg);
      }
    } else {
      yg.name = nextName;
    }

    // Cascade custom rename strictly within matching school scope
    const sameSchool = (sid?: string | null) =>
      targetSchoolId ? sid === targetSchoolId : actor.role === 'owner';
    const userSchoolById = (uid?: string | null) =>
      uid ? db.users.find((u) => u.id === uid)?.school_id ?? null : null;

    for (const u of db.users) {
      if (sameSchool(u.school_id) && u.year_group?.toLowerCase() === oldName.toLowerCase()) {
        u.year_group = nextName;
      }
    }
    for (const c of db.classes) {
      if (sameSchool(c.school_id) && c.year_group?.toLowerCase() === oldName.toLowerCase()) {
        c.year_group = nextName;
      }
    }
    for (const q of db.questions) {
      if (sameSchool(userSchoolById(q.created_by)) && q.target_year_group?.toLowerCase() === oldName.toLowerCase()) {
        q.target_year_group = nextName;
      }
    }
    for (const qz of db.quizzes) {
      const qzSchool = qz.school_id ?? userSchoolById(qz.teacher_id);
      if (sameSchool(qzSchool) && qz.target_year_group?.toLowerCase() === oldName.toLowerCase()) {
        qz.target_year_group = nextName;
      }
    }
    for (const m of db.materials) {
      if (sameSchool(m.school_id) && m.target_year_group?.toLowerCase() === oldName.toLowerCase()) m.target_year_group = nextName;
    }
    for (const l of db.lessons) {
      if (sameSchool(l.school_id) && l.target_year_group?.toLowerCase() === oldName.toLowerCase()) l.target_year_group = nextName;
    }
    for (const p of db.posts) {
      const pSchool = p.school_id ?? userSchoolById(p.author_id);
      if (sameSchool(pSchool) && p.target_year_group?.toLowerCase() === oldName.toLowerCase()) {
        p.target_year_group = nextName;
      }
    }

    syncSchoolCustomPresetTag(db, targetSchoolId);
    saveDb();
    broadcastEvent('year_groups:updated', { year_group: resultYg });
    res.json({ year_group: resultYg });
  });

  app.delete('/api/year-groups/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const yg = db.year_groups.find((x) => x.id === req.params.id);
    if (!yg) {
      res.status(404).json({ error: 'Year group not found.' });
      return;
    }
    if (actor.role !== 'owner') {
      if (!actor.school_id) {
        res.status(403).json({ error: 'Forbidden.' });
        return;
      }
      if (yg.school_id && !isSameSchool(yg.school_id, actor.school_id)) {
        res.status(403).json({ error: 'Forbidden.' });
        return;
      }
      if (!yg.school_id) {
        // Clone global fallback templates into this school excluding the removed item
        const nowClone = new Date().toISOString();
        const others = db.year_groups.filter((x) => !x.school_id && x.id !== yg.id);
        for (const tpl of others) {
          db.year_groups.push({
            id: `yg-${crypto.randomUUID()}`,
            school_id: actor.school_id,
            name: tpl.name,
            created_by: actor.id,
            created_at: nowClone,
          });
        }
        syncSchoolCustomPresetTag(db, actor.school_id);
        saveDb();
        broadcastEvent('year_groups:updated', { deleted_id: yg.id });
        res.json({ ok: true });
        return;
      }
    }
    const targetSchoolId = yg.school_id ?? null;
    db.year_groups = db.year_groups.filter((x) => x.id !== yg.id);
    syncSchoolCustomPresetTag(db, targetSchoolId);
    saveDb();
    broadcastEvent('year_groups:updated', { deleted_id: yg.id });
    res.json({ ok: true });
  });

  // --- CLASSES ---
  app.get('/api/classes', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ classes: getScopedClasses(req.authUser!) });
  });

  app.post('/api/classes', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const name = String(req.body?.name || '').trim();
    const stage = String(req.body?.stage || '').trim();
    const yearGroup = req.body?.year_group ? String(req.body.year_group).trim() : stage || undefined;
    const schoolId = resolveCreateSchoolId(actor, req.body?.school_id);
    if (!name) {
      res.status(400).json({ error: 'Class name is required.' });
      return;
    }

    const validSubjectIds = new Set(db.subjects.map((s) => s.id));
    let assignedTeacherIds: string[] = actor.role === 'teacher' ? [actor.id] : [];
    let assignedSubjectIds: string[] = [];

    if (actor.role === 'owner' || actor.role === 'admin') {
      if (Array.isArray(req.body?.teacher_ids)) {
        const seen = new Set<string>();
        assignedTeacherIds = req.body.teacher_ids
          .map((id: unknown) => String(id))
          .filter((id: string) => {
            if (!id || seen.has(id)) return false;
            const u = db.users.find((x) => x.id === id && (x.role === 'teacher' || x.role === 'admin'));
            if (!u) return false;
            if (schoolId && !isSameSchool(schoolId, u.school_id)) return false;
            if (actor.role !== 'owner' && !isSameSchool(actor.school_id, u.school_id)) return false;
            seen.add(id);
            return true;
          });
      }
      if (Array.isArray(req.body?.subject_ids)) {
        assignedSubjectIds = Array.from(
          new Set<string>(
            req.body.subject_ids
              .map((id: unknown) => String(id))
              .filter((id: string) => validSubjectIds.has(id)),
          ),
        );
      }
    }

    const cls = {
      id: `cls-${crypto.randomUUID()}`,
      name,
      stage: stage || yearGroup || undefined,
      year_group: yearGroup || null,
      teacher_id: assignedTeacherIds[0] || actor.id,
      teacher_ids: assignedTeacherIds,
      subject_ids: assignedSubjectIds,
      school_id: schoolId,
      created_at: new Date().toISOString(),
    };
    db.classes.push(cls);

    if ((actor.role === 'owner' || actor.role === 'admin') && Array.isArray(req.body?.student_ids)) {
      const studentSet = new Set(req.body.student_ids.map((id: unknown) => String(id)));
      for (const st of db.users) {
        if (
          st.role === 'student' &&
          studentSet.has(st.id) &&
          (!schoolId || isSameSchool(schoolId, st.school_id)) &&
          (actor.role === 'owner' || isSameSchool(actor.school_id, st.school_id))
        ) {
          st.class_id = cls.id;
          if (!st.year_group) {
            st.year_group = cls.year_group || cls.stage || null;
          }
        }
      }
    }

    saveDb();
    res.json({ schoolClass: cls });
  });

  app.patch('/api/classes/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    if (req.isAddOnlyStaffView) {
      res.status(403).json({ error: 'Read-only inspection mode cannot modify class assignments.' });
      return;
    }
    const db = getDb();
    const actor = req.authUser!;
    const isFullAdmin = actor.role === 'owner' || actor.role === 'admin';
    if (!isFullAdmin && !canAssignTeachers(actor)) {
      res.status(403).json({ error: 'Only admins, heads of departments, and heads of subject can assign teachers to classes.' });
      return;
    }
    const cls = db.classes.find((c) => c.id === req.params.id);
    if (!cls) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }
    if (actor.role !== 'owner' && !isSameSchool(actor.school_id, cls.school_id)) {
      res.status(403).json({ error: 'You can only manage classes in your school.' });
      return;
    }

    if (isFullAdmin) {
      if (req.body?.name !== undefined) {
        const nextName = String(req.body.name || '').trim();
        if (!nextName) {
          res.status(400).json({ error: 'Class name cannot be empty.' });
          return;
        }
        cls.name = nextName;
      }
      if (req.body?.stage !== undefined) {
        const nextStage = String(req.body.stage || '').trim();
        cls.stage = nextStage || undefined;
      }
      if (req.body?.year_group !== undefined) {
        const nextYg = req.body.year_group ? String(req.body.year_group).trim() : null;
        cls.year_group = nextYg;
      }
    }

    if (Array.isArray(req.body?.teacher_ids)) {
      const accessibleSet = isFullAdmin ? null : getAccessibleTeacherIds(actor);
      const seen = new Set<string>();
      const validRequested = req.body.teacher_ids
        .map((id: unknown) => String(id))
        .filter((id: string) => {
          if (!id || seen.has(id)) return false;
          const u = db.users.find((x) => x.id === id && (x.role === 'teacher' || x.role === 'admin'));
          if (!u) return false;
          if (cls.school_id && !isSameSchool(cls.school_id, u.school_id)) return false;
          if (actor.role !== 'owner' && !isSameSchool(actor.school_id, u.school_id)) return false;
          if (accessibleSet && !accessibleSet.has(id)) return false;
          seen.add(id);
          return true;
        });

      if (accessibleSet) {
        const currentIds = Array.isArray(cls.teacher_ids)
          ? cls.teacher_ids
          : cls.teacher_id
            ? [cls.teacher_id]
            : [];
        const preservedOutsideScope = currentIds.filter((id) => id && !accessibleSet.has(id));
        cls.teacher_ids = Array.from(new Set([...preservedOutsideScope, ...validRequested]));
        if (cls.teacher_id && accessibleSet.has(cls.teacher_id) && !cls.teacher_ids.includes(cls.teacher_id)) {
          cls.teacher_id = cls.teacher_ids[0] || actor.id;
        } else if (!cls.teacher_id && cls.teacher_ids.length > 0) {
          cls.teacher_id = cls.teacher_ids[0];
        }
      } else {
        cls.teacher_ids = validRequested;
        if (validRequested.length > 0) {
          cls.teacher_id = validRequested[0];
        } else {
          const currentOwnerIsTeacher = db.users.some(
            (u) => u.id === cls.teacher_id && u.role === 'teacher',
          );
          if (currentOwnerIsTeacher) {
            cls.teacher_id = actor.id;
          }
        }
      }
    }

    if (!isFullAdmin) {
      syncAutoTeachersForClass(cls.id);
      saveDb();
      broadcastEvent('schedule:updated', { synced_class_id: cls.id });
      res.json({ schoolClass: cls });
      return;
    }

    if (Array.isArray(req.body?.subject_ids)) {
      const validSubjectIds = new Set(db.subjects.map((s) => s.id));
      cls.subject_ids = Array.from(
        new Set<string>(
          req.body.subject_ids
            .map((id: unknown) => String(id))
            .filter((id: string) => validSubjectIds.has(id)),
        ),
      );
    }

    if (Array.isArray(req.body?.student_ids)) {
      const targetStudentIds = new Set<string>();
      for (const rawId of req.body.student_ids) {
        const sid = String(rawId || '');
        if (!sid) continue;
        const st = db.users.find((u) => u.id === sid && u.role === 'student');
        if (
          st &&
          (!cls.school_id || isSameSchool(cls.school_id, st.school_id)) &&
          (actor.role === 'owner' || isSameSchool(actor.school_id, st.school_id))
        ) {
          targetStudentIds.add(sid);
        }
      }
      for (const u of db.users) {
        if (u.role !== 'student') continue;
        if (u.class_id === cls.id && !targetStudentIds.has(u.id)) {
          u.class_id = null;
        } else if (targetStudentIds.has(u.id)) {
          u.class_id = cls.id;
          if (!u.year_group) {
            u.year_group = cls.year_group || cls.stage || null;
          }
        }
      }
    } else {
      if (Array.isArray(req.body?.add_student_ids)) {
        const addSet = new Set(req.body.add_student_ids.map((id: unknown) => String(id)));
        for (const u of db.users) {
          if (
            u.role === 'student' &&
            addSet.has(u.id) &&
            (!cls.school_id || isSameSchool(cls.school_id, u.school_id)) &&
            (actor.role === 'owner' || isSameSchool(actor.school_id, u.school_id))
          ) {
            u.class_id = cls.id;
            if (!u.year_group) {
              u.year_group = cls.year_group || cls.stage || null;
            }
          }
        }
      }
      if (Array.isArray(req.body?.remove_student_ids)) {
        const removeSet = new Set(req.body.remove_student_ids.map((id: unknown) => String(id)));
        for (const u of db.users) {
          if (u.role === 'student' && removeSet.has(u.id) && u.class_id === cls.id) {
            u.class_id = null;
          }
        }
      }
    }

    syncAutoTeachersForClass(cls.id);
    saveDb();
    broadcastEvent('schedule:updated', { synced_class_id: cls.id });
    res.json({ schoolClass: cls });
  });

  app.delete('/api/classes/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const cls = db.classes.find((c) => c.id === req.params.id);
    if (!cls) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }
    if (actor.role !== 'owner' && !isSameSchool(actor.school_id, cls.school_id)) {
      res.status(403).json({ error: 'You can only manage classes in your school.' });
      return;
    }
    if (actor.role === 'teacher' && cls.teacher_id !== actor.id) {
      res.status(403).json({ error: 'You can only delete classes you created.' });
      return;
    }
    db.classes = db.classes.filter((c) => c.id !== cls.id);
    for (const u of db.users) {
      if (u.class_id === cls.id) u.class_id = null;
    }
    saveDb();
    res.json({ ok: true });
  });

  // --- USERS & RBAC ---
  app.get('/api/users', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ users: getScopedUsers(req.authUser!) });
  });

  // --- LEADERBOARD (TEACHERS SEE ALL YEAR GROUPS ACROSS PLATFORM ONLY HERE; SCHOOL-SCOPED OTHERWISE) ---
  app.get('/api/leaderboard', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    let pool = db.users.filter((u) => u.role === 'student');

    if (actor.role === 'owner') {
      const activeSchoolId = getActiveOwnerSchoolId();
      if (activeSchoolId) {
        pool = pool.filter((u) => isSameSchool(activeSchoolId, u.school_id));
      }
    } else if (actor.role === 'admin' || actor.role === 'student' || actor.role === 'parent') {
      pool = pool.filter((u) => isSameSchool(actor.school_id, u.school_id));
    }
    // Owners and Teachers can view students across all year groups on the Leaderboard

    const students = pool
      .map((u) => ({
        id: u.id,
        role: 'student' as const,
        full_name: u.full_name,
        avatar_url: u.avatar_url ?? null,
        school_id: u.school_id ?? null,
        school_name: u.school_name || 'School',
        class_id: u.class_id ?? null,
        year_group: resolveUserYearGroup(u),
        score: u.score || 0,
        questions_solved: u.questions_solved || 0,
      }))
      .sort(
        (a, b) =>
          b.score - a.score ||
          b.questions_solved - a.questions_solved ||
          a.full_name.localeCompare(b.full_name),
      );

    res.json({ students });
  });

  app.post('/api/users', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    if (actor.role === 'teacher' && !isTeacherActive(actor)) {
      res.status(403).json({ error: 'Your subscription or trial has expired. Redeem a gift code or renew to continue.' });
      return;
    }
    const role = String(req.body?.role || 'student') as UserRole;
    if (
      role === 'student' &&
      actor.role === 'teacher' &&
      !actor.subscription_waived &&
      actor.subscription_student_limit &&
      actor.subscription_student_limit > 0
    ) {
      const currentStudentCount = db.users.filter(
        (u) => u.role === 'student' && u.teacher_id === actor.id,
      ).length;
      if (currentStudentCount >= actor.subscription_student_limit) {
        res.status(403).json({
          error: `Your teacher plan covers up to ${actor.subscription_student_limit} students. Upgrade or ask the Owner to adjust your allowance.`,
        });
        return;
      }
    }
    const actorRank = getHierarchyRank(actor);
    const headedDepts = actor.role === 'teacher' ? getHeadedDepartments(actor) : [];
    const headedSubjects = actor.role === 'teacher' ? getHeadedSubjects(actor) : [];
    const isHoD = headedDepts.length > 0;
    const isHoS = headedSubjects.length > 0;

    if (actor.role === 'teacher') {
      if (role !== 'student' && role !== 'parent' && role !== 'teacher') {
        res.status(403).json({ error: 'Academic leaders can only create staff, student, or parent accounts below their level.' });
        return;
      }
      if (role === 'teacher' && !isHoD && !isHoS) {
        res.status(403).json({ error: 'Only Principals, Heads of Departments, and Heads of Subjects can add staff accounts.' });
        return;
      }
    }
    if (role === 'owner') {
      res.status(403).json({
        error: 'Only one Platform Owner account is allowed on the platform. Additional Owner accounts cannot be created.',
      });
      return;
    }

    const fullName = String(req.body?.full_name || '').trim();
    const password = String(req.body?.password || '');
    const email = req.body?.email ? String(req.body.email).trim().toLowerCase() : undefined;
    const username = req.body?.username
      ? sanitizeLoginHandle(String(req.body.username))
      : undefined;

    if (fullName.length < 2 || password.length < 6) {
      res.status(400).json({ error: 'Name (2+ chars) and password (6+ chars) are required.' });
      return;
    }
    if (role === 'student') {
      if (!username || username.length < 3) {
        res.status(400).json({ error: 'Student username must be at least 3 characters.' });
        return;
      }
      if (actor.role !== 'owner' && isIdentifierRestricted(db, username)) {
        res.status(403).json({
          error:
            'This username belongs to a removed and restricted account. Only the Platform Owner can re-establish their credentials.',
        });
        return;
      }
      if (db.users.some((u) => u.username?.toLowerCase() === username)) {
        res.status(409).json({ error: `Username "${username}" is already taken.` });
        return;
      }
    } else {
      if (!email || !email.includes('@')) {
        res.status(400).json({ error: 'Valid email is required.' });
        return;
      }
      if (actor.role !== 'owner' && isIdentifierRestricted(db, email)) {
        res.status(403).json({
          error:
            'This email belongs to a removed and restricted account. Only the Platform Owner can re-establish their credentials.',
        });
        return;
      }
      if (db.users.some((u) => u.email?.toLowerCase() === email)) {
        res.status(409).json({ error: `Email "${email}" is already in use.` });
        return;
      }
    }

    const requestedSchoolId = resolveCreateSchoolId(actor, req.body?.school_id);
    const schoolObj = db.schools.find((s) => s.id === requestedSchoolId);
    const schoolName = String(req.body?.school_name || schoolObj?.name || actor.school_name || '').trim();

    let childIds: string[] = [];
    if (role === 'parent' && req.body?.student_username) {
      const targetUsername = String(req.body.student_username).trim().toLowerCase();
      const child = db.users.find((u) => u.role === 'student' && u.username?.toLowerCase() === targetUsername);
      if (!child) {
        res.status(404).json({ error: `No student found with username "${targetUsername}".` });
        return;
      }
      if (actor.role !== 'owner' && !isSameSchool(actor.school_id, child.school_id)) {
        res.status(403).json({ error: 'You can only link parents to students in your school.' });
        return;
      }
      if (actor.role === 'teacher' && !canAccessStudent(actor, child)) {
        res.status(403).json({ error: 'You can only link parents to your assigned students.' });
        return;
      }
      childIds = [child.id];
    }

    let subjectIds =
      (role === 'teacher' || role === 'admin') && Array.isArray(req.body?.subject_ids)
        ? req.body.subject_ids.map((x: unknown) => String(x)).filter(Boolean)
        : undefined;
    let staffTitle =
      (role === 'teacher' || role === 'admin') && req.body?.staff_title
        ? String(req.body.staff_title).trim()
        : undefined;
    let departmentId =
      (role === 'teacher' || role === 'admin') && req.body?.department_id
        ? String(req.body.department_id).trim() || null
        : null;

    if (departmentId) {
      const targetDept = db.departments.find((d) => d.id === departmentId);
      if (!targetDept || (requestedSchoolId && targetDept.school_id && targetDept.school_id !== requestedSchoolId)) {
        res.status(403).json({ error: 'Selected department does not belong to this school.' });
        return;
      }
    }

    if (role === 'teacher' || role === 'admin') {
      const requestedRank = getTitleHierarchyRank(role, staffTitle);
      if (actor.role !== 'owner' && requestedRank >= actorRank) {
        res.status(403).json({ error: 'You can only create staff accounts strictly below your hierarchy level.' });
        return;
      }
    }

    if (actor.role === 'teacher' && role === 'teacher') {
      if (isHoD) {
        if (!staffTitle || staffTitle === 'Head of Department' || staffTitle === 'Principal' || staffTitle === 'School Admin') {
          staffTitle = 'Subject Staff';
        }
        const allowedDeptIds = new Set(headedDepts.map((d) => d.id));
        if (!departmentId || !allowedDeptIds.has(departmentId)) {
          departmentId = headedDepts[0].id;
        }
      } else if (isHoS) {
        staffTitle = staffTitle === 'Subject Teacher' ? 'Subject Teacher' : 'Subject Staff';
        const headedSubIds = new Set(headedSubjects.map((s) => s.id));
        const filtered = (subjectIds || []).filter((sid: string) => headedSubIds.has(sid));
        subjectIds = filtered.length > 0 ? filtered : Array.from(headedSubIds);
        departmentId = actor.department_id ?? null;
      }
    }

    const classId = req.body?.class_id ? String(req.body.class_id) : null;
    const assignedCls = classId ? db.classes.find((c) => c.id === classId) : null;
    if (classId && !assignedCls) {
      res.status(404).json({ error: 'Selected class was not found.' });
      return;
    }
    if (assignedCls && requestedSchoolId && !isSameSchool(assignedCls.school_id, requestedSchoolId)) {
      res.status(403).json({ error: 'Selected class does not belong to this school.' });
      return;
    }
    if (assignedCls && actor.role === 'teacher' && !getTeacherClassIds(actor).has(assignedCls.id)) {
      res.status(403).json({ error: 'You can only assign students to your own classes.' });
      return;
    }
    const explicitYg = req.body?.year_group ? String(req.body.year_group).trim() : null;
    const resolvedYg = explicitYg || assignedCls?.year_group || assignedCls?.stage || null;

    let assignedTeacherId: string | null = null;
    if (role === 'student') {
      const reqTid = req.body?.teacher_id ? String(req.body.teacher_id) : null;
      if (actor.role === 'teacher') {
        assignedTeacherId = reqTid && getAccessibleTeacherIds(actor).has(reqTid) ? reqTid : actor.id;
      } else if (reqTid) {
        const tUser = db.users.find((u) => u.id === reqTid && (u.role === 'teacher' || u.role === 'admin' || u.role === 'owner'));
        assignedTeacherId = tUser && (!requestedSchoolId || isSameSchool(tUser.school_id, requestedSchoolId)) ? tUser.id : actor.id;
      } else {
        assignedTeacherId = actor.id;
      }
    }

    const { salt, hash } = hashPassword(password);
    const created: StoredUser = {
      id: `usr-${crypto.randomUUID()}`,
      role,
      full_name: fullName,
      email,
      username,
      password_salt: salt,
      password_hash: hash,
      school_id: requestedSchoolId,
      school_name: schoolName,
      teacher_id: role === 'student' ? assignedTeacherId : null,
      class_id: classId,
      year_group: role === 'student' ? resolvedYg : null,
      gender: role === 'student' ? normalizeStudentGender(req.body?.gender) : null,
      department_id: departmentId,
      staff_title: staffTitle,
      subject_ids: subjectIds,
      child_ids: childIds,
      score: 0,
      questions_solved: 0,
      trial_ends_at:
        role === 'teacher' && actor.role === 'teacher' && !actor.subscription_waived
          ? new Date(Date.now() + 30 * 86400000).toISOString()
          : null,
      subscription_waived:
        role === 'admin' ||
        (role === 'teacher' && (actor.role === 'owner' || actor.role === 'admin' || Boolean(actor.subscription_waived))),
      session_version: 1,
      created_by: actor.id,
      created_by_name: actor.full_name,
      created_by_role: actor.role,
      created_at: new Date().toISOString(),
    };
    db.users.push(created);

    if (role === 'teacher' || role === 'admin') {
      recordOwnerAuditAlert(db, {
        event_type: 'teacher_added',
        actor_id: actor.id,
        actor_name: actor.full_name,
        actor_role: actor.role,
        summary: `${actor.full_name} added ${role === 'admin' ? 'School Admin' : 'Teacher'} "${created.full_name}"${schoolName ? ` at ${schoolName}` : ''}`,
        school_id: requestedSchoolId,
        school_name: schoolName || null,
        target_id: created.id,
        target_name: created.full_name,
      });
    }

    if (departmentId) {
      const dept = db.departments.find((d) => d.id === departmentId);
      if (dept) {
        if (staffTitle === 'Head of Department') {
          dept.head_user_id = created.id;
        }
        if (!dept.staff_ids.includes(created.id)) {
          dept.staff_ids.push(created.id);
        }
      }
    }
    if (staffTitle === 'Head of Subject' && subjectIds && subjectIds.length >= 1) {
      for (const sid of subjectIds) {
        const subj = db.subjects.find((s) => s.id === sid);
        if (subj && !subj.head_user_id) {
          subj.head_user_id = created.id;
        }
      }
    }

    saveDb();
    res.json({ user: toEnrichedPublicUser(created) });
  });

  app.post(
    '/api/users/parse-roster-file',
    requireAuth,
    requireRole('owner', 'admin', 'teacher'),
    (req: AuthedRequest, res: Response, next: NextFunction) => {
      rosterFileUpload.single('file')(req, res, (err: unknown) => {
        if (err) {
          res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid roster upload.' });
          return;
        }
        next();
      });
    },
    async (req: AuthedRequest, res: Response) => {
      const targetRole = String(req.body?.role || 'student').trim().toLowerCase() === 'teacher' ? 'teacher' : 'student';
      const file = req.file;
      if (!file || !file.buffer) {
        res.status(400).json({ error: 'Please select an Excel, CSV, or PDF file to parse.' });
        return;
      }
      const ext = path.extname(file.originalname || '').toLowerCase();
      try {
        const entries =
          ext === '.pdf'
            ? await parsePdfRoster(file.buffer, targetRole)
            : parseSpreadsheetRoster(file.buffer, targetRole);
        res.json({ entries, count: entries.length, file_type: ext.replace('.', '') });
      } catch (err: unknown) {
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'Could not extract roster rows from this file. Check that it contains names in a clear table.',
        });
      }
    },
  );

  app.post('/api/users/bulk-teachers', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    if (actor.role === 'teacher' && !isTeacherActive(actor)) {
      res.status(403).json({ error: 'Your subscription or trial has expired.' });
      return;
    }
    const headedDepts = actor.role === 'teacher' ? getHeadedDepartments(actor) : [];
    const headedSubjects = actor.role === 'teacher' ? getHeadedSubjects(actor) : [];
    const isHoD = headedDepts.length > 0;
    const isHoS = headedSubjects.length > 0;
    if (actor.role === 'teacher' && !isHoD && !isHoS) {
      res.status(403).json({ error: 'Only Owners, Principals, Heads of Department, or Heads of Subject can batch-import teachers.' });
      return;
    }

    const rawTeachers = Array.isArray(req.body?.teachers) ? req.body.teachers : [];
    if (rawTeachers.length === 0) {
      res.status(400).json({ error: 'Provide at least one teacher row.' });
      return;
    }
    if (rawTeachers.length > 200) {
      res.status(400).json({ error: 'You can import up to 200 teachers per batch.' });
      return;
    }

    const requestedSchoolId = resolveCreateSchoolId(actor, req.body?.school_id);
    const schoolObj = db.schools.find((s) => s.id === requestedSchoolId);
    const schoolName = String(req.body?.school_name || schoolObj?.name || actor.school_name || 'Campfire').trim();
    const autoGenerateCredentials = req.body?.auto_generate_credentials !== false;

    const takenIdentifiers = new Set<string>();
    for (const u of db.users) {
      if (u.email) takenIdentifiers.add(u.email.trim().toLowerCase());
      if (u.username) takenIdentifiers.add(u.username.trim().toLowerCase());
    }

    const nowIso = new Date().toISOString();
    const prepared: StoredUser[] = [];
    const generatedCredentials: Array<{
      user_id: string;
      full_name: string;
      email: string;
      username: string;
      password: string;
      staff_title: string;
      subjects_label: string;
    }> = [];

    for (let idx = 0; idx < rawTeachers.length; idx += 1) {
      const row = rawTeachers[idx] || {};
      const rowLabel = `Row ${idx + 1}`;
      const fullName = String(row.full_name || '').trim();
      if (fullName.length < 2) {
        res.status(400).json({ error: `${rowLabel}: Teacher full name must be at least 2 characters.` });
        return;
      }

      let email = row.email ? sanitizeLoginHandle(String(row.email)) : '';
      if (!email || !email.includes('@')) {
        if (!autoGenerateCredentials) {
          res.status(400).json({ error: `${rowLabel} (${fullName}): Valid email is required or enable auto-generation.` });
          return;
        }
        email = generateSchoolDomainUsername(fullName, schoolName, takenIdentifiers, 'teacher');
      }
      if (actor.role !== 'owner' && isIdentifierRestricted(db, email)) {
        res.status(403).json({
          error: `${rowLabel} (${fullName}): Email "${email}" belongs to a removed and restricted account.`,
        });
        return;
      }
      if (takenIdentifiers.has(email)) {
        if (autoGenerateCredentials) {
          email = generateSchoolDomainUsername(fullName, schoolName, takenIdentifiers, 'teacher');
        } else {
          res.status(409).json({ error: `${rowLabel} (${fullName}): Email "${email}" is already in use.` });
          return;
        }
      }
      takenIdentifiers.add(email);

      let plainPassword = row.password ? String(row.password).trim() : '';
      if (!plainPassword) {
        if (!autoGenerateCredentials) {
          res.status(400).json({ error: `${rowLabel} (${fullName}): Password is required.` });
          return;
        }
        plainPassword = generateSecureTempPassword(8);
      } else if (plainPassword.length < 6) {
        res.status(400).json({ error: `${rowLabel} (${fullName}): Password must be at least 6 characters.` });
        return;
      }

      const rawSubjectTokens: string[] = Array.isArray(row.subjects)
        ? row.subjects.map((s: unknown) => String(s || '').trim()).filter(Boolean)
        : typeof row.subjects === 'string'
          ? String(row.subjects).split(/[,;|]+/).map((s) => s.trim()).filter(Boolean)
          : [];
      const matchedSubjectIds: string[] = [];
      for (const tok of rawSubjectTokens) {
        const lowerTok = tok.toLowerCase();
        const foundSub = db.subjects.find(
          (s) => s.id === tok || s.name.toLowerCase() === lowerTok || s.name.toLowerCase().includes(lowerTok),
        );
        if (foundSub && !matchedSubjectIds.includes(foundSub.id)) {
          matchedSubjectIds.push(foundSub.id);
        }
      }

      let departmentId: string | null = row.department_id ? String(row.department_id).trim() || null : null;
      if (!departmentId && row.department) {
        const deptName = String(row.department).trim().toLowerCase();
        const foundDept = db.departments.find(
          (d) => d.name.toLowerCase().includes(deptName) && (!requestedSchoolId || isSameSchool(d.school_id, requestedSchoolId)),
        );
        departmentId = foundDept?.id || null;
      }

      let staffTitle = row.staff_title ? String(row.staff_title).trim() : 'Subject Teacher';
      if (actor.role === 'teacher') {
        if (isHoD) {
          staffTitle = 'Subject Staff';
          departmentId = headedDepts[0].id;
        } else if (isHoS) {
          staffTitle = 'Subject Staff';
          departmentId = actor.department_id ?? null;
        }
      }

      const { salt, hash } = hashPassword(plainPassword);
      const teacherId = `usr-${crypto.randomUUID()}`;
      const teacherUser: StoredUser = {
        id: teacherId,
        role: 'teacher',
        full_name: fullName,
        email,
        password_salt: salt,
        password_hash: hash,
        school_id: requestedSchoolId,
        school_name: schoolName,
        teacher_id: null,
        class_id: null,
        department_id: departmentId,
        staff_title: staffTitle,
        subject_ids: matchedSubjectIds,
        child_ids: [],
        score: 0,
        questions_solved: 0,
        subscription_waived: true,
        session_version: 1,
        created_by: actor.id,
        created_by_name: actor.full_name,
        created_by_role: actor.role,
        created_at: nowIso,
      };
      prepared.push(teacherUser);

      if (departmentId) {
        const dept = db.departments.find((d) => d.id === departmentId);
        if (dept && !dept.staff_ids.includes(teacherId)) {
          dept.staff_ids.push(teacherId);
        }
      }

      const subjectsLabel =
        matchedSubjectIds
          .map((sid) => db.subjects.find((s) => s.id === sid)?.name || '')
          .filter(Boolean)
          .join(', ') ||
        rawSubjectTokens.join(', ') ||
        staffTitle;

      generatedCredentials.push({
        user_id: teacherId,
        full_name: fullName,
        email,
        username: email,
        password: plainPassword,
        staff_title: staffTitle,
        subjects_label: subjectsLabel,
      });
    }

    db.users.push(...prepared);
    recordOwnerAuditAlert(db, {
      event_type: 'teacher_added',
      actor_id: actor.id,
      actor_name: actor.full_name,
      actor_role: actor.role,
      summary: `${actor.full_name} batch-imported ${prepared.length} teacher(s) to ${schoolName}`,
      school_id: requestedSchoolId,
      school_name: schoolName,
      target_id: prepared[0]?.id || null,
      target_name: prepared.map((t) => t.full_name).slice(0, 3).join(', '),
    });
    saveDb();
    broadcastEvent('users:updated', { imported_teachers: prepared.length });
    res.status(201).json({
      created_count: prepared.length,
      users: prepared.map((u) => toEnrichedPublicUser(u)),
      generated_credentials: generatedCredentials,
    });
  });

  app.post('/api/users/bulk-students', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    if (actor.role === 'teacher' && !isTeacherActive(actor)) {
      res.status(403).json({ error: 'Your subscription or trial has expired.' });
      return;
    }
    const rawStudents = Array.isArray(req.body?.students) ? req.body.students : [];
    if (rawStudents.length === 0) {
      res.status(400).json({ error: 'Upload or provide at least one student row.' });
      return;
    }
    if (
      actor.role === 'teacher' &&
      !actor.subscription_waived &&
      actor.subscription_student_limit &&
      actor.subscription_student_limit > 0
    ) {
      const currentStudentCount = db.users.filter(
        (u) => u.role === 'student' && u.teacher_id === actor.id,
      ).length;
      if (currentStudentCount + rawStudents.length > actor.subscription_student_limit) {
        res.status(403).json({
          error: `Importing ${rawStudents.length} students exceeds your teacher plan limit of ${actor.subscription_student_limit} students (currently ${currentStudentCount}).`,
        });
        return;
      }
    }
    if (rawStudents.length > 300) {
      res.status(400).json({ error: 'You can import up to 300 students per spreadsheet batch.' });
      return;
    }

    const requestedSchoolId = resolveCreateSchoolId(actor, req.body?.school_id);
    const schoolObj = db.schools.find((s) => s.id === requestedSchoolId);
    const schoolName = String(req.body?.school_name || schoolObj?.name || actor.school_name || '').trim();

    const accessibleClassIds = actor.role === 'teacher' ? getTeacherClassIds(actor) : null;
    const accessibleTeacherIds = actor.role === 'teacher' ? getAccessibleTeacherIds(actor) : null;

    const defaultClassId = req.body?.default_class_id ? String(req.body.default_class_id).trim() : null;
    let defaultClassObj: StoredDatabase['classes'][number] | null = null;
    if (defaultClassId) {
      defaultClassObj = db.classes.find((c) => c.id === defaultClassId) || null;
      if (!defaultClassObj) {
        res.status(404).json({ error: 'Selected default class was not found.' });
        return;
      }
      if (requestedSchoolId && !isSameSchool(defaultClassObj.school_id, requestedSchoolId)) {
        res.status(403).json({ error: 'Selected default class does not belong to this school.' });
        return;
      }
      if (accessibleClassIds && !accessibleClassIds.has(defaultClassObj.id)) {
        res.status(403).json({ error: 'You can only assign students to your accessible classes.' });
        return;
      }
    }

    const defaultYearGroup = req.body?.default_year_group
      ? String(req.body.default_year_group).trim() || null
      : null;
    const autoGenerateCredentials = Boolean(req.body?.auto_generate_credentials);

    const seenUsernames = new Set<string>(
      db.users.filter((u) => u.username || u.email).flatMap((u) => [u.username?.toLowerCase() || '', u.email?.toLowerCase() || '']).filter(Boolean),
    );

    const prepared: StoredUser[] = [];
    const generatedCredentials: Array<{
      user_id: string;
      full_name: string;
      class_name: string;
      year_group: string;
      username: string;
      password: string;
    }> = [];
    const nowIso = new Date().toISOString();

    for (let idx = 0; idx < rawStudents.length; idx += 1) {
      const row = rawStudents[idx] || {};
      const rowLabel = `Row ${idx + 1}`;
      const fullName = String(row.full_name || '').trim();
      if (fullName.length < 2) {
        res.status(400).json({ error: `${rowLabel}: Student full name must be at least 2 characters.` });
        return;
      }

      let assignedCls: StoredDatabase['classes'][number] | null = null;
      const rowClassId = row.class_id ? String(row.class_id).trim() : '';
      const rowClassName = row.class_name ? String(row.class_name).trim() : '';
      if (rowClassId) {
        assignedCls = db.classes.find((c) => c.id === rowClassId) || null;
        if (!assignedCls) {
          res.status(404).json({ error: `${rowLabel} (${fullName}): Selected class was not found.` });
          return;
        }
        if (requestedSchoolId && !isSameSchool(assignedCls.school_id, requestedSchoolId)) {
          res.status(403).json({ error: `${rowLabel} (${fullName}): Class does not belong to this school.` });
          return;
        }
        if (accessibleClassIds && !accessibleClassIds.has(assignedCls.id)) {
          res.status(403).json({ error: `${rowLabel} (${fullName}): You can only assign students to your accessible classes.` });
          return;
        }
      } else if (rowClassName) {
        const lowerName = rowClassName.toLowerCase();
        const isPlaceholderClass =
          lowerName === 'default class' ||
          lowerName === 'unassigned' ||
          lowerName === 'no class' ||
          lowerName === 'none' ||
          lowerName === 'n/a' ||
          lowerName === '-' ||
          lowerName === 'فصل افتراضي' ||
          lowerName === 'بدون فصل' ||
          lowerName === 'غير محدد';
        if (isPlaceholderClass) {
          assignedCls = defaultClassObj;
        } else {
          assignedCls =
            db.classes.find(
              (c) =>
                c.name.trim().toLowerCase() === lowerName &&
                (!requestedSchoolId || isSameSchool(c.school_id, requestedSchoolId)) &&
                (!accessibleClassIds || accessibleClassIds.has(c.id)),
            ) || null;
          if (!assignedCls) {
            if (defaultClassObj) {
              assignedCls = defaultClassObj;
            } else {
              res.status(400).json({
                error: `${rowLabel} (${fullName}): Class "${rowClassName}" was not found. Select a class in the preview or create the class first.`,
              });
              return;
            }
          }
        }
      } else {
        assignedCls = defaultClassObj;
      }

      const explicitYg = row.year_group ? String(row.year_group).trim() : null;
      const resolvedYg = explicitYg || defaultYearGroup || assignedCls?.year_group || assignedCls?.stage || null;

      const rawUsername = row.username !== undefined && row.username !== null ? String(row.username).trim() : '';
      let cleanUsername = rawUsername ? sanitizeLoginHandle(rawUsername) : '';
      let effectivePassword = row.password !== undefined && row.password !== null ? String(row.password) : '';
      const rowAutoGenerate = autoGenerateCredentials || Boolean(row.auto_generate_credentials);
      let credentialsWereAutoGenerated = false;
      let usernameWasAutoGenerated = false;

      if (rowAutoGenerate) {
        if (!cleanUsername || cleanUsername.length < 3) {
          cleanUsername = generateSchoolDomainUsername(fullName, schoolName, seenUsernames, `student.${idx + 1}`);
          credentialsWereAutoGenerated = true;
          usernameWasAutoGenerated = true;
        }
        if (!effectivePassword) {
          effectivePassword = generateSecureTempPassword(8);
          credentialsWereAutoGenerated = true;
        }
      } else {
        if (effectivePassword && (!rawUsername || (containsArabicText(rawUsername) && cleanUsername.length < 3))) {
          cleanUsername = generateSchoolDomainUsername(fullName, schoolName, seenUsernames, `student.${idx + 1}`);
          credentialsWereAutoGenerated = true;
          usernameWasAutoGenerated = true;
        }
        if (rawUsername && !effectivePassword) {
          res.status(400).json({
            error: `${rowLabel} (${fullName}): Provide both username and password, leave both blank to add them afterwards, or enable auto-generate credentials.`,
          });
          return;
        }
      }

      let finalUsername: string | undefined;
      let salt = '';
      let hash = '';
      if (cleanUsername && effectivePassword) {
        if (cleanUsername.length < 3) {
          res.status(400).json({
            error: `${rowLabel} (${fullName}): Username must be at least 3 letters/numbers.`,
          });
          return;
        }
        if (effectivePassword.length < 6) {
          res.status(400).json({
            error: `${rowLabel} (${fullName}): Password must be at least 6 characters.`,
          });
          return;
        }
        if (actor.role !== 'owner' && isIdentifierRestricted(db, cleanUsername)) {
          res.status(403).json({
            error: `${rowLabel} (${fullName}): Username "${cleanUsername}" belongs to a removed and restricted account.`,
          });
          return;
        }
        if (seenUsernames.has(cleanUsername)) {
          if (usernameWasAutoGenerated) {
            cleanUsername = generateSchoolDomainUsername(fullName, schoolName, seenUsernames, `student.${idx + 1}`);
          } else {
            res.status(409).json({
              error: `${rowLabel} (${fullName}): Username "${cleanUsername}" is already taken or duplicated in the sheet.`,
            });
            return;
          }
        }
        seenUsernames.add(cleanUsername);
        finalUsername = cleanUsername;
        const hashed = hashPassword(effectivePassword);
        salt = hashed.salt;
        hash = hashed.hash;
      }

      let assignedTeacherId: string | null = actor.id;
      const reqTid = row.teacher_id ? String(row.teacher_id).trim() : '';
      if (reqTid) {
        if (actor.role === 'teacher') {
          assignedTeacherId = accessibleTeacherIds?.has(reqTid) ? reqTid : actor.id;
        } else {
          const tUser = db.users.find(
            (u) => u.id === reqTid && (u.role === 'teacher' || u.role === 'admin' || u.role === 'owner'),
          );
          assignedTeacherId =
            tUser && (!requestedSchoolId || isSameSchool(tUser.school_id, requestedSchoolId)) ? tUser.id : actor.id;
        }
      }

      const studentId = `usr-${crypto.randomUUID()}`;
      prepared.push({
        id: studentId,
        role: 'student',
        full_name: fullName,
        username: finalUsername,
        password_salt: salt,
        password_hash: hash,
        school_id: requestedSchoolId,
        school_name: schoolName,
        teacher_id: assignedTeacherId,
        class_id: assignedCls?.id ?? null,
        year_group: resolvedYg,
        gender: normalizeStudentGender(row.gender ?? req.body?.default_gender),
        child_ids: [],
        score: 0,
        questions_solved: 0,
        trial_ends_at: null,
        subscription_waived: false,
        session_version: 1,
        created_by: actor.id,
        created_by_name: actor.full_name,
        created_by_role: actor.role,
        created_at: nowIso,
      });

      if (credentialsWereAutoGenerated && finalUsername && effectivePassword) {
        generatedCredentials.push({
          user_id: studentId,
          full_name: fullName,
          class_name: assignedCls?.name || '',
          year_group: resolvedYg || '',
          username: finalUsername,
          password: effectivePassword,
        });
      }
    }

    db.users.push(...prepared);
    saveDb();
    res.status(201).json({
      created_count: prepared.length,
      users: prepared.map((u) => toEnrichedPublicUser(u)),
      generated_credentials: generatedCredentials,
    });
  });

  const setStudentCredentialsHandler = (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const target = db.users.find((u) => u.id === req.params.id && u.role === 'student');
    if (!target || !canAccessStudent(actor, target)) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }

    const hasExistingCredentials = Boolean(target.username && target.password_hash);
    if (req.isAddOnlyStaffView && hasExistingCredentials) {
      res.status(403).json({
        error: 'Add-only staff view: editing existing student login credentials is disabled.',
      });
      return;
    }

    const rawUsername = String(req.body?.username || '').trim();
    const username = sanitizeLoginHandle(rawUsername);
    const password = req.body?.password !== undefined && req.body?.password !== null ? String(req.body.password) : '';

    if (!username || username.length < 3) {
      res.status(400).json({ error: 'Student username must be at least 3 characters (letters, numbers, ., _, -, @).' });
      return;
    }
    if (actor.role !== 'owner' && isIdentifierRestricted(db, username)) {
      res.status(403).json({
        error: 'This username belongs to a removed and restricted account until the Platform Owner re-establishes it.',
      });
      return;
    }
    if (db.users.some((u) => u.id !== target.id && u.username?.toLowerCase() === username)) {
      res.status(409).json({ error: `Username "${username}" is already taken.` });
      return;
    }
    if (!hasExistingCredentials && password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }
    if (hasExistingCredentials && password.length > 0 && password.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters.' });
      return;
    }

    target.username = username;
    if (!hasExistingCredentials || password.length > 0) {
      const { salt, hash } = hashPassword(password);
      target.password_salt = salt;
      target.password_hash = hash;
    }

    saveDb();
    res.json({ user: toEnrichedPublicUser(target) });
  };

  app.post('/api/users/:id/credentials', requireAuth, requireRole('owner', 'admin', 'teacher'), setStudentCredentialsHandler);
  app.patch('/api/users/:id/credentials', requireAuth, requireRole('owner', 'admin', 'teacher'), setStudentCredentialsHandler);

  app.post('/api/users/bulk-reset-student-passwords', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    if (req.isAddOnlyStaffView) {
      res.status(403).json({
        error: 'Add-only staff view: editing existing student login credentials is disabled.',
      });
      return;
    }
    const db = getDb();
    const actor = req.authUser!;
    if (actor.role === 'teacher' && !isTeacherActive(actor)) {
      res.status(403).json({ error: 'Your subscription or trial has expired.' });
      return;
    }
    const rawIds: unknown[] = Array.isArray(req.body?.student_ids) ? req.body.student_ids : [];
    const studentIds = Array.from(
      new Set(rawIds.map((id) => String(id || '').trim()).filter(Boolean)),
    ).slice(0, 300);
    if (studentIds.length === 0) {
      res.status(400).json({ error: 'Select at least one student.' });
      return;
    }

    const seenUsernames = new Set<string>(
      db.users.filter((u) => u.username || u.email).flatMap((u) => [u.username?.toLowerCase() || '', u.email?.toLowerCase() || '']).filter(Boolean),
    );

    const credentials: Array<{ user_id: string; username: string; password: string }> = [];
    for (let idx = 0; idx < studentIds.length; idx += 1) {
      const sid = studentIds[idx];
      const target = db.users.find((u) => u.id === sid && u.role === 'student');
      if (!target || !canAccessStudent(actor, target)) {
        res.status(403).json({ error: 'One or more selected students are not accessible.' });
        return;
      }

      if (!target.username || target.username.trim().length < 3) {
        const sch = db.schools.find((s) => s.id === target.school_id);
        target.username = generateSchoolDomainUsername(
          target.full_name,
          sch?.name || target.school_name || actor.school_name || 'Campfire',
          seenUsernames,
          `student.${idx + 1}`,
        );
      }

      const plainPassword = generateSecureTempPassword(8);
      const { salt, hash } = hashPassword(plainPassword);
      target.password_salt = salt;
      target.password_hash = hash;
      credentials.push({
        user_id: target.id,
        username: target.username,
        password: plainPassword,
      });
    }

    saveDb();
    res.json({ credentials });
  });

  app.post('/api/users/bulk-reset-teacher-passwords', requireAuth, requireRole('owner', 'admin'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const rawIds: unknown[] = Array.isArray(req.body?.teacher_ids) ? req.body.teacher_ids : [];
    const teacherIds = Array.from(
      new Set(rawIds.map((id) => String(id || '').trim()).filter(Boolean)),
    ).slice(0, 200);
    if (teacherIds.length === 0) {
      res.status(400).json({ error: 'Select at least one teacher.' });
      return;
    }

    const seenIdentifiers = new Set<string>(
      db.users.filter((u) => u.email || u.username).flatMap((u) => [u.email?.toLowerCase() || '', u.username?.toLowerCase() || '']).filter(Boolean),
    );

    const credentials: Array<{
      user_id: string;
      full_name: string;
      email: string;
      username: string;
      password: string;
      staff_title: string;
      subjects_label: string;
    }> = [];

    for (let idx = 0; idx < teacherIds.length; idx += 1) {
      const tid = teacherIds[idx];
      const target = db.users.find((u) => u.id === tid && (u.role === 'teacher' || u.role === 'admin'));
      if (!target || (actor.role !== 'owner' && !isSameSchool(actor.school_id, target.school_id))) {
        res.status(403).json({ error: 'One or more selected teachers are not accessible.' });
        return;
      }

      if (!target.email || !target.email.includes('@')) {
        const sch = db.schools.find((s) => s.id === target.school_id);
        target.email = generateSchoolDomainUsername(
          target.full_name,
          sch?.name || target.school_name || actor.school_name || 'Campfire',
          seenIdentifiers,
          `teacher.${idx + 1}`,
        );
      }

      const plainPassword = generateSecureTempPassword(8);
      const { salt, hash } = hashPassword(plainPassword);
      target.password_salt = salt;
      target.password_hash = hash;

      const subjectsLabel =
        (target.subject_ids || [])
          .map((sid) => db.subjects.find((s) => s.id === sid)?.name || '')
          .filter(Boolean)
          .join(', ') ||
        target.staff_title ||
        'Teacher';

      credentials.push({
        user_id: target.id,
        full_name: target.full_name,
        email: target.email,
        username: target.email,
        password: plainPassword,
        staff_title: target.staff_title || (target.role === 'admin' ? 'School Admin' : 'Teacher'),
        subjects_label: subjectsLabel,
      });
    }

    saveDb();
    res.json({ credentials });
  });

  app.patch('/api/users/:id/waive', requireAuth, requireRole('owner'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const target = db.users.find(
      (u) =>
        u.id === req.params.id &&
        (u.role === 'teacher' || u.role === 'parent' || u.role === 'student'),
    );
    if (!target) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    const waived = Boolean(req.body?.waived);
    if (waived) {
      const durationDays =
        req.body?.duration_days !== undefined && req.body?.duration_days !== null && req.body?.duration_days !== ''
          ? Math.max(1, Math.min(3650, Math.round(Number(req.body.duration_days))))
          : null;
      const waiverEnd =
        durationDays && Number.isFinite(durationDays)
          ? new Date(Date.now() + durationDays * 86400000).toISOString()
          : null;
      target.subscription_waived = true;
      target.waiver_expires_at = waiverEnd;
      target.subscription_status = 'waived';
      if (waiverEnd) {
        target.subscription_expires_at = waiverEnd;
        target.trial_ends_at = waiverEnd;
      } else {
        target.subscription_expires_at = null;
      }
      if (target.role === 'parent' && Array.isArray(target.child_ids)) {
        for (const cid of target.child_ids) {
          const child = db.users.find((u) => u.id === cid && u.role === 'student');
          if (child) {
            child.subscription_waived = true;
            child.waiver_expires_at = waiverEnd;
            child.subscription_status = 'waived';
            if (waiverEnd) child.subscription_expires_at = waiverEnd;
          }
        }
      }
    } else {
      target.subscription_waived = false;
      target.waiver_expires_at = null;
      if (target.subscription_status === 'waived') {
        target.subscription_status = target.subscription_expires_at && Date.parse(target.subscription_expires_at) > Date.now()
          ? 'active'
          : target.trial_ends_at && Date.parse(target.trial_ends_at) > Date.now()
            ? 'trial'
            : 'expired';
      }
    }
    saveDb();
    broadcastEvent('billing:updated', { user_id: target.id });
    res.json({ user: toEnrichedPublicUser(target) });
  });

  app.patch('/api/users/:id/class', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const target = db.users.find((u) => u.id === req.params.id && u.role === 'student');
    if (!target || !canAccessStudent(actor, target)) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    if (req.body?.class_id !== undefined) {
      const nextClassId = req.body.class_id ? String(req.body.class_id) : null;
      if (nextClassId) {
        const cls = db.classes.find((c) => c.id === nextClassId);
        if (!cls || (actor.role !== 'owner' && !isSameSchool(target.school_id, cls.school_id))) {
          res.status(403).json({ error: 'Selected class does not belong to this school.' });
          return;
        }
        if (actor.role === 'teacher' && !getTeacherClassIds(actor).has(cls.id)) {
          res.status(403).json({ error: 'Teachers can only move students into their own classes.' });
          return;
        }
        target.class_id = cls.id;
        if (!target.year_group) {
          target.year_group = cls.year_group || cls.stage || null;
        }
      } else {
        target.class_id = null;
      }
    }
    if (req.body?.year_group !== undefined) {
      target.year_group = req.body.year_group ? String(req.body.year_group).trim() : null;
    }
    if (req.body?.gender !== undefined) {
      target.gender = req.body.gender ? normalizeStudentGender(req.body.gender) : null;
    }
    if (req.body?.teacher_id !== undefined) {
      if (req.isAddOnlyStaffView) {
        res.status(403).json({ error: 'Read-only inspection mode cannot modify teacher assignments.' });
        return;
      }
      const nextTeacherId = req.body.teacher_id ? String(req.body.teacher_id) : null;
      if (actor.role === 'teacher') {
        if (canAssignTeachers(actor)) {
          const accessibleSet = getAccessibleTeacherIds(actor);
          if (nextTeacherId) {
            const tUser = db.users.find(
              (u) => u.id === nextTeacherId && (u.role === 'teacher' || u.role === 'admin'),
            );
            if (!tUser || !isSameSchool(target.school_id, tUser.school_id) || !accessibleSet.has(nextTeacherId)) {
              res.status(403).json({ error: 'You can only assign teachers you supervise in your school.' });
              return;
            }
            target.teacher_id = nextTeacherId;
            target.assigned_teacher_ids = Array.from(
              new Set([...(target.assigned_teacher_ids || []), nextTeacherId]),
            );
          } else if (!target.teacher_id || accessibleSet.has(target.teacher_id)) {
            target.teacher_id = null;
          }
        } else {
          target.teacher_id = nextTeacherId === actor.id ? actor.id : target.teacher_id;
        }
      } else if (nextTeacherId) {
        const tUser = db.users.find((u) => u.id === nextTeacherId);
        if (tUser && (actor.role === 'owner' || isSameSchool(target.school_id, tUser.school_id))) {
          target.teacher_id = nextTeacherId;
        }
      } else {
        target.teacher_id = null;
      }
    }
    if (Array.isArray(req.body?.assigned_teacher_ids)) {
      if (req.isAddOnlyStaffView) {
        res.status(403).json({ error: 'Read-only inspection mode cannot modify teacher assignments.' });
        return;
      }
      const isFullAdmin = actor.role === 'owner' || actor.role === 'admin';
      const accessibleSet = isFullAdmin ? null : canAssignTeachers(actor) ? getAccessibleTeacherIds(actor) : null;
      if (isFullAdmin || accessibleSet) {
        const validRequested = Array.from(
          new Set<string>(
            req.body.assigned_teacher_ids
              .map((id: unknown) => String(id || '').trim())
              .filter((id: string) => {
                if (!id) return false;
                const tUser = db.users.find((u) => u.id === id && (u.role === 'teacher' || u.role === 'admin'));
                if (!tUser) return false;
                if (actor.role !== 'owner' && !isSameSchool(target.school_id, tUser.school_id)) return false;
                if (accessibleSet && !accessibleSet.has(id)) return false;
                return true;
              }),
          ),
        );
        if (accessibleSet) {
          const preserved = (target.assigned_teacher_ids || []).filter((id) => !accessibleSet.has(id));
          target.assigned_teacher_ids = Array.from(new Set([...preserved, ...validRequested]));
        } else {
          target.assigned_teacher_ids = validRequested;
        }
      }
    }
    saveDb();
    res.json({ user: toEnrichedPublicUser(target) });
  });

  app.get('/api/staff/assignment-targets', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    if (!canAssignTeachers(actor)) {
      res.status(403).json({
        error: 'Only admins, heads of departments, and heads of subject can manage teacher assignments.',
      });
      return;
    }
    const db = getDb();
    const isFullAdmin = actor.role === 'owner' || actor.role === 'admin';
    const scopeSchoolId = actor.role === 'owner' ? getActiveOwnerSchoolId() : actor.school_id ?? null;
    if (actor.role !== 'owner' && !scopeSchoolId) {
      res.status(403).json({ error: 'Your account must belong to a school to manage teacher assignments.' });
      return;
    }
    const accessibleSet = isFullAdmin ? null : getAccessibleTeacherIds(actor);
    const inScopeSchool = (recordSchoolId?: string | null) =>
      actor.role === 'owner'
        ? !scopeSchoolId || isSameSchool(scopeSchoolId, recordSchoolId)
        : isSameSchool(scopeSchoolId, recordSchoolId);

    const teachersList = db.users
      .filter((u) => {
        if (u.role !== 'teacher' && !(isFullAdmin && u.role === 'admin')) return false;
        if (!inScopeSchool(u.school_id)) return false;
        if (accessibleSet && !accessibleSet.has(u.id)) return false;
        return true;
      })
      .map((u) => ({
        id: u.id,
        full_name: u.full_name,
        email: u.email,
        role: u.role,
        staff_title: u.staff_title,
        department_id: u.department_id ?? null,
        subject_ids: u.subject_ids || [],
        school_id: u.school_id ?? null,
      }));

    const classesList = db.classes
      .filter((c) => inScopeSchool(c.school_id))
      .map((c) => ({
        id: c.id,
        name: c.name,
        stage: c.stage,
        year_group: c.year_group ?? null,
        teacher_id: c.teacher_id,
        teacher_ids: Array.isArray(c.teacher_ids) && c.teacher_ids.length > 0
          ? c.teacher_ids
          : c.teacher_id && c.teacher_id !== 'system'
            ? [c.teacher_id]
            : [],
        subject_ids: c.subject_ids || [],
        school_id: c.school_id ?? null,
      }));

    const studentsList = db.users
      .filter((u) => u.role === 'student' && inScopeSchool(u.school_id))
      .map((u) => ({
        id: u.id,
        full_name: u.full_name,
        username: u.username,
        class_id: u.class_id ?? null,
        year_group: u.year_group ?? null,
        teacher_id: u.teacher_id ?? null,
        assigned_teacher_ids: Array.isArray(u.assigned_teacher_ids) ? u.assigned_teacher_ids : [],
        school_id: u.school_id ?? null,
      }));

    res.json({
      teachers: teachersList,
      classes: classesList,
      students: studentsList,
    });
  });

  app.post('/api/staff/assign-teacher', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    if (req.isAddOnlyStaffView) {
      res.status(403).json({ error: 'Read-only inspection mode cannot modify teacher assignments.' });
      return;
    }
    const actor = req.authUser!;
    if (!canAssignTeachers(actor)) {
      res.status(403).json({
        error: 'Only admins, heads of departments, and heads of subject can assign teachers.',
      });
      return;
    }
    const db = getDb();
    const isFullAdmin = actor.role === 'owner' || actor.role === 'admin';
    const scopeSchoolId = actor.role === 'owner' ? getActiveOwnerSchoolId() : actor.school_id ?? null;
    if (actor.role !== 'owner' && !scopeSchoolId) {
      res.status(403).json({ error: 'Your account must belong to a school to assign teachers.' });
      return;
    }
    const inScopeSchool = (recordSchoolId?: string | null) =>
      actor.role === 'owner'
        ? !scopeSchoolId || isSameSchool(scopeSchoolId, recordSchoolId)
        : isSameSchool(scopeSchoolId, recordSchoolId);
    const accessibleSet = isFullAdmin ? null : getAccessibleTeacherIds(actor);

    const teacherId = String(req.body?.teacher_id || '').trim();
    if (!teacherId) {
      res.status(400).json({ error: 'Please select a teacher to assign.' });
      return;
    }
    const teacher = db.users.find(
      (u) => u.id === teacherId && (u.role === 'teacher' || (isFullAdmin && u.role === 'admin')),
    );
    if (!teacher) {
      res.status(404).json({ error: 'Selected teacher was not found.' });
      return;
    }
    if (!inScopeSchool(teacher.school_id)) {
      res.status(403).json({ error: 'You can only assign teachers within your school.' });
      return;
    }
    if (accessibleSet && !accessibleSet.has(teacher.id)) {
      res.status(403).json({ error: 'You can only assign yourself or teachers you supervise.' });
      return;
    }

    const mode: 'sync' | 'add' = req.body?.mode === 'add' ? 'add' : 'sync';
    let updatedClasses = 0;
    let updatedStudents = 0;

    const touchedClassIds = new Set<string>();
    if (Array.isArray(req.body?.class_ids)) {
      const targetClassIds = new Set<string>(
        req.body.class_ids.map((id: unknown) => String(id || '').trim()).filter(Boolean),
      );
      for (const cls of db.classes) {
        if (!inScopeSchool(cls.school_id)) continue;
        if (teacher.school_id && !isSameSchool(teacher.school_id, cls.school_id)) continue;
        const currentIds = Array.isArray(cls.teacher_ids)
          ? [...cls.teacher_ids]
          : cls.teacher_id && cls.teacher_id !== 'system'
            ? [cls.teacher_id]
            : [];
        const hasTeacher = currentIds.includes(teacher.id) || cls.teacher_id === teacher.id;
        if (targetClassIds.has(cls.id)) {
          if (!hasTeacher || !currentIds.includes(teacher.id)) {
            cls.teacher_ids = Array.from(new Set([...currentIds, teacher.id]));
            if (!cls.teacher_id || cls.teacher_id === 'system') {
              cls.teacher_id = teacher.id;
            }
            updatedClasses += 1;
            touchedClassIds.add(cls.id);
          }
        } else if (mode === 'sync' && hasTeacher) {
          const nextIds = currentIds.filter((id) => id !== teacher.id);
          cls.teacher_ids = nextIds;
          if (cls.teacher_id === teacher.id) {
            cls.teacher_id = nextIds[0] || actor.id;
          }
          updatedClasses += 1;
          touchedClassIds.add(cls.id);
        }
      }
    }
    for (const cid of touchedClassIds) {
      syncAutoTeachersForClass(cid);
    }

    if (Array.isArray(req.body?.student_ids)) {
      const targetStudentIds = new Set<string>(
        req.body.student_ids.map((id: unknown) => String(id || '').trim()).filter(Boolean),
      );
      for (const st of db.users) {
        if (st.role !== 'student') continue;
        if (!inScopeSchool(st.school_id)) continue;
        if (teacher.school_id && !isSameSchool(teacher.school_id, st.school_id)) continue;
        const currentAssigned = Array.isArray(st.assigned_teacher_ids) ? [...st.assigned_teacher_ids] : [];
        const isAssigned = currentAssigned.includes(teacher.id) || st.teacher_id === teacher.id;
        if (targetStudentIds.has(st.id)) {
          if (!currentAssigned.includes(teacher.id) || !st.teacher_id) {
            st.assigned_teacher_ids = Array.from(new Set([...currentAssigned, teacher.id]));
            if (!st.teacher_id) {
              st.teacher_id = teacher.id;
            }
            updatedStudents += 1;
          }
        } else if (mode === 'sync' && isAssigned) {
          const nextAssigned = currentAssigned.filter((id) => id !== teacher.id);
          st.assigned_teacher_ids = nextAssigned;
          if (st.teacher_id === teacher.id) {
            st.teacher_id = nextAssigned[0] || null;
          }
          updatedStudents += 1;
        }
      }
    }

    saveDb();
    broadcastEvent('users:updated', { teacher_id: teacher.id });
    res.json({
      ok: true,
      teacher_id: teacher.id,
      updated_classes: updatedClasses,
      updated_students: updatedStudents,
    });
  });

  app.patch('/api/users/:id/student-subjects', requireAuth, requireRole('owner', 'admin'), (req: AuthedRequest, res: Response) => {
    if (req.isAddOnlyStaffView) {
      res.status(403).json({ error: 'Read-only inspection mode cannot modify student subject assignments.' });
      return;
    }
    const db = getDb();
    const actor = req.authUser!;
    const target = db.users.find((u) => u.id === req.params.id && u.role === 'student');
    if (!target || !canAccessStudent(actor, target)) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    if (actor.role !== 'owner' && !isSameSchool(actor.school_id, target.school_id)) {
      res.status(403).json({ error: 'You can only manage students in your school.' });
      return;
    }
    const validIds = new Set(db.subjects.map((s) => s.id));
    const incoming: string[] = Array.isArray(req.body?.subject_ids)
      ? Array.from(
          new Set<string>(
            req.body.subject_ids
              .map((id: unknown) => String(id))
              .filter((id: string) => validIds.has(id)),
          ),
        )
      : [];
    target.subject_ids = incoming;
    saveDb();
    res.json({ user: toEnrichedPublicUser(target) });
  });

  app.patch('/api/users/:id/subjects', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const target = db.users.find((u) => u.id === req.params.id && (u.role === 'teacher' || u.role === 'admin'));
    if (!target) {
      res.status(404).json({ error: 'Staff member not found.' });
      return;
    }
    const actorRank = getHierarchyRank(actor);
    const targetRank = getHierarchyRank(target);
    if (actor.role !== 'owner') {
      if (!isSameSchool(actor.school_id, target.school_id)) {
        res.status(403).json({ error: 'You can only manage staff in your school.' });
        return;
      }
      if (actor.role === 'admin' && target.role === 'owner') {
        res.status(403).json({ error: 'Cannot modify Owner accounts.' });
        return;
      }
      if (actor.role === 'teacher') {
        const headedDepts = getHeadedDepartments(actor);
        const headedSubjects = getHeadedSubjects(actor);
        if (headedDepts.length === 0 && headedSubjects.length === 0) {
          res.status(403).json({ error: 'Only Principals, Heads of Departments, or Heads of Subjects can assign subjects.' });
          return;
        }
        if (targetRank >= actorRank) {
          res.status(403).json({ error: 'You can only assign subjects for staff below you in the hierarchy.' });
          return;
        }
      }
    }

    const validIds = new Set(db.subjects.map((s) => s.id));
    const incoming = Array.isArray(req.body?.subject_ids)
      ? req.body.subject_ids.map((id: unknown) => String(id)).filter((id: string) => validIds.has(id))
      : [];

    if (actor.role === 'teacher') {
      const headedDepts = getHeadedDepartments(actor);
      if (headedDepts.length > 0) {
        const deptSubjectIds = new Set(headedDepts.flatMap((d) => Array.from(getDepartmentSubjectIds(d))));
        const deptIds = new Set(headedDepts.map((d) => d.id));
        const inDept =
          (target.department_id && deptIds.has(target.department_id)) ||
          headedDepts.some((d) => d.staff_ids.includes(target.id));
        if (!inDept) {
          res.status(403).json({ error: 'Heads of Departments can only manage subject assignments for their department staff.' });
          return;
        }
        const outsideSubjects = (target.subject_ids || []).filter((sid) => !deptSubjectIds.has(sid));
        const scopedIncoming = deptSubjectIds.size > 0 ? incoming.filter((sid: string) => deptSubjectIds.has(sid)) : incoming;
        const nextSet = new Set<string>([...outsideSubjects, ...scopedIncoming]);
        target.subject_ids = Array.from(nextSet);
        for (const sub of db.subjects) {
          if (sub.head_user_id === target.id && !nextSet.has(sub.id)) {
            sub.head_user_id = null;
          }
        }
      } else {
        const headedSubIds = new Set(getHeadedSubjects(actor).map((s) => s.id));
        const outsideSubjects = (target.subject_ids || []).filter((sid) => !headedSubIds.has(sid));
        const scopedIncoming = incoming.filter((sid: string) => headedSubIds.has(sid));
        target.subject_ids = Array.from(new Set<string>([...outsideSubjects, ...scopedIncoming]));
      }
    } else {
      const nextSet = new Set<string>(incoming);
      target.subject_ids = Array.from(nextSet);
      for (const sub of db.subjects) {
        if (sub.head_user_id === target.id && !nextSet.has(sub.id)) {
          sub.head_user_id = null;
        }
      }
    }

    saveDb();
    res.json({ user: toPublicUser(target) });
  });

  app.patch('/api/users/:id/staff-role', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const target = db.users.find((u) => u.id === req.params.id && (u.role === 'teacher' || u.role === 'admin'));
    if (!target) {
      res.status(404).json({ error: 'Staff account not found.' });
      return;
    }
    const actorRank = getHierarchyRank(actor);
    const targetRank = getHierarchyRank(target);
    if (actor.role !== 'owner') {
      if (!isSameSchool(actor.school_id, target.school_id)) {
        res.status(403).json({ error: 'You can only manage staff in your school.' });
        return;
      }
      if (actor.role === 'teacher') {
        if (!getSupervisedStaffIds(actor).has(target.id)) {
          res.status(403).json({ error: 'You can only manage staff who report to you in the hierarchy.' });
          return;
        }
      } else if (actorRank <= targetRank && target.id !== actor.id) {
        res.status(403).json({ error: 'You cannot change the role of an equal or higher ranking leader.' });
        return;
      }
    }

    if (req.body?.role === 'owner') {
      res.status(403).json({ error: 'Only one Platform Owner account is allowed on the platform.' });
      return;
    }
    const nextRole =
      actor.role !== 'teacher' && req.body?.role && (req.body.role === 'admin' || req.body.role === 'teacher')
        ? (req.body.role as UserRole)
        : target.role;
    const nextTitle =
      req.body?.staff_title !== undefined
        ? String(req.body.staff_title || '').trim() || undefined
        : target.staff_title;

    if (actor.role !== 'owner') {
      const nextRank = getTitleHierarchyRank(nextRole, nextTitle);
      if (nextRank >= actorRank) {
        res.status(403).json({ error: 'You cannot promote staff to or above your own hierarchy level.' });
        return;
      }
    }

    target.role = nextRole;
    if (req.body?.staff_title !== undefined) {
      target.staff_title = nextTitle;
    }
    if (req.body?.department_id !== undefined && (actor.role === 'owner' || actor.role === 'admin')) {
      const nextDeptId = req.body.department_id ? String(req.body.department_id) : null;
      if (nextDeptId) {
        const candidateDept = db.departments.find((d) => d.id === nextDeptId);
        if (!candidateDept || (actor.role !== 'owner' && !isSameSchool(actor.school_id, candidateDept.school_id))) {
          res.status(403).json({ error: 'Department must belong to the same school.' });
          return;
        }
      }
      for (const d of db.departments) {
        if (d.id !== nextDeptId) {
          d.staff_ids = d.staff_ids.filter((id) => id !== target.id);
          if (d.head_user_id === target.id) d.head_user_id = null;
        }
      }
      target.department_id = nextDeptId;
      if (nextDeptId) {
        const dept = db.departments.find((d) => d.id === nextDeptId);
        if (dept) {
          if (target.staff_title === 'Head of Department') {
            dept.head_user_id = target.id;
          }
          if (!dept.staff_ids.includes(target.id)) {
            dept.staff_ids.push(target.id);
          }
        }
      }
    }
    saveDb();
    res.json({ user: toPublicUser(target) });
  });

  app.patch('/api/users/:id/link-child', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const target = db.users.find((u) => u.id === req.params.id && u.role === 'parent');
    if (!target) {
      res.status(404).json({ error: 'Parent not found.' });
      return;
    }
    if (actor.role === 'parent' && actor.id !== target.id) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    if (actor.role !== 'owner' && actor.role !== 'parent' && !isSameSchool(actor.school_id, target.school_id)) {
      res.status(403).json({ error: 'You can only manage parents in your school.' });
      return;
    }
    const username = String(req.body?.student_username || '').trim().toLowerCase();
    const child = db.users.find((u) => u.role === 'student' && u.username?.toLowerCase() === username);
    if (!child) {
      res.status(404).json({ error: `Student "${username}" not found.` });
      return;
    }
    if (actor.role !== 'owner' && actor.role !== 'parent' && !isSameSchool(actor.school_id, child.school_id)) {
      res.status(403).json({ error: 'You can only link students belonging to your school.' });
      return;
    }
    if (actor.role === 'teacher' && !canAccessStudent(actor, child)) {
      res.status(403).json({ error: 'Teachers can only link parents to their assigned students.' });
      return;
    }
    if (target.school_id && child.school_id && target.school_id !== child.school_id) {
      res.status(403).json({ error: 'Cannot link a student from a different school.' });
      return;
    }
    target.child_ids = Array.from(new Set([...(target.child_ids || []), child.id]));
    if (!target.school_id && child.school_id) {
      target.school_id = child.school_id;
      target.school_name = child.school_name;
    }
    saveDb();
    res.json({ user: toPublicUser(target) });
  });

  app.delete('/api/users/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const target = db.users.find((u) => u.id === req.params.id);
    if (!target || target.role === 'owner') {
      res.status(404).json({ error: 'User cannot be deleted.' });
      return;
    }
    if (actor.role !== 'owner') {
      if (!isSameSchool(actor.school_id, target.school_id)) {
        res.status(403).json({ error: 'You can only remove users belonging to your school.' });
        return;
      }
      const actorRank = getHierarchyRank(actor);
      const targetRank = getHierarchyRank(target);
      if (target.role !== 'student' && target.role !== 'parent' && targetRank >= actorRank) {
        res.status(403).json({ error: 'You cannot remove an equal or higher ranking leader.' });
        return;
      }
    }
    if (actor.role === 'teacher') {
      if (target.role === 'student' || target.role === 'parent') {
        const isOwnStudent = target.role === 'student' && canAccessStudent(actor, target);
        const isOwnParent =
          target.role === 'parent' &&
          Boolean(
            target.child_ids?.some((cid) => {
              const st = db.users.find((x) => x.id === cid && x.role === 'student');
              return Boolean(st && canAccessStudent(actor, st));
            }),
          );
        if (!isOwnStudent && !isOwnParent) {
          res.status(403).json({ error: 'You can only remove students or parents assigned to you or your staff.' });
          return;
        }
      } else if (!getSupervisedStaffIds(actor).has(target.id)) {
        res.status(403).json({ error: 'You can only remove staff who report directly under your department or subject.' });
        return;
      }
    }
    // Erase active credentials completely, revoke active sessions, wipe push subscriptions, and restrict future access until Owner re-establishes
    const nowIso = new Date().toISOString();
    const blockedHmacs = [target.email, target.username]
      .map((val) => (val ? val.trim().toLowerCase() : ''))
      .filter(Boolean)
      .map((val) => hashIdentifierForRestriction(val));

    target.session_version = (target.session_version ?? 1) + 1;
    target.password_hash = '';
    target.password_salt = '';
    target.username = undefined;
    target.email = undefined;

    if (!Array.isArray(db.restricted_accounts)) {
      db.restricted_accounts = [];
    }
    const restrictionRecord: RestrictedAccountRecord = {
      id: `rst-${crypto.randomUUID()}`,
      original_user_id: target.id,
      role: target.role,
      full_name: target.full_name,
      school_id: target.school_id ?? null,
      school_name: target.school_name,
      class_id: target.class_id ?? null,
      year_group: target.year_group ?? null,
      department_id: target.department_id ?? null,
      staff_title: target.staff_title,
      subject_ids: target.subject_ids,
      child_ids: target.child_ids,
      former_identifier_hint: maskIdentifierHint(
        blockedHmacs.length > 0 ? req.body?.hint || `${target.full_name} (${target.role})` : target.full_name,
      ),
      blocked_identifiers_hmac: Array.from(new Set(blockedHmacs)),
      status: 'restricted',
      removed_by: actor.id,
      removed_by_name: actor.full_name,
      removed_by_role: actor.role,
      removed_at: nowIso,
    };
    db.restricted_accounts.unshift(restrictionRecord);

    if (Array.isArray(db.push_subscriptions)) {
      db.push_subscriptions = db.push_subscriptions.filter((s) => s.user_id !== target.id);
    }
    revokeAllUserSessions(target.id);
    db.users = db.users.filter((u) => u.id !== target.id);
    for (const d of db.departments) {
      if (d.head_user_id === target.id) d.head_user_id = null;
      d.staff_ids = d.staff_ids.filter((id) => id !== target.id);
    }
    for (const s of db.subjects) {
      if (s.head_user_id === target.id) s.head_user_id = null;
    }
    for (const sc of db.schedule) {
      if (sc.teacher_id === target.id) sc.teacher_id = null;
    }
    recordOwnerAuditAlert(db, {
      event_type: 'user_removed',
      actor_id: actor.id,
      actor_name: actor.full_name,
      actor_role: actor.role,
      summary: `${actor.full_name} removed ${target.full_name} (${target.role}) and erased & restricted their credentials`,
      school_id: target.school_id ?? null,
      school_name: target.school_name ?? null,
      target_id: target.id,
      target_name: target.full_name,
    });
    saveDb();
    broadcastEvent('users:updated', { removed_user_id: target.id });
    res.json({ ok: true, restricted_id: restrictionRecord.id });
  });

  app.get('/api/owner/users/credentials', requireAuth, requireRole('owner'), (req: AuthedRequest, res: Response) => {
    if (req.isReadOnlyView || req.isAddOnlyStaffView) {
      res.status(403).json({ error: 'Not permitted in read-only inspection mode.' });
      return;
    }
    const db = getDb();
    const actor = req.authUser!;
    const roleOrder: Record<UserRole, number> = {
      owner: 0,
      admin: 1,
      teacher: 2,
      parent: 3,
      student: 4,
    };
    const classNameById = new Map<string, string>();
    for (const c of db.classes) {
      classNameById.set(c.id, c.name);
    }
    const schoolNameById = new Map<string, string>();
    for (const s of db.schools) {
      schoolNameById.set(s.id, s.name);
    }

    const accounts = db.users
      .map((u) => {
        const pub = toPublicUser(u);
        return {
          id: pub.id,
          role: pub.role,
          full_name: pub.full_name,
          email: pub.email || null,
          username: pub.username || null,
          school_id: pub.school_id ?? null,
          school_name: (pub.school_id ? schoolNameById.get(pub.school_id) : null) || pub.school_name || null,
          class_name: pub.class_id ? classNameById.get(pub.class_id) || null : null,
          year_group: resolveUserYearGroup(u),
          staff_title: pub.staff_title || null,
          has_password: Boolean(u.password_hash),
          credentials_pending: Boolean(pub.credentials_pending),
          password_updated_at: u.password_updated_at ?? null,
          created_at: pub.created_at,
          last_seen_at: pub.last_seen_at ?? null,
          is_self: u.id === actor.id,
        };
      })
      .sort(
        (a, b) =>
          (roleOrder[a.role] ?? 9) - (roleOrder[b.role] ?? 9) ||
          (a.school_name || '').localeCompare(b.school_name || '') ||
          a.full_name.localeCompare(b.full_name),
      );

    res.json({
      accounts,
      owner_password_env_locked: Boolean(process.env.OWNER_PASSWORD && process.env.OWNER_PASSWORD.trim().length > 0),
    });
  });

  app.patch('/api/owner/users/:id/credentials', requireAuth, requireRole('owner'), (req: AuthedRequest, res: Response) => {
    if (req.isReadOnlyView || req.isAddOnlyStaffView) {
      res.status(403).json({ error: 'Not permitted in read-only inspection mode.' });
      return;
    }
    const db = getDb();
    const actor = req.authUser!;
    const target = db.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const emailProvided = req.body?.email !== undefined;
    const usernameProvided = req.body?.username !== undefined;
    const rawEmail = emailProvided ? String(req.body.email ?? '').trim().toLowerCase() : (target.email || '').toLowerCase();
    const rawUsername = usernameProvided
      ? String(req.body.username ?? '').trim()
      : target.username || '';
    const cleanUsername = rawUsername ? sanitizeLoginHandle(rawUsername) : '';
    const generatePassword = Boolean(req.body?.generate_password);
    const rawPassword =
      typeof req.body?.password === 'string' ? req.body.password : '';
    const revokeSessions = req.body?.revoke_sessions !== false;

    if (target.role !== 'student' && (!rawEmail || !rawEmail.includes('@') || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail))) {
      res.status(400).json({ error: 'Enter a valid email address for this account.' });
      return;
    }
    if (target.role === 'student' && rawEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      res.status(400).json({ error: 'Enter a valid email address or leave email blank.' });
      return;
    }
    if (target.role === 'student' && (!cleanUsername || cleanUsername.length < 3)) {
      res.status(400).json({ error: 'Student username must be at least 3 characters (letters, numbers, ., _, -, @).' });
      return;
    }
    if (target.role !== 'student' && rawUsername && cleanUsername.length < 3) {
      res.status(400).json({ error: 'Username must be at least 3 characters or leave blank.' });
      return;
    }
    if (!rawEmail && !cleanUsername) {
      res.status(400).json({ error: 'Account must have at least an email or username.' });
      return;
    }

    // Cross-platform uniqueness check across both email and username
    if (
      rawEmail &&
      db.users.some(
        (u) =>
          u.id !== target.id &&
          ((u.email && u.email.toLowerCase() === rawEmail) || (u.username && u.username.toLowerCase() === rawEmail)),
      )
    ) {
      res.status(409).json({ error: `Email "${rawEmail}" is already in use by another account.` });
      return;
    }
    if (
      cleanUsername &&
      db.users.some(
        (u) =>
          u.id !== target.id &&
          ((u.username && u.username.toLowerCase() === cleanUsername) ||
            (u.email && u.email.toLowerCase() === cleanUsername)),
      )
    ) {
      res.status(409).json({ error: `Username "${cleanUsername}" is already in use by another account.` });
      return;
    }

    let generatedPassword: string | undefined;
    let passwordToApply = '';
    if (generatePassword) {
      generatedPassword = generateSecureTempPassword(10);
      passwordToApply = generatedPassword;
    } else if (rawPassword.length > 0) {
      if (rawPassword.length < 6) {
        res.status(400).json({ error: 'New password must be at least 6 characters.' });
        return;
      }
      passwordToApply = rawPassword;
    }

    const prevEmail = (target.email || '').toLowerCase();
    const prevUsername = (target.username || '').toLowerCase();
    const emailChanged = rawEmail !== prevEmail;
    const usernameChanged = cleanUsername !== prevUsername;
    const passwordChanged = passwordToApply.length > 0;

    if (!emailChanged && !usernameChanged && !passwordChanged) {
      res.status(400).json({ error: 'No credential changes were provided.' });
      return;
    }

    if (emailProvided) {
      target.email = rawEmail || undefined;
    }
    if (usernameProvided) {
      target.username = cleanUsername || undefined;
    }
    const nowIso = new Date().toISOString();
    if (passwordChanged) {
      const { salt, hash } = hashPassword(passwordToApply);
      target.password_salt = salt;
      target.password_hash = hash;
      target.password_updated_at = nowIso;
    }

    const isSelf = target.id === actor.id;
    let revokedSessions = false;
    let newToken: string | undefined;
    if (isSelf) {
      target.session_version = (target.session_version ?? 1) + 1;
      revokeAllUserSessions(target.id);
      newToken = createPersistentSession(target, String(req.headers['user-agent'] || ''));
      setSessionCookie(res, newToken);
    } else if (revokeSessions) {
      target.session_version = (target.session_version ?? 1) + 1;
      revokeAllUserSessions(target.id);
      revokedSessions = true;
    }

    const changedParts: string[] = [];
    if (emailChanged) changedParts.push('email');
    if (usernameChanged) changedParts.push('username');
    if (passwordChanged) changedParts.push('password');

    recordOwnerAuditAlert(db, {
      event_type: 'credentials_updated',
      actor_id: actor.id,
      actor_name: actor.full_name,
      actor_role: actor.role,
      summary: `Owner ${actor.full_name} updated ${changedParts.join(', ')} for ${target.full_name} (${target.role})`,
      school_id: target.school_id ?? null,
      school_name: target.school_name || null,
      target_id: target.id,
      target_name: target.full_name,
    });

    saveDb();
    broadcastEvent('users:updated', { user_id: target.id });

    res.json({
      user: toEnrichedPublicUser(target),
      generated_password: generatedPassword,
      new_token: newToken,
      revoked_sessions: revokedSessions,
    });
  });

  app.get('/api/owner/restricted-users', requireAuth, requireRole('owner'), (_req: AuthedRequest, res: Response) => {
    const db = getDb();
    const list = (db.restricted_accounts || []).map(({ blocked_identifiers_hmac: _h, ...rest }) => rest);
    res.json({ restricted_accounts: list });
  });

  app.post('/api/owner/restricted-users/:id/reestablish', requireAuth, requireRole('owner'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const record = (db.restricted_accounts || []).find((r) => r.id === req.params.id);
    if (!record) {
      res.status(404).json({ error: 'Restricted account record not found.' });
      return;
    }
    if (record.status === 'reestablished') {
      res.status(400).json({ error: 'Credentials have already been re-established for this user.' });
      return;
    }

    const identifier = sanitizeLoginHandle(String(req.body?.identifier || req.body?.email || req.body?.username || ''));
    const password = String(req.body?.password || '');
    const role = (req.body?.role ? String(req.body.role) : record.role) as UserRole;
    if (role === 'owner') {
      res.status(403).json({ error: 'Cannot re-establish as Platform Owner.' });
      return;
    }
    if (!identifier || identifier.length < 3 || (role !== 'student' && !identifier.includes('@'))) {
      res.status(400).json({
        error: role === 'student' ? 'Enter a valid student username.' : 'Enter a valid email address.',
      });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }
    if (
      db.users.some(
        (u) =>
          (role === 'student' && u.username?.toLowerCase() === identifier) ||
          (role !== 'student' && u.email?.toLowerCase() === identifier),
      )
    ) {
      res.status(409).json({ error: `Identifier "${identifier}" is already in use by an active user.` });
      return;
    }

    const schoolId = req.body?.school_id !== undefined ? String(req.body.school_id || '').trim() || null : record.school_id ?? null;
    const sch = schoolId ? db.schools.find((s) => s.id === schoolId) : null;
    const { salt, hash } = hashPassword(password);
    const nowIso = new Date().toISOString();
    const restoredUser: StoredUser = {
      id: `usr-${crypto.randomUUID()}`,
      role,
      full_name: String(req.body?.full_name || record.full_name).trim() || record.full_name,
      email: role !== 'student' ? identifier : undefined,
      username: role === 'student' ? identifier : undefined,
      password_salt: salt,
      password_hash: hash,
      school_id: schoolId,
      school_name: sch?.name || record.school_name || '',
      class_id: record.class_id ?? null,
      year_group: record.year_group ?? null,
      department_id: record.department_id ?? null,
      staff_title: record.staff_title,
      subject_ids: record.subject_ids ?? [],
      child_ids: record.child_ids ?? [],
      score: 0,
      questions_solved: 0,
      subscription_waived: role === 'admin' || role === 'teacher',
      session_version: 1,
      created_by: actor.id,
      created_by_name: actor.full_name,
      created_by_role: actor.role,
      created_at: nowIso,
    };

    db.users.push(restoredUser);
    record.status = 'reestablished';
    record.blocked_identifiers_hmac = [];
    record.reestablished_by = actor.id;
    record.reestablished_by_name = actor.full_name;
    record.reestablished_at = nowIso;
    record.restored_user_id = restoredUser.id;

    recordOwnerAuditAlert(db, {
      event_type: 'user_reestablished',
      actor_id: actor.id,
      actor_name: actor.full_name,
      actor_role: actor.role,
      summary: `Owner ${actor.full_name} re-established credentials for ${restoredUser.full_name} (${identifier})`,
      school_id: schoolId,
      school_name: sch?.name || record.school_name || null,
      target_id: restoredUser.id,
      target_name: restoredUser.full_name,
    });
    saveDb();
    broadcastEvent('users:updated', { restored_user_id: restoredUser.id });
    res.json({
      user: toEnrichedPublicUser(restoredUser),
      restricted_account: (({ blocked_identifiers_hmac: _h, ...rest }) => rest)(record),
    });
  });

  app.delete('/api/owner/restricted-users/:id', requireAuth, requireRole('owner'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const before = (db.restricted_accounts || []).length;
    db.restricted_accounts = (db.restricted_accounts || []).filter((r) => r.id !== req.params.id);
    if (db.restricted_accounts.length === before) {
      res.status(404).json({ error: 'Record not found.' });
      return;
    }
    saveDb();
    res.json({ ok: true });
  });

  // --- DEVICE WEB PUSH NOTIFICATIONS ---
  app.get('/api/notifications/push/vapid-public-key', requireAuth, (_req: AuthedRequest, res: Response) => {
    const keys = getOrCreateVapidKeys();
    res.json({ publicKey: keys.publicKey });
  });

  app.post('/api/notifications/push/subscribe', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.realAuthUser || req.authUser!;
    const sub = req.body?.subscription || req.body;
    const endpoint = String(sub?.endpoint || '').trim();
    const p256dh = String(sub?.keys?.p256dh || '').trim();
    const auth = String(sub?.keys?.auth || '').trim();

    if (!endpoint.startsWith('https://') || !p256dh || !auth) {
      res.status(400).json({ error: 'Valid HTTPS push subscription keys are required.' });
      return;
    }

    if (!Array.isArray(db.push_subscriptions)) {
      db.push_subscriptions = [];
    }
    const nowIso = new Date().toISOString();
    const existing = db.push_subscriptions.find((s) => s.endpoint === endpoint);
    if (existing) {
      existing.user_id = actor.id;
      existing.p256dh = p256dh;
      existing.auth = auth;
      existing.user_agent = String(req.headers['user-agent'] || '').slice(0, 180);
      existing.updated_at = nowIso;
    } else {
      db.push_subscriptions.push({
        id: `push-${crypto.randomUUID()}`,
        user_id: actor.id,
        endpoint,
        p256dh,
        auth,
        user_agent: String(req.headers['user-agent'] || '').slice(0, 180),
        created_at: nowIso,
        updated_at: nowIso,
      });
    }
    saveDb();
    res.json({ ok: true, subscribed_devices: db.push_subscriptions.filter((s) => s.user_id === actor.id).length });
  });

  app.delete('/api/notifications/push/unsubscribe', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.realAuthUser || req.authUser!;
    const endpoint = req.body?.endpoint ? String(req.body.endpoint).trim() : '';
    if (!Array.isArray(db.push_subscriptions)) {
      res.json({ ok: true });
      return;
    }
    db.push_subscriptions = endpoint
      ? db.push_subscriptions.filter((s) => !(s.user_id === actor.id && s.endpoint === endpoint))
      : db.push_subscriptions.filter((s) => s.user_id !== actor.id);
    saveDb();
    res.json({ ok: true });
  });

  app.post('/api/notifications/push/test', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.realAuthUser || req.authUser!;
    const isAr = req.body?.language === 'ar';
    const requestedSchoolId =
      typeof req.body?.school_id === 'string' && req.body.school_id.trim()
        ? req.body.school_id.trim()
        : req.ownerSchoolId || null;
    const school = resolveSchoolForPushRecipient(db, actor.id, requestedSchoolId);
    const basePayload = {
      title: isAr ? 'اختبار إشعارات الجهاز' : 'Device Notification Test',
      body: isAr
        ? `مرحباً ${actor.full_name}! إشعارات الجهاز تعمل بنجاح.`
        : `Hello ${actor.full_name}! Device push notifications are active.`,
      tag: 'test-push',
      dir: (isAr ? 'rtl' : 'ltr') as 'rtl' | 'ltr',
      schoolId: school?.id ?? null,
    };
    const preview = buildBrandedPushMessage(basePayload, school);
    const outcome = await sendDevicePushToUsers([actor.id], basePayload);
    res.json({
      ...outcome,
      school_name: school?.name || null,
      title: preview.title,
      icon: preview.icon,
    });
  });

  // --- DEPARTMENTS (HEAD OF DEPARTMENT & STAFF) ---
  app.get('/api/departments', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ departments: getScopedDepartments(req.authUser!) });
  });

  app.post('/api/departments', requireAuth, requireRole('owner', 'admin'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const name = String(req.body?.name || '').trim();
    if (!name) {
      res.status(400).json({ error: 'Department name is required.' });
      return;
    }
    const schoolId = resolveCreateSchoolId(actor, req.body?.school_id);
    if (
      db.departments.some(
        (d) => d.name.toLowerCase() === name.toLowerCase() && (d.school_id ?? null) === schoolId,
      )
    ) {
      res.status(409).json({ error: `Department "${name}" already exists in this school.` });
      return;
    }
    const rawHeadId = req.body?.head_user_id ? String(req.body.head_user_id) : null;
    const headUser = rawHeadId
      ? db.users.find((x) => x.id === rawHeadId && (!schoolId || isSameSchool(x.school_id, schoolId)))
      : null;
    const headUserId = headUser ? headUser.id : null;
    const rawStaffIds: string[] = Array.isArray(req.body?.staff_ids)
      ? req.body.staff_ids
          .map((id: unknown) => String(id))
          .filter((id: string) => {
            if (!id) return false;
            const u = db.users.find((x) => x.id === id);
            return Boolean(u && u.role !== 'student' && u.role !== 'parent' && (!schoolId || isSameSchool(u.school_id, schoolId)));
          })
      : [];
    const staffIds: string[] = Array.from(new Set(headUserId ? [headUserId, ...rawStaffIds] : rawStaffIds));
    const validSubjectIds = new Set(db.subjects.map((s) => s.id));
    const subjectIds: string[] = Array.isArray(req.body?.subject_ids)
      ? req.body.subject_ids.map((id: unknown) => String(id)).filter((id: string) => validSubjectIds.has(id))
      : [];

    const dept = {
      id: `dept-${crypto.randomUUID()}`,
      name,
      description: String(req.body?.description || '').trim(),
      school_id: schoolId,
      head_user_id: headUserId,
      staff_ids: staffIds,
      subject_ids: subjectIds,
      created_at: new Date().toISOString(),
    };
    db.departments.push(dept);

    for (const uid of staffIds) {
      const u = db.users.find((x) => x.id === uid);
      if (u && u.role !== 'student' && u.role !== 'parent') {
        u.department_id = dept.id;
        if (uid === headUserId) {
          u.staff_title = 'Head of Department';
        } else if (!u.staff_title) {
          u.staff_title = 'Department Staff';
        }
      }
    }

    saveDb();
    res.json({ department: dept });
  });

  app.patch('/api/departments/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const dept = db.departments.find((d) => d.id === req.params.id);
    if (!dept) {
      res.status(404).json({ error: 'Department not found.' });
      return;
    }
    if (actor.role !== 'owner' && !isSameSchool(actor.school_id, dept.school_id)) {
      res.status(403).json({ error: 'You can only manage departments belonging to your school.' });
      return;
    }
    const isDeptHead = actor.role === 'teacher' && dept.head_user_id === actor.id;
    if (actor.role === 'teacher' && !isDeptHead) {
      res.status(403).json({ error: 'Only Principals, Admins, or this Department Head can update department staff.' });
      return;
    }

    if (!isDeptHead) {
      if (req.body?.name !== undefined) {
        const nextName = String(req.body.name || '').trim();
        if (nextName) dept.name = nextName;
      }
      if (req.body?.description !== undefined) {
        dept.description = String(req.body.description || '').trim();
      }
      if (req.body?.head_user_id !== undefined) {
        const nextHeadId = req.body.head_user_id ? String(req.body.head_user_id) : null;
        if (nextHeadId) {
          const headCandidate = db.users.find((u) => u.id === nextHeadId);
          dept.head_user_id =
            headCandidate && (!dept.school_id || isSameSchool(headCandidate.school_id, dept.school_id))
              ? nextHeadId
              : dept.head_user_id;
        } else {
          dept.head_user_id = null;
        }
      }
    }

    if (Array.isArray(req.body?.subject_ids)) {
      const validSubjectIds = new Set(db.subjects.map((s) => s.id));
      dept.subject_ids = req.body.subject_ids
        .map((id: unknown) => String(id))
        .filter((id: string) => validSubjectIds.has(id));
    }

    if (Array.isArray(req.body?.staff_ids)) {
      const incoming: string[] = req.body.staff_ids
        .map((id: unknown) => String(id))
        .filter((id: string) => {
          if (!id) return false;
          const targetUser = db.users.find((x) => x.id === id);
          if (!targetUser) return false;
          if (dept.school_id && !isSameSchool(targetUser.school_id, dept.school_id)) return false;
          if (isDeptHead && targetUser.id !== dept.head_user_id && getHierarchyRank(targetUser) >= getHierarchyRank(actor)) {
            return false;
          }
          return true;
        });
      dept.staff_ids = Array.from(new Set(dept.head_user_id ? [dept.head_user_id, ...incoming] : incoming));
    } else if (dept.head_user_id && !dept.staff_ids.includes(dept.head_user_id)) {
      dept.staff_ids.push(dept.head_user_id);
    }

    for (const u of db.users) {
      if (dept.school_id && !isSameSchool(u.school_id, dept.school_id)) continue;
      if (dept.staff_ids.includes(u.id)) {
        u.department_id = dept.id;
        if (u.id === dept.head_user_id) {
          u.staff_title = 'Head of Department';
        } else if (u.staff_title === 'Head of Department') {
          u.staff_title = 'Department Staff';
        } else if (!u.staff_title) {
          u.staff_title = 'Department Staff';
        }
      } else if (u.department_id === dept.id) {
        u.department_id = null;
        if (u.staff_title === 'Head of Department' || u.staff_title === 'Department Staff') {
          u.staff_title = undefined;
        }
      }
    }

    saveDb();
    res.json({ department: dept });
  });

  app.delete('/api/departments/:id', requireAuth, requireRole('owner', 'admin'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const dept = db.departments.find((d) => d.id === req.params.id);
    if (!dept) {
      res.status(404).json({ error: 'Department not found.' });
      return;
    }
    if (actor.role !== 'owner' && !isSameSchool(actor.school_id, dept.school_id)) {
      res.status(403).json({ error: 'You can only delete departments belonging to your school.' });
      return;
    }
    db.departments = db.departments.filter((d) => d.id !== dept.id);
    for (const u of db.users) {
      if (u.department_id === dept.id) {
        u.department_id = null;
      }
    }
    saveDb();
    res.json({ ok: true });
  });

  // --- SUBJECTS, TOPICS & QUESTIONS ---
  app.get('/api/subjects', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ subjects: getScopedSubjects(req.authUser!) });
  });

  app.post('/api/subjects', requireAuth, requireRole('owner', 'admin'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const name = String(req.body?.name || '').trim();
    if (!name) {
      res.status(400).json({ error: 'Subject name is required.' });
      return;
    }
    if (db.subjects.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
      res.status(409).json({ error: `Subject "${name}" already exists.` });
      return;
    }
    const subject = {
      id: `sub-${crypto.randomUUID()}`,
      name,
      icon: String(req.body?.icon || '📚').trim() || '📚',
      description: String(req.body?.description || '').trim(),
      head_user_id: req.body?.head_user_id ? String(req.body.head_user_id) : null,
      created_at: new Date().toISOString(),
    };
    db.subjects.push(subject);
    saveDb();
    res.json({ subject });
  });

  app.patch('/api/subjects/:id/leadership', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const subject = db.subjects.find((s) => s.id === req.params.id);
    if (!subject) {
      res.status(404).json({ error: 'Subject not found.' });
      return;
    }
    const headedDepts = actor.role === 'teacher' ? getHeadedDepartments(actor) : [];
    const isHoDForSubject = headedDepts.some((d) => getDepartmentSubjectIds(d).has(subject.id));
    const isHoSForSubject = actor.role === 'teacher' && (subject.head_user_id === actor.id || (actor.staff_title === 'Head of Subject' && (actor.subject_ids || []).includes(subject.id)));

    if (actor.role === 'teacher' && !isHoDForSubject && !isHoSForSubject) {
      res.status(403).json({ error: 'Only Principals, Department Heads, or this Subject Head can manage subject staff.' });
      return;
    }

    if (req.body?.head_user_id !== undefined) {
      if (actor.role === 'teacher' && !isHoDForSubject) {
        res.status(403).json({ error: 'Only Principals or Heads of Departments can change the Head of Subject.' });
        return;
      }
      const nextHead = req.body.head_user_id ? String(req.body.head_user_id) : null;
      if (nextHead) {
        const candidate = db.users.find((u) => u.id === nextHead);
        if (!candidate) {
          res.status(404).json({ error: 'Selected user was not found.' });
          return;
        }
        if (actor.role !== 'owner' && !isSameSchool(actor.school_id, candidate.school_id)) {
          res.status(403).json({ error: 'You can only appoint staff in your school.' });
          return;
        }
        if (isHoDForSubject && candidate.id !== actor.id && getHierarchyRank(candidate) >= getHierarchyRank(actor)) {
          res.status(403).json({ error: 'Heads of Departments can only appoint staff below them as Head of Subject.' });
          return;
        }
      }
      if (actor.role === 'owner' || !subject.head_user_id) {
        subject.head_user_id = nextHead;
      } else if (nextHead) {
        const existingHead = db.users.find((u) => u.id === subject.head_user_id);
        if (!existingHead || isSameSchool(actor.school_id, existingHead.school_id)) {
          subject.head_user_id = nextHead;
        }
      }
      if (nextHead) {
        const headUser = db.users.find((u) => u.id === nextHead);
        if (headUser) {
          headUser.subject_ids = Array.from(new Set([...(headUser.subject_ids || []), subject.id]));
          if (!headUser.staff_title || headUser.staff_title === 'Subject Teacher' || headUser.staff_title === 'Subject Staff') {
            headUser.staff_title = 'Head of Subject';
          }
        }
      }
    }
    if (Array.isArray(req.body?.staff_ids)) {
      const nextStaffSet = new Set(
        req.body.staff_ids
          .map((id: unknown) => String(id))
          .filter((id: string) => {
            if (!id) return false;
            if (actor.role === 'owner') return true;
            const u = db.users.find((x) => x.id === id);
            return Boolean(u && isSameSchool(actor.school_id, u.school_id));
          }),
      );
      if (subject.head_user_id) nextStaffSet.add(subject.head_user_id);
      const actorRank = getHierarchyRank(actor);
      for (const u of db.users) {
        if (u.role !== 'teacher' && u.role !== 'admin') continue;
        if (actor.role !== 'owner' && !isSameSchool(actor.school_id, u.school_id)) continue;
        if (actor.role === 'teacher' && u.id !== actor.id && getHierarchyRank(u) >= actorRank) continue;
        const currentSubs = u.subject_ids || [];
        if (nextStaffSet.has(u.id)) {
          if (!currentSubs.includes(subject.id)) {
            u.subject_ids = [...currentSubs, subject.id];
          }
        } else if (currentSubs.includes(subject.id)) {
          u.subject_ids = currentSubs.filter((id) => id !== subject.id);
        }
      }
    }
    saveDb();
    res.json({ subject });
  });

  app.delete('/api/subjects/:id', requireAuth, requireRole('owner', 'admin'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const exists = db.subjects.some((s) => s.id === req.params.id);
    if (!exists) {
      res.status(404).json({ error: 'Subject not found.' });
      return;
    }
    const removedTopicIds = new Set(db.topics.filter((t) => t.subject_id === req.params.id).map((t) => t.id));
    db.subjects = db.subjects.filter((s) => s.id !== req.params.id);
    db.topics = db.topics.filter((t) => t.subject_id !== req.params.id);
    db.questions = db.questions.filter((q) => !removedTopicIds.has(q.topic_id));
    for (const m of db.materials) {
      if (m.topic_id && removedTopicIds.has(m.topic_id)) m.topic_id = null;
    }
    for (const l of db.lessons) {
      if (l.topic_id && removedTopicIds.has(l.topic_id)) l.topic_id = null;
    }
    for (const qz of db.quizzes) {
      if (qz.topic_id && removedTopicIds.has(qz.topic_id)) qz.topic_id = null;
    }
    for (const sc of db.schedule) {
      if (sc.subject_id === req.params.id) sc.subject_id = null;
    }
    for (const u of db.users) {
      if (u.subject_ids?.length) {
        u.subject_ids = u.subject_ids.filter((id) => id !== req.params.id);
      }
    }
    saveDb();
    res.json({ ok: true });
  });

  app.get('/api/topics', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ topics: getScopedTopics(req.authUser!) });
  });

  app.post('/api/topics', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const name = String(req.body?.name || '').trim();
    const allowedSubjects = actor.role === 'teacher' ? getTeacherSubjectIds(actor) : null;
    const fallbackSubjectId =
      actor.role === 'teacher'
        ? Array.from(allowedSubjects!)[0] || ''
        : actor.subject_ids?.[0] || db.subjects[0]?.id || '';
    const requestedSubjectId = String(req.body?.subject_id || '').trim() || fallbackSubjectId;
    const subject = db.subjects.find((s) => s.id === requestedSubjectId);
    if (!name || !subject) {
      res.status(400).json({ error: 'Topic name and valid subject are required.' });
      return;
    }
    if (allowedSubjects && !allowedSubjects.has(subject.id)) {
      res.status(403).json({ error: 'You can only divide your assigned subjects into topics.' });
      return;
    }
    const topic = {
      id: `top-${crypto.randomUUID()}`,
      subject_id: subject.id,
      name,
      icon: String(req.body?.icon || subject.icon || '📚').trim(),
      stage_group: String(req.body?.stage_group || 'Primary & Lower Secondary').trim(),
      description: String(req.body?.description || '').trim(),
    };
    db.topics.push(topic);
    saveDb();
    res.json({ topic });
  });

  const updateTopicHandler = (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const topic = db.topics.find((t) => t.id === req.params.id);
    if (!topic) {
      res.status(404).json({ error: 'Topic not found.' });
      return;
    }
    if (actor.role === 'teacher' && !getTeacherSubjectIds(actor).has(topic.subject_id)) {
      res.status(403).json({ error: 'You can only edit topics within your assigned subjects.' });
      return;
    }
    const nextName = req.body?.name !== undefined ? String(req.body.name || '').trim() : topic.name;
    if (!nextName) {
      res.status(400).json({ error: 'Topic name cannot be empty.' });
      return;
    }
    topic.name = nextName.slice(0, 120);
    if (req.body?.icon !== undefined) {
      const nextIcon = String(req.body.icon || '').trim();
      if (nextIcon) topic.icon = nextIcon.slice(0, 12);
    }
    if (req.body?.stage_group !== undefined) {
      topic.stage_group = String(req.body.stage_group || '').trim().slice(0, 120);
    }
    if (req.body?.description !== undefined) {
      topic.description = String(req.body.description || '').trim().slice(0, 400);
    }
    saveDb();
    broadcastEvent('questions:updated', { topic_id: topic.id });
    res.json({ topic });
  };

  app.patch('/api/topics/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), updateTopicHandler);
  app.put('/api/topics/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), updateTopicHandler);

  app.delete('/api/topics/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const topic = db.topics.find((t) => t.id === req.params.id);
    if (!topic) {
      res.status(404).json({ error: 'Topic not found.' });
      return;
    }
    if (actor.role === 'teacher' && !getTeacherSubjectIds(actor).has(topic.subject_id)) {
      res.status(403).json({ error: 'You can only remove topics within your assigned subjects.' });
      return;
    }
    db.topics = db.topics.filter((t) => t.id !== req.params.id);
    db.questions = db.questions.filter((q) => q.topic_id !== req.params.id);
    for (const m of db.materials) {
      if (m.topic_id === req.params.id) m.topic_id = null;
    }
    for (const l of db.lessons) {
      if (l.topic_id === req.params.id) l.topic_id = null;
    }
    for (const qz of db.quizzes) {
      if (qz.topic_id === req.params.id) qz.topic_id = null;
    }
    saveDb();
    broadcastEvent('questions:updated', { topic_id: req.params.id });
    res.json({ ok: true });
  });

  app.get('/api/questions', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ questions: getScopedQuestions(req.authUser!) });
  });

  app.get('/api/question-assignments', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    res.json({ assignments: getScopedQuestionAssignments(req.authUser!) });
  });

  app.put('/api/questions/bulk-assign', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const rawQuestionIds: string[] = Array.isArray(req.body?.question_ids)
      ? Array.from(new Set(req.body.question_ids.map((x: unknown) => String(x || '').trim()).filter(Boolean)))
      : [];
    if (rawQuestionIds.length === 0) {
      res.status(400).json({ error: 'Select at least one question to assign.' });
      return;
    }
    if (rawQuestionIds.length > 200) {
      res.status(400).json({ error: 'Bulk assignment supports up to 200 questions at once.' });
      return;
    }

    const targetQuestions = [];
    for (const qid of rawQuestionIds) {
      const q = db.questions.find((item) => item.id === qid);
      if (!q) {
        res.status(404).json({ error: `Question "${qid}" was not found.` });
        return;
      }
      const accessCheck = canActorAssignQuestion(actor, q);
      if (!accessCheck.ok) {
        res.status(403).json({ error: accessCheck.error });
        return;
      }
      targetQuestions.push(q);
    }

    const scope = String(req.body?.scope || 'none');
    if (!['none', 'all', 'class', 'year_group', 'selected'].includes(scope)) {
      res.status(400).json({ error: 'Invalid assignment scope.' });
      return;
    }

    if (scope === 'none') {
      const targetIdSet = new Set(targetQuestions.map((q) => q.id));
      db.question_assignments = db.question_assignments.filter(
        (a) => !(targetIdSet.has(a.question_id) && a.teacher_id === actor.id),
      );
      saveDb();
      broadcastEvent('questions:updated', { question_ids: Array.from(targetIdSet) });
      res.json({ updated_count: targetQuestions.length, assignments: [] });
      return;
    }

    let validClassId: string | null = null;
    let validClassName: string | undefined;
    if (scope === 'class') {
      const requestedClassId = String(req.body?.class_id || '').trim();
      const cls = db.classes.find((c) => c.id === requestedClassId);
      if (!cls) {
        res.status(400).json({ error: 'Select a valid class to assign these questions.' });
        return;
      }
      if (actor.role !== 'owner' && !isSameSchool(actor.school_id, cls.school_id)) {
        res.status(403).json({ error: 'Selected class does not belong to your school.' });
        return;
      }
      if (actor.role === 'teacher' && !getTeacherClassIds(actor).has(cls.id)) {
        res.status(403).json({ error: 'Teachers can only assign questions to their own classes.' });
        return;
      }
      validClassId = cls.id;
      validClassName = cls.name;
    }

    let validYearGroup: string | null = null;
    if (scope === 'year_group') {
      const requestedYg = String(req.body?.year_group || '').trim();
      if (!requestedYg) {
        res.status(400).json({ error: 'Select a Year Group to assign these questions.' });
        return;
      }
      validYearGroup = requestedYg;
    }

    const rawStudentIds: string[] = Array.isArray(req.body?.student_ids)
      ? req.body.student_ids.map((x: unknown) => String(x)).filter(Boolean)
      : [];
    const validStudentIds: string[] = Array.from(
      new Set<string>(
        rawStudentIds.filter((sid: string) => {
          const st = db.users.find((u) => u.id === sid && u.role === 'student');
          return Boolean(st && canAccessStudent(actor, st));
        }),
      ),
    );
    if (scope === 'selected' && validStudentIds.length === 0) {
      res.status(400).json({ error: 'Select at least one student, or choose Class / Year Group / All Students.' });
      return;
    }

    const now = new Date().toISOString();
    const typedScope = scope as 'all' | 'class' | 'year_group' | 'selected';
    const updatedAssignments = [];

    for (const q of targetQuestions) {
      const existing = db.question_assignments.find(
        (a) => a.question_id === q.id && a.teacher_id === actor.id,
      );
      if (existing) {
        existing.scope = typedScope;
        existing.class_id = typedScope === 'class' ? validClassId : null;
        existing.year_group = typedScope === 'year_group' ? validYearGroup : null;
        existing.student_ids = typedScope === 'selected' ? [...validStudentIds] : [];
        existing.updated_at = now;
        updatedAssignments.push({ ...existing, class_name: validClassName });
      } else {
        const created = {
          id: `qa-${crypto.randomUUID()}`,
          question_id: q.id,
          teacher_id: actor.id,
          scope: typedScope,
          class_id: typedScope === 'class' ? validClassId : null,
          year_group: typedScope === 'year_group' ? validYearGroup : null,
          student_ids: typedScope === 'selected' ? [...validStudentIds] : [],
          assigned_at: now,
          updated_at: now,
        };
        db.question_assignments.push(created);
        updatedAssignments.push({ ...created, class_name: validClassName });
      }
    }

    saveDb();
    broadcastEvent('questions:updated', { question_ids: targetQuestions.map((q) => q.id) });
    res.json({ updated_count: targetQuestions.length, assignments: updatedAssignments });
  });

  app.put('/api/questions/:id/assign', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const question = db.questions.find((q) => q.id === req.params.id);
    if (!question) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    const accessCheck = canActorAssignQuestion(actor, question);
    if (!accessCheck.ok) {
      res.status(403).json({ error: accessCheck.error });
      return;
    }
    const scope = String(req.body?.scope || 'none');
    if (!['none', 'all', 'class', 'year_group', 'selected'].includes(scope)) {
      res.status(400).json({ error: 'Invalid assignment scope.' });
      return;
    }
    if (scope === 'none') {
      db.question_assignments = db.question_assignments.filter(
        (a) => !(a.question_id === question.id && a.teacher_id === actor.id),
      );
      saveDb();
      broadcastEvent('questions:updated', { question_id: question.id });
      res.json({ assignment: null });
      return;
    }

    let validClassId: string | null = null;
    let validClassName: string | undefined;
    if (scope === 'class') {
      const requestedClassId = String(req.body?.class_id || '').trim();
      const cls = db.classes.find((c) => c.id === requestedClassId);
      if (!cls) {
        res.status(400).json({ error: 'Select a valid class to assign this question.' });
        return;
      }
      if (actor.role !== 'owner' && !isSameSchool(actor.school_id, cls.school_id)) {
        res.status(403).json({ error: 'Selected class does not belong to your school.' });
        return;
      }
      if (actor.role === 'teacher' && !getTeacherClassIds(actor).has(cls.id)) {
        res.status(403).json({ error: 'Teachers can only assign questions to their own classes.' });
        return;
      }
      validClassId = cls.id;
      validClassName = cls.name;
    }

    let validYearGroup: string | null = null;
    if (scope === 'year_group') {
      const requestedYg = String(req.body?.year_group || '').trim();
      if (!requestedYg) {
        res.status(400).json({ error: 'Select a Year Group to assign this question.' });
        return;
      }
      validYearGroup = requestedYg;
    }

    const rawStudentIds: string[] = Array.isArray(req.body?.student_ids)
      ? req.body.student_ids.map((x: unknown) => String(x)).filter(Boolean)
      : [];
    const validStudentIds: string[] = Array.from(
      new Set<string>(
        rawStudentIds.filter((sid: string) => {
          const st = db.users.find((u) => u.id === sid && u.role === 'student');
          return Boolean(st && canAccessStudent(actor, st));
        }),
      ),
    );
    if (scope === 'selected' && validStudentIds.length === 0) {
      res.status(400).json({ error: 'Select at least one student, or choose Class / Year Group / All Students.' });
      return;
    }

    const now = new Date().toISOString();
    const typedScope = scope as 'all' | 'class' | 'year_group' | 'selected';
    const existing = db.question_assignments.find(
      (a) => a.question_id === question.id && a.teacher_id === actor.id,
    );
    if (existing) {
      existing.scope = typedScope;
      existing.class_id = typedScope === 'class' ? validClassId : null;
      existing.year_group = typedScope === 'year_group' ? validYearGroup : null;
      existing.student_ids = typedScope === 'selected' ? validStudentIds : [];
      existing.updated_at = now;
      saveDb();
      broadcastEvent('questions:updated', { question_id: question.id });
      res.json({ assignment: { ...existing, class_name: validClassName } });
      return;
    }
    const created = {
      id: `qa-${crypto.randomUUID()}`,
      question_id: question.id,
      teacher_id: actor.id,
      scope: typedScope,
      class_id: typedScope === 'class' ? validClassId : null,
      year_group: typedScope === 'year_group' ? validYearGroup : null,
      student_ids: typedScope === 'selected' ? validStudentIds : [],
      assigned_at: now,
      updated_at: now,
    };
    db.question_assignments.push(created);
    saveDb();
    broadcastEvent('questions:updated', { question_id: question.id });
    res.json({ assignment: { ...created, class_name: validClassName } });
  });

  app.post('/api/owner/questions/share', requireAuth, requireRole('owner'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const rawQuestionIds: string[] = Array.isArray(req.body?.question_ids)
      ? Array.from(new Set(req.body.question_ids.map((x: unknown) => String(x || '').trim()).filter(Boolean)))
      : [];
    const rawTeacherIds: string[] = Array.isArray(req.body?.teacher_ids)
      ? Array.from(new Set(req.body.teacher_ids.map((x: unknown) => String(x || '').trim()).filter(Boolean)))
      : [];
    const noteRaw = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) : '';

    if (rawQuestionIds.length === 0) {
      res.status(400).json({ error: 'Select at least one question to send.' });
      return;
    }
    if (rawTeacherIds.length === 0) {
      res.status(400).json({ error: 'Select at least one teacher to receive the question(s).' });
      return;
    }

    const validQuestions = rawQuestionIds
      .map((qid) => db.questions.find((q) => q.id === qid))
      .filter((q): q is NonNullable<typeof q> => Boolean(q));
    if (validQuestions.length !== rawQuestionIds.length) {
      res.status(404).json({ error: 'One or more selected questions were not found.' });
      return;
    }

    const validTeachers = rawTeacherIds
      .map((tid) => db.users.find((u) => u.id === tid && u.role === 'teacher'))
      .filter((u): u is StoredUser => Boolean(u));
    if (validTeachers.length === 0) {
      res.status(400).json({ error: 'Select valid teacher accounts to send questions to.' });
      return;
    }

    if (!Array.isArray(db.question_teacher_shares)) {
      db.question_teacher_shares = [];
    }

    const now = new Date().toISOString();
    let addedCount = 0;
    const touchedShares = [];

    for (const q of validQuestions) {
      for (const teacher of validTeachers) {
        const existing = db.question_teacher_shares.find(
          (s) => s.question_id === q.id && s.target_teacher_id === teacher.id,
        );
        if (existing) {
          if (noteRaw) existing.note = noteRaw;
          touchedShares.push(existing);
        } else {
          const share = {
            id: `qts-${crypto.randomUUID()}`,
            question_id: q.id,
            shared_by: actor.id,
            target_teacher_id: teacher.id,
            ...(noteRaw ? { note: noteRaw } : {}),
            created_at: now,
          };
          db.question_teacher_shares.push(share);
          touchedShares.push(share);
          addedCount += 1;
        }
      }
    }

    saveDb();
    broadcastEvent('questions:updated', {
      shared_question_ids: validQuestions.map((q) => q.id),
      target_teacher_ids: validTeachers.map((t) => t.id),
    });
    res.json({
      added_count: addedCount,
      question_count: validQuestions.length,
      teacher_count: validTeachers.length,
      shares: touchedShares,
    });
  });

  app.delete('/api/owner/questions/share', requireAuth, requireRole('owner'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const questionId = String(req.body?.question_id || req.query?.question_id || '').trim();
    const teacherId = String(req.body?.teacher_id || req.query?.teacher_id || '').trim();
    if (!questionId || !teacherId) {
      res.status(400).json({ error: 'question_id and teacher_id are required.' });
      return;
    }
    const before = (db.question_teacher_shares || []).length;
    db.question_teacher_shares = (db.question_teacher_shares || []).filter(
      (s) => !(s.question_id === questionId && s.target_teacher_id === teacherId),
    );
    if (db.question_teacher_shares.length !== before) {
      saveDb();
      broadcastEvent('questions:updated', { question_id: questionId });
    }
    res.json({ ok: true });
  });

  app.post('/api/questions', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const title = String(req.body?.title || '').trim();
    const topicId = String(req.body?.topic_id || '');
    const stage = String(req.body?.stage || 'Year 5');
    const imageUrl = String(req.body?.image_url || '').trim();
    const audioUrl = req.body?.audio_url ? String(req.body.audio_url).trim() : null;
    const audioName = req.body?.audio_name ? String(req.body.audio_name).trim() : null;
    const points = Math.max(1, Math.min(500, Number(req.body?.points) || 10));
    const widthCm = req.body?.image_width_cm ? Number(req.body.image_width_cm) : null;
    const rawAnswerMode = String(req.body?.answer_mode || 'short');
    const answerMode: 'short' | 'explanation' | 'mcq' | 'match' =
      rawAnswerMode === 'explanation'
        ? 'explanation'
        : rawAnswerMode === 'mcq'
          ? 'mcq'
          : rawAnswerMode === 'match'
            ? 'match'
            : 'short';
    const rawMcqOptions: string[] = Array.isArray(req.body?.mcq_options)
      ? req.body.mcq_options.map((x: unknown) => String(x || '').trim()).filter(Boolean)
      : [];
    const groups = sanitizeAnswerGroupsInput(req.body?.answer_groups);

    let sanitizedMatchPairs: Array<{ left: string; right: string }> | undefined;
    if (answerMode === 'match') {
      const checked = sanitizeMatchPairsInput(req.body?.match_pairs);
      if (!checked.ok) {
        res.status(400).json({ error: checked.error });
        return;
      }
      sanitizedMatchPairs = checked.pairs;
    }

    if (!title || !topicId || (answerMode !== 'match' && groups.length === 0)) {
      res.status(400).json({ error: 'Title, topic, and at least one answer are required.' });
      return;
    }
    if (answerMode === 'short' && !imageUrl && !audioUrl) {
      res.status(400).json({ error: 'Short-answer visual questions require an image or listening audio file (or choose Multiple Choice / Match / Explanation).' });
      return;
    }
    if (answerMode === 'mcq') {
      const uniqueMcq = Array.from(new Set(rawMcqOptions));
      if (uniqueMcq.length < 2) {
        res.status(400).json({ error: 'Multiple choice (MCQ) questions require at least 2 distinct options.' });
        return;
      }
      const correctOpt = String(groups[0]?.values?.[0] || '').trim();
      if (!uniqueMcq.some((opt) => opt.toLowerCase() === correctOpt.toLowerCase())) {
        res.status(400).json({ error: 'Select which multiple choice option is the correct answer.' });
        return;
      }
    }
    const topic = db.topics.find((t) => t.id === topicId);
    if (!topic) {
      res.status(404).json({ error: 'Selected topic was not found.' });
      return;
    }
    if (actor.role === 'teacher' && !getTeacherSubjectIds(actor).has(topic.subject_id)) {
      res.status(403).json({ error: 'Teachers can only upload questions in their assigned subjects.' });
      return;
    }
    if (audioUrl && !canActorAttachAudio(actor, topicId)) {
      res.status(403).json({ error: 'Listening audio exercises can only be added by English teachers, Admins, or Owners.' });
      return;
    }

    const dedupedMcqOptions = answerMode === 'mcq' ? Array.from(new Set(rawMcqOptions)) : undefined;
    const normalizedStandards = normalizeStandardsList(req.body?.standards);
    const normalizedGroups =
      answerMode === 'match' && sanitizedMatchPairs
        ? sanitizedMatchPairs.map((p) => ({ values: [p.right] }))
        : answerMode === 'mcq'
          ? [{ values: [String(groups[0]?.values?.[0] || '').trim()] }]
          : groups;

    const targetYearGroupRaw = req.body?.target_year_group ? String(req.body.target_year_group).trim() : '';
    const targetYearGroup =
      targetYearGroupRaw && targetYearGroupRaw.toLowerCase() !== 'all' ? targetYearGroupRaw : null;

    const q = {
      id: `q-${crypto.randomUUID()}`,
      topic_id: topicId,
      title,
      stage,
      target_year_group: targetYearGroup,
      image_url: imageUrl,
      audio_url: audioUrl,
      audio_name: audioName,
      points,
      require_multi: answerMode !== 'match' && normalizedGroups.length > 1,
      image_width_cm: widthCm && widthCm > 0 ? widthCm : null,
      answer_mode: answerMode,
      ...(dedupedMcqOptions ? { mcq_options: dedupedMcqOptions } : {}),
      ...(sanitizedMatchPairs ? { match_pairs: sanitizedMatchPairs } : {}),
      ...(normalizedStandards.length > 0 ? { standards: normalizedStandards } : {}),
      answer_groups: normalizedGroups,
      created_by: actor.id,
      created_by_name: actor.full_name,
      created_at: new Date().toISOString(),
    };
    db.questions.unshift(q);
    saveDb();
    broadcastEvent('questions:updated', { question_id: q.id });
    const slotPrompts = extractSlotPrompts(q.answer_groups);
    res.json({
      question: {
        ...q,
        slot_count: q.answer_groups.length,
        ...(slotPrompts ? { slot_prompts: slotPrompts } : {}),
        ...(sanitizedMatchPairs
          ? {
              match_left_items: sanitizedMatchPairs.map((p) => p.left),
              match_right_items: shuffleStrings(sanitizedMatchPairs.map((p) => p.right)),
            }
          : {}),
      },
    });
  });

  app.post('/api/questions/batch', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const rawItems = Array.isArray(req.body?.questions) ? req.body.questions : [];
    if (rawItems.length === 0) {
      res.status(400).json({ error: 'Add at least one question to publish in this batch.' });
      return;
    }
    if (rawItems.length > 30) {
      res.status(400).json({ error: 'Batch upload supports up to 30 questions at a time.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const teacherAllowedSubjects = actor.role === 'teacher' ? getTeacherSubjectIds(actor) : null;
    const createdQuestions: StoredDatabase['questions'] = [];

    for (let i = 0; i < rawItems.length; i++) {
      const item = rawItems[i] || {};
      const label = `Question #${i + 1}`;
      const title = String(item.title || '').trim();
      const topicId = String(item.topic_id || '').trim();
      const stage = String(item.stage || 'Year 5');
      const imageUrl = String(item.image_url || '').trim();
      const audioUrl = item.audio_url ? String(item.audio_url).trim() : null;
      const audioName = item.audio_name ? String(item.audio_name).trim() : null;
      const points = Math.max(1, Math.min(500, Number(item.points) || 10));
      const widthCm = item.image_width_cm ? Number(item.image_width_cm) : null;
      const rawAnswerMode = String(item.answer_mode || 'short');
      const answerMode: 'short' | 'explanation' | 'mcq' | 'match' =
        rawAnswerMode === 'explanation'
          ? 'explanation'
          : rawAnswerMode === 'mcq'
            ? 'mcq'
            : rawAnswerMode === 'match'
              ? 'match'
              : 'short';
      const rawMcqOptions: string[] = Array.isArray(item.mcq_options)
        ? item.mcq_options.map((x: unknown) => String(x || '').trim()).filter(Boolean)
        : [];
      const rawGroups = sanitizeAnswerGroupsInput(item.answer_groups);

      let sanitizedMatchPairs: Array<{ left: string; right: string }> | undefined;
      if (answerMode === 'match') {
        const checked = sanitizeMatchPairsInput(item.match_pairs);
        if (!checked.ok) {
          res.status(400).json({ error: `${label}${title ? ` ("${title}")` : ''}: ${checked.error}` });
          return;
        }
        sanitizedMatchPairs = checked.pairs;
      }

      if (!title || !topicId || (answerMode !== 'match' && rawGroups.length === 0)) {
        res.status(400).json({ error: `${label}: Title, topic, and at least one answer slot/choice/pair are required.` });
        return;
      }
      if (answerMode === 'short' && !imageUrl && !audioUrl) {
        res.status(400).json({ error: `${label} ("${title}"): Upload an image or audio file.` });
        return;
      }
      if (answerMode === 'mcq') {
        const uniqueMcq = Array.from(new Set(rawMcqOptions));
        if (uniqueMcq.length < 2) {
          res.status(400).json({ error: `${label} ("${title}"): MCQ needs at least 2 distinct options.` });
          return;
        }
        const correctOpt = String(rawGroups[0]?.values?.[0] || '').trim();
        if (!uniqueMcq.some((opt) => opt.toLowerCase() === correctOpt.toLowerCase())) {
          res.status(400).json({ error: `${label} ("${title}"): Pick the correct MCQ option.` });
          return;
        }
      }
      const topic = db.topics.find((t) => t.id === topicId);
      if (!topic) {
        res.status(404).json({ error: `${label}: Selected topic not found.` });
        return;
      }
      if (teacherAllowedSubjects && !teacherAllowedSubjects.has(topic.subject_id)) {
        res.status(403).json({ error: `${label}: Teachers can only upload questions in their assigned subjects.` });
        return;
      }
      if (audioUrl && !canActorAttachAudio(actor, topicId)) {
        res.status(403).json({ error: `${label}: Audio attachments require English teacher, Admin, or Owner access.` });
        return;
      }

      const dedupedMcqOptions = answerMode === 'mcq' ? Array.from(new Set(rawMcqOptions)) : undefined;
      const normalizedStandards = normalizeStandardsList(item.standards);
      const normalizedGroups =
        answerMode === 'match' && sanitizedMatchPairs
          ? sanitizedMatchPairs.map((p) => ({ values: [p.right] }))
          : answerMode === 'mcq'
            ? [{ values: [String(rawGroups[0]?.values?.[0] || '').trim()] }]
            : rawGroups;

      const targetYearGroupRaw = item.target_year_group ? String(item.target_year_group).trim() : '';
      const targetYearGroup =
        targetYearGroupRaw && targetYearGroupRaw.toLowerCase() !== 'all' ? targetYearGroupRaw : null;

      createdQuestions.push({
        id: `q-${crypto.randomUUID()}`,
        topic_id: topicId,
        title,
        stage,
        target_year_group: targetYearGroup,
        image_url: imageUrl,
        audio_url: audioUrl,
        audio_name: audioName,
        points,
        require_multi: answerMode !== 'match' && normalizedGroups.length > 1,
        image_width_cm: widthCm && widthCm > 0 ? widthCm : null,
        answer_mode: answerMode,
        ...(dedupedMcqOptions ? { mcq_options: dedupedMcqOptions } : {}),
        ...(sanitizedMatchPairs ? { match_pairs: sanitizedMatchPairs } : {}),
        ...(normalizedStandards.length > 0 ? { standards: normalizedStandards } : {}),
        answer_groups: normalizedGroups,
        created_by: actor.id,
        created_by_name: actor.full_name,
        created_at: nowIso,
      });
    }

    for (let i = createdQuestions.length - 1; i >= 0; i--) {
      db.questions.unshift(createdQuestions[i]);
    }
    saveDb();
    broadcastEvent('questions:updated', { batch_count: createdQuestions.length });
    res.json({
      questions: createdQuestions.map((q) => {
        const slotPrompts = extractSlotPrompts(q.answer_groups);
        return {
          ...q,
          slot_count: q.answer_groups.length,
          ...(slotPrompts ? { slot_prompts: slotPrompts } : {}),
          ...(q.answer_mode === 'match' && Array.isArray(q.match_pairs)
            ? {
                match_left_items: q.match_pairs.map((p) => p.left),
                match_right_items: shuffleStrings(q.match_pairs.map((p) => p.right)),
              }
            : {}),
        };
      }),
    });
  });

  app.patch('/api/questions/:id/standards', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const q = db.questions.find((x) => x.id === req.params.id);
    if (!q) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    if (actor.role !== 'owner') {
      const creator = q.created_by ? db.users.find((u) => u.id === q.created_by) : null;
      if (creator && creator.role !== 'owner' && !isSameSchool(actor.school_id, creator.school_id)) {
        res.status(403).json({ error: 'You can only edit questions within your school.' });
        return;
      }
    }
    if (actor.role === 'teacher' && !canTeacherAccessTopic(actor, q.topic_id)) {
      res.status(403).json({ error: 'Teachers can only tag standards on questions within their assigned subjects.' });
      return;
    }
    const normalizedStandards = normalizeStandardsList(req.body?.standards);
    if (normalizedStandards.length > 0) {
      q.standards = normalizedStandards;
    } else {
      delete q.standards;
    }
    saveDb();
    broadcastEvent('questions:updated', { question_id: q.id });
    const slotPrompts = extractSlotPrompts(q.answer_groups);
    res.json({
      question: {
        ...q,
        slot_count: q.answer_groups.length,
        ...(slotPrompts ? { slot_prompts: slotPrompts } : {}),
      },
    });
  });

  const editPublishedQuestionHandler = (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const q = db.questions.find((x) => x.id === req.params.id);
    if (!q) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    const creator = q.created_by ? db.users.find((u) => u.id === q.created_by) : null;
    if (actor.role !== 'owner') {
      if (!q.created_by || creator?.role === 'owner') {
        res.status(403).json({ error: 'Only the Platform Owner can edit Owner/global bank questions.' });
        return;
      }
      if (creator && !isSameSchool(actor.school_id, creator.school_id)) {
        res.status(403).json({ error: 'You can only edit questions within your school.' });
        return;
      }
    }
    if (actor.role === 'teacher') {
      const supervised = getSupervisedStaffIds(actor);
      const isAuthorOrSupervisor = q.created_by === actor.id || (q.created_by ? supervised.has(q.created_by) : false);
      if (!isAuthorOrSupervisor) {
        res.status(403).json({ error: 'You can only edit questions you created (or supervised staff questions).' });
        return;
      }
    }

    const nextTitle = req.body?.title !== undefined ? String(req.body.title || '').trim() : q.title;
    const nextTopicId = req.body?.topic_id !== undefined ? String(req.body.topic_id || '').trim() : q.topic_id;
    const nextStage = req.body?.stage !== undefined ? String(req.body.stage || '').trim() : q.stage;
    const nextImageUrl =
      req.body?.image_url !== undefined ? String(req.body.image_url || '').trim() : q.image_url;
    const nextAudioUrl =
      req.body?.audio_url !== undefined
        ? req.body.audio_url
          ? String(req.body.audio_url).trim()
          : null
        : q.audio_url ?? null;
    const nextAudioName =
      req.body?.audio_name !== undefined
        ? req.body.audio_name
          ? String(req.body.audio_name).trim()
          : null
        : q.audio_name ?? null;
    const nextPoints =
      req.body?.points !== undefined ? Math.max(1, Math.min(500, Number(req.body.points) || 10)) : q.points;
    const nextWidthCm =
      req.body?.image_width_cm !== undefined
        ? req.body.image_width_cm && Number(req.body.image_width_cm) > 0
          ? Number(req.body.image_width_cm)
          : null
        : q.image_width_cm;

    const topic = db.topics.find((t) => t.id === nextTopicId);
    if (!topic) {
      res.status(404).json({ error: 'Selected topic was not found.' });
      return;
    }
    if (actor.role === 'teacher' && !getTeacherSubjectIds(actor).has(topic.subject_id)) {
      res.status(403).json({ error: 'Teachers can only assign questions to topics in their assigned subjects.' });
      return;
    }
    if (nextAudioUrl && !canActorAttachAudio(actor, nextTopicId)) {
      res.status(403).json({ error: 'Listening audio exercises can only be added by English teachers, Admins, or Owners.' });
      return;
    }

    const rawAnswerMode = req.body?.answer_mode !== undefined ? String(req.body.answer_mode || 'short') : (q.answer_mode || 'short');
    const answerMode: 'short' | 'explanation' | 'mcq' | 'match' =
      rawAnswerMode === 'explanation'
        ? 'explanation'
        : rawAnswerMode === 'mcq'
          ? 'mcq'
          : rawAnswerMode === 'match'
            ? 'match'
            : 'short';

    const rawMcqOptions: string[] =
      req.body?.mcq_options !== undefined
        ? Array.isArray(req.body.mcq_options)
          ? req.body.mcq_options.map((x: unknown) => String(x || '').trim()).filter(Boolean)
          : []
        : q.mcq_options || [];

    const incomingGroups =
      req.body?.answer_groups !== undefined
        ? sanitizeAnswerGroupsInput(req.body.answer_groups)
        : q.answer_groups;

    let sanitizedMatchPairs: Array<{ left: string; right: string }> | undefined;
    if (answerMode === 'match') {
      const pairsSource = req.body?.match_pairs !== undefined ? req.body.match_pairs : q.match_pairs;
      const checked = sanitizeMatchPairsInput(pairsSource);
      if (!checked.ok) {
        res.status(400).json({ error: checked.error });
        return;
      }
      sanitizedMatchPairs = checked.pairs;
    }

    if (!nextTitle || (answerMode !== 'match' && incomingGroups.length === 0)) {
      res.status(400).json({ error: 'Title and at least one answer are required.' });
      return;
    }
    if (answerMode === 'short' && !nextImageUrl && !nextAudioUrl) {
      res.status(400).json({ error: 'Short-answer visual questions require an image or listening audio file (or choose Multiple Choice / Match / Explanation).' });
      return;
    }

    let dedupedMcqOptions: string[] | undefined;
    if (answerMode === 'mcq') {
      dedupedMcqOptions = Array.from(new Set(rawMcqOptions));
      if (dedupedMcqOptions.length < 2) {
        res.status(400).json({ error: 'Multiple choice (MCQ) questions require at least 2 distinct options.' });
        return;
      }
      const correctOpt = String(incomingGroups[0]?.values?.[0] || '').trim();
      if (!dedupedMcqOptions.some((opt) => opt.toLowerCase() === correctOpt.toLowerCase())) {
        res.status(400).json({ error: 'Select which multiple choice option is the correct answer.' });
        return;
      }
    }

    const normalizedGroups =
      answerMode === 'match' && sanitizedMatchPairs
        ? sanitizedMatchPairs.map((p) => ({ values: [p.right] }))
        : answerMode === 'mcq'
          ? [{ values: [String(incomingGroups[0]?.values?.[0] || '').trim()] }]
          : incomingGroups;

    if (req.body?.standards !== undefined) {
      const normalizedStandards = normalizeStandardsList(req.body.standards);
      if (normalizedStandards.length > 0) {
        q.standards = normalizedStandards;
      } else {
        delete q.standards;
      }
    }
    if (req.body?.target_year_group !== undefined) {
      const rawYg = String(req.body.target_year_group || '').trim();
      q.target_year_group = rawYg && rawYg.toLowerCase() !== 'all' ? rawYg : null;
    }

    q.title = nextTitle;
    q.topic_id = nextTopicId;
    q.stage = nextStage || q.stage;
    q.image_url = nextImageUrl;
    q.audio_url = nextAudioUrl;
    q.audio_name = nextAudioUrl ? nextAudioName : null;
    q.points = nextPoints;
    q.image_width_cm = nextWidthCm;
    q.answer_mode = answerMode;
    q.answer_groups = normalizedGroups;
    q.require_multi = answerMode !== 'match' && normalizedGroups.length > 1;
    if (dedupedMcqOptions) {
      q.mcq_options = dedupedMcqOptions;
    } else {
      delete q.mcq_options;
    }
    if (sanitizedMatchPairs) {
      q.match_pairs = sanitizedMatchPairs;
    } else {
      delete q.match_pairs;
    }

    saveDb();
    broadcastEvent('questions:updated', { question_id: q.id });
    const slotPrompts = extractSlotPrompts(q.answer_groups);
    res.json({
      question: {
        ...q,
        slot_count: q.answer_groups.length,
        ...(slotPrompts ? { slot_prompts: slotPrompts } : {}),
        ...(sanitizedMatchPairs
          ? {
              match_left_items: sanitizedMatchPairs.map((p) => p.left),
              match_right_items: shuffleStrings(sanitizedMatchPairs.map((p) => p.right)),
            }
          : {}),
      },
    });
  };

  app.put('/api/questions/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), editPublishedQuestionHandler);
  app.patch('/api/questions/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), editPublishedQuestionHandler);

  app.patch('/api/questions/:id/scale', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const q = db.questions.find((x) => x.id === req.params.id);
    if (!q) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    if (actor.role !== 'owner') {
      const creator = q.created_by ? db.users.find((u) => u.id === q.created_by) : null;
      if (creator && creator.role !== 'owner' && !isSameSchool(actor.school_id, creator.school_id)) {
        res.status(403).json({ error: 'You can only calibrate questions within your school.' });
        return;
      }
    }
    if (actor.role === 'teacher' && !canTeacherAccessTopic(actor, q.topic_id)) {
      res.status(403).json({ error: 'Teachers can only calibrate questions within their assigned subjects.' });
      return;
    }
    const raw = req.body?.image_width_cm;
    q.image_width_cm = raw && Number(raw) > 0 ? Number(raw) : null;
    saveDb();
    const slotPrompts = extractSlotPrompts(q.answer_groups);
    res.json({
      question: {
        ...q,
        slot_count: q.answer_groups.length,
        ...(slotPrompts ? { slot_prompts: slotPrompts } : {}),
      },
    });
  });

  app.delete('/api/questions/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const question = db.questions.find((q) => q.id === req.params.id);
    if (!question) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    if (actor.role !== 'owner') {
      const creator = question.created_by ? db.users.find((u) => u.id === question.created_by) : null;
      if (creator && creator.role !== 'owner' && !isSameSchool(actor.school_id, creator.school_id)) {
        res.status(403).json({ error: 'You can only remove questions within your school.' });
        return;
      }
    }
    if (actor.role === 'teacher' && question.created_by !== actor.id) {
      res.status(403).json({ error: 'You can view staff questions, but only the question author or Owner/Admin can remove them.' });
      return;
    }
    db.questions = db.questions.filter((q) => q.id !== req.params.id);
    db.question_assignments = db.question_assignments.filter((a) => a.question_id !== req.params.id);
    db.question_teacher_shares = (db.question_teacher_shares || []).filter((s) => s.question_id !== req.params.id);
    saveDb();
    broadcastEvent('questions:updated', { question_id: req.params.id });
    res.json({ ok: true });
  });

  // --- SCHOOL SCHEDULE (LESSONS & DUTIES, FIXED WEEKLY OR ONE-TIME) ---
  app.get('/api/schedule', requireAuth, (req: AuthedRequest, res: Response) => {
    pruneExpiredOneTimeScheduleEntries();
    const db = getDb();
    const actor = req.authUser!;
    const studentTeacherIds = actor.role === 'student' ? getStudentTeacherIds(actor) : null;
    const accessibleTeachers = actor.role === 'teacher' ? getAccessibleTeacherIds(actor) : null;
    const teacherClassIds = actor.role === 'teacher' ? getTeacherClassIds(actor) : null;
    const parentChildren =
      actor.role === 'parent'
        ? db.users.filter(
            (u) => u.role === 'student' && Array.isArray(actor.child_ids) && actor.child_ids.includes(u.id),
          )
        : [];
    const validEntries = db.schedule
      .map((entry) => {
        const matchedTeacherIds = getMatchedTeacherIdsForScheduleEntry(entry);
        return { entry, matchedTeacherIds };
      })
      .filter(({ entry, matchedTeacherIds }) => {
        if ((actor.role === 'student' || actor.role === 'parent') && entry.entry_type === 'duty') {
          return false;
        }
        if (actor.role === 'owner') {
          const activeSchoolId = getActiveOwnerSchoolId();
          return !activeSchoolId || isSameSchool(activeSchoolId, entry.school_id);
        }
        if (actor.role === 'student') {
          if (entry.school_id && !isSameSchool(actor.school_id, entry.school_id)) return false;
          if (actor.class_id) {
            if (entry.class_id !== actor.class_id) return false;
            if (entry.subject_id && !isSubjectAllowedForStudent(actor, entry.subject_id)) return false;
            return true;
          }
          if (entry.class_id) return false;
          return Boolean(
            (entry.teacher_id && studentTeacherIds?.has(entry.teacher_id)) ||
              matchedTeacherIds.some((tid) => studentTeacherIds?.has(tid)),
          );
        }
        if (actor.role === 'parent') {
          return parentChildren.some((ch) => {
            if (!ch.class_id || entry.class_id !== ch.class_id) return false;
            if (entry.school_id && !isSameSchool(ch.school_id, entry.school_id)) return false;
            if (entry.subject_id && !isSubjectAllowedForStudent(ch, entry.subject_id)) return false;
            return true;
          });
        }
        if (actor.role === 'teacher' && accessibleTeachers && teacherClassIds) {
          if (!isSameSchool(actor.school_id, entry.school_id)) return false;
          if (entry.teacher_id && !entry.teacher_auto_assigned && accessibleTeachers.has(entry.teacher_id)) return true;
          if (matchedTeacherIds.some((tid) => accessibleTeachers.has(tid))) return true;
          if (entry.class_id && teacherClassIds.has(entry.class_id)) return true;
          return false;
        }
        return isSameSchool(actor.school_id, entry.school_id);
      })
      .map(({ entry, matchedTeacherIds }) => {
        const effectiveExplicitId = entry.teacher_auto_assigned ? null : entry.teacher_id;
        const autoSingleTeacherId =
          !effectiveExplicitId && matchedTeacherIds.length === 1 ? matchedTeacherIds[0] : null;
        const resolvedTeacherId = effectiveExplicitId || autoSingleTeacherId;
        const resolvedTeacherName = resolvedTeacherId
          ? db.users.find((u) => u.id === resolvedTeacherId)?.full_name || 'TBA'
          : matchedTeacherIds.length > 1
            ? matchedTeacherIds
                .map((tid) => db.users.find((u) => u.id === tid)?.full_name)
                .filter(Boolean)
                .join(' / ') || 'TBA'
            : 'TBA';
        return {
          ...entry,
          teacher_id: resolvedTeacherId,
          matched_teacher_ids: matchedTeacherIds,
          auto_assigned_teacher: Boolean(!effectiveExplicitId && matchedTeacherIds.length > 0),
          entry_type: entry.entry_type || 'lesson',
          recurrence: entry.recurrence || 'fixed',
          one_time_date: entry.one_time_date ?? null,
          class_name: entry.class_id
            ? db.classes.find((c) => c.id === entry.class_id)?.name || 'All Classes'
            : entry.entry_type === 'duty'
              ? 'Duty (No Class)'
              : 'All Classes',
          subject_name: entry.subject_id
            ? db.subjects.find((s) => s.id === entry.subject_id)?.name || entry.subject_label || 'General'
            : entry.subject_label || (entry.entry_type === 'duty' ? 'Duty' : 'General'),
          teacher_name: resolvedTeacherName,
        };
      });
    res.json({ schedule: validEntries });
  });

  app.post('/api/schedule/import/parse', requireAuth, requireRole('owner', 'admin'), (req: AuthedRequest, res: Response) => {
    scheduleFileUpload.single('file')(req, res, async (err) => {
      if (err) {
        res.status(400).json({ error: err.message || 'Could not process uploaded schedule file.' });
        return;
      }
      try {
        const db = getDb();
        const actor = req.authUser!;
        if (!req.file) {
          res.status(400).json({ error: 'Please select a PDF or Excel/CSV file.' });
          return;
        }
        const classId = String(req.body?.class_id || '').trim();
        const cls = db.classes.find((c) => c.id === classId);
        if (!cls) {
          res.status(404).json({ error: 'Select a valid class for this schedule.' });
          return;
        }
        if (actor.role !== 'owner' && !isSameSchool(actor.school_id, cls.school_id)) {
          res.status(403).json({ error: 'Selected class does not belong to your school.' });
          return;
        }
        const schoolTeachers = db.users
          .filter(
            (u) =>
              (u.role === 'teacher' || u.role === 'admin') &&
              (!cls.school_id || isSameSchool(cls.school_id, u.school_id)),
          )
          .map((u) => ({ id: u.id, full_name: u.full_name }));
        const language = req.body?.language === 'ar' ? 'ar' : 'en';
        const parsed = await parseClassScheduleUpload({
          buffer: req.file.buffer,
          originalName: req.file.originalname || 'schedule.xlsx',
          mimeType: req.file.mimetype || '',
          ctx: {
            className: cls.name,
            subjects: db.subjects.map((s) => ({ id: s.id, name: s.name })),
            teachers: schoolTeachers,
            language,
          },
        });
        res.json({
          class_id: cls.id,
          class_name: cls.name,
          source_kind: parsed.source_kind,
          used_ai: parsed.used_ai,
          slots: parsed.slots,
        });
      } catch (parseErr: any) {
        res.status(400).json({
          error: parseErr?.message || 'Could not extract timetable slots from this file.',
        });
      }
    });
  });

  app.post('/api/schedule/import/commit', requireAuth, requireRole('owner', 'admin'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const classId = String(req.body?.class_id || '').trim();
    const mode: 'replace' | 'append' = req.body?.mode === 'replace' ? 'replace' : 'append';
    if (req.isAddOnlyStaffView && mode === 'replace') {
      res.status(403).json({ error: 'Read-only inspection mode cannot replace existing class timetables.' });
      return;
    }
    const cls = db.classes.find((c) => c.id === classId);
    if (!cls) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }
    if (actor.role !== 'owner' && !isSameSchool(actor.school_id, cls.school_id)) {
      res.status(403).json({ error: 'You can only manage schedules for your school.' });
      return;
    }
    const rawSlots = Array.isArray(req.body?.slots) ? req.body.slots : [];
    if (rawSlots.length === 0 || rawSlots.length > 150) {
      res.status(400).json({ error: 'Provide between 1 and 150 valid timetable slots.' });
      return;
    }

    const validSubjectIds = new Set(db.subjects.map((s) => s.id));
    const schoolId = cls.school_id ?? resolveCreateSchoolId(actor, req.body?.school_id, cls.school_id);
    const createdAt = new Date().toISOString();
    const toInsert: StoredDatabase['schedule'] = [];

    for (let idx = 0; idx < rawSlots.length; idx++) {
      const s = rawSlots[idx] || {};
      const dayOfWeek = String(s.day_of_week || '').trim() as DayOfWeek;
      const startTime = String(s.start_time || '').trim();
      const endTime = String(s.end_time || '').trim();
      if (
        !VALID_DAYS_OF_WEEK.has(dayOfWeek) ||
        !/^\d{2}:\d{2}$/.test(startTime) ||
        !/^\d{2}:\d{2}$/.test(endTime) ||
        startTime >= endTime
      ) {
        res.status(400).json({
          error: `Row ${idx + 1}: valid day and HH:MM start/end time (start before end) are required.`,
        });
        return;
      }

      const rawSubId = s.subject_id ? String(s.subject_id).trim() : null;
      const subjectId = rawSubId && validSubjectIds.has(rawSubId) ? rawSubId : null;
      const subjectLabel = String(s.subject_label || '').trim().slice(0, 80);

      let teacherId: string | null = null;
      if (s.teacher_id) {
        const tId = String(s.teacher_id).trim();
        const tUser = db.users.find(
          (u) => u.id === tId && (u.role === 'teacher' || u.role === 'admin' || u.role === 'owner'),
        );
        if (!tUser) {
          res.status(400).json({ error: `Row ${idx + 1}: selected teacher was not found.` });
          return;
        }
        if (cls.school_id && tUser.role !== 'owner' && !isSameSchool(cls.school_id, tUser.school_id)) {
          res.status(403).json({ error: `Row ${idx + 1}: teacher does not belong to this class's school.` });
          return;
        }
        teacherId = tUser.id;
      }

      let teacherAutoAssigned = false;
      if (!teacherId) {
        const autoMatched = getMatchedTeacherIdsForScheduleEntry({
          entry_type: 'lesson',
          class_id: cls.id,
          subject_id: subjectId,
          subject_label: subjectLabel,
          teacher_id: null,
          school_id: schoolId,
        });
        if (autoMatched.length === 1) {
          teacherId = autoMatched[0];
          teacherAutoAssigned = true;
        }
      }

      const room = String(s.room || '').trim().slice(0, 60);
      const notes = String(s.notes || '').trim().slice(0, 160);

      toInsert.push({
        id: `schd-${crypto.randomUUID()}`,
        school_id: schoolId,
        entry_type: 'lesson',
        recurrence: 'fixed',
        one_time_date: null,
        class_id: cls.id,
        subject_id: subjectId,
        ...(subjectLabel ? { subject_label: subjectLabel } : {}),
        teacher_id: teacherId,
        ...(teacherAutoAssigned ? { teacher_auto_assigned: true } : {}),
        day_of_week: dayOfWeek,
        start_time: startTime,
        end_time: endTime,
        room,
        notes,
        created_at: createdAt,
      });
    }

    let replacedCount = 0;
    if (mode === 'replace') {
      const before = db.schedule.length;
      db.schedule = db.schedule.filter(
        (e) =>
          !(
            e.class_id === cls.id &&
            (e.entry_type || 'lesson') === 'lesson' &&
            (e.recurrence || 'fixed') === 'fixed'
          ),
      );
      replacedCount = before - db.schedule.length;
    }

    db.schedule.push(...toInsert);
    saveDb();
    broadcastEvent('schedule:updated', { imported_class_id: cls.id, created_count: toInsert.length });
    res.json({
      ok: true,
      class_id: cls.id,
      created_count: toInsert.length,
      replaced_count: replacedCount,
    });
  });

  const VALID_DAYS_OF_WEEK = new Set<DayOfWeek>([
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
    'Sunday',
  ]);

  function deriveDayOfWeekFromIsoDate(dateStr: string): DayOfWeek | null {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
    if (!m) return null;
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return WEEKDAY_NAMES[d.getUTCDay()];
  }

  app.post('/api/schedule', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const entryType: 'lesson' | 'duty' = req.body?.entry_type === 'duty' ? 'duty' : 'lesson';
    const recurrence: 'fixed' | 'one_time' = req.body?.recurrence === 'one_time' ? 'one_time' : 'fixed';
    const oneTimeDate = recurrence === 'one_time' ? String(req.body?.one_time_date || '').trim() : null;
    const derivedDay = oneTimeDate ? deriveDayOfWeekFromIsoDate(oneTimeDate) : null;
    const dayOfWeek = (derivedDay || String(req.body?.day_of_week || 'Monday')) as DayOfWeek;
    const classId = req.body?.class_id ? String(req.body.class_id).trim() : null;
    const startTime = String(req.body?.start_time || '').trim();
    const endTime = String(req.body?.end_time || '').trim();
    const requestedSubjectId = req.body?.subject_id ? String(req.body.subject_id) : null;
    const notes = req.body?.notes ? String(req.body.notes).trim() : '';

    if (recurrence === 'one_time' && (!oneTimeDate || !derivedDay)) {
      res.status(400).json({ error: 'Select a valid date for a one-time schedule item.' });
      return;
    }
    if (entryType === 'lesson' && !classId) {
      res.status(400).json({ error: 'Class is required for scheduled lessons.' });
      return;
    }
    if (entryType === 'duty' && !notes && !req.body?.room) {
      res.status(400).json({ error: 'Please add a duty note or location.' });
      return;
    }
    if (!VALID_DAYS_OF_WEEK.has(dayOfWeek) || !startTime || !endTime) {
      res.status(400).json({ error: 'Day of week, start time, and end time are required.' });
      return;
    }
    if (startTime >= endTime) {
      res.status(400).json({ error: 'End time must be after start time.' });
      return;
    }
    const cls = classId ? db.classes.find((c) => c.id === classId) : null;
    if (classId && !cls) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }
    if (cls && actor.role !== 'owner' && !isSameSchool(actor.school_id, cls.school_id)) {
      res.status(403).json({ error: 'Selected class does not belong to your school.' });
      return;
    }

    const accessibleTeachers = actor.role === 'teacher' ? getAccessibleTeacherIds(actor) : null;
    if (actor.role === 'teacher') {
      const allowedSubjects = getTeacherSubjectIds(actor);
      if (entryType === 'lesson' && (!requestedSubjectId || !allowedSubjects.has(requestedSubjectId))) {
        res.status(403).json({ error: 'You can only schedule lessons for your assigned or supervised subjects.' });
        return;
      }
      if (cls && !getTeacherClassIds(actor).has(cls.id)) {
        res.status(403).json({ error: 'You can only schedule lessons for your own classes.' });
        return;
      }
      if (req.body?.teacher_id && !accessibleTeachers!.has(String(req.body.teacher_id))) {
        res.status(403).json({ error: 'You can only schedule slots for yourself or staff you supervise.' });
        return;
      }
    }
    if (actor.role === 'admin' && req.body?.teacher_id) {
      const tUser = db.users.find((u) => u.id === String(req.body.teacher_id));
      if (tUser && !isSameSchool(actor.school_id, tUser.school_id)) {
        res.status(403).json({ error: 'Selected teacher does not belong to your school.' });
        return;
      }
    }

    const tzOffsetMin = Number.isFinite(Number(req.body?.tz_offset_min))
      ? Number(req.body.tz_offset_min)
      : 0;

    const subjectLabel = req.body?.subject_label
      ? String(req.body.subject_label).trim().slice(0, 80)
      : undefined;

    const resolvedSchoolId = resolveCreateSchoolId(actor, req.body?.school_id, cls?.school_id);
    let resolvedTeacherId: string | null = null;
    let resolvedTeacherAutoAssigned = false;
    if (actor.role === 'teacher') {
      resolvedTeacherId =
        req.body?.teacher_id && accessibleTeachers!.has(String(req.body.teacher_id))
          ? String(req.body.teacher_id)
          : actor.id;
    } else if (req.body?.teacher_id) {
      resolvedTeacherId = String(req.body.teacher_id);
    } else if (entryType === 'lesson' && classId) {
      const autoMatched = getMatchedTeacherIdsForScheduleEntry({
        entry_type: 'lesson',
        class_id: classId,
        subject_id: requestedSubjectId,
        subject_label: subjectLabel,
        teacher_id: null,
        school_id: resolvedSchoolId,
      });
      if (autoMatched.length === 1) {
        resolvedTeacherId = autoMatched[0];
        resolvedTeacherAutoAssigned = true;
      }
    } else {
      resolvedTeacherId = actor.id;
    }

    const entry: StoredDatabase['schedule'][number] = {
      id: `schd-${crypto.randomUUID()}`,
      school_id: resolvedSchoolId,
      entry_type: entryType,
      recurrence,
      one_time_date: oneTimeDate,
      tz_offset_min: tzOffsetMin,
      class_id: classId,
      subject_id: entryType === 'duty' && !requestedSubjectId ? null : requestedSubjectId,
      ...(subjectLabel ? { subject_label: subjectLabel } : {}),
      teacher_id: resolvedTeacherId,
      ...(resolvedTeacherAutoAssigned ? { teacher_auto_assigned: true } : {}),
      day_of_week: dayOfWeek,
      start_time: startTime,
      end_time: endTime,
      room: req.body?.room ? String(req.body.room).trim() : '',
      notes,
      created_at: new Date().toISOString(),
    };
    db.schedule.push(entry);
    saveDb();

    const matchedTeacherIds = getMatchedTeacherIdsForScheduleEntry(entry);
    const enriched = {
      ...entry,
      matched_teacher_ids: matchedTeacherIds,
      auto_assigned_teacher: Boolean(!entry.teacher_id && matchedTeacherIds.length > 0),
      class_name: cls?.name || (entryType === 'duty' ? 'Duty (No Class)' : 'All Classes'),
      subject_name: entry.subject_id
        ? db.subjects.find((s) => s.id === entry.subject_id)?.name || entry.subject_label || 'General'
        : entry.subject_label || (entryType === 'duty' ? 'Duty' : 'General'),
      teacher_name: entry.teacher_id
        ? db.users.find((u) => u.id === entry.teacher_id)?.full_name || 'TBA'
        : matchedTeacherIds.length > 1
          ? matchedTeacherIds
              .map((tid) => db.users.find((u) => u.id === tid)?.full_name)
              .filter(Boolean)
              .join(' / ') || 'TBA'
          : 'TBA',
    };
    broadcastEvent('schedule:updated', { entry: enriched });
    res.json({ entry: enriched });
  });

  app.put('/api/schedule/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const item = db.schedule.find((s) => s.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Schedule entry not found.' });
      return;
    }
    if (actor.role !== 'owner' && !isSameSchool(actor.school_id, item.school_id)) {
      res.status(403).json({ error: 'You can only manage schedule items for your school.' });
      return;
    }
    const accessibleTeachers = actor.role === 'teacher' ? getAccessibleTeacherIds(actor) : null;
    if (actor.role === 'teacher' && item.teacher_id && !accessibleTeachers!.has(item.teacher_id)) {
      res.status(403).json({ error: 'You can only edit your own or your supervised staff schedule items.' });
      return;
    }

    const entryType: 'lesson' | 'duty' =
      req.body?.entry_type !== undefined
        ? req.body.entry_type === 'duty'
          ? 'duty'
          : 'lesson'
        : item.entry_type || 'lesson';
    const recurrence: 'fixed' | 'one_time' =
      req.body?.recurrence !== undefined
        ? req.body.recurrence === 'one_time'
          ? 'one_time'
          : 'fixed'
        : item.recurrence || 'fixed';
    const oneTimeDate =
      recurrence === 'one_time'
        ? String(req.body?.one_time_date ?? item.one_time_date ?? '').trim()
        : null;
    const derivedDay = oneTimeDate ? deriveDayOfWeekFromIsoDate(oneTimeDate) : null;
    const dayOfWeek = (derivedDay || String(req.body?.day_of_week ?? item.day_of_week)) as DayOfWeek;
    const classId =
      req.body?.class_id !== undefined
        ? req.body.class_id
          ? String(req.body.class_id).trim()
          : null
        : item.class_id ?? null;
    const subjectId =
      req.body?.subject_id !== undefined
        ? req.body.subject_id
          ? String(req.body.subject_id).trim()
          : null
        : item.subject_id ?? null;
    const startTime = String(req.body?.start_time ?? item.start_time).trim();
    const endTime = String(req.body?.end_time ?? item.end_time).trim();
    const notes = req.body?.notes !== undefined ? String(req.body.notes || '').trim() : item.notes || '';
    const room = req.body?.room !== undefined ? String(req.body.room || '').trim() : item.room || '';

    if (recurrence === 'one_time' && (!oneTimeDate || !derivedDay)) {
      res.status(400).json({ error: 'Select a valid date for a one-time schedule item.' });
      return;
    }
    if (entryType === 'lesson' && !classId) {
      res.status(400).json({ error: 'Class is required for scheduled lessons.' });
      return;
    }
    if (entryType === 'duty' && !notes && !room) {
      res.status(400).json({ error: 'Please add a duty note or location.' });
      return;
    }
    if (!VALID_DAYS_OF_WEEK.has(dayOfWeek) || !startTime || !endTime || startTime >= endTime) {
      res.status(400).json({ error: 'Valid day, start time, and end time after start are required.' });
      return;
    }
    const cls = classId ? db.classes.find((c) => c.id === classId) : null;
    if (classId && !cls) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }
    if (cls && actor.role !== 'owner' && !isSameSchool(actor.school_id, cls.school_id)) {
      res.status(403).json({ error: 'Selected class does not belong to your school.' });
      return;
    }

    if (actor.role === 'teacher') {
      if (cls && !getTeacherClassIds(actor).has(cls.id)) {
        res.status(403).json({ error: 'You can only assign schedule items to your own classes.' });
        return;
      }
      if (entryType === 'lesson') {
        const allowedSubjects = getTeacherSubjectIds(actor);
        if (!subjectId || !allowedSubjects.has(subjectId)) {
          res.status(403).json({ error: 'You can only assign subjects you teach or supervise.' });
          return;
        }
      }
    }

    item.entry_type = entryType;
    item.recurrence = recurrence;
    item.one_time_date = oneTimeDate;
    item.class_id = classId;
    item.subject_id = entryType === 'duty' && !subjectId ? null : subjectId;
    item.day_of_week = dayOfWeek;
    item.start_time = startTime;
    item.end_time = endTime;
    item.room = room;
    item.notes = notes;
    if (cls?.school_id) item.school_id = cls.school_id;
    if (req.body?.teacher_id !== undefined && (actor.role !== 'teacher' || accessibleTeachers!.has(String(req.body.teacher_id)))) {
      item.teacher_id = req.body.teacher_id ? String(req.body.teacher_id) : item.teacher_id;
    }
    if (Number.isFinite(Number(req.body?.tz_offset_min))) {
      (item as { tz_offset_min?: number }).tz_offset_min = Number(req.body.tz_offset_min);
    }

    saveDb();
    const enriched = {
      ...item,
      class_name: cls?.name || (entryType === 'duty' ? 'Duty (No Class)' : 'All Classes'),
      subject_name: item.subject_id
        ? db.subjects.find((s) => s.id === item.subject_id)?.name || item.subject_label || 'General'
        : item.subject_label || (entryType === 'duty' ? 'Duty' : 'General'),
      teacher_name: db.users.find((u) => u.id === item.teacher_id)?.full_name || 'TBA',
    };
    broadcastEvent('schedule:updated', { entry: enriched });
    res.json({ entry: enriched });
  });

  app.delete('/api/schedule/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const item = db.schedule.find((s) => s.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Schedule entry not found.' });
      return;
    }
    if (actor.role !== 'owner' && !isSameSchool(actor.school_id, item.school_id)) {
      res.status(403).json({ error: 'You can only manage schedule items for your school.' });
      return;
    }
    if (actor.role === 'teacher' && item.teacher_id && !getAccessibleTeacherIds(actor).has(item.teacher_id)) {
      res.status(403).json({ error: 'You can view staff schedule slots, but can only remove your own.' });
      return;
    }
    db.schedule = db.schedule.filter((s) => s.id !== req.params.id);
    saveDb();
    broadcastEvent('schedule:updated', { deleted_id: req.params.id });
    res.json({ ok: true });
  });

  // --- ATTEMPTS ---
  app.get('/api/attempts/mine', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ solvedQuestionIds: getScopedSolvedQuestionIds(req.authUser!) });
  });

  app.post('/api/attempts', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const questionId = String(req.body?.question_id || '');
    const answer = String(req.body?.answer || '');
    const question = db.questions.find((q) => q.id === questionId);
    if (!question) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    if (actor.role === 'student') {
      if (!canStudentAccessQuestion(actor, question)) {
        res.status(403).json({ error: 'You only have access to questions provided or assigned by your teacher.' });
        return;
      }
    }

    const alreadySolved = db.attempts.some(
      (a) => a.student_id === actor.id && a.question_id === question.id && a.is_correct,
    );
    const topic = db.topics.find((t) => t.id === question.topic_id);
    const subject = topic ? db.subjects.find((s) => s.id === topic.subject_id) : null;
    const answerMode = question.answer_mode || 'short';

    let isCorrect = false;
    let aiFeedback = '';
    let aiUnavailable = false;

    if (answerMode === 'match') {
      const matchRes = evaluateMatchAnswer(question.match_pairs || [], answer);
      isCorrect = matchRes.isCorrect;
      if (!isCorrect && matchRes.totalPairs > 0) {
        aiFeedback = `${matchRes.matchedCount} of ${matchRes.totalPairs} pairs matched correctly — adjust your matches and try again.`;
      }
    } else {
      isCorrect =
        answerMode === 'mcq'
          ? checkMcqAnswer(question.answer_groups[0]?.values?.[0] || '', answer)
          : checkAnswerGroups(question.answer_groups, answer);
    }

    if (!isCorrect && answerMode !== 'mcq' && answerMode !== 'match') {
      let submittedSingle = answer;
      try {
        const parsed = JSON.parse(answer);
        if (Array.isArray(parsed) && parsed.length === 1) submittedSingle = String(parsed[0] ?? '');
      } catch {
        // Not JSON array
      }
      const subNum = parseNumericOrWordValue(submittedSingle);
      const allExpectedNumeric =
        question.answer_groups.length === 1 &&
        question.answer_groups[0].values.length > 0 &&
        question.answer_groups[0].values.every((v) => parseNumericOrWordValue(v) !== null);

      const shouldRunAiCheck = answerMode === 'explanation' || !(subNum !== null && allExpectedNumeric);
      if (shouldRunAiCheck) {
        const reqLang: 'ar' | 'en' | undefined =
          req.body?.language === 'ar' ||
          String(req.headers['accept-language'] || '').toLowerCase().startsWith('ar')
            ? 'ar'
            : req.body?.language === 'en'
              ? 'en'
              : undefined;
        const aiResult = await checkSemanticAnswerWithAi({
          questionTitle: question.title,
          subjectName: subject?.name,
          stage: question.stage,
          answerMode,
          answerGroups: question.answer_groups,
          submittedRaw: answer,
          language: reqLang,
        });
        isCorrect = aiResult.equivalent;
        aiFeedback = aiResult.feedback;
        aiUnavailable = Boolean(aiResult.unavailable);
      }
    }

    if (answerMode === 'explanation' && aiUnavailable && !isCorrect) {
      const isArabicErr =
        req.body?.language === 'ar' ||
        containsArabicText(question.title) ||
        containsArabicText(answer) ||
        containsArabicText(subject?.name);
      res.json({
        is_correct: false,
        points_awarded: 0,
        new_score: actor.score,
        questions_solved: actor.questions_solved,
        ai_unavailable: true,
        ai_feedback: isArabicErr
          ? 'تعذر الاتصال بخدمة التحقق بالذكاء الاصطناعي الآن — يرجى الانتظار ١٥ ثانية والمحاولة مرة أخرى.'
          : 'AI meaning check could not connect right now — please wait 15 seconds and try again.',
      });
      return;
    }

    const pointsAwarded = isCorrect && !alreadySolved ? question.points : 0;

    db.attempts.push({
      id: `att-${crypto.randomUUID()}`,
      student_id: actor.id,
      question_id: question.id,
      answer,
      is_correct: isCorrect,
      points_awarded: pointsAwarded,
      created_at: new Date().toISOString(),
    });

    if (pointsAwarded > 0) {
      actor.score = (actor.score || 0) + pointsAwarded;
      actor.questions_solved = (actor.questions_solved || 0) + 1;
    }
    if (actor.role === 'student' && !req.isReadOnlyView) {
      upsertContentView(actor, 'question', question.id);
    }
    saveDb();
    if (actor.role === 'student' && !req.isReadOnlyView) {
      broadcastEvent(
        'content:seen',
        { content_type: 'question', content_id: question.id, viewer_id: actor.id },
        (u) => u.role === 'owner' || u.role === 'admin' || (u.role === 'teacher' && isSameSchool(u.school_id, actor.school_id)),
      );
    }
    res.json({
      is_correct: isCorrect,
      points_awarded: pointsAwarded,
      new_score: actor.score,
      questions_solved: actor.questions_solved,
      ...(aiFeedback ? { ai_feedback: aiFeedback } : {}),
    });
  });

  // --- REAL-TIME ATTENDANCE ---
  app.get('/api/attendance', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const dateFilter = req.query.date ? String(req.query.date) : null;
    const classFilter = req.query.class_id ? String(req.query.class_id) : null;

    let rows = db.attendance;
    if (dateFilter) rows = rows.filter((r) => r.date === dateFilter);
    if (classFilter) rows = rows.filter((r) => r.class_id === classFilter);

    rows = rows.filter((r) => {
      const student = db.users.find((u) => u.id === r.student_id);
      if (!student) return false;
      return canAccessStudent(actor, student);
    });

    const enriched = rows
      .map((r) => ({
        ...r,
        student_name: db.users.find((u) => u.id === r.student_id)?.full_name || 'Student',
        class_name: db.classes.find((c) => c.id === r.class_id)?.name || 'Class',
      }))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));

    res.json({ attendance: enriched });
  });

  app.post('/api/attendance/mark', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const entries = Array.isArray(req.body?.entries)
      ? req.body.entries
      : [
          {
            student_id: req.body?.student_id,
            class_id: req.body?.class_id,
            date: req.body?.date,
            status: req.body?.status,
            note: req.body?.note,
          },
        ];

    const updated: unknown[] = [];
    for (const entry of entries) {
      const studentId = String(entry.student_id || '');
      const classId = String(entry.class_id || 'unassigned');
      const date = String(entry.date || new Date().toISOString().slice(0, 10));
      const status = String(entry.status || 'present') as AttendanceStatus;
      if (!['present', 'late', 'absent', 'excused'].includes(status)) continue;

      const student = db.users.find((u) => u.id === studentId && u.role === 'student');
      if (!student || !canAccessStudent(actor, student)) continue;
      if (classId !== 'unassigned') {
        const cls = db.classes.find((c) => c.id === classId);
        if (!cls || (actor.role !== 'owner' && !isSameSchool(actor.school_id, cls.school_id))) continue;
        if (actor.role === 'teacher' && !getTeacherClassIds(actor).has(classId)) continue;
      }

      const existing = db.attendance.find(
        (r) => r.student_id === studentId && r.date === date && r.class_id === classId,
      );
      const nextNote = entry.note ? String(entry.note).trim() : '';
      const now = new Date().toISOString();
      if (existing) {
        if (req.isAddOnlyStaffView) {
          if (existing.status !== status || (existing.note || '') !== nextNote) {
            res.status(403).json({
              error: 'Add-only staff view: existing attendance records cannot be edited.',
            });
            return;
          }
          continue;
        }
        existing.status = status;
        existing.note = nextNote;
        existing.marked_by = actor.id;
        existing.updated_at = now;
        updated.push({
          ...existing,
          student_name: student.full_name,
          class_name: db.classes.find((c) => c.id === classId)?.name || 'Class',
        });
      } else {
        const record = {
          id: `atd-${crypto.randomUUID()}`,
          student_id: studentId,
          class_id: classId,
          school_id: student.school_id ?? actor.school_id ?? null,
          date,
          status,
          note: entry.note ? String(entry.note).trim() : '',
          marked_by: actor.id,
          updated_at: now,
        };
        db.attendance.push(record);
        updated.push({
          ...record,
          student_name: student.full_name,
          class_name: db.classes.find((c) => c.id === classId)?.name || 'Class',
        });
      }
    }
    saveDb();

    broadcastEvent('attendance:updated', { entries: updated }, (clientUser) => {
      if (clientUser.role === 'owner') return true;
      return updated.some((rec: any) => {
        const student = db.users.find((u) => u.id === rec.student_id);
        return student ? canAccessStudent(clientUser, student) : false;
      });
    });

    const isArAtt =
      req.body?.language === 'ar' ||
      String(req.headers['accept-language'] || '').toLowerCase().startsWith('ar');
    const statusLabelsEn: Record<AttendanceStatus, string> = {
      present: 'Present',
      late: 'Late',
      absent: 'Absent',
      excused: 'Excused',
    };
    const statusLabelsAr: Record<AttendanceStatus, string> = {
      present: 'حاضر',
      late: 'متأخر',
      absent: 'غائب',
      excused: 'غياب بعذر',
    };
    for (const rec of updated as Array<{
      student_id: string;
      student_name: string;
      class_name: string;
      date: string;
      status: AttendanceStatus;
      note?: string;
      school_id?: string | null;
    }>) {
      const student = db.users.find((u) => u.id === rec.student_id);
      if (!student) continue;
      const parents = findParentsForStudent(student.id);
      const sch = db.schools.find((s) => s.id === (rec.school_id ?? student.school_id));
      const noteLine = rec.note ? (isArAtt ? ` — ملاحظة: ${rec.note}` : ` — Note: ${rec.note}`) : '';
      const attTitle = isArAtt ? 'تحديث الحضور والغياب' : 'Attendance Update';
      const attBody = isArAtt
        ? `الطالب/ة ${student.full_name} (${rec.class_name}) بتاريخ ${rec.date}: الحالة "${statusLabelsAr[rec.status]}"${noteLine}.`
        : `${student.full_name} (${rec.class_name}) on ${rec.date}: Marked "${statusLabelsEn[rec.status]}"${noteLine}.`;
      void sendDevicePushToUsers([student.id, ...parents.map((p) => p.id)], {
        title: attTitle,
        body: attBody,
        tag: `att-${student.id}-${rec.date}`,
        dir: isArAtt ? 'rtl' : 'ltr',
      });
    }

    res.json({ updated });
  });

  // --- COURSE MATERIALS (PDF, PPT, INTERACTIVE) ---
  app.get('/api/materials', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const studentTeacherIds = actor.role === 'student' ? getStudentTeacherIds(actor) : null;
    const teacherClassIds = actor.role === 'teacher' ? getTeacherClassIds(actor) : null;
    const accessibleTeachers = actor.role === 'teacher' ? getAccessibleTeacherIds(actor) : null;
    const isStaff = actor.role === 'owner' || actor.role === 'admin' || actor.role === 'teacher';
    const list = db.materials
      .filter((m) => {
        const author = m.teacher_id !== 'system' ? db.users.find((u) => u.id === m.teacher_id) : null;
        const matSchoolId = m.school_id ?? author?.school_id ?? null;
        if (actor.role === 'owner') {
          const activeSchoolId = getActiveOwnerSchoolId();
          if (!activeSchoolId) return true;
          return m.teacher_id === 'system' || isSameSchool(activeSchoolId, matSchoolId);
        }

        if (actor.role === 'student' || actor.role === 'parent') {
          return canViewerAccessMaterial(actor, m);
        }
        if (actor.role === 'teacher' && teacherClassIds && accessibleTeachers) {
          if (m.teacher_id === 'system') return true;
          if (!isSameSchool(actor.school_id, matSchoolId)) return false;
          if (m.class_id && !teacherClassIds.has(m.class_id)) return false;
          if (accessibleTeachers.has(m.teacher_id)) return true;
          return Boolean(m.topic_id && canTeacherAccessTopic(actor, m.topic_id) && !m.class_id);
        }
        if (m.teacher_id === 'system') return true;
        return isSameSchool(actor.school_id, matSchoolId);
      })
      .map((m) => ({
        ...m,
        teacher_name:
          m.teacher_id === 'system'
            ? 'Curriculum Team'
            : db.users.find((u) => u.id === m.teacher_id)?.full_name || 'Teacher',
        ...(isStaff ? { seen_by: getScopedContentViewers(actor, 'material', m.id) } : {}),
      }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    res.json({ materials: list });
  });

  app.post('/api/materials', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const type = String(req.body?.type || 'pdf') as MaterialType;
    const topicId = req.body?.topic_id ? String(req.body.topic_id) : null;
    const classId = req.body?.class_id ? String(req.body.class_id) : null;
    const audioUrl = req.body?.audio_url ? String(req.body.audio_url).trim() : undefined;
    const audioName = req.body?.audio_name ? String(req.body.audio_name).trim() : undefined;
    const slides = Array.isArray(req.body?.slides) ? req.body.slides : undefined;
    const hasSlideAudio = Boolean(slides?.some((s: any) => s?.audioUrl));

    if (!title || !['pdf', 'ppt', 'interactive', 'audio'].includes(type)) {
      res.status(400).json({ error: 'Valid material title and type are required.' });
      return;
    }
    if (classId) {
      const cls = db.classes.find((c) => c.id === classId);
      if (!cls || (actor.role !== 'owner' && !isSameSchool(actor.school_id, cls.school_id))) {
        res.status(403).json({ error: 'Selected class does not belong to your school.' });
        return;
      }
      if (actor.role === 'teacher' && !getTeacherClassIds(actor).has(cls.id)) {
        res.status(403).json({ error: 'Teachers can only attach materials to their own classes.' });
        return;
      }
    }
    if (actor.role === 'teacher') {
      const allowedSubjects = getTeacherSubjectIds(actor);
      if (allowedSubjects.size === 0) {
        res.status(403).json({ error: 'You must be assigned to a subject before publishing materials.' });
        return;
      }
      if (!topicId || !canTeacherAccessTopic(actor, topicId)) {
        res.status(403).json({ error: 'Teachers can only publish materials inside topics of their assigned subject.' });
        return;
      }
    }
    if ((type === 'audio' || audioUrl || hasSlideAudio) && !canActorAttachAudio(actor, topicId)) {
      res.status(403).json({ error: 'Listening audio lessons and worksheets can only be added by English teachers, Admins, or Owners.' });
      return;
    }

    const rawTargetYg = req.body?.target_year_group ? String(req.body.target_year_group).trim() : '';
    const targetYearGroup = rawTargetYg && rawTargetYg.toLowerCase() !== 'all' ? rawTargetYg : null;

    const material = {
      id: `mat-${crypto.randomUUID()}`,
      title,
      description,
      type,
      class_id: classId,
      target_year_group: targetYearGroup,
      topic_id: topicId,
      teacher_id: actor.id,
      school_id: resolveCreateSchoolId(actor, req.body?.school_id),
      file_url: req.body?.file_url ? String(req.body.file_url) : undefined,
      file_name: req.body?.file_name ? String(req.body.file_name) : undefined,
      audio_url: audioUrl,
      audio_name: audioName,
      slides,
      created_at: new Date().toISOString(),
    };
    db.materials.unshift(material);
    saveDb();
    broadcastEvent('material:created', { material: { ...material, teacher_name: actor.full_name } });

    const eligibleStudents = db.users.filter(
      (u) => u.role === 'student' && canViewerAccessMaterial(u, material),
    );
    const matTopic = topicId ? db.topics.find((t) => t.id === topicId) : null;
    const matSub = matTopic ? db.subjects.find((s) => s.id === matTopic.subject_id) : null;
    const matSchool = db.schools.find((s) => s.id === material.school_id);
    const isArMat =
      req.body?.language === 'ar' ||
      containsArabicText(title) ||
      containsArabicText(matSub?.name);
    const matPushTargets = new Set<string>();
    for (const st of eligibleStudents) {
      matPushTargets.add(st.id);
      const parents = findParentsForStudent(st.id);
      parents.forEach((p) => matPushTargets.add(p.id));
    }
    if (matPushTargets.size > 0) {
      void sendDevicePushToUsers(Array.from(matPushTargets), {
        title: isArMat ? 'محتوى تعليمي جديد' : 'New Course Material',
        body: isArMat
          ? `تمت إضافة "${title}"${matSub ? ` (${matSub.name})` : ''} بواسطة ${actor.full_name}.`
          : `"${title}"${matSub ? ` (${matSub.name})` : ''} posted by ${actor.full_name}.`,
        tag: `mat-${material.id}`,
        dir: isArMat ? 'rtl' : 'ltr',
      });
    }

    res.json({ material });
  });

  app.delete('/api/materials/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const item = db.materials.find((m) => m.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Material not found.' });
      return;
    }
    if (actor.role !== 'owner' && !isSameSchool(actor.school_id, item.school_id)) {
      res.status(403).json({ error: 'You can only manage materials in your school.' });
      return;
    }
    if (actor.role === 'teacher' && item.teacher_id !== actor.id) {
      res.status(403).json({ error: 'You can view staff materials, but can only remove your own uploads.' });
      return;
    }
    db.materials = db.materials.filter((m) => m.id !== item.id);
    saveDb();
    res.json({ ok: true });
  });

  // --- VIRTUAL LESSONS (ZOOM / TEAMS / GOOGLE CLASSROOM) ---
  app.get('/api/lessons', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const studentTeacherIds = actor.role === 'student' ? getStudentTeacherIds(actor) : null;
    const teacherClassIds = actor.role === 'teacher' ? getTeacherClassIds(actor) : null;
    const accessibleTeachers = actor.role === 'teacher' ? getAccessibleTeacherIds(actor) : null;
    const lessons = db.lessons
      .filter((l) => {
        const author = db.users.find((u) => u.id === l.teacher_id);
        const lessonSchoolId = l.school_id ?? author?.school_id ?? null;
        if (actor.role === 'owner') {
          const activeSchoolId = getActiveOwnerSchoolId();
          return !activeSchoolId || isSameSchool(activeSchoolId, lessonSchoolId);
        }

        if (actor.role === 'student' && studentTeacherIds) {
          if (!isSameSchool(actor.school_id, lessonSchoolId)) return false;
          if (!l.teacher_id || !studentTeacherIds.has(l.teacher_id)) return false;
          if (l.topic_id && !isTopicAllowedForStudent(actor, l.topic_id)) return false;
          if (!matchesStudentYearGroup(actor, l.target_year_group)) return false;
          if (l.class_id && actor.class_id && l.class_id !== actor.class_id) return false;
          if (l.class_id && !actor.class_id) return false;
          return true;
        }
        if (actor.role === 'teacher' && teacherClassIds && accessibleTeachers) {
          if (!isSameSchool(actor.school_id, lessonSchoolId)) return false;
          if (l.class_id && !teacherClassIds.has(l.class_id)) return false;
          if (accessibleTeachers.has(l.teacher_id)) return true;
          return Boolean(l.topic_id && canTeacherAccessTopic(actor, l.topic_id) && !l.class_id);
        }
        return isSameSchool(actor.school_id, lessonSchoolId);
      })
      .map((l) => ({
        ...l,
        teacher_name: db.users.find((u) => u.id === l.teacher_id)?.full_name || 'Teacher',
        class_name: db.classes.find((c) => c.id === l.class_id)?.name || 'All Classes',
      }))
      .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
    res.json({ lessons });
  });

  app.post('/api/lessons', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const title = String(req.body?.title || '').trim();
    const platform = String(req.body?.platform || 'zoom') as VirtualPlatform;
    const rawUrl = String(req.body?.meeting_url || '');
    const safeUrl = sanitizeHttpUrl(rawUrl);
    const topicId = req.body?.topic_id ? String(req.body.topic_id) : null;
    const classId = req.body?.class_id ? String(req.body.class_id) : null;
    if (!title || !['zoom', 'teams', 'google_classroom'].includes(platform) || !safeUrl) {
      res.status(400).json({ error: 'Provide a valid title, platform, and http/https meeting link.' });
      return;
    }
    if (classId) {
      const cls = db.classes.find((c) => c.id === classId);
      if (!cls || (actor.role !== 'owner' && !isSameSchool(actor.school_id, cls.school_id))) {
        res.status(403).json({ error: 'Selected class does not belong to your school.' });
        return;
      }
      if (actor.role === 'teacher' && !getTeacherClassIds(actor).has(cls.id)) {
        res.status(403).json({ error: 'Teachers can only schedule virtual lessons for their own classes.' });
        return;
      }
    }
    if (actor.role === 'teacher') {
      const allowedSubjects = getTeacherSubjectIds(actor);
      if (allowedSubjects.size === 0) {
        res.status(403).json({ error: 'You must be assigned to a subject before scheduling virtual lessons.' });
        return;
      }
      if (!topicId || !canTeacherAccessTopic(actor, topicId)) {
        res.status(403).json({ error: 'Teachers can only schedule virtual lessons inside topics of their assigned subject.' });
        return;
      }
    }
    const rawTargetYg = req.body?.target_year_group ? String(req.body.target_year_group).trim() : '';
    const targetYearGroup = rawTargetYg && rawTargetYg.toLowerCase() !== 'all' ? rawTargetYg : null;

    const lesson = {
      id: `les-${crypto.randomUUID()}`,
      title,
      platform,
      meeting_url: safeUrl,
      scheduled_at: String(req.body?.scheduled_at || new Date().toISOString()),
      duration_min: Math.max(10, Math.min(240, Number(req.body?.duration_min) || 45)),
      class_id: classId,
      target_year_group: targetYearGroup,
      topic_id: topicId,
      teacher_id: actor.id,
      school_id: resolveCreateSchoolId(actor, req.body?.school_id),
      notes: req.body?.notes ? String(req.body.notes).trim() : '',
      created_at: new Date().toISOString(),
    };
    db.lessons.push(lesson);
    saveDb();
    broadcastEvent('lesson:created', { lesson });

    const lesTopic = topicId ? db.topics.find((t) => t.id === topicId) : null;
    const lesSub = lesTopic ? db.subjects.find((s) => s.id === lesTopic.subject_id) : null;
    const lesSchool = db.schools.find((s) => s.id === lesson.school_id);
    const isArLes =
      req.body?.language === 'ar' ||
      containsArabicText(title) ||
      containsArabicText(lesSub?.name);
    const eligibleStudents = db.users.filter((st) => {
      if (st.role !== 'student') return false;
      if (!isSameSchool(st.school_id, lesson.school_id)) return false;
      if (!getStudentTeacherIds(st).has(lesson.teacher_id)) return false;
      if (lesson.topic_id && !isTopicAllowedForStudent(st, lesson.topic_id)) return false;
      if (!matchesStudentYearGroup(st, lesson.target_year_group)) return false;
      if (lesson.class_id && st.class_id !== lesson.class_id) return false;
      return true;
    });
    const lesPushTargets = new Set<string>();
    for (const st of eligibleStudents) {
      lesPushTargets.add(st.id);
      const parents = findParentsForStudent(st.id);
      parents.forEach((p) => lesPushTargets.add(p.id));
    }
    if (lesPushTargets.size > 0) {
      void sendDevicePushToUsers(Array.from(lesPushTargets), {
        title: isArLes ? 'حصة مباشرة جديدة' : 'New Virtual Lesson Scheduled',
        body: isArLes
          ? `حصة "${title}"${lesSub ? ` (${lesSub.name})` : ''} بتاريخ ${lesson.scheduled_at.replace('T', ' ').slice(0, 16)}.`
          : `Live lesson "${title}"${lesSub ? ` (${lesSub.name})` : ''} at ${lesson.scheduled_at.replace('T', ' ').slice(0, 16)}.`,
        tag: `les-${lesson.id}`,
        dir: isArLes ? 'rtl' : 'ltr',
      });
    }

    res.json({ lesson });
  });

  app.delete('/api/lessons/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const item = db.lessons.find((l) => l.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Lesson not found.' });
      return;
    }
    if (actor.role !== 'owner' && !isSameSchool(actor.school_id, item.school_id)) {
      res.status(403).json({ error: 'You can only manage virtual lessons in your school.' });
      return;
    }
    if (actor.role === 'teacher' && item.teacher_id !== actor.id) {
      res.status(403).json({ error: 'You can view staff virtual lessons, but can only delete your own.' });
      return;
    }
    db.lessons = db.lessons.filter((l) => l.id !== req.params.id);
    saveDb();
    res.json({ ok: true });
  });

  // --- QUIZZES, INTERACTIVE QUIZ MAKER & MARKS ---
  function sanitizeAndValidateQuizQuestions(
    rawQuestions: unknown,
    actor: StoredUser,
    topicId: string | null,
  ): {
    ok: true;
    questions: Array<{
      id: string;
      prompt: string;
      answer_mode: 'mcq' | 'short' | 'explanation' | 'match';
      points: number;
      mcq_options?: string[];
      match_pairs?: Array<{ left: string; right: string }>;
      correct_answer: string;
      standards?: string[];
      image_url?: string | null;
      audio_url?: string | null;
      audio_name?: string | null;
    }>;
  } | { ok: false; error: string } {
    if (!Array.isArray(rawQuestions)) {
      return { ok: true, questions: [] };
    }
    const normalized: Array<{
      id: string;
      prompt: string;
      answer_mode: 'mcq' | 'short' | 'explanation' | 'match';
      points: number;
      mcq_options?: string[];
      match_pairs?: Array<{ left: string; right: string }>;
      correct_answer: string;
      standards?: string[];
      image_url?: string | null;
      audio_url?: string | null;
      audio_name?: string | null;
    }> = [];

    for (let i = 0; i < rawQuestions.length; i++) {
      const item = rawQuestions[i] as Record<string, unknown>;
      const prompt = String(item?.prompt || '').trim();
      const rawMode = String(item?.answer_mode || 'mcq');
      const answerMode: 'mcq' | 'short' | 'explanation' | 'match' =
        rawMode === 'short'
          ? 'short'
          : rawMode === 'explanation'
            ? 'explanation'
            : rawMode === 'match'
              ? 'match'
              : 'mcq';
      const points = Math.max(0.5, Number(item?.points) || 1);
      const correctAnswer = String(item?.correct_answer || '').trim();
      const standards = normalizeStandardsList(item?.standards);
      const imageUrl = item?.image_url ? String(item.image_url).trim() : null;
      const audioUrl = item?.audio_url ? String(item.audio_url).trim() : null;
      const audioName = item?.audio_name ? String(item.audio_name).trim() : null;

      if (!prompt) {
        return { ok: false, error: `Question #${i + 1} needs a question prompt.` };
      }
      if (audioUrl && !canActorAttachAudio(actor, topicId)) {
        return { ok: false, error: 'Listening audio can only be added by English teachers, Admins, or Owners.' };
      }
      if (answerMode === 'match') {
        const checked = sanitizeMatchPairsInput(item?.match_pairs);
        if (!checked.ok) {
          return { ok: false, error: `Question #${i + 1}: ${checked.error}` };
        }
        const canonicalCorrect = checked.pairs.map((p) => `${p.left} -> ${p.right}`).join('; ');
        normalized.push({
          id: item?.id ? String(item.id) : `qq-${crypto.randomUUID()}`,
          prompt,
          answer_mode: 'match',
          points,
          match_pairs: checked.pairs,
          correct_answer: canonicalCorrect,
          ...(standards.length > 0 ? { standards } : {}),
          image_url: imageUrl,
          audio_url: audioUrl,
          audio_name: audioName,
        });
      } else if (answerMode === 'mcq') {
        const opts = Array.isArray(item?.mcq_options)
          ? Array.from(new Set(item.mcq_options.map((x) => String(x || '').trim()).filter(Boolean)))
          : [];
        if (opts.length < 2) {
          return { ok: false, error: `Question #${i + 1} (MCQ) needs at least 2 distinct options.` };
        }
        const matchedOpt = opts.find((o) => o.toLowerCase() === correctAnswer.toLowerCase());
        if (!matchedOpt) {
          return { ok: false, error: `Question #${i + 1} (MCQ) must select one of its options as the correct answer.` };
        }
        normalized.push({
          id: item?.id ? String(item.id) : `qq-${crypto.randomUUID()}`,
          prompt,
          answer_mode: 'mcq',
          points,
          mcq_options: opts,
          correct_answer: matchedOpt,
          ...(standards.length > 0 ? { standards } : {}),
          image_url: imageUrl,
          audio_url: audioUrl,
          audio_name: audioName,
        });
      } else {
        if (!correctAnswer) {
          return {
            ok: false,
            error:
              answerMode === 'explanation'
                ? `Question #${i + 1} needs a model explanation answer.`
                : `Question #${i + 1} needs an accepted answer.`,
          };
        }
        normalized.push({
          id: item?.id ? String(item.id) : `qq-${crypto.randomUUID()}`,
          prompt,
          answer_mode: answerMode,
          points,
          correct_answer: correctAnswer,
          ...(standards.length > 0 ? { standards } : {}),
          image_url: imageUrl,
          audio_url: audioUrl,
          audio_name: audioName,
        });
      }
    }
    return { ok: true, questions: normalized };
  }

  function getQuizSchoolId(q: { school_id?: string | null; teacher_id: string }): string | null {
    if (q.school_id) return q.school_id;
    const db = getDb();
    return db.users.find((u) => u.id === q.teacher_id)?.school_id ?? null;
  }

  function summarizeQuizIntegrityLogs(
    quizId: string,
    studentId: string,
    existing?: Partial<NonNullable<StoredDatabase['quiz_submissions'][number]['integrity_summary']>>,
  ): NonNullable<StoredDatabase['quiz_submissions'][number]['integrity_summary']> {
    const db = getDb();
    const logs = (db.quiz_integrity_logs || []).filter(
      (l) => l.quiz_id === quizId && l.student_id === studentId,
    );
    if (logs.length === 0 && existing) {
      return {
        tab_switches: existing.tab_switches || 0,
        window_blurs: existing.window_blurs || 0,
        copy_attempts: existing.copy_attempts || 0,
        paste_attempts: existing.paste_attempts || 0,
        shortcut_attempts: existing.shortcut_attempts || 0,
        right_clicks: existing.right_clicks || 0,
        total_flags: existing.total_flags || 0,
        auto_locked: Boolean(existing.auto_locked),
        auto_lock_reason: existing.auto_lock_reason ?? null,
        events: existing.events || [],
      };
    }
    let tabSwitches = 0;
    let windowBlurs = 0;
    let copyAttempts = 0;
    let pasteAttempts = 0;
    let shortcutAttempts = 0;
    let rightClicks = 0;
    for (const log of logs) {
      if (log.event_type === 'tab_switch') tabSwitches += 1;
      else if (log.event_type === 'window_blur') windowBlurs += 1;
      else if (log.event_type === 'copy_attempt') copyAttempts += 1;
      else if (log.event_type === 'paste_attempt') pasteAttempts += 1;
      else if (log.event_type === 'shortcut_attempt' || log.event_type === 'print_attempt') shortcutAttempts += 1;
      else if (log.event_type === 'right_click') rightClicks += 1;
    }
    const mergedTabSwitches = Math.max(tabSwitches, existing?.tab_switches || 0);
    const mergedWindowBlurs = Math.max(windowBlurs, existing?.window_blurs || 0);
    const mergedCopyAttempts = Math.max(copyAttempts, existing?.copy_attempts || 0);
    const mergedPasteAttempts = Math.max(pasteAttempts, existing?.paste_attempts || 0);
    const mergedShortcutAttempts = Math.max(shortcutAttempts, existing?.shortcut_attempts || 0);
    const mergedRightClicks = Math.max(rightClicks, existing?.right_clicks || 0);
    const totalFlags =
      mergedTabSwitches +
      mergedWindowBlurs +
      mergedCopyAttempts +
      mergedPasteAttempts +
      mergedShortcutAttempts +
      mergedRightClicks;
    return {
      tab_switches: mergedTabSwitches,
      window_blurs: mergedWindowBlurs,
      copy_attempts: mergedCopyAttempts,
      paste_attempts: mergedPasteAttempts,
      shortcut_attempts: mergedShortcutAttempts,
      right_clicks: mergedRightClicks,
      total_flags: totalFlags,
      auto_locked: Boolean(existing?.auto_locked),
      auto_lock_reason: existing?.auto_lock_reason ?? null,
      events:
        logs.length > 0
          ? logs.map((l) => ({
              type: l.event_type,
              ...(l.detail ? { detail: l.detail } : {}),
              created_at: l.created_at,
            }))
          : existing?.events || [],
    };
  }

  function resolveQuizAssignmentInput(
    actor: StoredUser,
    body: Record<string, unknown>,
    existing?: {
      assignment_scope?: 'all' | 'class' | 'year_group' | 'selected';
      class_id?: string | null;
      target_year_group?: string | null;
      student_ids?: string[];
    },
  ):
    | {
        ok: true;
        assignment_scope: 'all' | 'class' | 'year_group' | 'selected';
        class_id: string | null;
        target_year_group: string | null;
        student_ids?: string[];
        school_id_hint?: string | null;
      }
    | { ok: false; error: string; status: number } {
    const db = getDb();
    const rawScope = body.assignment_scope !== undefined ? String(body.assignment_scope || '').trim() : '';
    const hasExplicitScope = ['all', 'class', 'year_group', 'selected'].includes(rawScope);

    const incomingClassId =
      body.class_id !== undefined ? (body.class_id ? String(body.class_id).trim() : null) : existing?.class_id ?? null;
    const rawYg =
      body.target_year_group !== undefined
        ? String(body.target_year_group || '').trim()
        : existing?.target_year_group || '';
    const incomingYg = rawYg && rawYg.toLowerCase() !== 'all' ? rawYg : null;
    const incomingStudentIds =
      body.student_ids !== undefined
        ? Array.isArray(body.student_ids)
          ? Array.from(new Set(body.student_ids.map((x) => String(x)).filter(Boolean)))
          : []
        : existing?.student_ids || [];

    const inferredScope: 'all' | 'class' | 'year_group' | 'selected' = hasExplicitScope
      ? (rawScope as 'all' | 'class' | 'year_group' | 'selected')
      : incomingStudentIds.length > 0
        ? 'selected'
        : incomingClassId
          ? 'class'
          : incomingYg
            ? 'year_group'
            : existing?.assignment_scope || 'all';

    if (inferredScope === 'all') {
      return {
        ok: true,
        assignment_scope: 'all',
        class_id: null,
        target_year_group: null,
        student_ids: undefined,
      };
    }

    if (inferredScope === 'class') {
      if (!incomingClassId) {
        return { ok: false, status: 400, error: 'Select a class for this quiz assignment.' };
      }
      const cls = db.classes.find((c) => c.id === incomingClassId);
      if (!cls || (actor.role !== 'owner' && !isSameSchool(actor.school_id, cls.school_id))) {
        return { ok: false, status: 403, error: 'Selected class does not belong to your school.' };
      }
      if (actor.role === 'teacher' && !getTeacherClassIds(actor).has(cls.id)) {
        return { ok: false, status: 403, error: 'Teachers can only assign quizzes to their own classes.' };
      }
      return {
        ok: true,
        assignment_scope: 'class',
        class_id: cls.id,
        target_year_group: !hasExplicitScope ? incomingYg : null,
        student_ids: undefined,
        school_id_hint: cls.school_id ?? null,
      };
    }

    if (inferredScope === 'year_group') {
      if (!incomingYg) {
        return { ok: false, status: 400, error: 'Select a Year Group for this quiz assignment.' };
      }
      return {
        ok: true,
        assignment_scope: 'year_group',
        class_id: !hasExplicitScope ? incomingClassId : null,
        target_year_group: incomingYg,
        student_ids: undefined,
      };
    }

    // inferredScope === 'selected'
    const validStudentIds = incomingStudentIds.filter((sid) => {
      const st = db.users.find((u) => u.id === sid && u.role === 'student');
      return Boolean(st && canAccessStudent(actor, st));
    });
    if (validStudentIds.length === 0) {
      return { ok: false, status: 400, error: 'Select at least one accessible student for this quiz.' };
    }
    return {
      ok: true,
      assignment_scope: 'selected',
      class_id: null,
      target_year_group: null,
      student_ids: validStudentIds,
    };
  }

  app.get('/api/quizzes', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    let quizzes = db.quizzes;
    if (actor.role === 'owner') {
      const activeSchoolId = getActiveOwnerSchoolId();
      if (activeSchoolId) {
        quizzes = quizzes.filter((q) => isSameSchool(activeSchoolId, getQuizSchoolId(q)));
      }
    } else if (actor.role === 'teacher') {
      const accessibleTeachers = getAccessibleTeacherIds(actor);
      const teacherClassIds = getTeacherClassIds(actor);
      const isLeader = getHierarchyRank(actor) >= 1;
      quizzes = quizzes.filter((q) => {
        if (!isSameSchool(actor.school_id, getQuizSchoolId(q))) return false;
        if (q.class_id && !teacherClassIds.has(q.class_id)) return false;
        if (q.topic_id && !canTeacherAccessTopic(actor, q.topic_id)) return false;
        if (accessibleTeachers.has(q.teacher_id)) return true;
        return isLeader && Boolean(q.topic_id && canTeacherAccessTopic(actor, q.topic_id) && !q.class_id);
      });
    } else if (actor.role === 'admin') {
      quizzes = quizzes.filter((q) => isSameSchool(actor.school_id, getQuizSchoolId(q)));
    } else if (actor.role === 'student') {
      quizzes = quizzes.filter((q) => canStudentAccessQuiz(actor, q));
    } else if (actor.role === 'parent') {
      const childSet = new Set(actor.child_ids || []);
      const childQuizIds = new Set(
        db.quiz_marks.filter((m) => childSet.has(m.student_id)).map((m) => m.quiz_id),
      );
      quizzes = quizzes.filter((q) => childQuizIds.has(q.id));
    }

    const quizIds = new Set(quizzes.map((q) => q.id));
    const isStaff = actor.role === 'owner' || actor.role === 'admin' || actor.role === 'teacher';

    const enrichedQuizzes = quizzes.map((q) => {
      const teacherName = db.users.find((u) => u.id === q.teacher_id)?.full_name || 'Teacher';
      const className = q.class_id ? db.classes.find((c) => c.id === q.class_id)?.name || 'Class' : 'All Students';
      const topicName = q.topic_id ? db.topics.find((t) => t.id === q.topic_id)?.name || '' : '';
      const resolvedScope: 'all' | 'class' | 'year_group' | 'selected' =
        q.assignment_scope ||
        (Array.isArray(q.student_ids) && q.student_ids.length > 0
          ? 'selected'
          : q.class_id
            ? 'class'
            : q.target_year_group
              ? 'year_group'
              : 'all');
      const targetLabel =
        resolvedScope === 'selected'
          ? `${q.student_ids?.length || 0} Selected Student(s)`
          : resolvedScope === 'class' && q.class_id
            ? `Class: ${className}`
            : resolvedScope === 'year_group' && q.target_year_group
              ? `Year Group: ${q.target_year_group}`
              : 'All Students';
      const safeQuestions = Array.isArray(q.questions)
        ? q.questions.map((qq) => {
            const matchPairs =
              qq.answer_mode === 'match' && Array.isArray(qq.match_pairs) ? qq.match_pairs : [];
            const matchFields =
              matchPairs.length > 0
                ? {
                    match_left_items: matchPairs.map((p) => p.left),
                    match_right_items: shuffleStrings(matchPairs.map((p) => p.right)),
                  }
                : {};
            return isStaff
              ? { ...qq, ...matchFields }
              : {
                  id: qq.id,
                  prompt: qq.prompt,
                  answer_mode: qq.answer_mode,
                  points: qq.points,
                  ...(qq.mcq_options ? { mcq_options: qq.mcq_options } : {}),
                  ...matchFields,
                  ...(qq.standards?.length ? { standards: qq.standards } : {}),
                  image_url: qq.image_url ?? null,
                  audio_url: qq.audio_url ?? null,
                  audio_name: qq.audio_name ?? null,
                };
          })
        : undefined;
      const baseQuiz = isStaff ? q : { ...q, student_ids: undefined };
      return {
        ...baseQuiz,
        assignment_scope: resolvedScope,
        target_label: targetLabel,
        anti_cheat_enabled: q.anti_cheat_enabled !== false,
        max_tab_switches: q.max_tab_switches ?? null,
        teacher_name: teacherName,
        class_name: className,
        topic_name: topicName,
        ...(isStaff ? { seen_by: getScopedContentViewers(actor, 'quiz', q.id) } : {}),
        ...(safeQuestions ? { questions: safeQuestions } : {}),
      };
    });

    const marks = db.quiz_marks.filter((m) => {
      if (!quizIds.has(m.quiz_id)) return false;
      if (actor.role === 'student') return m.student_id === actor.id;
      if (actor.role === 'parent') return Boolean(actor.child_ids?.includes(m.student_id));
      const st = db.users.find((u) => u.id === m.student_id && u.role === 'student');
      if (actor.role === 'owner') {
        const activeSchoolId = getActiveOwnerSchoolId();
        return !activeSchoolId || Boolean(st && isSameSchool(activeSchoolId, st.school_id));
      }
      return Boolean(st && canAccessStudent(actor, st));
    });

    const submissions = db.quiz_submissions
      .filter((s) => {
        if (!quizIds.has(s.quiz_id)) return false;
        if (actor.role === 'student') return s.student_id === actor.id;
        if (actor.role === 'parent') return Boolean(actor.child_ids?.includes(s.student_id));
        const st = db.users.find((u) => u.id === s.student_id && u.role === 'student');
        if (actor.role === 'owner') {
          const activeSchoolId = getActiveOwnerSchoolId();
          return !activeSchoolId || Boolean(st && isSameSchool(activeSchoolId, st.school_id));
        }
        return Boolean(st && canAccessStudent(actor, st));
      })
      .map((s) => {
        const qz = quizzes.find((x) => x.id === s.quiz_id);
        return {
          ...s,
          student_name: db.users.find((u) => u.id === s.student_id)?.full_name || 'Student',
          ...(actor.role !== 'student'
            ? { integrity_summary: summarizeQuizIntegrityLogs(s.quiz_id, s.student_id, s.integrity_summary) }
            : {}),
          answers: s.answers.map((ans) => {
            const qq = qz?.questions?.find((item) => item.id === ans.question_id);
            return {
              ...ans,
              ...(qq ? { correct_answer: qq.correct_answer } : {}),
            };
          }),
        };
      });

    res.json({ quizzes: enrichedQuizzes, marks, submissions });
  });

  app.post('/api/quizzes', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const title = String(req.body?.title || '').trim();
    const description = req.body?.description ? String(req.body.description).trim() : '';
    const topicId = req.body?.topic_id ? String(req.body.topic_id) : null;
    if (actor.role === 'teacher') {
      const allowedSubjects = getTeacherSubjectIds(actor);
      if (allowedSubjects.size === 0) {
        res.status(403).json({ error: 'You must be assigned to a subject before creating quizzes.' });
        return;
      }
      if (topicId && !canTeacherAccessTopic(actor, topicId)) {
        res.status(403).json({ error: 'Teachers can only create quizzes for topics in their assigned subject.' });
        return;
      }
    }

    const assignment = resolveQuizAssignmentInput(actor, req.body || {});
    if (!assignment.ok) {
      res.status(assignment.status).json({ error: assignment.error });
      return;
    }

    const validated = sanitizeAndValidateQuizQuestions(req.body?.questions, actor, topicId);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const hasInteractiveQuestions = validated.questions.length > 0;
    const computedMax = hasInteractiveQuestions
      ? Math.round(validated.questions.reduce((sum, qq) => sum + qq.points, 0) * 10) / 10
      : Number(req.body?.max_mark);

    if (!title || !(computedMax > 0)) {
      res.status(400).json({ error: 'Quiz title and positive max mark are required.' });
      return;
    }

    const rawTimeLimitInput = req.body?.time_limit_min;
    const timeLimitNum =
      rawTimeLimitInput !== undefined && rawTimeLimitInput !== null && rawTimeLimitInput !== ''
        ? Number(rawTimeLimitInput)
        : null;
    const rawMaxTabSwitches = req.body?.max_tab_switches;
    const maxTabSwitchesNum =
      rawMaxTabSwitches !== undefined && rawMaxTabSwitches !== null && rawMaxTabSwitches !== ''
        ? Number(rawMaxTabSwitches)
        : null;
    const quiz = {
      id: `qz-${crypto.randomUUID()}`,
      teacher_id: actor.id,
      school_id: resolveCreateSchoolId(actor, req.body?.school_id, assignment.school_id_hint),
      title,
      ...(description ? { description } : {}),
      max_mark: computedMax,
      quiz_date: String(req.body?.quiz_date || new Date().toISOString().slice(0, 10)),
      assignment_scope: assignment.assignment_scope,
      class_id: assignment.class_id,
      target_year_group: assignment.target_year_group,
      ...(assignment.student_ids ? { student_ids: assignment.student_ids } : {}),
      topic_id: topicId,
      published: hasInteractiveQuestions ? req.body?.published !== false : false,
      time_limit_min: timeLimitNum !== null && Number.isFinite(timeLimitNum) && timeLimitNum > 0 ? Math.min(180, Math.round(timeLimitNum)) : null,
      anti_cheat_enabled: req.body?.anti_cheat_enabled !== false,
      max_tab_switches:
        maxTabSwitchesNum !== null && Number.isFinite(maxTabSwitchesNum) && maxTabSwitchesNum > 0
          ? Math.max(1, Math.min(20, Math.round(maxTabSwitchesNum)))
          : null,
      ...(hasInteractiveQuestions ? { questions: validated.questions } : {}),
      created_at: new Date().toISOString(),
    };
    db.quizzes.unshift(quiz);
    saveDb();
    broadcastEvent('quizzes:updated', { quiz_id: quiz.id });
    res.json({ quiz });
  });

  app.put('/api/quizzes/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const quiz = db.quizzes.find((q) => q.id === req.params.id);
    if (!quiz) {
      res.status(404).json({ error: 'Quiz not found.' });
      return;
    }
    if (actor.role !== 'owner' && !isSameSchool(actor.school_id, getQuizSchoolId(quiz))) {
      res.status(403).json({ error: 'You can only manage quizzes in your school.' });
      return;
    }
    if (actor.role === 'teacher' && quiz.teacher_id !== actor.id) {
      res.status(403).json({ error: 'You can view staff quizzes, but can only edit your own.' });
      return;
    }

    const title = req.body?.title !== undefined ? String(req.body.title).trim() : quiz.title;
    const description =
      req.body?.description !== undefined ? String(req.body.description || '').trim() : quiz.description || '';
    const topicId =
      req.body?.topic_id !== undefined ? (req.body.topic_id ? String(req.body.topic_id) : null) : quiz.topic_id ?? null;

    if (actor.role === 'teacher' && topicId && !canTeacherAccessTopic(actor, topicId)) {
      res.status(403).json({ error: 'Teachers can only assign topics within their assigned subject.' });
      return;
    }

    const assignment = resolveQuizAssignmentInput(actor, req.body || {}, quiz);
    if (!assignment.ok) {
      res.status(assignment.status).json({ error: assignment.error });
      return;
    }

    const validated =
      req.body?.questions !== undefined
        ? sanitizeAndValidateQuizQuestions(req.body.questions, actor, topicId)
        : { ok: true as const, questions: quiz.questions || [] };
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const hasInteractiveQuestions = validated.questions.length > 0;
    const computedMax = hasInteractiveQuestions
      ? Math.round(validated.questions.reduce((sum, qq) => sum + qq.points, 0) * 10) / 10
      : req.body?.max_mark !== undefined
        ? Number(req.body.max_mark)
        : quiz.max_mark;

    if (!title || !(computedMax > 0)) {
      res.status(400).json({ error: 'Quiz title and positive max mark are required.' });
      return;
    }

    quiz.title = title;
    quiz.description = description || undefined;
    quiz.topic_id = topicId;
    quiz.assignment_scope = assignment.assignment_scope;
    quiz.class_id = assignment.class_id;
    quiz.target_year_group = assignment.target_year_group;
    if (assignment.student_ids) {
      quiz.student_ids = assignment.student_ids;
    } else {
      delete quiz.student_ids;
    }
    if (!quiz.school_id && actor.school_id) quiz.school_id = actor.school_id;
    quiz.quiz_date = req.body?.quiz_date ? String(req.body.quiz_date) : quiz.quiz_date;
    quiz.max_mark = computedMax;
    quiz.published =
      req.body?.published !== undefined ? Boolean(req.body.published) : Boolean(quiz.published);
    if (req.body?.time_limit_min !== undefined) {
      if (req.body.time_limit_min === null || req.body.time_limit_min === '') {
        quiz.time_limit_min = null;
      } else {
        const tl = Number(req.body.time_limit_min);
        quiz.time_limit_min = Number.isFinite(tl) && tl > 0 ? Math.min(180, Math.round(tl)) : null;
      }
    }
    if (req.body?.anti_cheat_enabled !== undefined) {
      quiz.anti_cheat_enabled = Boolean(req.body.anti_cheat_enabled);
    }
    if (req.body?.max_tab_switches !== undefined) {
      if (req.body.max_tab_switches === null || req.body.max_tab_switches === '') {
        quiz.max_tab_switches = null;
      } else {
        const mts = Number(req.body.max_tab_switches);
        quiz.max_tab_switches = Number.isFinite(mts) && mts > 0 ? Math.max(1, Math.min(20, Math.round(mts))) : null;
      }
    }
    quiz.questions = hasInteractiveQuestions ? validated.questions : undefined;

    saveDb();
    broadcastEvent('quizzes:updated', { quiz_id: quiz.id });
    res.json({ quiz });
  });

  app.delete('/api/quizzes/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const quiz = db.quizzes.find((q) => q.id === req.params.id);
    if (!quiz) {
      res.status(404).json({ error: 'Quiz not found.' });
      return;
    }
    if (actor.role !== 'owner' && !isSameSchool(actor.school_id, getQuizSchoolId(quiz))) {
      res.status(403).json({ error: 'You can only manage quizzes in your school.' });
      return;
    }
    if (actor.role === 'teacher' && quiz.teacher_id !== actor.id) {
      res.status(403).json({ error: 'You can view staff quizzes, but can only delete your own.' });
      return;
    }
    db.quizzes = db.quizzes.filter((q) => q.id !== req.params.id);
    db.quiz_marks = db.quiz_marks.filter((m) => m.quiz_id !== req.params.id);
    db.quiz_submissions = db.quiz_submissions.filter((s) => s.quiz_id !== req.params.id);
    db.quiz_integrity_logs = db.quiz_integrity_logs.filter((l) => l.quiz_id !== req.params.id);
    saveDb();
    broadcastEvent('quizzes:updated', { quiz_id: req.params.id });
    res.json({ ok: true });
  });

  app.post('/api/quizzes/:id/integrity-event', requireAuth, requireRole('student'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const quiz = db.quizzes.find((q) => q.id === req.params.id);
    if (!quiz || !canStudentAccessQuiz(actor, quiz)) {
      res.status(404).json({ error: 'Quiz is not available.' });
      return;
    }
    const existingSub = db.quiz_submissions.find(
      (s) => s.quiz_id === quiz.id && s.student_id === actor.id,
    );
    if (existingSub) {
      res.json({ ok: true, already_submitted: true, should_auto_submit: false });
      return;
    }
    const allowedEvents = new Set([
      'tab_switch',
      'window_blur',
      'copy_attempt',
      'paste_attempt',
      'shortcut_attempt',
      'right_click',
      'print_attempt',
    ]);
    const rawType = String(req.body?.event_type || '').trim();
    if (!allowedEvents.has(rawType)) {
      res.status(400).json({ error: 'Invalid integrity event type.' });
      return;
    }
    const eventType = rawType as StoredDatabase['quiz_integrity_logs'][number]['event_type'];
    const detail = req.body?.detail ? String(req.body.detail).slice(0, 180) : undefined;
    const studentLogsCount = db.quiz_integrity_logs.filter(
      (l) => l.quiz_id === quiz.id && l.student_id === actor.id,
    ).length;
    if (studentLogsCount < 100) {
      db.quiz_integrity_logs.push({
        id: `qil-${crypto.randomUUID()}`,
        quiz_id: quiz.id,
        student_id: actor.id,
        school_id: actor.school_id ?? null,
        event_type: eventType,
        ...(detail ? { detail } : {}),
        created_at: new Date().toISOString(),
      });
      if (db.quiz_integrity_logs.length > 5000) {
        db.quiz_integrity_logs = db.quiz_integrity_logs.slice(-5000);
      }
      saveDb();
    }
    const summary = summarizeQuizIntegrityLogs(quiz.id, actor.id);
    const maxTabs = quiz.max_tab_switches ?? null;
    const shouldAutoSubmit = Boolean(
      quiz.anti_cheat_enabled !== false &&
        maxTabs &&
        maxTabs > 0 &&
        summary.tab_switches >= maxTabs,
    );
    if (eventType === 'tab_switch' || eventType === 'copy_attempt' || eventType === 'paste_attempt') {
      broadcastEvent('quizzes:updated', { quiz_id: quiz.id, student_id: actor.id, integrity_flag: true });
    }
    res.json({ ok: true, summary, should_auto_submit: shouldAutoSubmit });
  });

  app.post('/api/quizzes/:id/submit', requireAuth, requireRole('student'), async (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const quiz = db.quizzes.find((q) => q.id === req.params.id);
    if (!quiz || !canStudentAccessQuiz(actor, quiz)) {
      res.status(404).json({ error: 'Quiz is not available.' });
      return;
    }
    const existingSub = db.quiz_submissions.find(
      (s) => s.quiz_id === quiz.id && s.student_id === actor.id,
    );
    if (existingSub) {
      res.status(400).json({ error: 'You have already submitted this quiz.' });
      return;
    }

    const answerMap = (req.body?.answers && typeof req.body.answers === 'object' ? req.body.answers : {}) as Record<
      string,
      unknown
    >;
    const quizTopic = quiz.topic_id ? db.topics.find((t) => t.id === quiz.topic_id) : null;
    const quizSubject = quizTopic ? db.subjects.find((s) => s.id === quizTopic.subject_id) : null;

    const gradedAnswers: Array<{
      question_id: string;
      answer: string;
      is_correct: boolean;
      points_awarded: number;
      max_points: number;
      correct_answer?: string;
      ai_feedback?: string;
    }> = [];

    for (const qq of quiz.questions || []) {
      const submitted = String(answerMap[qq.id] ?? '').trim();
      let isCorrect = false;
      let pointsAwarded = 0;
      let displaySubmitted = submitted;
      let aiFeedback = '';

      if (submitted) {
        if (qq.answer_mode === 'match') {
          const pairs = qq.match_pairs || [];
          const matchRes = evaluateMatchAnswer(pairs, submitted);
          isCorrect = matchRes.isCorrect;
          pointsAwarded =
            matchRes.totalPairs > 0
              ? Math.round((matchRes.matchedCount / matchRes.totalPairs) * qq.points * 10) / 10
              : 0;
          displaySubmitted = formatMatchSubmission(pairs, submitted);
          aiFeedback = `${matchRes.matchedCount} of ${matchRes.totalPairs} pairs matched`;
        } else if (qq.answer_mode === 'mcq') {
          isCorrect = checkMcqAnswer(qq.correct_answer, submitted);
          pointsAwarded = isCorrect ? qq.points : 0;
        } else if (qq.answer_mode === 'short') {
          const accepted = qq.correct_answer
            .split(',')
            .map((v) => v.trim())
            .filter(Boolean);
          const groups = [{ values: accepted.length > 0 ? accepted : [qq.correct_answer] }];
          isCorrect = checkAnswerGroups(groups, submitted);
          if (!isCorrect) {
            const subNum = parseNumericOrWordValue(submitted);
            const allExpectedNum = groups[0].values.every((v) => parseNumericOrWordValue(v) !== null);
            if (!(subNum !== null && allExpectedNum)) {
              const reqLang: 'ar' | 'en' | undefined =
                req.body?.language === 'ar' ||
                String(req.headers['accept-language'] || '').toLowerCase().startsWith('ar')
                  ? 'ar'
                  : req.body?.language === 'en'
                    ? 'en'
                    : undefined;
              const aiRes = await checkSemanticAnswerWithAi({
                questionTitle: qq.prompt,
                subjectName: quizSubject?.name,
                answerMode: 'short',
                answerGroups: groups,
                submittedRaw: submitted,
                language: reqLang,
              });
              isCorrect = aiRes.equivalent;
              aiFeedback = aiRes.feedback;
            }
          }
          pointsAwarded = isCorrect ? qq.points : 0;
        } else {
          const reqLang: 'ar' | 'en' | undefined =
            req.body?.language === 'ar' ||
            String(req.headers['accept-language'] || '').toLowerCase().startsWith('ar')
              ? 'ar'
              : req.body?.language === 'en'
                ? 'en'
                : undefined;
          const aiRes = await checkSemanticAnswerWithAi({
            questionTitle: qq.prompt,
            subjectName: quizSubject?.name,
            answerMode: 'explanation',
            answerGroups: [{ values: [qq.correct_answer] }],
            submittedRaw: submitted,
            language: reqLang,
          });
          isCorrect = aiRes.equivalent;
          const isArExplanation =
            reqLang === 'ar' ||
            containsArabicText(qq.prompt) ||
            containsArabicText(submitted) ||
            containsArabicText(quizSubject?.name);
          aiFeedback = aiRes.unavailable
            ? isArExplanation
              ? 'خدمة التحقق بالذكاء الاصطناعي مشغولة الآن — يمكن لمعلمك مراجعة الإجابة.'
              : 'AI meaning check was busy — your teacher can review this explanation.'
            : aiRes.feedback;
          pointsAwarded = isCorrect ? qq.points : 0;
        }
      }

      gradedAnswers.push({
        question_id: qq.id,
        answer: displaySubmitted,
        is_correct: isCorrect,
        points_awarded: pointsAwarded,
        max_points: qq.points,
        correct_answer: qq.correct_answer,
        ...(aiFeedback ? { ai_feedback: aiFeedback } : {}),
      });
    }

    const totalScore = Math.round(gradedAnswers.reduce((sum, a) => sum + a.points_awarded, 0) * 10) / 10;
    const now = new Date().toISOString();
    const autoLocked = Boolean(req.body?.auto_locked);
    const autoLockReason = req.body?.auto_lock_reason ? String(req.body.auto_lock_reason).slice(0, 180) : null;
    const integritySummary = summarizeQuizIntegrityLogs(quiz.id, actor.id, {
      auto_locked: autoLocked,
      auto_lock_reason: autoLockReason,
    });
    const submissionRecord = {
      id: `qsub-${crypto.randomUUID()}`,
      quiz_id: quiz.id,
      student_id: actor.id,
      answers: gradedAnswers.map(({ correct_answer: _ca, ...rest }) => rest),
      total_score: totalScore,
      max_mark: quiz.max_mark,
      integrity_summary: integritySummary,
      submitted_at: now,
    };
    db.quiz_submissions.unshift(submissionRecord);

    const existingMark = db.quiz_marks.find((m) => m.quiz_id === quiz.id && m.student_id === actor.id);
    const defaultNote = autoLocked
      ? `Auto-submitted (${autoLockReason || 'tab-switch limit reached'})`
      : 'Online quiz auto-graded';
    if (existingMark) {
      existingMark.mark = totalScore;
      existingMark.note = autoLocked ? defaultNote : existingMark.note || defaultNote;
      existingMark.updated_at = now;
    } else {
      db.quiz_marks.push({
        id: `qm-${crypto.randomUUID()}`,
        quiz_id: quiz.id,
        student_id: actor.id,
        mark: totalScore,
        note: defaultNote,
        ai_feedback: null,
        updated_at: now,
      });
    }

    if (actor.role === 'student' && !req.isReadOnlyView) {
      upsertContentView(actor, 'quiz', quiz.id);
    }
    saveDb();
    broadcastEvent('quizzes:updated', { quiz_id: quiz.id, student_id: actor.id });
    if (actor.role === 'student' && !req.isReadOnlyView) {
      broadcastEvent(
        'content:seen',
        { content_type: 'quiz', content_id: quiz.id, viewer_id: actor.id },
        (u) => u.role === 'owner' || u.role === 'admin' || (u.role === 'teacher' && isSameSchool(u.school_id, actor.school_id)),
      );
      const parents = findParentsForStudent(actor.id);
      const pct = quiz.max_mark > 0 ? Math.round((totalScore / quiz.max_mark) * 100) : 0;
      const isArQuiz =
        req.body?.language === 'ar' ||
        containsArabicText(quiz.title) ||
        containsArabicText(quizSubject?.name);
      const qTitle = isArQuiz ? 'نتيجة اختبار جديدة' : 'Quiz Score Update';
      const qBody = isArQuiz
        ? `أنهى الطالب/ة ${actor.full_name} اختبار "${quiz.title}"${quizSubject ? ` (${quizSubject.name})` : ''} وحصل على ${totalScore} / ${quiz.max_mark} (${pct}%).`
        : `${actor.full_name} completed "${quiz.title}"${quizSubject ? ` (${quizSubject.name})` : ''} and scored ${totalScore}/${quiz.max_mark} (${pct}%).`;
      const pushTargets = [...parents.map((p) => p.id), ...(quiz.teacher_id && quiz.teacher_id !== actor.id ? [quiz.teacher_id] : [])];
      if (pushTargets.length > 0) {
        void sendDevicePushToUsers(pushTargets, {
          title: qTitle,
          body: qBody,
          tag: `quiz-sub-${quiz.id}-${actor.id}`,
          dir: isArQuiz ? 'rtl' : 'ltr',
        });
      }
    }
    res.json({
      submission: {
        ...submissionRecord,
        student_name: actor.full_name,
        answers: gradedAnswers,
      },
    });
  });

  app.patch('/api/quizzes/:id/submissions/:subId', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const quiz = db.quizzes.find((q) => q.id === req.params.id);
    const sub = db.quiz_submissions.find((s) => s.id === req.params.subId && s.quiz_id === req.params.id);
    if (!quiz || !sub) {
      res.status(404).json({ error: 'Submission not found.' });
      return;
    }
    if (actor.role !== 'owner' && !isSameSchool(actor.school_id, getQuizSchoolId(quiz))) {
      res.status(403).json({ error: 'You can only manage quiz submissions in your school.' });
      return;
    }
    if (actor.role === 'teacher' && quiz.teacher_id !== actor.id) {
      res.status(403).json({ error: 'You can only update grades on your own quizzes.' });
      return;
    }
    const subStudent = db.users.find((u) => u.id === sub.student_id && u.role === 'student');
    if (subStudent && !canAccessStudent(actor, subStudent)) {
      res.status(403).json({ error: 'You can only grade submissions for your assigned students.' });
      return;
    }

    const updates = Array.isArray(req.body?.answers) ? req.body.answers : [];
    for (const upd of updates) {
      const target = sub.answers.find((a) => a.question_id === String(upd.question_id || ''));
      if (!target) continue;
      if (upd.points_awarded !== undefined) {
        const pts = Math.max(0, Math.min(target.max_points, Number(upd.points_awarded) || 0));
        target.points_awarded = pts;
        target.is_correct = pts >= target.max_points;
      }
      if (upd.is_correct !== undefined && upd.points_awarded === undefined) {
        target.is_correct = Boolean(upd.is_correct);
        target.points_awarded = target.is_correct ? target.max_points : 0;
      }
      if (upd.ai_feedback !== undefined) {
        target.ai_feedback = String(upd.ai_feedback || '').trim() || undefined;
      }
    }

    sub.total_score = Math.round(sub.answers.reduce((sum, a) => sum + a.points_awarded, 0) * 10) / 10;
    const now = new Date().toISOString();
    const markRec = db.quiz_marks.find((m) => m.quiz_id === quiz.id && m.student_id === sub.student_id);
    if (markRec) {
      markRec.mark = sub.total_score;
      markRec.updated_at = now;
    } else {
      db.quiz_marks.push({
        id: `qm-${crypto.randomUUID()}`,
        quiz_id: quiz.id,
        student_id: sub.student_id,
        mark: sub.total_score,
        note: 'Teacher reviewed online quiz',
        ai_feedback: null,
        updated_at: now,
      });
    }
    saveDb();
    broadcastEvent('quizzes:updated', { quiz_id: quiz.id, student_id: sub.student_id });
    res.json({ submission: sub });
  });

  app.delete('/api/quizzes/:id/submissions/:subId', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const quiz = db.quizzes.find((q) => q.id === req.params.id);
    const sub = db.quiz_submissions.find((s) => s.id === req.params.subId && s.quiz_id === req.params.id);
    if (!quiz || !sub) {
      res.status(404).json({ error: 'Submission not found.' });
      return;
    }
    if (actor.role !== 'owner' && !isSameSchool(actor.school_id, getQuizSchoolId(quiz))) {
      res.status(403).json({ error: 'You can only manage quiz submissions in your school.' });
      return;
    }
    if (actor.role === 'teacher' && quiz.teacher_id !== actor.id) {
      res.status(403).json({ error: 'You can only reset submissions on your own quizzes.' });
      return;
    }
    const subStudent = db.users.find((u) => u.id === sub.student_id && u.role === 'student');
    if (subStudent && !canAccessStudent(actor, subStudent)) {
      res.status(403).json({ error: 'You can only reset submissions for your assigned students.' });
      return;
    }
    db.quiz_submissions = db.quiz_submissions.filter((s) => s.id !== sub.id);
    db.quiz_marks = db.quiz_marks.filter((m) => !(m.quiz_id === quiz.id && m.student_id === sub.student_id));
    db.quiz_integrity_logs = db.quiz_integrity_logs.filter(
      (l) => !(l.quiz_id === quiz.id && l.student_id === sub.student_id),
    );
    saveDb();
    broadcastEvent('quizzes:updated', { quiz_id: quiz.id, student_id: sub.student_id });
    res.json({ ok: true });
  });

  app.post('/api/quizzes/:id/marks', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const quiz = db.quizzes.find((q) => q.id === req.params.id);
    if (!quiz) {
      res.status(404).json({ error: 'Quiz not found.' });
      return;
    }
    if (actor.role !== 'owner' && !isSameSchool(actor.school_id, getQuizSchoolId(quiz))) {
      res.status(403).json({ error: 'You can only manage quiz marks in your school.' });
      return;
    }
    if (actor.role === 'teacher' && quiz.teacher_id !== actor.id) {
      res.status(403).json({ error: 'You can view staff quiz marks, but can only edit marks for your own quizzes.' });
      return;
    }
    const marks = Array.isArray(req.body?.marks) ? req.body.marks : [];
    const now = new Date().toISOString();
    for (const item of marks) {
      const studentId = String(item.student_id || '');
      const st = db.users.find((u) => u.id === studentId && u.role === 'student');
      if (!st || !canAccessStudent(actor, st)) continue;
      const rawMark = item.mark === '' || item.mark === null || item.mark === undefined ? null : Number(item.mark);
      if (rawMark !== null && (Number.isNaN(rawMark) || rawMark < 0 || rawMark > quiz.max_mark)) {
        continue;
      }
      const existing = db.quiz_marks.find((m) => m.quiz_id === quiz.id && m.student_id === studentId);
      const cleanNote = item.note ? String(item.note).trim() : null;
      if (existing) {
        if (req.isAddOnlyStaffView) {
          if (existing.mark !== rawMark || (existing.note ?? null) !== cleanNote) {
            res.status(403).json({
              error: 'Add-only staff view: existing quiz marks cannot be edited.',
            });
            return;
          }
          continue;
        }
        existing.mark = rawMark;
        existing.note = cleanNote;
        existing.ai_feedback = item.ai_feedback ? String(item.ai_feedback).trim() : existing.ai_feedback ?? null;
        existing.updated_at = now;
      } else {
        db.quiz_marks.push({
          id: `qm-${crypto.randomUUID()}`,
          quiz_id: quiz.id,
          student_id: studentId,
          mark: rawMark,
          note: item.note ? String(item.note).trim() : null,
          ai_feedback: item.ai_feedback ? String(item.ai_feedback).trim() : null,
          updated_at: now,
        });
      }
    }
    saveDb();

    const quizTopic = quiz.topic_id ? db.topics.find((t) => t.id === quiz.topic_id) : null;
    const quizSub = quizTopic ? db.subjects.find((s) => s.id === quizTopic.subject_id) : null;
    const quizSchool = db.schools.find((s) => s.id === getQuizSchoolId(quiz));
    const isArMark =
      req.body?.language === 'ar' ||
      containsArabicText(quiz.title) ||
      containsArabicText(quizSub?.name);
    for (const item of marks) {
      const studentId = String(item.student_id || '');
      const st = db.users.find((u) => u.id === studentId && u.role === 'student');
      if (!st || !canAccessStudent(actor, st)) continue;
      const rawMark = item.mark === '' || item.mark === null || item.mark === undefined ? null : Number(item.mark);
      if (rawMark === null || Number.isNaN(rawMark) || rawMark < 0 || rawMark > quiz.max_mark) continue;
      const parents = findParentsForStudent(st.id);
      const pct = quiz.max_mark > 0 ? Math.round((rawMark / quiz.max_mark) * 100) : 0;
      const cleanNote = item.note ? String(item.note).trim() : '';
      const markTitle = isArMark ? 'تحديث درجة اختبار' : 'Quiz Mark Published';
      const markBody = isArMark
        ? `درجة الطالب/ة ${st.full_name} في "${quiz.title}"${quizSub ? ` (${quizSub.name})` : ''}: ${rawMark} / ${quiz.max_mark} (${pct}%)${cleanNote ? ` — ملاحظة: ${cleanNote}` : ''}.`
        : `${st.full_name} scored ${rawMark}/${quiz.max_mark} (${pct}%) on "${quiz.title}"${quizSub ? ` (${quizSub.name})` : ''}${cleanNote ? ` — Note: ${cleanNote}` : ''}.`;
      void sendDevicePushToUsers([st.id, ...parents.map((p) => p.id)], {
        title: markTitle,
        body: markBody,
        tag: `quiz-mark-${quiz.id}-${st.id}`,
        dir: isArMark ? 'rtl' : 'ltr',
      });
    }

    res.json({ ok: true });
  });

  // --- DATED STUDENT NOTES & CUSTOM CRITERIA MARKS ---
  app.get('/api/student-notes', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const studentIdFilter = req.query.student_id ? String(req.query.student_id) : null;
    const notes = db.student_notes
      .filter((n) => {
        if (studentIdFilter && n.student_id !== studentIdFilter) return false;
        const student = db.users.find((u) => u.id === n.student_id && u.role === 'student');
        return student ? canAccessStudent(actor, student) : false;
      })
      .map((n) => ({
        ...n,
        teacher_name: db.users.find((u) => u.id === n.teacher_id)?.full_name || 'Teacher',
      }))
      .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
    res.json({ notes });
  });

  app.post('/api/student-notes', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const studentId = String(req.body?.student_id || '');
    const date = String(req.body?.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const category = String(req.body?.category || 'General').trim() || 'General';
    const noteText = String(req.body?.note || '').trim();
    const student = db.users.find((u) => u.id === studentId && u.role === 'student');
    if (!student || !canAccessStudent(actor, student)) {
      res.status(404).json({ error: 'Accessible student not found.' });
      return;
    }
    if (!noteText) {
      res.status(400).json({ error: 'Note text is required.' });
      return;
    }
    const created = {
      id: `sn-${crypto.randomUUID()}`,
      student_id: student.id,
      teacher_id: actor.id,
      date,
      category,
      note: noteText,
      created_at: new Date().toISOString(),
    };
    db.student_notes.unshift(created);
    saveDb();
    res.json({ note: { ...created, teacher_name: actor.full_name } });
  });

  app.delete('/api/student-notes/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const item = db.student_notes.find((n) => n.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Note not found.' });
      return;
    }
    const student = db.users.find((u) => u.id === item.student_id && u.role === 'student');
    if (actor.role !== 'owner' && student && !canAccessStudent(actor, student)) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    if (actor.role === 'teacher' && item.teacher_id !== actor.id) {
      res.status(403).json({ error: 'You can view staff student notes, but can only delete your own.' });
      return;
    }
    db.student_notes = db.student_notes.filter((n) => n.id !== item.id);
    saveDb();
    res.json({ ok: true });
  });

  app.get('/api/student-evaluations', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const studentIdFilter = req.query.student_id ? String(req.query.student_id) : null;
    const evaluations = db.student_evaluations
      .filter((ev) => {
        if (studentIdFilter && ev.student_id !== studentIdFilter) return false;
        const student = db.users.find((u) => u.id === ev.student_id && u.role === 'student');
        return student ? canAccessStudent(actor, student) : false;
      })
      .map((ev) => ({
        ...ev,
        teacher_name: db.users.find((u) => u.id === ev.teacher_id)?.full_name || 'Teacher',
      }))
      .sort((a, b) => b.date.localeCompare(a.date) || b.updated_at.localeCompare(a.updated_at));
    res.json({ evaluations });
  });

  app.post('/api/student-evaluations', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const entries = Array.isArray(req.body?.entries)
      ? req.body.entries
      : [
          {
            student_id: req.body?.student_id,
            criterion: req.body?.criterion,
            score: req.body?.score,
            max_score: req.body?.max_score,
            date: req.body?.date,
            note: req.body?.note,
          },
        ];
    const now = new Date().toISOString();
    const saved: unknown[] = [];

    for (const raw of entries) {
      const studentId = String(raw.student_id || '');
      const criterion = String(raw.criterion || '').trim();
      const maxScore = Number(raw.max_score);
      const score = Number(raw.score);
      const date = String(raw.date || now.slice(0, 10)).slice(0, 10);
      const note = raw.note ? String(raw.note).trim() : '';

      const student = db.users.find((u) => u.id === studentId && u.role === 'student');
      if (!student || !canAccessStudent(actor, student)) continue;
      if (!criterion || !(maxScore > 0) || Number.isNaN(score) || score < 0 || score > maxScore) continue;

      const existing = db.student_evaluations.find(
        (ev) =>
          ev.student_id === studentId &&
          ev.criterion.toLowerCase() === criterion.toLowerCase() &&
          ev.date === date,
      );
      if (existing) {
        if (req.isAddOnlyStaffView) {
          res.status(403).json({
            error: 'Add-only staff view: editing existing evaluation marks is disabled.',
          });
          return;
        }
        existing.score = score;
        existing.max_score = maxScore;
        existing.criterion = criterion;
        existing.teacher_id = actor.id;
        existing.note = note || existing.note;
        existing.updated_at = now;
        saved.push({ ...existing, teacher_name: actor.full_name });
      } else {
        const created = {
          id: `sev-${crypto.randomUUID()}`,
          student_id: studentId,
          teacher_id: actor.id,
          criterion,
          score,
          max_score: maxScore,
          date,
          note,
          updated_at: now,
        };
        db.student_evaluations.unshift(created);
        saved.push({ ...created, teacher_name: actor.full_name });
      }
    }

    if (saved.length === 0) {
      res.status(400).json({ error: 'Provide at least one valid student score within 0 to max mark.' });
      return;
    }
    saveDb();
    res.json({ saved });
  });

  app.delete('/api/student-evaluations/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const item = db.student_evaluations.find((ev) => ev.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Evaluation entry not found.' });
      return;
    }
    const student = db.users.find((u) => u.id === item.student_id && u.role === 'student');
    if (actor.role !== 'owner' && student && !canAccessStudent(actor, student)) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    if (actor.role === 'teacher' && item.teacher_id !== actor.id) {
      res.status(403).json({ error: 'You can view staff criteria entries, but can only delete your own.' });
      return;
    }
    db.student_evaluations = db.student_evaluations.filter((ev) => ev.id !== item.id);
    saveDb();
    res.json({ ok: true });
  });

  // --- REPORTS & DIAGNOSTICS ---
  app.get('/api/reports/class-diagnostics', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const students = db.users.filter((u) => u.role === 'student' && canAccessStudent(actor, u));

    const allowedSubjectIds = actor.role === 'teacher' ? getTeacherSubjectIds(actor) : null;
    const rows = students.map((s) => {
      const rep = computeStudentReport(s, allowedSubjectIds);
      const qPcts = rep.quizzes.map((q) => q.pct);
      return {
        student_id: s.id,
        full_name: s.full_name,
        username: s.username,
        class_name: rep.student.class_name,
        score: s.score,
        questions_solved: s.questions_solved,
        attempts: rep.totals.attempts,
        correct_attempts: rep.totals.correct,
        last_active: rep.totals.last_active,
        quiz_avg_pct: qPcts.length ? qPcts.reduce((a, b) => a + b, 0) / qPcts.length : null,
        quiz_count: qPcts.length,
        attendance_rate: rep.attendance.rate,
        evaluation_avg_pct: rep.evaluation_summary.avg_pct,
        notes_count: rep.notes.length,
      };
    });

    const studentIds = new Set(students.map((s) => s.id));
    const diagTopicsSource = allowedSubjectIds
      ? db.topics.filter((t) => allowedSubjectIds.has(t.subject_id))
      : db.topics;
    const classTopics = diagTopicsSource
      .map((topic) => {
        const qIds = new Set(db.questions.filter((q) => q.topic_id === topic.id).map((q) => q.id));
        const att = db.attempts.filter((a) => studentIds.has(a.student_id) && qIds.has(a.question_id));
        if (att.length === 0) return null;
        return {
          topic_id: topic.id,
          topic_name: topic.name,
          icon: topic.icon,
          attempts: att.length,
          correct_attempts: att.filter((a) => a.is_correct).length,
          students_attempted: new Set(att.map((a) => a.student_id)).size,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    res.json({ students: rows, topics: classTopics });
  });

  app.get('/api/reports/student/:studentId', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const student = db.users.find((u) => u.id === req.params.studentId && u.role === 'student');
    if (!student) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    if (!canAccessStudent(actor, student)) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    const studentScope = getStudentAllowedSubjectIds(student);
    let allowedSubjectIds: Set<string> | null =
      actor.role === 'teacher' ? getTeacherSubjectIds(actor) : null;
    if (studentScope.hasScope) {
      if (allowedSubjectIds) {
        allowedSubjectIds = new Set(
          Array.from(allowedSubjectIds).filter((sid) => studentScope.subjectIds.has(sid)),
        );
      } else {
        allowedSubjectIds = studentScope.subjectIds;
      }
    }
    res.json({ report: computeStudentReport(student, allowedSubjectIds) });
  });

  // --- AI ENDPOINTS (SERVER-SIDE GEMINI) ---
  const MAX_AI_CACHE_ENTRIES = 400;

  function setAiCacheEntry(key: string, payload: object, schoolId?: string | null): string {
    const db = getDb();
    if (!db.ai_cache || typeof db.ai_cache !== 'object') {
      db.ai_cache = {};
    }
    const nowIso = new Date().toISOString();
    db.ai_cache[key] = {
      payload: { ...(payload as Record<string, unknown>) },
      updated_at: nowIso,
      school_id: schoolId ?? null,
    };
    const keys = Object.keys(db.ai_cache);
    if (keys.length > MAX_AI_CACHE_ENTRIES) {
      keys
        .sort((a, b) => String(db.ai_cache?.[a]?.updated_at || '').localeCompare(String(db.ai_cache?.[b]?.updated_at || '')))
        .slice(0, keys.length - MAX_AI_CACHE_ENTRIES)
        .forEach((oldKey) => {
          delete db.ai_cache![oldKey];
        });
    }
    saveDb();
    return nowIso;
  }

  function getAiCacheEntry<T extends Record<string, unknown>>(
    key: string,
  ): { payload: T; updated_at: string } | null {
    const db = getDb();
    const hit = db.ai_cache?.[key];
    if (!hit || !hit.payload || typeof hit.payload !== 'object') return null;
    return { payload: hit.payload as T, updated_at: hit.updated_at };
  }

  function hashCacheKeyPart(raw: string): string {
    return crypto.createHash('sha1').update(raw).digest('hex').slice(0, 16);
  }

  app.post('/api/ai/hint', requireAuth, async (req: AuthedRequest, res: Response) => {
    let cacheKey: string | null = null;
    try {
      const db = getDb();
      const actor = req.authUser!;
      const questionId = String(req.body?.question_id || '');
      const q = db.questions.find((x) => x.id === questionId);
      if (!q) {
        res.status(404).json({ error: 'Question not found.' });
        return;
      }
      if (actor.role === 'student') {
        if (!canStudentAccessQuestion(actor, q)) {
          res.status(403).json({ error: 'You only have access to questions provided or assigned by your teacher.' });
          return;
        }
      } else if (actor.role === 'teacher' && !canTeacherAccessTopic(actor, q.topic_id) && !hasTeacherQuestionShare(actor.id, q.id)) {
        res.status(403).json({ error: 'Teachers only have access to questions in their assigned subjects.' });
        return;
      }
      const topic = db.topics.find((t) => t.id === q.topic_id);
      const subject = db.subjects.find((s) => s.id === topic?.subject_id);
      const reqLang: 'ar' | 'en' | undefined =
        req.body?.language === 'ar' ||
        String(req.headers['accept-language'] || '').toLowerCase().startsWith('ar')
          ? 'ar'
          : req.body?.language === 'en'
            ? 'en'
            : undefined;
      const hintLevel = Math.max(1, Math.min(3, Number(req.body?.hint_level) || 1));
      cacheKey = `hint:${q.id}:${hintLevel}:${reqLang || 'auto'}`;
      const result = await generateStudentHint({
        questionTitle: q.title,
        stage: q.stage,
        subjectName: subject?.name || 'School Subject',
        topicName: topic?.name || 'General',
        slotPrompts: extractSlotPrompts(q.answer_groups),
        studentAttempt: req.body?.student_attempt ? String(req.body.student_attempt) : undefined,
        hintLevel,
        language: reqLang,
      });
      const updatedAt = setAiCacheEntry(cacheKey, result as Record<string, unknown>, actor.school_id ?? null);
      res.json({ ...result, cached: false, cached_at: updatedAt });
    } catch (err: any) {
      if (cacheKey) {
        const cached = getAiCacheEntry<Record<string, unknown>>(cacheKey);
        if (cached) {
          res.json({ ...cached.payload, cached: true, cached_at: cached.updated_at });
          return;
        }
      }
      console.warn('[AI route] /api/ai/hint failed:', String(err?.message || err).slice(0, 160));
      res.status(500).json({ error: err?.message || 'AI hint service error.' });
    }
  });

  app.post('/api/ai/grade', requireAuth, async (req: AuthedRequest, res: Response) => {
    let cacheKey: string | null = null;
    try {
      const db = getDb();
      const actor = req.authUser!;
      const questionId = req.body?.question_id ? String(req.body.question_id) : null;
      const q = questionId ? db.questions.find((x) => x.id === questionId) : null;
      if (q && actor.role === 'student') {
        if (!canStudentAccessQuestion(actor, q)) {
          res.status(403).json({ error: 'You only have access to questions provided or assigned by your teacher.' });
          return;
        }
      } else if (q && actor.role === 'teacher' && !canTeacherAccessTopic(actor, q.topic_id) && !hasTeacherQuestionShare(actor.id, q.id)) {
        res.status(403).json({ error: 'Teachers only have access to questions in their assigned subjects.' });
        return;
      }
      const topic = q ? db.topics.find((t) => t.id === q.topic_id) : null;
      const subject = topic ? db.subjects.find((s) => s.id === topic.subject_id) : null;
      const studentWork = String(req.body?.student_work || '').trim();
      if (!studentWork) {
        res.status(400).json({ error: 'Please provide student workings or response text to grade.' });
        return;
      }
      const expected = q
        ? q.answer_mode === 'match' && Array.isArray(q.match_pairs)
          ? q.match_pairs.map((p) => `${p.left} -> ${p.right}`)
          : q.answer_groups.map((g) => g.values[0]).filter(Boolean)
        : undefined;
      const reqLang: 'ar' | 'en' | undefined =
        req.body?.language === 'ar' ||
        String(req.headers['accept-language'] || '').toLowerCase().startsWith('ar')
          ? 'ar'
          : req.body?.language === 'en'
            ? 'en'
            : undefined;
      const gradeTitle = String(req.body?.title || q?.title || 'Subject Assessment');
      cacheKey = `grade:${actor.id}:${questionId || 'custom'}:${hashCacheKeyPart(`${gradeTitle}\n${studentWork}`)}:${reqLang || 'auto'}`;
      const result = await gradeStudentWork({
        questionTitle: gradeTitle,
        stage: String(req.body?.stage || q?.stage || 'Primary & Lower Secondary'),
        subjectName: subject?.name,
        expectedAnswers: expected,
        studentWork,
        maxScore: Math.max(1, Math.min(100, Number(req.body?.max_score) || q?.points || 10)),
        rubric: req.body?.rubric ? String(req.body.rubric) : undefined,
        language: reqLang,
      });
      const updatedAt = setAiCacheEntry(cacheKey, result, actor.school_id ?? null);
      res.json({ ...result, cached: false, cached_at: updatedAt });
    } catch (err: any) {
      if (cacheKey) {
        const cached = getAiCacheEntry<Record<string, unknown>>(cacheKey);
        if (cached) {
          res.json({ ...cached.payload, cached: true, cached_at: cached.updated_at });
          return;
        }
      }
      console.warn('[AI route] /api/ai/grade failed:', String(err?.message || err).slice(0, 160));
      res.status(500).json({ error: err?.message || 'AI grading service error.' });
    }
  });

  app.get('/api/ai/report-comment/cached/:studentId', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const student = db.users.find((u) => u.id === req.params.studentId && u.role === 'student');
    if (!student) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    if (!canAccessStudent(actor, student)) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    const langParam = req.query.language === 'ar' ? 'ar' : req.query.language === 'en' ? 'en' : 'en';
    const scopeKey = actor.role === 'teacher' ? `t:${actor.id}` : 'all';
    const cached = getAiCacheEntry<{ summary: string; parentTip: string }>(`report:${student.id}:${langParam}:${scopeKey}`);
    if (!cached) {
      res.json({ comment: null });
      return;
    }
    res.json({
      comment: {
        ...cached.payload,
        cached: true,
        cached_at: cached.updated_at,
      },
    });
  });

  app.post('/api/ai/report-comment', requireAuth, async (req: AuthedRequest, res: Response) => {
    let cacheKey: string | null = null;
    try {
      const db = getDb();
      const actor = req.authUser!;
      const studentId = String(req.body?.student_id || '');
      const student = db.users.find((u) => u.id === studentId && u.role === 'student');
      if (!student) {
        res.status(404).json({ error: 'Student not found.' });
        return;
      }
      if (!canAccessStudent(actor, student)) {
        res.status(403).json({ error: 'Forbidden.' });
        return;
      }
      const allowedSubjectIds = actor.role === 'teacher' ? getTeacherSubjectIds(actor) : null;
      const rep = computeStudentReport(student, allowedSubjectIds);
      const accuracyPct = rep.totals.attempts > 0 ? (rep.totals.correct / rep.totals.attempts) * 100 : null;
      const quizAvgPct =
        rep.quizzes.length > 0 ? rep.quizzes.reduce((s, q) => s + q.pct, 0) / rep.quizzes.length : null;
      const strongTopics = rep.topics
        .filter((t) => t.attempts >= 2 && t.correct / t.attempts >= 0.75)
        .map((t) => t.name);
      const focusTopics = rep.topics
        .filter((t) => t.attempts >= 2 && t.correct / t.attempts < 0.6)
        .map((t) => t.name);

      const reqLang: 'ar' | 'en' | undefined =
        req.body?.language === 'ar' ||
        String(req.headers['accept-language'] || '').toLowerCase().startsWith('ar')
          ? 'ar'
          : req.body?.language === 'en'
            ? 'en'
            : undefined;
      const cacheLang = reqLang || 'en';
      const scopeKey = actor.role === 'teacher' ? `t:${actor.id}` : 'all';
      cacheKey = `report:${student.id}:${cacheLang}:${scopeKey}`;
      const comment = await generateReportComment({
        studentName: student.full_name,
        studentGender: student.gender ?? null,
        schoolName: student.school_name,
        accuracyPct,
        quizAvgPct,
        attendanceRate: rep.attendance.rate,
        questionsSolved: student.questions_solved,
        strongTopics,
        focusTopics,
        evaluationAvgPct: rep.evaluation_summary.avg_pct,
        evaluationBreakdown: rep.evaluation_summary.by_criterion.map((c) => ({
          criterion: c.criterion,
          avgPct: c.avg_pct,
        })),
        recentNotes: rep.notes.slice(0, 6).map((n) => ({
          date: n.date,
          category: n.category,
          note: n.note,
        })),
        language: reqLang,
      });
      const updatedAt = setAiCacheEntry(cacheKey, comment as Record<string, unknown>, student.school_id ?? null);
      res.json({ ...comment, cached: false, cached_at: updatedAt });
    } catch (err: any) {
      if (cacheKey) {
        const cached = getAiCacheEntry<{ summary: string; parentTip: string }>(cacheKey);
        if (cached) {
          res.json({ ...cached.payload, cached: true, cached_at: cached.updated_at });
          return;
        }
      }
      console.warn('[AI route] /api/ai/report-comment failed:', String(err?.message || err).slice(0, 160));
      res.status(500).json({ error: err?.message || 'AI report comment service error.' });
    }
  });

  // --- CAMPFIRE FEED (TEXT, IMAGES, VIDEOS & EMOJI REACTIONS FOR EVERYONE, NO COMMENTS) ---
  const ALLOWED_FEED_EMOJIS = new Set(['👍', '❤️', '🎉', '👏', '🔥', '🤩', '💡']);

  function getPostSchoolId(p: { school_id?: string | null; author_id: string }): string | null {
    if (p.school_id) return p.school_id;
    const db = getDb();
    return db.users.find((u) => u.id === p.author_id)?.school_id ?? null;
  }

  app.get('/api/posts', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const posts = db.posts
      .filter((p) => {
        const author = db.users.find((u) => u.id === p.author_id);
        const postSchoolId = getPostSchoolId(p);
        if (actor.role === 'owner') {
          const activeSchoolId = getActiveOwnerSchoolId();
          if (activeSchoolId && postSchoolId !== activeSchoolId && !(author?.role === 'owner' && !p.school_id)) {
            return false;
          }
        } else {
          if (author?.role !== 'owner' && !isSameSchool(actor.school_id, postSchoolId)) {
            return false;
          }
        }
        if (actor.role === 'student') {
          return matchesStudentYearGroup(actor, p.target_year_group);
        }
        return true;
      })
      .map((p) => {
        const author = db.users.find((u) => u.id === p.author_id);
        return {
          ...p,
          reactions: p.reactions || {},
          author_name: author?.full_name || 'Member',
          author_role: author?.role || 'student',
          author_avatar_url: author?.avatar_url ?? null,
          author_year_group: author ? resolveUserYearGroup(author) : null,
        };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    res.json({ posts });
  });

  app.post('/api/posts', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const content = req.body?.content ? String(req.body.content).trim() : null;
    const rawImageUrl = req.body?.image_url ? String(req.body.image_url).trim() : null;
    const rawVideoUrl = req.body?.video_url ? String(req.body.video_url).trim() : null;
    const imageUrl = rawImageUrl ? sanitizeMediaOrUploadUrl(rawImageUrl) : null;
    const videoUrl = rawVideoUrl ? sanitizeMediaOrUploadUrl(rawVideoUrl) : null;

    const rawMedia = Array.isArray(req.body?.media) ? req.body.media : [];
    const media: Array<{ kind: 'image' | 'video'; url: string; name?: string }> = [];
    for (const item of rawMedia.slice(0, 8)) {
      const url = typeof item?.url === 'string' ? sanitizeMediaOrUploadUrl(item.url) : null;
      if (!url) continue;
      const kind: 'image' | 'video' = item?.kind === 'video' ? 'video' : 'image';
      const name = typeof item?.name === 'string' ? item.name.trim().slice(0, 120) : undefined;
      media.push({ kind, url, ...(name ? { name } : {}) });
    }
    if (imageUrl && !media.some((m) => m.url === imageUrl)) {
      media.unshift({ kind: 'image', url: imageUrl });
    }
    if (videoUrl && !media.some((m) => m.url === videoUrl)) {
      media.push({ kind: 'video', url: videoUrl });
    }

    if (!content && media.length === 0) {
      res.status(400).json({ error: 'Add text, an image, or a video to publish your post.' });
      return;
    }

    const firstImg = imageUrl || media.find((m) => m.kind === 'image')?.url || null;
    const firstVid = videoUrl || media.find((m) => m.kind === 'video')?.url || null;

    let targetYearGroup: string | null = null;
    if (actor.role === 'student') {
      targetYearGroup = resolveUserYearGroup(actor);
    } else if (req.body?.target_year_group) {
      const yg = String(req.body.target_year_group).trim();
      targetYearGroup = yg && yg.toLowerCase() !== 'all' ? yg : null;
    }

    const post = {
      id: `pst-${crypto.randomUUID()}`,
      author_id: actor.id,
      school_id: resolveCreateSchoolId(actor, req.body?.school_id),
      ...(targetYearGroup ? { target_year_group: targetYearGroup } : {}),
      content,
      image_url: firstImg,
      ...(firstVid ? { video_url: firstVid } : {}),
      ...(media.length > 0 ? { media } : {}),
      reactions: {} as Record<string, string[]>,
      created_at: new Date().toISOString(),
    };
    db.posts.unshift(post);
    saveDb();
    broadcastEvent('feed:updated', { post_id: post.id });
    res.json({
      post: {
        ...post,
        author_name: actor.full_name,
        author_role: actor.role,
        author_avatar_url: actor.avatar_url ?? null,
        author_year_group: resolveUserYearGroup(actor),
      },
    });
  });

  app.post('/api/posts/:id/react', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const emoji = String(req.body?.emoji || '').trim();
    if (!ALLOWED_FEED_EMOJIS.has(emoji)) {
      res.status(400).json({ error: 'Unsupported emoji reaction.' });
      return;
    }
    const post = db.posts.find((p) => p.id === req.params.id);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const author = db.users.find((u) => u.id === post.author_id);
    if (actor.role !== 'owner' && author?.role !== 'owner' && !isSameSchool(actor.school_id, getPostSchoolId(post))) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    const nextReactions: Record<string, string[]> = { ...(post.reactions || {}) };
    const existingList = Array.isArray(nextReactions[emoji]) ? [...nextReactions[emoji]] : [];
    const idx = existingList.indexOf(actor.id);
    if (idx >= 0) {
      existingList.splice(idx, 1);
    } else {
      existingList.push(actor.id);
    }
    if (existingList.length === 0) {
      delete nextReactions[emoji];
    } else {
      nextReactions[emoji] = existingList;
    }
    post.reactions = nextReactions;
    saveDb();
    broadcastEvent('feed:updated', { post_id: post.id });

    res.json({
      post: {
        ...post,
        reactions: post.reactions,
        author_name: author?.full_name || 'Member',
        author_role: author?.role || 'student',
        author_avatar_url: author?.avatar_url ?? null,
        author_year_group: author ? resolveUserYearGroup(author) : null,
      },
    });
  });

  app.delete('/api/posts/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const post = db.posts.find((p) => p.id === req.params.id);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    if (actor.role !== 'owner' && !isSameSchool(actor.school_id, getPostSchoolId(post))) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    const canDelete = actor.role === 'owner' || actor.role === 'admin' || actor.role === 'teacher' || post.author_id === actor.id;
    if (!canDelete) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    db.posts = db.posts.filter((p) => p.id !== post.id);
    saveDb();
    broadcastEvent('feed:updated', { deleted_id: post.id });
    res.json({ ok: true });
  });

  // --- MESSAGES (REAL-TIME) ---
  function canContactUser(actor: StoredUser, target: StoredUser): boolean {
    if (target.id === actor.id) return false;
    if (actor.role === 'owner' || target.role === 'owner') return true;
    const db = getDb();
    if (!isSameSchool(actor.school_id, target.school_id)) return false;

    if (actor.role === 'admin') {
      return true;
    }
    if (actor.role === 'teacher') {
      const accessibleTeachers = getAccessibleTeacherIds(actor);
      if (target.role === 'admin') return true;
      if (target.role === 'teacher') return accessibleTeachers.has(target.id) || isSameSchool(actor.school_id, target.school_id);
      if (target.role === 'student') return canAccessStudent(actor, target);
      if (target.role === 'parent') {
        return Boolean(
          target.child_ids?.some((cid) => {
            const st = db.users.find((u) => u.id === cid && u.role === 'student');
            return Boolean(st && canAccessStudent(actor, st));
          }),
        );
      }
      return false;
    }
    if (actor.role === 'parent') {
      if (target.role === 'admin') return true;
      if (target.role === 'teacher') {
        return Boolean(
          actor.child_ids?.some((cid) => {
            const ch = db.users.find((u) => u.id === cid && u.role === 'student');
            return Boolean(ch && getStudentTeacherIds(ch).has(target.id));
          }),
        );
      }
      return false;
    }
    if (actor.role === 'student') {
      return getStudentTeacherIds(actor).has(target.id);
    }
    return false;
  }

  app.get('/api/messages/contacts', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const activeOwnerSchoolId = actor.role === 'owner' ? getActiveOwnerSchoolId() : null;
    const contacts = db.users
      .filter((u) => {
        if (u.id === actor.id) return false;
        if (activeOwnerSchoolId) {
          return isSameSchool(activeOwnerSchoolId, u.school_id);
        }
        if (canContactUser(actor, u)) return true;
        return db.messages.some(
          (m) =>
            (m.sender_id === actor.id && m.recipient_id === u.id) ||
            (m.sender_id === u.id && m.recipient_id === actor.id),
        );
      })
      .map((u) => {
        let unreadCount = 0;
        let lastMsg: (typeof db.messages)[number] | null = null;
        let lastMsgMs = -1;
        for (const m of db.messages) {
          const isPair =
            (m.sender_id === actor.id && m.recipient_id === u.id) ||
            (m.sender_id === u.id && m.recipient_id === actor.id);
          if (!isPair) continue;
          if (m.sender_id === u.id && m.recipient_id === actor.id && !m.read) {
            unreadCount += 1;
          }
          const tMs = Date.parse(m.created_at) || 0;
          if (tMs >= lastMsgMs) {
            lastMsgMs = tMs;
            lastMsg = m;
          }
        }
        const preview = lastMsg
          ? (lastMsg.body || '').trim().slice(0, 70) ||
            (lastMsg.attachments?.length ? '[Attachment]' : '[Message]')
          : null;
        return {
          ...toPublicUser(u),
          unread_count: unreadCount,
          last_message_at: lastMsg?.created_at ?? null,
          last_message_preview: preview,
          last_message_sender_id: lastMsg?.sender_id ?? null,
        };
      })
      .sort((a, b) => {
        const aMs = a.last_message_at ? Date.parse(a.last_message_at) || 0 : 0;
        const bMs = b.last_message_at ? Date.parse(b.last_message_at) || 0 : 0;
        if (bMs !== aMs) return bMs - aMs;
        if (a.role === 'owner' && b.role !== 'owner') return -1;
        if (b.role === 'owner' && a.role !== 'owner') return 1;
        return a.full_name.localeCompare(b.full_name);
      });
    res.json({ contacts });
  });

  app.get('/api/messages/unread', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ count: getUnreadMessageCount(req.authUser!) });
  });

  app.get('/api/messages/thread/:otherId', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const myId = actor.id;
    const otherId = req.params.otherId;
    const otherUser = db.users.find((u) => u.id === otherId);
    if (!otherUser) {
      res.status(404).json({ error: 'Contact not found.' });
      return;
    }
    const hasExistingThread = db.messages.some(
      (m) =>
        (m.sender_id === myId && m.recipient_id === otherId) ||
        (m.sender_id === otherId && m.recipient_id === myId),
    );
    if (!canContactUser(actor, otherUser) && !hasExistingThread) {
      res.status(403).json({ error: 'You do not have permission to view this conversation.' });
      return;
    }
    let changed = false;
    const newlyReadIds: string[] = [];
    const readNowIso = new Date().toISOString();
    const thread = db.messages
      .filter(
        (m) =>
          (m.sender_id === myId && m.recipient_id === otherId) ||
          (m.sender_id === otherId && m.recipient_id === myId),
      )
      .sort((a, b) => (Date.parse(a.created_at) || 0) - (Date.parse(b.created_at) || 0))
      .map((m) => {
        if (!req.isReadOnlyView && m.recipient_id === myId && !m.read) {
          m.read = true;
          m.read_at = readNowIso;
          newlyReadIds.push(m.id);
          changed = true;
        }
        const sender = db.users.find((u) => u.id === m.sender_id);
        return {
          ...m,
          sender_name: sender?.full_name || 'User',
          sender_role: sender?.role || 'student',
          sender_avatar_url: sender?.avatar_url ?? null,
        };
      });
    if (changed) {
      saveDb();
      broadcastEvent(
        'message:read',
        {
          reader_id: myId,
          reader_name: actor.full_name,
          reader_role: actor.role,
          other_id: otherId,
          message_ids: newlyReadIds,
          read_at: readNowIso,
        },
        (u) => u.id === otherId || u.id === myId || u.role === 'owner',
      );
    }
    res.json({ messages: thread });
  });

  // --- STUDENT & PARENT VIEW TRACKING (MESSAGES, MATERIALS, QUESTIONS, QUIZZES) ---
  function canViewerTrackItem(
    actor: StoredUser,
    contentType: TrackedContentType,
    contentId: string,
  ): boolean {
    const db = getDb();
    if (contentType === 'material') {
      const m = db.materials.find((x) => x.id === contentId);
      return Boolean(m && canViewerAccessMaterial(actor, m));
    }
    if (contentType === 'question') {
      const q = db.questions.find((x) => x.id === contentId);
      if (!q) return false;
      if (actor.role === 'student') return canStudentAccessQuestion(actor, q);
      if (actor.role === 'parent') {
        const childIds = Array.isArray(actor.child_ids) ? actor.child_ids : [];
        if (childIds.some((cid) => {
          const child = db.users.find((u) => u.id === cid && u.role === 'student');
          return Boolean(child && canStudentAccessQuestion(child, q));
        })) {
          return true;
        }
        const creator = q.created_by ? db.users.find((u) => u.id === q.created_by) : null;
        return !creator || creator.role === 'owner' || isSameSchool(actor.school_id, creator.school_id);
      }
      return false;
    }
    if (contentType === 'quiz') {
      const qz = db.quizzes.find((x) => x.id === contentId);
      if (!qz) return false;
      if (actor.role === 'student') return canStudentAccessQuiz(actor, qz);
      if (actor.role === 'parent') {
        const childIds = Array.isArray(actor.child_ids) ? actor.child_ids : [];
        if (
          childIds.some(
            (cid) =>
              db.quiz_marks.some((m) => m.quiz_id === qz.id && m.student_id === cid) ||
              db.quiz_submissions.some((s) => s.quiz_id === qz.id && s.student_id === cid),
          )
        ) {
          return true;
        }
        return childIds.some((cid) => {
          const child = db.users.find((u) => u.id === cid && u.role === 'student');
          return Boolean(child && canStudentAccessQuiz(child, qz));
        });
      }
      return false;
    }
    return false;
  }

  app.post('/api/views/track', requireAuth, (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    if (req.isReadOnlyView || (actor.role !== 'student' && actor.role !== 'parent')) {
      res.json({ ok: true, tracked: false });
      return;
    }
    const contentType = String(req.body?.content_type || '') as TrackedContentType;
    const contentId = String(req.body?.content_id || '').trim();
    if (!['material', 'question', 'quiz'].includes(contentType) || !contentId) {
      res.status(400).json({ error: 'Valid content_type and content_id are required.' });
      return;
    }
    if (!canViewerTrackItem(actor, contentType, contentId)) {
      res.status(403).json({ error: 'You do not have access to view this item.' });
      return;
    }
    const recorded = upsertContentView(actor, contentType, contentId);
    if (recorded) {
      saveDb();
      broadcastEvent(
        'content:seen',
        { content_type: contentType, content_id: contentId, viewer_id: actor.id },
        (u) => u.role === 'owner' || u.role === 'admin' || (u.role === 'teacher' && isSameSchool(u.school_id, actor.school_id)),
      );
    }
    res.json({ ok: true, tracked: recorded });
  });

  app.post('/api/views/track-batch', requireAuth, (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    if (req.isReadOnlyView || (actor.role !== 'student' && actor.role !== 'parent')) {
      res.json({ ok: true, tracked_count: 0 });
      return;
    }
    const rawItems = Array.isArray(req.body?.items) ? req.body.items.slice(0, 100) : [];
    let trackedCount = 0;
    const seenKeys = new Set<string>();
    const trackedList: Array<{ content_type: TrackedContentType; content_id: string }> = [];
    for (const entry of rawItems) {
      if (!entry || typeof entry !== 'object') continue;
      const contentType = String((entry as Record<string, unknown>).content_type || '') as TrackedContentType;
      const contentId = String((entry as Record<string, unknown>).content_id || '').trim();
      if (!['material', 'question', 'quiz'].includes(contentType) || !contentId) continue;
      const key = `${contentType}:${contentId}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      if (!canViewerTrackItem(actor, contentType, contentId)) continue;
      if (upsertContentView(actor, contentType, contentId)) {
        trackedCount++;
        trackedList.push({ content_type: contentType, content_id: contentId });
      }
    }
    if (trackedCount > 0) {
      saveDb();
      broadcastEvent(
        'content:seen',
        { items: trackedList, viewer_id: actor.id },
        (u) => u.role === 'owner' || u.role === 'admin' || (u.role === 'teacher' && isSameSchool(u.school_id, actor.school_id)),
      );
    }
    res.json({ ok: true, tracked_count: trackedCount });
  });

  app.get('/api/seen-activity', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const accessibleTeachers = actor.role === 'teacher' ? getAccessibleTeacherIds(actor) : null;
    const teacherClassIds = actor.role === 'teacher' ? getTeacherClassIds(actor) : null;

    const activities: Array<{
      id: string;
      kind: 'message' | 'material' | 'question' | 'quiz';
      item_id: string;
      item_title: string;
      viewer_id: string;
      viewer_name: string;
      viewer_role: 'student' | 'parent';
      seen_at: string;
      first_seen_at?: string;
      view_count?: number;
      detail?: string;
    }> = [];

    const messageReceipts: Array<{
      id: string;
      sender_id: string;
      sender_name: string;
      recipient_id: string;
      recipient_name: string;
      recipient_role: 'student' | 'parent';
      broadcast_label?: string | null;
      body_preview: string;
      read: boolean;
      read_at?: string | null;
      created_at: string;
    }> = [];

    for (const m of db.messages) {
      const recipient = db.users.find((u) => u.id === m.recipient_id);
      if (!recipient || (recipient.role !== 'student' && recipient.role !== 'parent')) continue;
      if (!canStaffSeeViewer(actor, recipient)) continue;
      const sender = db.users.find((u) => u.id === m.sender_id);
      if (actor.role === 'teacher' && accessibleTeachers && !accessibleTeachers.has(m.sender_id)) continue;
      if (actor.role === 'admin' && !isSameSchool(actor.school_id, sender?.school_id ?? recipient.school_id)) continue;

      const preview = (m.body || '').trim().slice(0, 90) || (m.attachments?.length ? '[Attachment]' : '[Message]');
      messageReceipts.push({
        id: m.id,
        sender_id: m.sender_id,
        sender_name: sender?.full_name || 'Staff',
        recipient_id: recipient.id,
        recipient_name: recipient.full_name,
        recipient_role: recipient.role,
        broadcast_label: m.broadcast_label ?? null,
        body_preview: preview,
        read: Boolean(m.read),
        read_at: m.read_at ?? null,
        created_at: m.created_at,
      });

      if (m.read) {
        activities.push({
          id: `act-msg-${m.id}`,
          kind: 'message',
          item_id: m.id,
          item_title: m.broadcast_label ? `${m.broadcast_label}: ${preview}` : preview,
          viewer_id: recipient.id,
          viewer_name: recipient.full_name,
          viewer_role: recipient.role,
          seen_at: m.read_at || m.created_at,
          detail: `From ${sender?.full_name || 'Staff'}`,
        });
      }
    }

    for (const cv of db.content_views || []) {
      const viewer = db.users.find((u) => u.id === cv.viewer_id);
      if (!viewer || (viewer.role !== 'student' && viewer.role !== 'parent')) continue;
      if (!canStaffSeeViewer(actor, viewer)) continue;

      if (cv.content_type === 'material') {
        const mat = db.materials.find((x) => x.id === cv.content_id);
        if (!mat) continue;
        if (actor.role === 'teacher' && teacherClassIds && accessibleTeachers) {
          if (mat.class_id && !teacherClassIds.has(mat.class_id)) continue;
          if (
            mat.teacher_id !== 'system' &&
            !accessibleTeachers.has(mat.teacher_id) &&
            !(mat.topic_id && canTeacherAccessTopic(actor, mat.topic_id) && !mat.class_id)
          ) {
            continue;
          }
        }
        activities.push({
          id: `act-${cv.id}`,
          kind: 'material',
          item_id: mat.id,
          item_title: mat.title,
          viewer_id: viewer.id,
          viewer_name: viewer.full_name,
          viewer_role: viewer.role,
          seen_at: cv.last_seen_at,
          first_seen_at: cv.first_seen_at,
          view_count: cv.view_count,
          detail: mat.type.toUpperCase(),
        });
      } else if (cv.content_type === 'question') {
        const q = db.questions.find((x) => x.id === cv.content_id);
        if (!q) continue;
        if (actor.role === 'teacher') {
          const allowedTopics = new Set(
            db.topics.filter((t) => getTeacherSubjectIds(actor).has(t.subject_id)).map((t) => t.id),
          );
          if (!allowedTopics.has(q.topic_id) && !hasTeacherQuestionShare(actor.id, q.id)) continue;
        }
        const topic = db.topics.find((t) => t.id === q.topic_id);
        activities.push({
          id: `act-${cv.id}`,
          kind: 'question',
          item_id: q.id,
          item_title: q.title,
          viewer_id: viewer.id,
          viewer_name: viewer.full_name,
          viewer_role: viewer.role,
          seen_at: cv.last_seen_at,
          first_seen_at: cv.first_seen_at,
          view_count: cv.view_count,
          detail: topic ? topic.name : q.stage,
        });
      } else if (cv.content_type === 'quiz') {
        const qz = db.quizzes.find((x) => x.id === cv.content_id);
        if (!qz) continue;
        if (actor.role === 'teacher' && accessibleTeachers && teacherClassIds) {
          if (qz.class_id && !teacherClassIds.has(qz.class_id)) continue;
          if (qz.topic_id && !canTeacherAccessTopic(actor, qz.topic_id)) continue;
          if (!accessibleTeachers.has(qz.teacher_id) && !(getHierarchyRank(actor) >= 1 && qz.topic_id && !qz.class_id)) {
            continue;
          }
        }
        activities.push({
          id: `act-${cv.id}`,
          kind: 'quiz',
          item_id: qz.id,
          item_title: qz.title,
          viewer_id: viewer.id,
          viewer_name: viewer.full_name,
          viewer_role: viewer.role,
          seen_at: cv.last_seen_at,
          first_seen_at: cv.first_seen_at,
          view_count: cv.view_count,
          detail: `${qz.max_mark} pts`,
        });
      }
    }

    activities.sort((a, b) => b.seen_at.localeCompare(a.seen_at));
    messageReceipts.sort((a, b) => b.created_at.localeCompare(a.created_at));

    res.json({
      activities: activities.slice(0, 250),
      message_receipts: messageReceipts.slice(0, 250),
    });
  });

  function sanitizeMessageAttachments(rawAttachments: unknown):
    | { ok: true; attachments: Array<{ kind: 'image' | 'pdf' | 'ppt' | 'file' | 'link'; url: string; name?: string }> }
    | { ok: false; error: string } {
    const list = Array.isArray(rawAttachments) ? rawAttachments : [];
    const attachments: Array<{
      kind: 'image' | 'pdf' | 'ppt' | 'file' | 'link';
      url: string;
      name?: string;
    }> = [];
    for (const item of list.slice(0, 10)) {
      if (!item || typeof item !== 'object') continue;
      const rawUrl = String((item as Record<string, unknown>).url || '').trim();
      const rawKind = String((item as Record<string, unknown>).kind || 'file');
      const kind: 'image' | 'pdf' | 'ppt' | 'file' | 'link' =
        rawKind === 'image' || rawKind === 'pdf' || rawKind === 'ppt' || rawKind === 'link'
          ? rawKind
          : 'file';
      const safeUrl = kind === 'link' ? sanitizeHttpUrl(rawUrl) : sanitizeMediaOrUploadUrl(rawUrl);
      if (!safeUrl) {
        return { ok: false, error: 'One of the attached links or files uses an invalid URL.' };
      }
      const rawName = (item as Record<string, unknown>).name;
      const name = typeof rawName === 'string' && rawName.trim() ? rawName.trim().slice(0, 160) : undefined;
      attachments.push({ kind, url: safeUrl, ...(name ? { name } : {}) });
    }
    return { ok: true, attachments };
  }

  app.post('/api/messages/send', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const recipientId = String(req.body?.recipient_id || '');
    const body = String(req.body?.body || '').trim();
    const parsedAtt = sanitizeMessageAttachments(req.body?.attachments);
    if (!parsedAtt.ok) {
      res.status(400).json({ error: parsedAtt.error });
      return;
    }
    const attachments = parsedAtt.attachments;

    if (!recipientId || (!body && attachments.length === 0)) {
      res.status(400).json({ error: 'Recipient and either a message or attachment are required.' });
      return;
    }
    const recipient = db.users.find((u) => u.id === recipientId);
    if (!recipient) {
      res.status(404).json({ error: 'Recipient not found.' });
      return;
    }
    const hasExistingThread = db.messages.some(
      (m) =>
        (m.sender_id === actor.id && m.recipient_id === recipientId) ||
        (m.sender_id === recipientId && m.recipient_id === actor.id),
    );
    if (!canContactUser(actor, recipient) && !hasExistingThread) {
      res.status(403).json({ error: 'You do not have permission to message this user.' });
      return;
    }
    const msg = {
      id: `msg-${crypto.randomUUID()}`,
      sender_id: actor.id,
      recipient_id: recipientId,
      body,
      ...(attachments.length > 0 ? { attachments } : {}),
      read: false,
      created_at: new Date().toISOString(),
    };
    db.messages.push(msg);
    saveDb();

    const enriched = {
      ...msg,
      sender_name: actor.full_name,
      sender_role: actor.role,
      sender_avatar_url: actor.avatar_url ?? null,
    };
    broadcastEvent(
      'message:new',
      { message: enriched },
      (u) => u.id === recipientId || u.id === actor.id,
    );

    const isArMsg = req.body?.language === 'ar' || containsArabicText(body);
    const msgPreview = body ? body.slice(0, 260) : (isArMsg ? 'مرفق جديد' : 'New attachment');
    const directPushTitle = isArMsg ? `رسالة من ${actor.full_name}` : `Message from ${actor.full_name}`;
    const directPushRecipients = [recipientId];
    if (recipient.role === 'student' && actor.role !== 'student') {
      const parents = findParentsForStudent(recipient.id);
      parents.forEach((p) => directPushRecipients.push(p.id));
    }
    void sendDevicePushToUsers(directPushRecipients, {
      title: directPushTitle,
      body: msgPreview,
      tag: `msg-${actor.id}-${recipientId}`,
      dir: isArMsg ? 'rtl' : 'ltr',
    });

    res.json({ message: enriched });
  });

  // --- BROADCAST MESSAGES (CLASS / YEAR GROUP / MY STUDENTS / ENTIRE SCHOOL) ---
  app.post('/api/messages/broadcast', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const scope = String(req.body?.scope || '').trim();
    const body = String(req.body?.body || '').trim();
    const parsedAtt = sanitizeMessageAttachments(req.body?.attachments);
    if (!parsedAtt.ok) {
      res.status(400).json({ error: parsedAtt.error });
      return;
    }
    const attachments = parsedAtt.attachments;
    if (!body && attachments.length === 0) {
      res.status(400).json({ error: 'Enter a message or attach a file before broadcasting.' });
      return;
    }

    if (!['class', 'year_group', 'my_students', 'school'].includes(scope)) {
      res.status(400).json({ error: 'Choose a valid broadcast audience (class, year group, my students, or school).' });
      return;
    }
    if (scope === 'school' && actor.role !== 'admin' && actor.role !== 'owner') {
      res.status(403).json({ error: 'Only Principals, School Admins, and Platform Owners can broadcast to the whole school.' });
      return;
    }

    let recipients: StoredUser[] = [];
    let broadcastLabel = '';

    if (scope === 'class') {
      const classId = String(req.body?.class_id || '').trim();
      const cls = db.classes.find((c) => c.id === classId);
      if (!cls || (actor.role !== 'owner' && !isSameSchool(actor.school_id, cls.school_id))) {
        res.status(404).json({ error: 'Select a valid class in your school for class broadcast.' });
        return;
      }
      if (actor.role === 'teacher' && !getTeacherClassIds(actor).has(cls.id)) {
        res.status(403).json({ error: 'You can only broadcast to your own classes.' });
        return;
      }
      broadcastLabel = `Class: ${cls.name}`;
      recipients = db.users.filter(
        (u) => u.role === 'student' && u.class_id === classId && canAccessStudent(actor, u),
      );
    } else if (scope === 'year_group') {
      const yg = String(req.body?.year_group || '').trim();
      if (!yg) {
        res.status(400).json({ error: 'Select a year group to broadcast to.' });
        return;
      }
      broadcastLabel = `Year Group: ${yg}`;
      recipients = db.users.filter(
        (u) =>
          u.role === 'student' &&
          canAccessStudent(actor, u) &&
          resolveUserYearGroup(u)?.toLowerCase() === yg.toLowerCase(),
      );
    } else if (scope === 'my_students') {
      broadcastLabel = actor.role === 'teacher' ? 'All My Students' : 'All Students';
      recipients = db.users.filter((u) => u.role === 'student' && canAccessStudent(actor, u));
    } else if (scope === 'school') {
      const targetSchoolId =
        actor.role === 'owner'
          ? (req.body?.school_id ? String(req.body.school_id) : null)
          : actor.school_id ?? null;
      const audience = String(req.body?.audience || 'all');
      const schoolName = targetSchoolId
        ? db.schools.find((s) => s.id === targetSchoolId)?.name || 'School'
        : 'All Schools';
      broadcastLabel = `${schoolName} Announcement`;
      recipients = db.users.filter((u) => {
        if (u.id === actor.id || u.role === 'owner') return false;
        if (actor.role !== 'owner' && !isSameSchool(targetSchoolId, u.school_id)) return false;
        if (targetSchoolId && u.school_id !== targetSchoolId) return false;
        if (audience === 'students') return u.role === 'student';
        if (audience === 'staff') return u.role === 'teacher' || u.role === 'admin';
        return true;
      });
    }

    if (recipients.length === 0) {
      res.status(400).json({ error: 'No matching recipients found for this broadcast.' });
      return;
    }

    const now = new Date().toISOString();
    const sentIds = new Set<string>();
    const createdMessages = [];
    for (const rec of recipients) {
      if (rec.id === actor.id || sentIds.has(rec.id)) continue;
      sentIds.add(rec.id);
      const msg = {
        id: `msg-${crypto.randomUUID()}`,
        sender_id: actor.id,
        recipient_id: rec.id,
        broadcast_label: broadcastLabel,
        body,
        ...(attachments.length > 0 ? { attachments } : {}),
        read: false,
        created_at: now,
      };
      db.messages.push(msg);
      createdMessages.push(msg);
    }

    saveDb();
    const recipientSet = new Set(createdMessages.map((m) => m.recipient_id));
    broadcastEvent(
      'message:new',
      { broadcast: true, broadcast_label: broadcastLabel, sender_id: actor.id },
      (u) => u.id === actor.id || recipientSet.has(u.id),
    );

    const isArBcast = req.body?.language === 'ar' || containsArabicText(body);
    const bcastPreview = body ? body.slice(0, 260) : (isArBcast ? 'إعلان بمرفق جديد' : 'New announcement attachment');
    const bcastPushTargets = new Set<string>(Array.from(recipientSet));
    for (const rec of recipients) {
      if (rec.id === actor.id) continue;
      if (rec.role === 'student') {
        const parents = findParentsForStudent(rec.id);
        parents.forEach((p) => bcastPushTargets.add(p.id));
      }
    }
    if (bcastPushTargets.size > 0) {
      void sendDevicePushToUsers(Array.from(bcastPushTargets), {
        title: `${broadcastLabel} — ${actor.full_name}`,
        body: bcastPreview,
        tag: `bcast-${actor.id}-${Date.now()}`,
        dir: isArBcast ? 'rtl' : 'ltr',
      });
    }

    res.json({ sent_count: createdMessages.length, broadcast_label: broadcastLabel });
  });

  // --- PRIVATE HEAD OF SUBJECT CHAT GROUPS (VISIBLE ONLY TO MEMBERS + OWNER) ---
  function isUserHeadOfSubject(user: StoredUser): boolean {
    const db = getDb();
    return (
      db.subjects.some((s) => s.head_user_id === user.id) ||
      (user.role === 'teacher' && user.staff_title === 'Head of Subject')
    );
  }

  function canAccessChatGroup(actor: StoredUser, group: { member_ids: string[]; school_id?: string | null; created_by?: string }): boolean {
    const db = getDb();
    const creator = group.created_by ? db.users.find((u) => u.id === group.created_by) : null;
    const grpSchoolId = group.school_id ?? creator?.school_id ?? null;
    if (actor.role === 'owner') {
      const activeSchoolId = getActiveOwnerSchoolId();
      if (activeSchoolId && !isSameSchool(activeSchoolId, grpSchoolId)) return false;
      return true;
    }
    if (!group.member_ids.includes(actor.id)) return false;
    if (grpSchoolId && actor.school_id && grpSchoolId !== actor.school_id) return false;
    return true;
  }

  app.get('/api/chat-groups', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const groups = db.chat_groups
      .filter((g) => canAccessChatGroup(actor, g))
      .map((g) => {
        const msgs = db.group_messages
          .filter((m) => m.group_id === g.id)
          .sort((a, b) => (Date.parse(a.created_at) || 0) - (Date.parse(b.created_at) || 0));
        const lastMsg = msgs.length > 0 ? msgs[msgs.length - 1] : null;
        return {
          ...g,
          created_by_name: db.users.find((u) => u.id === g.created_by)?.full_name || 'Head of Subject',
          subject_name: g.subject_id ? db.subjects.find((s) => s.id === g.subject_id)?.name : undefined,
          member_names: g.member_ids
            .map((uid) => db.users.find((u) => u.id === uid))
            .filter((u): u is StoredUser => Boolean(u))
            .map((u) => ({ id: u.id, full_name: u.full_name, avatar_url: u.avatar_url ?? null })),
          last_message_at: lastMsg?.created_at || g.created_at,
        };
      })
      .sort((a, b) => (Date.parse(b.last_message_at || '') || 0) - (Date.parse(a.last_message_at || '') || 0));
    res.json({ groups });
  });

  app.post('/api/chat-groups', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    if (actor.role !== 'owner' && !isUserHeadOfSubject(actor)) {
      res.status(403).json({ error: 'Only Heads of Subject and Platform Owners can create private subject chat groups.' });
      return;
    }
    const name = String(req.body?.name || '').trim().slice(0, 100);
    if (!name) {
      res.status(400).json({ error: 'Group name is required.' });
      return;
    }
    const subjectId = req.body?.subject_id ? String(req.body.subject_id).trim() : null;
    const rawMembers = Array.isArray(req.body?.member_ids) ? req.body.member_ids : [];
    const validUserIds = new Set(
      db.users
        .filter((u) => actor.role === 'owner' || isSameSchool(actor.school_id, u.school_id))
        .map((u) => u.id),
    );
    const memberIds = Array.from(
      new Set([
        actor.id,
        ...rawMembers.map((x: unknown) => String(x || '').trim()).filter((id: string) => validUserIds.has(id)),
      ]),
    );
    const group = {
      id: `grp-${crypto.randomUUID()}`,
      name,
      subject_id: subjectId,
      school_id: resolveCreateSchoolId(actor, req.body?.school_id),
      created_by: actor.id,
      member_ids: memberIds,
      created_at: new Date().toISOString(),
    };
    db.chat_groups.unshift(group);
    saveDb();
    broadcastEvent('group_message:new', { group_id: group.id }, (u) => canAccessChatGroup(u, group));
    res.json({ group });
  });

  app.patch('/api/chat-groups/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const group = db.chat_groups.find((g) => g.id === req.params.id);
    if (!group) {
      res.status(404).json({ error: 'Chat group not found.' });
      return;
    }
    if (actor.role !== 'owner' && group.created_by !== actor.id) {
      res.status(403).json({ error: 'Only the group creator or Platform Owner can manage this chat group.' });
      return;
    }
    if (req.body?.name !== undefined) {
      const nextName = String(req.body.name || '').trim().slice(0, 100);
      if (nextName) group.name = nextName;
    }
    if (Array.isArray(req.body?.member_ids)) {
      const validUserIds = new Set(
        db.users
          .filter((u) => actor.role === 'owner' || isSameSchool(actor.school_id, u.school_id))
          .map((u) => u.id),
      );
      group.member_ids = Array.from(
        new Set([
          group.created_by,
          ...req.body.member_ids.map((x: unknown) => String(x || '').trim()).filter((id: string) => validUserIds.has(id)),
        ]),
      );
    }
    saveDb();
    broadcastEvent('group_message:new', { group_id: group.id }, (u) => canAccessChatGroup(u, group));
    res.json({ group });
  });

  app.delete('/api/chat-groups/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const group = db.chat_groups.find((g) => g.id === req.params.id);
    if (!group) {
      res.status(404).json({ error: 'Chat group not found.' });
      return;
    }
    if (actor.role !== 'owner' && group.created_by !== actor.id) {
      res.status(403).json({ error: 'Only the group creator or Platform Owner can delete this chat group.' });
      return;
    }
    const membersSnapshot = [...group.member_ids];
    db.chat_groups = db.chat_groups.filter((g) => g.id !== group.id);
    db.group_messages = db.group_messages.filter((m) => m.group_id !== group.id);
    saveDb();
    broadcastEvent(
      'group_message:new',
      { deleted_group_id: group.id },
      (u) => u.role === 'owner' || membersSnapshot.includes(u.id),
    );
    res.json({ ok: true });
  });

  app.get('/api/chat-groups/:id/messages', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const group = db.chat_groups.find((g) => g.id === req.params.id);
    if (!group) {
      res.status(404).json({ error: 'Chat group not found.' });
      return;
    }
    if (!canAccessChatGroup(actor, group)) {
      res.status(403).json({ error: 'This private subject group is restricted to its members and the Platform Owner.' });
      return;
    }
    const messages = db.group_messages
      .filter((m) => m.group_id === group.id)
      .sort((a, b) => (Date.parse(a.created_at) || 0) - (Date.parse(b.created_at) || 0))
      .map((m) => {
        const sender = db.users.find((u) => u.id === m.sender_id);
        return {
          ...m,
          sender_name: sender?.full_name || 'Member',
          sender_role: sender?.role || 'teacher',
          sender_avatar_url: sender?.avatar_url ?? null,
        };
      });
    res.json({ messages });
  });

  app.post('/api/chat-groups/:id/messages', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const group = db.chat_groups.find((g) => g.id === req.params.id);
    if (!group) {
      res.status(404).json({ error: 'Chat group not found.' });
      return;
    }
    if (!canAccessChatGroup(actor, group)) {
      res.status(403).json({ error: 'This private subject group is restricted to its members and the Platform Owner.' });
      return;
    }
    const body = String(req.body?.body || '').trim();
    const parsedAtt = sanitizeMessageAttachments(req.body?.attachments);
    if (!parsedAtt.ok) {
      res.status(400).json({ error: parsedAtt.error });
      return;
    }
    if (!body && parsedAtt.attachments.length === 0) {
      res.status(400).json({ error: 'Enter a message or attach a file.' });
      return;
    }
    const msg = {
      id: `gmsg-${crypto.randomUUID()}`,
      group_id: group.id,
      sender_id: actor.id,
      body,
      ...(parsedAtt.attachments.length > 0 ? { attachments: parsedAtt.attachments } : {}),
      created_at: new Date().toISOString(),
    };
    db.group_messages.push(msg);
    saveDb();
    const enriched = {
      ...msg,
      sender_name: actor.full_name,
      sender_role: actor.role,
      sender_avatar_url: actor.avatar_url ?? null,
    };
    broadcastEvent('group_message:new', { group_id: group.id, message: enriched }, (u) =>
      canAccessChatGroup(u, group),
    );
    res.json({ message: enriched });
  });

  // --- 1v1 CHALLENGES & CROSSWORD RACE ---
  app.get('/api/challenges', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const myId = req.authUser!.id;
    const topicSubjectMap = new Map(db.topics.map((t) => [t.id, t.subject_id]));
    const subjectNameMap = new Map(db.subjects.map((s) => [s.id, s.name]));

    const challenges = db.challenges
      .filter((c) => c.challenger_id === myId || c.opponent_id === myId)
      .map((c) => {
        const fallbackQ = db.questions.find((q) => q.id === c.challenger_question_id);
        const resolvedSubId = c.subject_id ?? (fallbackQ ? topicSubjectMap.get(fallbackQ.topic_id) ?? null : null);
        const resolvedSubName =
          c.subject_name ?? (resolvedSubId ? subjectNameMap.get(resolvedSubId) ?? null : null);
        return {
          ...c,
          subject_id: resolvedSubId,
          subject_name: resolvedSubName,
          challenger_name: db.users.find((u) => u.id === c.challenger_id)?.full_name || 'Student',
          opponent_name: db.users.find((u) => u.id === c.opponent_id)?.full_name || 'Student',
        };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const crosswords = db.crossword_challenges
      .filter((c) => c.challenger_id === myId || c.opponent_id === myId)
      .map((c) => {
        const fallbackQ = c.question_ids?.[0]
          ? db.questions.find((q) => q.id === c.question_ids[0])
          : undefined;
        const resolvedSubId = c.subject_id ?? (fallbackQ ? topicSubjectMap.get(fallbackQ.topic_id) ?? null : null);
        const resolvedSubName =
          c.subject_name ?? (resolvedSubId ? subjectNameMap.get(resolvedSubId) ?? null : null);
        return {
          ...c,
          subject_id: resolvedSubId,
          subject_name: resolvedSubName,
          challenger_name: db.users.find((u) => u.id === c.challenger_id)?.full_name || 'Student',
          opponent_name: db.users.find((u) => u.id === c.opponent_id)?.full_name || 'Student',
        };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    res.json({ challenges, crosswords });
  });

  app.post('/api/challenges', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const opponentId = String(req.body?.opponent_id || '');
    const rawSubjectId = req.body?.subject_id ? String(req.body.subject_id).trim() : '';
    const requestedSubjectId = rawSubjectId && rawSubjectId !== 'all' ? rawSubjectId : null;

    const opponent = db.users.find((u) => u.id === opponentId && u.role === 'student');
    if (!opponent || opponent.id === actor.id || (actor.role !== 'owner' && !isSameSchool(actor.school_id, opponent.school_id))) {
      res.status(400).json({ error: 'Select a valid classmate from your school to challenge.' });
      return;
    }

    let selectedSubject: StoredDatabase['subjects'][number] | null = null;
    if (requestedSubjectId) {
      selectedSubject = db.subjects.find((s) => s.id === requestedSubjectId) || null;
      if (!selectedSubject) {
        res.status(404).json({ error: 'Selected subject was not found.' });
        return;
      }
      if (actor.role === 'student' && !isSubjectAllowedForStudent(actor, requestedSubjectId)) {
        res.status(403).json({ error: 'You are not assigned to the selected subject.' });
        return;
      }
    }

    const topicSubjectMap = new Map(db.topics.map((t) => [t.id, t.subject_id]));
    let pool =
      actor.role === 'student'
        ? (() => {
            const teacherIds = getStudentTeacherIds(actor);
            return db.questions.filter((q) => canStudentAccessQuestion(actor, q, teacherIds));
          })()
        : db.questions;

    if (requestedSubjectId) {
      pool = pool.filter((q) => topicSubjectMap.get(q.topic_id) === requestedSubjectId);
      if (pool.length === 0) {
        res.status(400).json({
          error: `No questions are available in "${selectedSubject?.name}" yet. Ask your teacher to add questions or pick another subject.`,
        });
        return;
      }
    } else if (pool.length === 0) {
      res.status(400).json({ error: 'No teacher-assigned questions available yet.' });
      return;
    }

    const q1 = pool[Math.floor(Math.random() * pool.length)];
    const q2 = pool[Math.floor(Math.random() * pool.length)];
    const inferredSubId = requestedSubjectId ?? (topicSubjectMap.get(q1.topic_id) || null);
    const inferredSubName =
      selectedSubject?.name ??
      (inferredSubId ? db.subjects.find((s) => s.id === inferredSubId)?.name || null : null);

    const challenge = {
      id: `chl-${crypto.randomUUID()}`,
      challenger_id: actor.id,
      opponent_id: opponentId,
      subject_id: inferredSubId,
      subject_name: inferredSubName,
      status: 'pending' as const,
      challenger_question_id: q1.id,
      opponent_question_id: q2.id,
      challenger_result: null,
      opponent_result: null,
      challenger_steal_result: null,
      opponent_steal_result: null,
      challenger_points: 0,
      opponent_points: 0,
      winner_id: null,
      round_started_at: new Date().toISOString(),
      round_duration_sec: 60,
      created_at: new Date().toISOString(),
    };
    db.challenges.unshift(challenge);
    saveDb();
    broadcastEvent('challenge:updated', { challenge }, (u) => u.id === actor.id || u.id === opponentId);
    res.json({ challenge });
  });

  app.post('/api/challenges/:id/accept', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const c = db.challenges.find((x) => x.id === req.params.id);
    if (!c || c.opponent_id !== req.authUser!.id) {
      res.status(404).json({ error: 'Challenge not found.' });
      return;
    }
    c.status = 'active';
    c.round_started_at = new Date().toISOString();
    saveDb();
    broadcastEvent('challenge:updated', { challenge: c }, (u) => u.id === c.challenger_id || u.id === c.opponent_id);
    res.json({ challenge: c });
  });

  app.post('/api/challenges/:id/decline', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const c = db.challenges.find((x) => x.id === req.params.id);
    if (!c) {
      res.status(404).json({ error: 'Challenge not found.' });
      return;
    }
    c.status = 'declined';
    saveDb();
    broadcastEvent('challenge:updated', { challenge: c }, (u) => u.id === c.challenger_id || u.id === c.opponent_id);
    res.json({ challenge: c });
  });

  app.post('/api/challenges/:id/answer', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const c = db.challenges.find((x) => x.id === req.params.id);
    if (!c || c.status !== 'active') {
      res.status(400).json({ error: 'Active challenge not found.' });
      return;
    }
    const isChallenger = c.challenger_id === actor.id;
    const isSteal = Boolean(req.body?.steal);
    const answer = String(req.body?.answer || '');
    const qId = isSteal
      ? isChallenger
        ? c.opponent_question_id
        : c.challenger_question_id
      : isChallenger
        ? c.challenger_question_id
        : c.opponent_question_id;
    const q = db.questions.find((x) => x.id === qId);
    if (!q) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    let ok =
      q.answer_mode === 'match'
        ? checkMatchAnswer(q.match_pairs || [], answer)
        : q.answer_mode === 'mcq'
          ? checkMcqAnswer(q.answer_groups[0]?.values?.[0] || '', answer)
          : checkAnswerGroups(q.answer_groups, answer);
    if (!ok && q.answer_mode !== 'mcq' && q.answer_mode !== 'match') {
      const subNum = parseNumericOrWordValue(answer);
      const allExpectedNumeric =
        q.answer_groups.length === 1 &&
        q.answer_groups[0].values.length > 0 &&
        q.answer_groups[0].values.every((v) => parseNumericOrWordValue(v) !== null);
      if (q.answer_mode === 'explanation' || !(subNum !== null && allExpectedNumeric)) {
        const topic = db.topics.find((t) => t.id === q.topic_id);
        const subject = topic ? db.subjects.find((s) => s.id === topic.subject_id) : null;
        const reqLang: 'ar' | 'en' | undefined =
          req.body?.language === 'ar' ||
          String(req.headers['accept-language'] || '').toLowerCase().startsWith('ar')
            ? 'ar'
            : req.body?.language === 'en'
              ? 'en'
              : undefined;
        const aiResult = await checkSemanticAnswerWithAi({
          questionTitle: q.title,
          subjectName: subject?.name,
          stage: q.stage,
          answerMode: q.answer_mode || 'short',
          answerGroups: q.answer_groups,
          submittedRaw: answer,
          language: reqLang,
        });
        ok = aiResult.equivalent;
      }
    }
    let pointsAwarded = 0;

    if (isSteal) {
      if (isChallenger) {
        c.challenger_steal_result = ok ? 'correct' : 'wrong';
        if (ok) {
          c.challenger_points += q.points;
          pointsAwarded = q.points;
        }
      } else {
        c.opponent_steal_result = ok ? 'correct' : 'wrong';
        if (ok) {
          c.opponent_points += q.points;
          pointsAwarded = q.points;
        }
      }
    } else {
      if (isChallenger) {
        c.challenger_result = ok ? 'correct' : 'wrong';
        if (ok) {
          c.challenger_points += q.points;
          pointsAwarded = q.points;
        }
      } else {
        c.opponent_result = ok ? 'correct' : 'wrong';
        if (ok) {
          c.opponent_points += q.points;
          pointsAwarded = q.points;
        }
      }
    }

    if (pointsAwarded > 0) {
      actor.score = (actor.score || 0) + pointsAwarded;
    }

    // Auto-finalize if both sides resolved
    const bothOwnDone = Boolean(c.challenger_result && c.opponent_result);
    const chDone = c.challenger_result === 'correct' || Boolean(c.challenger_steal_result);
    const opDone = c.opponent_result === 'correct' || Boolean(c.opponent_steal_result);
    if (bothOwnDone && chDone && opDone) {
      c.status = 'completed';
      c.completed_at = new Date().toISOString();
      c.winner_id =
        c.challenger_points > c.opponent_points
          ? c.challenger_id
          : c.opponent_points > c.challenger_points
            ? c.opponent_id
            : null;
    }
    saveDb();
    broadcastEvent('challenge:updated', { challenge: c }, (u) => u.id === c.challenger_id || u.id === c.opponent_id);
    res.json({ is_correct: ok, points_awarded: pointsAwarded, new_score: actor.score, challenge: c });
  });

  app.post('/api/challenges/:id/timeout', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const c = db.challenges.find((x) => x.id === req.params.id);
    if (!c || c.status !== 'active') {
      res.json({ challenge: c });
      return;
    }
    if (!c.challenger_result) c.challenger_result = 'timeout';
    if (!c.opponent_result) c.opponent_result = 'timeout';
    c.status = 'completed';
    c.completed_at = new Date().toISOString();
    c.winner_id =
      c.challenger_points > c.opponent_points
        ? c.challenger_id
        : c.opponent_points > c.challenger_points
          ? c.opponent_id
          : null;
    saveDb();
    broadcastEvent('challenge:updated', { challenge: c }, (u) => u.id === c.challenger_id || u.id === c.opponent_id);
    res.json({ challenge: c });
  });

  // Crossword Race
  app.post('/api/crosswords', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const opponentId = String(req.body?.opponent_id || '');
    const rawSubjectId = req.body?.subject_id ? String(req.body.subject_id).trim() : '';
    const requestedSubjectId = rawSubjectId && rawSubjectId !== 'all' ? rawSubjectId : null;

    const opponent = db.users.find((u) => u.id === opponentId && u.role === 'student');
    if (!opponent || opponent.id === actor.id || (actor.role !== 'owner' && !isSameSchool(actor.school_id, opponent.school_id))) {
      res.status(400).json({ error: 'Select a valid classmate from your school.' });
      return;
    }

    let selectedSubject: StoredDatabase['subjects'][number] | null = null;
    if (requestedSubjectId) {
      selectedSubject = db.subjects.find((s) => s.id === requestedSubjectId) || null;
      if (!selectedSubject) {
        res.status(404).json({ error: 'Selected subject was not found.' });
        return;
      }
      if (actor.role === 'student' && !isSubjectAllowedForStudent(actor, requestedSubjectId)) {
        res.status(403).json({ error: 'You are not assigned to the selected subject.' });
        return;
      }
    }

    const topicSubjectMap = new Map(db.topics.map((t) => [t.id, t.subject_id]));
    let pool =
      actor.role === 'student'
        ? (() => {
            const teacherIds = getStudentTeacherIds(actor);
            return db.questions.filter((q) => canStudentAccessQuestion(actor, q, teacherIds));
          })()
        : db.questions;

    if (requestedSubjectId) {
      pool = pool.filter((q) => topicSubjectMap.get(q.topic_id) === requestedSubjectId);
      if (pool.length === 0) {
        res.status(400).json({
          error: `No questions are available in "${selectedSubject?.name}" yet. Ask your teacher to add questions or pick another subject.`,
        });
        return;
      }
    } else if (pool.length === 0) {
      res.status(400).json({ error: 'No teacher-assigned questions available yet.' });
      return;
    }

    const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, 9).map((q) => q.id);
    const firstQ = pool.find((q) => q.id === shuffled[0]);
    const inferredSubId = requestedSubjectId ?? (firstQ ? topicSubjectMap.get(firstQ.topic_id) || null : null);
    const inferredSubName =
      selectedSubject?.name ??
      (inferredSubId ? db.subjects.find((s) => s.id === inferredSubId)?.name || null : null);

    const cw = {
      id: `cw-${crypto.randomUUID()}`,
      challenger_id: actor.id,
      opponent_id: opponentId,
      subject_id: inferredSubId,
      subject_name: inferredSubName,
      status: 'pending' as const,
      question_ids: shuffled,
      challenger_progress: {},
      opponent_progress: {},
      winner_id: null,
      round_started_at: new Date().toISOString(),
      round_duration_sec: 120,
      created_at: new Date().toISOString(),
    };
    db.crossword_challenges.unshift(cw);
    saveDb();
    broadcastEvent('crossword:updated', { crossword: cw }, (u) => u.id === actor.id || u.id === opponentId);
    res.json({ crossword: cw });
  });

  app.post('/api/crosswords/:id/accept', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const cw = db.crossword_challenges.find((x) => x.id === req.params.id);
    if (!cw || cw.opponent_id !== req.authUser!.id) {
      res.status(404).json({ error: 'Crossword challenge not found.' });
      return;
    }
    cw.status = 'active';
    cw.round_started_at = new Date().toISOString();
    saveDb();
    broadcastEvent('crossword:updated', { crossword: cw }, (u) => u.id === cw.challenger_id || u.id === cw.opponent_id);
    res.json({ crossword: cw });
  });

  app.post('/api/crosswords/:id/decline', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const cw = db.crossword_challenges.find((x) => x.id === req.params.id);
    if (!cw) {
      res.status(404).json({ error: 'Not found.' });
      return;
    }
    cw.status = 'declined';
    saveDb();
    res.json({ crossword: cw });
  });

  app.post('/api/crosswords/:id/cell', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const cw = db.crossword_challenges.find((x) => x.id === req.params.id);
    if (!cw || cw.status !== 'active') {
      res.status(400).json({ error: 'Crossword race is not active.' });
      return;
    }
    const qId = String(req.body?.question_id || '');
    const rawAnswer = String(req.body?.answer || '');
    const q = db.questions.find((x) => x.id === qId);
    if (!q) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    const isCorrect =
      q.answer_mode === 'match'
        ? checkMatchAnswer(q.match_pairs || [], rawAnswer)
        : q.answer_mode === 'mcq'
          ? checkMcqAnswer(q.answer_groups[0]?.values?.[0] || '', rawAnswer)
          : checkAnswerGroups(q.answer_groups, rawAnswer);
    let wonGame = false;

    if (isCorrect) {
      const isChallenger = cw.challenger_id === actor.id;
      const prog = isChallenger ? cw.challenger_progress : cw.opponent_progress;
      prog[qId] = true;
      if (Object.keys(prog).length >= cw.question_ids.length) {
        cw.status = 'completed';
        cw.winner_id = actor.id;
        wonGame = true;
        actor.score = (actor.score || 0) + 50;
      }
      saveDb();
      broadcastEvent('crossword:updated', { crossword: cw }, (u) => u.id === cw.challenger_id || u.id === cw.opponent_id);
    }

    res.json({ is_correct: isCorrect, won_game: wonGame, new_score: actor.score, crossword: cw });
  });

  app.post('/api/crosswords/solo-check', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const qId = String(req.body?.question_id || '');
    const rawAnswer = String(req.body?.answer || '');
    const q = db.questions.find((x) => x.id === qId);
    if (!q) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    const isCorrect =
      q.answer_mode === 'match'
        ? checkMatchAnswer(q.match_pairs || [], rawAnswer)
        : q.answer_mode === 'mcq'
          ? checkMcqAnswer(q.answer_groups[0]?.values?.[0] || '', rawAnswer)
          : checkAnswerGroups(q.answer_groups, rawAnswer);
    res.json({ is_correct: isCorrect });
  });

  // --- CERTIFICATES (YEAR-GROUP TOP-3 WITH SHARED TIES & CUSTOM AWARDS) ---
  function getCertificateSchoolId(c: { school_id?: string | null; student_id: string; school_name: string }): string | null {
    if (c.school_id) return c.school_id;
    const db = getDb();
    const st = db.users.find((u) => u.id === c.student_id);
    if (st?.school_id) return st.school_id;
    const sch = db.schools.find((s) => s.name === c.school_name);
    return sch?.id ?? null;
  }

  function computeStudentRankInScope(student: StoredUser, allUsers: StoredUser[]): number {
    const yg = (resolveUserYearGroup(student) || '').trim().toLowerCase();
    const sameSchoolStudents = allUsers.filter(
      (u) => u.role === 'student' && isSameSchool(student.school_id, u.school_id),
    );
    const sameYearGroup = yg
      ? sameSchoolStudents.filter((u) => (resolveUserYearGroup(u) || '').trim().toLowerCase() === yg)
      : sameSchoolStudents;
    const pool = sameYearGroup.length > 0 ? sameYearGroup : sameSchoolStudents;
    if (pool.length === 0) return 1;
    const sorted = [...pool].sort(
      (a, b) => (b.score || 0) - (a.score || 0) || (b.questions_solved || 0) - (a.questions_solved || 0),
    );
    let place = 0;
    let prevScore: number | undefined;
    let prevSolved: number | undefined;
    for (const st of sorted) {
      if (st.score !== prevScore || st.questions_solved !== prevSolved) {
        place += 1;
        prevScore = st.score;
        prevSolved = st.questions_solved;
      }
      if (st.id === student.id) return place;
    }
    return 1;
  }

  function enrichCertificateRecord(
    c: StoredDatabase['certificates'][number],
    db: StoredDatabase,
  ) {
    const student = db.users.find((u) => u.id === c.student_id);
    const school =
      db.schools.find((s) => s.id === (c.school_id ?? student?.school_id)) ||
      db.schools.find((s) => s.name === c.school_name) ||
      null;
    const resolvedRank =
      typeof c.rank === 'number' && c.rank > 0
        ? c.rank
        : student
          ? computeStudentRankInScope(student, db.users)
          : 1;
    return {
      ...c,
      school_id: c.school_id ?? student?.school_id ?? school?.id ?? null,
      school_name: school?.name || c.school_name || student?.school_name || 'Campfire',
      year_group: c.year_group || (student ? resolveUserYearGroup(student) : null),
      score: c.score ?? student?.score ?? 0,
      rank: resolvedRank,
      school_logo_url: school?.logo_url ?? null,
      school_background_url: school?.background_url ?? null,
      school_theme_primary: normalizeSchoolHexColor(school?.theme_primary) ?? null,
      school_theme_secondary: normalizeSchoolHexColor(school?.theme_secondary) ?? null,
      school_theme_accent: normalizeSchoolHexColor(school?.theme_accent) ?? null,
    };
  }

  app.get('/api/certificates', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    let list = db.certificates;
    const activeOwnerSchoolId = actor.role === 'owner' ? getActiveOwnerSchoolId() : null;
    if (actor.role === 'owner' && activeOwnerSchoolId) {
      list = list.filter((c) => isSameSchool(activeOwnerSchoolId, getCertificateSchoolId(c)));
    } else if (actor.role !== 'owner') {
      list = list.filter((c) => {
        const certSchoolId = getCertificateSchoolId(c);
        if (!isSameSchool(actor.school_id, certSchoolId)) return false;
        if (actor.role === 'student') {
          return true;
        }
        if (actor.role === 'parent') {
          return true;
        }
        if (actor.role === 'teacher') {
          if (c.awarded_by === actor.id) return true;
          const st = db.users.find((u) => u.id === c.student_id && u.role === 'student');
          return Boolean(st && canAccessStudent(actor, st));
        }
        return true;
      });
    }
    const enriched = list.map((c) => enrichCertificateRecord(c, db));
    res.json({ certificates: enriched });
  });

  app.post('/api/certificates/generate', requireAuth, requireRole('owner', 'admin'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const activeOwnerSchoolId = actor.role === 'owner' ? getActiveOwnerSchoolId() : null;
    const students = db.users.filter(
      (u) =>
        u.role === 'student' &&
        (actor.role === 'owner'
          ? !activeOwnerSchoolId || isSameSchool(activeOwnerSchoolId, u.school_id)
          : isSameSchool(actor.school_id, u.school_id)),
    );

    if (students.length === 0) {
      res.json({ created: 0, certificates: [] });
      return;
    }
    const now = new Date();
    const weekEnd = now.toISOString().slice(0, 10);
    const weekStart = new Date(now.getTime() - 7 * 86400000).toISOString().slice(0, 10);

    // Group separately by School AND Year Group so each school's Year Group has its own Top 3 (including ties)
    const buckets = new Map<string, { schoolId: string | null; ygName: string; list: StoredUser[] }>();
    for (const st of students) {
      const ygName = resolveUserYearGroup(st) || 'General';
      const schoolKey = st.school_id || 'default';
      const bucketKey = `${schoolKey}::${ygName.toLowerCase()}`;
      const existingBucket = buckets.get(bucketKey) || { schoolId: st.school_id ?? null, ygName, list: [] };
      existingBucket.list.push(st);
      buckets.set(bucketKey, existingBucket);
    }

    let created = 0;
    for (const bucket of buckets.values()) {
      const sorted = [...bucket.list].sort(
        (a, b) => (b.score || 0) - (a.score || 0) || (b.questions_solved || 0) - (a.questions_solved || 0),
      );

      let rank = 0;
      let prevScore: number | undefined;
      let prevSolved: number | undefined;

      for (const st of sorted) {
        if (st.score !== prevScore || st.questions_solved !== prevSolved) {
          rank += 1;
          prevScore = st.score;
          prevSolved = st.questions_solved;
        }
        if (rank > 3) break;
        const exists = db.certificates.some(
          (c) => c.certificate_type !== 'custom' && c.week_start === weekStart && c.student_id === st.id,
        );
        if (!exists) {
          const sch = db.schools.find((s) => s.id === (st.school_id ?? bucket.schoolId));
          db.certificates.unshift({
            id: `cert-${crypto.randomUUID()}`,
            certificate_type: 'weekly',
            week_start: weekStart,
            week_end: weekEnd,
            student_id: st.id,
            student_name: st.full_name,
            school_id: st.school_id ?? bucket.schoolId ?? null,
            school_name: sch?.name || st.school_name || 'Campfire',
            year_group: bucket.ygName,
            rank,
            score: st.score || 0,
            questions_solved: st.questions_solved || 0,
            generated_at: now.toISOString(),
          });
          created += 1;

          const parents = findParentsForStudent(st.id);
          const isArCert = req.body?.language === 'ar' || containsArabicText(st.full_name);
          const certTitle = isArCert ? 'شهادة تفوق أسبوعية جديدة' : 'New Weekly Certificate Awarded';
          const certBody = isArCert
            ? `مبارك! حصل الطالب/ة ${st.full_name} على شهادة التفوق الأسبوعية بالمركز #${rank} (${bucket.ygName}) بمجموع ${st.score || 0} نقطة.`
            : `Congratulations! ${st.full_name} earned a Weekly Achievement Certificate (Rank #${rank} in ${bucket.ygName}, ${st.score || 0} pts).`;
          void sendDevicePushToUsers([st.id, ...parents.map((p) => p.id)], {
            title: certTitle,
            body: certBody,
            tag: `cert-weekly-${st.id}-${weekStart}`,
            dir: isArCert ? 'rtl' : 'ltr',
          });
        }
      }
    }

    saveDb();
    broadcastEvent('certificates:updated', { created });
    const visibleAfter =
      actor.role === 'owner'
        ? activeOwnerSchoolId
          ? db.certificates.filter((c) => isSameSchool(activeOwnerSchoolId, getCertificateSchoolId(c)))
          : db.certificates
        : db.certificates.filter((c) => isSameSchool(actor.school_id, getCertificateSchoolId(c)));
    res.json({ created, certificates: visibleAfter.map((c) => enrichCertificateRecord(c, db)) });
  });

  app.post('/api/certificates/issue', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const rawIds: string[] = Array.isArray(req.body?.student_ids)
      ? req.body.student_ids.map((x: unknown) => String(x || '').trim()).filter(Boolean)
      : req.body?.student_id
        ? [String(req.body.student_id).trim()]
        : [];
    const uniqueStudentIds = Array.from(new Set(rawIds));
    if (uniqueStudentIds.length === 0) {
      res.status(400).json({ error: 'Select at least one student to generate a certificate for.' });
      return;
    }

    const title = String(req.body?.title || 'Certificate of Achievement').trim().slice(0, 120) || 'Certificate of Achievement';
    const reason = String(req.body?.reason || '').trim().slice(0, 320);
    const awardDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body?.award_date || ''))
      ? String(req.body.award_date)
      : new Date().toISOString().slice(0, 10);
    const parsedExplicitRank = Number(req.body?.rank);
    const explicitRank =
      Number.isInteger(parsedExplicitRank) && parsedExplicitRank >= 1 && parsedExplicitRank <= 999
        ? parsedExplicitRank
        : null;

    const createdCerts = [];
    const nowIso = new Date().toISOString();

    for (const sid of uniqueStudentIds) {
      const student = db.users.find((u) => u.id === sid && u.role === 'student');
      if (!student) {
        res.status(404).json({ error: 'Selected student was not found.' });
        return;
      }
      if (!canAccessStudent(actor, student)) {
        res.status(403).json({ error: `You do not have access to issue a certificate to ${student.full_name}.` });
        return;
      }
      const studentSchool = db.schools.find((s) => s.id === (student.school_id ?? actor.school_id));
      const assignedRank = explicitRank ?? computeStudentRankInScope(student, db.users);
      const cert = {
        id: `cert-${crypto.randomUUID()}`,
        certificate_type: 'custom' as const,
        title,
        reason: reason || 'For outstanding dedication, effort, and academic progress.',
        awarded_by: actor.id,
        awarded_by_name: actor.full_name,
        week_start: awardDate,
        week_end: awardDate,
        student_id: student.id,
        student_name: student.full_name,
        school_id: student.school_id ?? actor.school_id ?? null,
        school_name: studentSchool?.name || student.school_name || 'Campfire',
        year_group: resolveUserYearGroup(student),
        rank: assignedRank,
        score: student.score || 0,
        questions_solved: student.questions_solved || 0,
        generated_at: nowIso,
      };
      db.certificates.unshift(cert);
      createdCerts.push(enrichCertificateRecord(cert, db));

      const parents = findParentsForStudent(student.id);
      const isArCert =
        req.body?.language === 'ar' ||
        containsArabicText(title) ||
        containsArabicText(reason) ||
        containsArabicText(student.full_name);
      const certTitle = isArCert ? 'شهادة تقدير جديدة' : 'New Achievement Certificate';
      const certBody = isArCert
        ? `حصل الطالب/ة ${student.full_name} على "${title}" (المركز #${assignedRank}) من ${actor.full_name}.`
        : `${student.full_name} was awarded "${title}" (Rank #${assignedRank}) by ${actor.full_name}.`;
      void sendDevicePushToUsers([student.id, ...parents.map((p) => p.id)], {
        title: certTitle,
        body: certBody,
        tag: `cert-issue-${cert.id}`,
        dir: isArCert ? 'rtl' : 'ltr',
      });
    }

    saveDb();
    broadcastEvent('certificates:updated', { created: createdCerts.length });
    res.json({ created: createdCerts.length, certificates: createdCerts });
  });

  app.delete('/api/certificates/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const cert = db.certificates.find((c) => c.id === req.params.id);
    if (!cert) {
      res.status(404).json({ error: 'Certificate not found.' });
      return;
    }
    if (actor.role !== 'owner' && !isSameSchool(actor.school_id, getCertificateSchoolId(cert))) {
      res.status(403).json({ error: 'You can only manage certificates in your school.' });
      return;
    }
    if (actor.role === 'teacher' && cert.awarded_by !== actor.id) {
      res.status(403).json({ error: 'Teachers can only delete certificates they issued.' });
      return;
    }
    db.certificates = db.certificates.filter((c) => c.id !== cert.id);
    saveDb();
    broadcastEvent('certificates:updated', { deleted_id: cert.id });
    res.json({ ok: true });
  });

  // --- TEACHER DATA ANALYSIS (STANDARDS MASTERY, MULTI-PAPER & QUESTION SCORING) ---
  function sanitizeAssessmentPayload(
    rawQuestions: unknown,
    rawScores: unknown,
    rawPapers: unknown,
    rawCatalog: unknown,
    actor: StoredUser,
  ):
    | {
        ok: true;
        papers: Array<{ id: string; name: string }>;
        standards_catalog: Array<{ code: string; board?: string; meaning?: string }>;
        questions: Array<{
          id: string;
          label: string;
          prompt?: string;
          max_mark: number;
          paper_id?: string | null;
          standards: string[];
        }>;
        scores: Record<string, Record<string, number | null>>;
      }
    | { ok: false; error: string } {
    if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
      return { ok: false, error: 'Add at least 1 question with standards to this assessment.' };
    }

    const papers: Array<{ id: string; name: string }> = [];
    if (Array.isArray(rawPapers)) {
      const seenPaperIds = new Set<string>();
      for (let idx = 0; idx < rawPapers.length; idx++) {
        const p = rawPapers[idx] as Record<string, unknown>;
        const id = p?.id ? String(p.id).trim() : `paper-${idx + 1}`;
        const name = String(p?.name || `Paper ${idx + 1}`).trim().slice(0, 60) || `Paper ${idx + 1}`;
        if (!seenPaperIds.has(id)) {
          seenPaperIds.add(id);
          papers.push({ id, name });
        }
      }
    }

    const standards_catalog: Array<{ code: string; board?: string; meaning?: string }> = [];
    if (Array.isArray(rawCatalog)) {
      const seenCodes = new Set<string>();
      for (const item of rawCatalog) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const code = String(rec.code || '').trim().slice(0, 60);
        if (!code || seenCodes.has(code.toLowerCase())) continue;
        seenCodes.add(code.toLowerCase());
        const board = rec.board ? String(rec.board).trim().slice(0, 40) : undefined;
        const meaning = rec.meaning ? String(rec.meaning).trim().slice(0, 320) : undefined;
        standards_catalog.push({
          code,
          ...(board ? { board } : {}),
          ...(meaning ? { meaning } : {}),
        });
      }
    }

    const questions: Array<{
      id: string;
      label: string;
      prompt?: string;
      max_mark: number;
      paper_id?: string | null;
      standards: string[];
    }> = [];
    const maxByQId = new Map<string, number>();

    for (let i = 0; i < rawQuestions.length; i++) {
      const item = rawQuestions[i] as Record<string, unknown>;
      const id = item?.id ? String(item.id).trim() : `saq-${crypto.randomUUID()}`;
      const label = String(item?.label || `Q${i + 1}`).trim().slice(0, 80) || `Q${i + 1}`;
      const prompt = item?.prompt ? String(item.prompt).trim().slice(0, 300) : undefined;
      const maxMark = Math.round(Math.max(0.5, Math.min(1000, Number(item?.max_mark) || 1)) * 100) / 100;
      const paperId = item?.paper_id ? String(item.paper_id).trim() : null;
      const standards = normalizeStandardsList(item?.standards);
      if (standards.length === 0) {
        return { ok: false, error: `${label} needs at least 1 standard tag.` };
      }
      questions.push({
        id,
        label,
        ...(prompt ? { prompt } : {}),
        max_mark: maxMark,
        ...(paperId ? { paper_id: paperId } : {}),
        standards,
      });
      maxByQId.set(id, maxMark);
    }

    const db = getDb();
    const scores: Record<string, Record<string, number | null>> = {};
    if (rawScores && typeof rawScores === 'object') {
      for (const [studentId, qMap] of Object.entries(rawScores as Record<string, unknown>)) {
        const student = db.users.find((u) => u.id === studentId && u.role === 'student');
        if (!student || !canAccessStudent(actor, student)) continue;
        if (!qMap || typeof qMap !== 'object') continue;
        const cleanRow: Record<string, number | null> = {};
        for (const [qId, val] of Object.entries(qMap as Record<string, unknown>)) {
          const maxM = maxByQId.get(qId);
          if (maxM === undefined) continue;
          if (val === null || val === undefined || val === '') {
            cleanRow[qId] = null;
          } else {
            const num = Number(val);
            if (!Number.isFinite(num)) continue;
            cleanRow[qId] = Math.round(Math.max(0, Math.min(maxM, num)) * 100) / 100;
          }
        }
        if (Object.keys(cleanRow).length > 0) {
          scores[studentId] = cleanRow;
        }
      }
    }

    return { ok: true, papers, standards_catalog, questions, scores };
  }

  function getAssessmentSchoolId(a: { school_id?: string | null; teacher_id: string }): string | null {
    if (a.school_id) return a.school_id;
    const db = getDb();
    return db.users.find((u) => u.id === a.teacher_id)?.school_id ?? null;
  }

  app.get(
    '/api/standards-assessments',
    requireAuth,
    requireRole('owner', 'admin', 'teacher'),
    (req: AuthedRequest, res: Response) => {
      const db = getDb();
      const actor = req.authUser!;
      let list = db.standard_assessments;
      const activeOwnerSchoolId = actor.role === 'owner' ? getActiveOwnerSchoolId() : null;
      if (actor.role === 'owner' && activeOwnerSchoolId) {
        list = list.filter((a) => isSameSchool(activeOwnerSchoolId, getAssessmentSchoolId(a)));
      } else if (actor.role === 'teacher') {
        const accessibleTeachers = getAccessibleTeacherIds(actor);
        const teacherSubjects = getTeacherSubjectIds(actor);
        const teacherClassIds = getTeacherClassIds(actor);
        list = list.filter((a) => {
          if (!isSameSchool(actor.school_id, getAssessmentSchoolId(a))) return false;
          if (a.class_id && !teacherClassIds.has(a.class_id)) return false;
          return (
            accessibleTeachers.has(a.teacher_id) ||
            (Boolean(a.subject_id) && teacherSubjects.has(a.subject_id!) && getHierarchyRank(actor) >= 1 && !a.class_id)
          );
        });
      } else if (actor.role === 'admin') {
        list = list.filter((a) => isSameSchool(actor.school_id, getAssessmentSchoolId(a)));
      }

      const assessments = list
        .map((a) => {
          const filteredScores: Record<string, Record<string, number | null>> = {};
          for (const [studentId, qMap] of Object.entries(a.scores || {})) {
            const st = db.users.find((u) => u.id === studentId && u.role === 'student');
            if (st && canAccessStudent(actor, st)) {
              filteredScores[studentId] = qMap;
            }
          }
          return {
            ...a,
            scores: filteredScores,
            teacher_name: db.users.find((u) => u.id === a.teacher_id)?.full_name || 'Teacher',
            subject_name: a.subject_id ? db.subjects.find((s) => s.id === a.subject_id)?.name || '' : '',
            class_name: a.class_id ? db.classes.find((c) => c.id === a.class_id)?.name || '' : 'All Students',
          };
        })
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at));

      res.json({ assessments });
    },
  );

  app.post(
    '/api/standards-assessments',
    requireAuth,
    requireRole('owner', 'admin', 'teacher'),
    (req: AuthedRequest, res: Response) => {
      const db = getDb();
      const actor = req.authUser!;
      const title = String(req.body?.title || '').trim().slice(0, 140);
      if (!title) {
        res.status(400).json({ error: 'Assessment title is required.' });
        return;
      }
      const subjectId = req.body?.subject_id ? String(req.body.subject_id) : null;
      const classId = req.body?.class_id ? String(req.body.class_id) : null;
      const cls = classId ? db.classes.find((c) => c.id === classId) : null;
      if (classId && (!cls || (actor.role !== 'owner' && !isSameSchool(actor.school_id, cls.school_id)))) {
        res.status(403).json({ error: 'Selected class does not belong to your school.' });
        return;
      }
      if (actor.role === 'teacher') {
        if (subjectId && !getTeacherSubjectIds(actor).has(subjectId)) {
          res.status(403).json({ error: 'Teachers can only create assessments for their assigned subjects.' });
          return;
        }
        if (cls && !getTeacherClassIds(actor).has(cls.id)) {
          res.status(403).json({ error: 'Teachers can only create assessments for their own classes.' });
          return;
        }
      }
      const parsed = sanitizeAssessmentPayload(
        req.body?.questions,
        req.body?.scores,
        req.body?.papers,
        req.body?.standards_catalog,
        actor,
      );
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }

      const now = new Date().toISOString();
      const assessmentDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body?.assessment_date || ''))
        ? String(req.body.assessment_date)
        : now.slice(0, 10);

      const record = {
        id: `sa-${crypto.randomUUID()}`,
        teacher_id: actor.id,
        school_id: resolveCreateSchoolId(actor, req.body?.school_id, cls?.school_id),
        title,
        subject_id: subjectId,
        class_id: classId,
        assessment_date: assessmentDate,
        source_quiz_id: req.body?.source_quiz_id ? String(req.body.source_quiz_id) : null,
        papers: parsed.papers,
        standards_catalog: parsed.standards_catalog,
        questions: parsed.questions,
        scores: parsed.scores,
        created_at: now,
        updated_at: now,
      };
      db.standard_assessments.unshift(record);
      saveDb();
      res.json({ assessment: record });
    },
  );

  app.put(
    '/api/standards-assessments/:id',
    requireAuth,
    requireRole('owner', 'admin', 'teacher'),
    (req: AuthedRequest, res: Response) => {
      const db = getDb();
      const actor = req.authUser!;
      const existing = db.standard_assessments.find((a) => a.id === req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Data analysis assessment not found.' });
        return;
      }
      if (actor.role !== 'owner' && !isSameSchool(actor.school_id, getAssessmentSchoolId(existing))) {
        res.status(403).json({ error: 'You can only manage assessments in your school.' });
        return;
      }
      if (actor.role === 'teacher' && existing.teacher_id !== actor.id) {
        res.status(403).json({ error: 'You can view staff assessments, but only edit your own.' });
        return;
      }

      const title =
        req.body?.title !== undefined ? String(req.body.title || '').trim().slice(0, 140) : existing.title;
      if (!title) {
        res.status(400).json({ error: 'Assessment title is required.' });
        return;
      }
      const subjectId =
        req.body?.subject_id !== undefined
          ? req.body.subject_id
            ? String(req.body.subject_id)
            : null
          : existing.subject_id ?? null;
      const nextClassId =
        req.body?.class_id !== undefined
          ? req.body.class_id
            ? String(req.body.class_id)
            : null
          : existing.class_id ?? null;
      if (nextClassId) {
        const cls = db.classes.find((c) => c.id === nextClassId);
        if (!cls || (actor.role !== 'owner' && !isSameSchool(actor.school_id, cls.school_id))) {
          res.status(403).json({ error: 'Selected class does not belong to your school.' });
          return;
        }
        if (actor.role === 'teacher' && !getTeacherClassIds(actor).has(cls.id)) {
          res.status(403).json({ error: 'Teachers can only assign assessments to their own classes.' });
          return;
        }
      }
      if (actor.role === 'teacher' && subjectId && !getTeacherSubjectIds(actor).has(subjectId)) {
        res.status(403).json({ error: 'Teachers can only assign subjects they teach.' });
        return;
      }

      const parsed = sanitizeAssessmentPayload(
        req.body?.questions !== undefined ? req.body.questions : existing.questions,
        req.body?.scores !== undefined ? req.body.scores : existing.scores,
        req.body?.papers !== undefined ? req.body.papers : existing.papers,
        req.body?.standards_catalog !== undefined ? req.body.standards_catalog : existing.standards_catalog,
        actor,
      );
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }

      existing.title = title;
      existing.subject_id = subjectId;
      existing.class_id = nextClassId;
      if (!existing.school_id && actor.school_id) existing.school_id = actor.school_id;
      if (req.body?.assessment_date && /^\d{4}-\d{2}-\d{2}$/.test(String(req.body.assessment_date))) {
        existing.assessment_date = String(req.body.assessment_date);
      }
      existing.papers = parsed.papers;
      existing.standards_catalog = parsed.standards_catalog;
      existing.questions = parsed.questions;
      existing.scores = parsed.scores;
      existing.updated_at = new Date().toISOString();

      saveDb();
      res.json({ assessment: existing });
    },
  );

  app.delete(
    '/api/standards-assessments/:id',
    requireAuth,
    requireRole('owner', 'admin', 'teacher'),
    (req: AuthedRequest, res: Response) => {
      const db = getDb();
      const actor = req.authUser!;
      const existing = db.standard_assessments.find((a) => a.id === req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Data analysis assessment not found.' });
        return;
      }
      if (actor.role !== 'owner' && !isSameSchool(actor.school_id, getAssessmentSchoolId(existing))) {
        res.status(403).json({ error: 'You can only delete assessments belonging to your school.' });
        return;
      }
      if (actor.role === 'teacher' && existing.teacher_id !== actor.id) {
        res.status(403).json({ error: 'Teachers can only delete assessments they created.' });
        return;
      }
      db.standard_assessments = db.standard_assessments.filter((a) => a.id !== existing.id);
      saveDb();
      res.json({ ok: true });
    },
  );

  // ==========================================
  // TASK REQUESTS (Owner / Admin / HoD / HoS -> Teachers)
  // ==========================================
  const VALID_TASK_URGENCY = new Set(['low', 'medium', 'high', 'urgent']);
  const VALID_TASK_STATUS = new Set(['pending', 'in_progress', 'completed']);

  app.get(
    '/api/tasks',
    requireAuth,
    requireRole('owner', 'admin', 'teacher'),
    (req: AuthedRequest, res: Response) => {
      res.json({ tasks: getScopedTasks(req.authUser!) });
    },
  );

  app.post(
    '/api/tasks',
    requireAuth,
    requireRole('owner', 'admin', 'teacher'),
    (req: AuthedRequest, res: Response) => {
      const db = getDb();
      const actor = req.authUser!;
      if (getHierarchyRank(actor) < 1) {
        res.status(403).json({
          error: 'Only Owners, Admins, Heads of Department, or Heads of Subject can assign tasks.',
        });
        return;
      }

      const assignedToId = String(req.body?.assigned_to || '').trim();
      const targetUser = db.users.find((u) => u.id === assignedToId);
      if (!targetUser || (targetUser.role !== 'teacher' && targetUser.role !== 'admin')) {
        res.status(404).json({ error: 'Selected staff member was not found.' });
        return;
      }

      const supervised = getSupervisedStaffIds(actor);
      if (actor.role !== 'owner' && !supervised.has(targetUser.id)) {
        res.status(403).json({ error: 'You can only assign tasks to staff members you supervise.' });
        return;
      }

      const title = String(req.body?.title || '').trim().slice(0, 140);
      if (!title) {
        res.status(400).json({ error: 'Task title is required.' });
        return;
      }

      const dueDate = String(req.body?.due_date || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
        res.status(400).json({ error: 'Please select a valid deadline date (YYYY-MM-DD).' });
        return;
      }

      const rawUrgency = String(req.body?.urgency || 'medium').toLowerCase();
      const urgency = VALID_TASK_URGENCY.has(rawUrgency)
        ? (rawUrgency as 'low' | 'medium' | 'high' | 'urgent')
        : 'medium';
      const description = String(req.body?.description || '').trim().slice(0, 2000);
      const now = new Date().toISOString();

      const roleLabel = getHierarchyLabelForUser(actor);
      const task = {
        id: `task-${crypto.randomUUID()}`,
        school_id: targetUser.school_id ?? actor.school_id ?? null,
        title,
        description,
        created_by: actor.id,
        created_by_name: actor.full_name,
        created_by_role: roleLabel,
        created_by_role_label: roleLabel,
        assigned_to: targetUser.id,
        assigned_to_name: targetUser.full_name,
        due_date: dueDate,
        urgency,
        status: 'pending' as const,
        teacher_note: null,
        completed_at: null,
        created_at: now,
        updated_at: now,
      };

      if (!Array.isArray(db.tasks)) db.tasks = [];
      db.tasks.unshift(task);
      saveDb();

      broadcastEvent(
        'tasks:updated',
        { task },
        (u) =>
          u.id === task.assigned_to ||
          u.id === task.created_by ||
          u.role === 'owner' ||
          (u.role === 'admin' && (!u.school_id || u.school_id === targetUser.school_id)),
      );
      if (task.assigned_to !== actor.id) {
        void sendDevicePushToUsers([task.assigned_to], {
          title: `New Task Assigned: ${task.title}`,
          body: `From ${actor.full_name} · Due ${task.due_date} (${task.urgency.toUpperCase()})`,
          tag: `task-${task.id}`,
        });
      }

      res.status(201).json({ task });
    },
  );

  app.patch(
    '/api/tasks/:id',
    requireAuth,
    requireRole('owner', 'admin', 'teacher'),
    (req: AuthedRequest, res: Response) => {
      const db = getDb();
      const actor = req.authUser!;
      const task = (db.tasks || []).find((t) => t.id === req.params.id);
      if (!task) {
        res.status(404).json({ error: 'Task not found.' });
        return;
      }

      const supervised = getSupervisedStaffIds(actor);
      const taskSchoolId = task.school_id ?? db.users.find((u) => u.id === task.assigned_to)?.school_id ?? null;
      const isManager =
        actor.role === 'owner' ||
        (actor.role === 'admin' && isSameSchool(actor.school_id, taskSchoolId)) ||
        task.created_by === actor.id ||
        supervised.has(task.assigned_to);
      const isAssignee = task.assigned_to === actor.id;

      if (!isManager && !isAssignee) {
        res.status(403).json({ error: 'Not allowed to update this task.' });
        return;
      }

      if (isManager) {
        if (req.body?.title !== undefined) {
          const nextTitle = String(req.body.title || '').trim().slice(0, 140);
          if (!nextTitle) {
            res.status(400).json({ error: 'Task title cannot be empty.' });
            return;
          }
          task.title = nextTitle;
        }
        if (req.body?.description !== undefined) {
          task.description = String(req.body.description || '').trim().slice(0, 2000);
        }
        if (req.body?.due_date !== undefined) {
          const nextDate = String(req.body.due_date || '').trim();
          if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
            res.status(400).json({ error: 'Invalid deadline date.' });
            return;
          }
          task.due_date = nextDate;
        }
        if (req.body?.urgency !== undefined) {
          const u = String(req.body.urgency).toLowerCase();
          if (VALID_TASK_URGENCY.has(u)) {
            task.urgency = u as 'low' | 'medium' | 'high' | 'urgent';
          }
        }
      }

      if (req.body?.status !== undefined) {
        const s = String(req.body.status).toLowerCase();
        if (!VALID_TASK_STATUS.has(s)) {
          res.status(400).json({ error: 'Invalid task status.' });
          return;
        }
        task.status = s as 'pending' | 'in_progress' | 'completed';
        task.completed_at = task.status === 'completed' ? new Date().toISOString() : null;
      }

      if (req.body?.teacher_note !== undefined) {
        const note = String(req.body.teacher_note || '').trim().slice(0, 1000);
        task.teacher_note = note || null;
      }

      task.updated_at = new Date().toISOString();
      saveDb();

      const assigneeUser = db.users.find((u) => u.id === task.assigned_to);
      broadcastEvent(
        'tasks:updated',
        { task },
        (u) =>
          u.id === task.assigned_to ||
          u.id === task.created_by ||
          u.role === 'owner' ||
          (u.role === 'admin' && isSameSchool(u.school_id, assigneeUser?.school_id)),
      );
      const taskPushTarget =
        isAssignee && !isManager
          ? task.created_by
          : task.assigned_to !== actor.id
            ? task.assigned_to
            : null;
      if (taskPushTarget) {
        void sendDevicePushToUsers([taskPushTarget], {
          title: `Task Updated: ${task.title}`,
          body: `${actor.full_name} updated status to ${task.status.replace('_', ' ')}`,
          tag: `task-upd-${task.id}`,
        });
      }

      res.json({ task });
    },
  );

  app.delete(
    '/api/tasks/:id',
    requireAuth,
    requireRole('owner', 'admin', 'teacher'),
    (req: AuthedRequest, res: Response) => {
      const db = getDb();
      const actor = req.authUser!;
      const task = (db.tasks || []).find((t) => t.id === req.params.id);
      if (!task) {
        res.status(404).json({ error: 'Task not found.' });
        return;
      }

      const assigneeUser = db.users.find((u) => u.id === task.assigned_to);
      const taskSchoolId = task.school_id ?? assigneeUser?.school_id ?? null;
      const canDelete =
        actor.role === 'owner' ||
        (actor.role === 'admin' && isSameSchool(actor.school_id, taskSchoolId)) ||
        task.created_by === actor.id;
      if (!canDelete) {
        res.status(403).json({ error: 'Only the requester, School Admin, or Owner can delete this task.' });
        return;
      }

      db.tasks = db.tasks.filter((t) => t.id !== task.id);
      saveDb();

      broadcastEvent(
        'tasks:updated',
        { deletedId: task.id },
        (u) =>
          u.id === task.assigned_to ||
          u.id === task.created_by ||
          u.role === 'owner' ||
          (u.role === 'admin' && isSameSchool(u.school_id, assigneeUser?.school_id)),
      );

      res.json({ ok: true });
    },
  );

  // --- TEACHER WEEKLY PLANS (CREATE, EDIT, SHARE WITH STUDENTS & PARENTS) ---
  function doesPlanTargetStudent(
    student: StoredUser,
    plan: StoredDatabase['weekly_plans'][number],
  ): boolean {
    const db = getDb();
    const creator = db.users.find((u) => u.id === plan.teacher_id);
    const planSchoolId = plan.school_id ?? creator?.school_id ?? null;
    if (creator?.role !== 'owner' && !isSameSchool(planSchoolId, student.school_id)) {
      return false;
    }
    const tIds = getStudentTeacherIds(student);
    const teacherReachable =
      tIds.has(plan.teacher_id) ||
      creator?.role === 'owner' ||
      (creator?.role === 'admin' && isSameSchool(planSchoolId, student.school_id)) ||
      (plan.assignment_scope === 'selected' &&
        Boolean(plan.student_ids?.includes(student.id)) &&
        Boolean(creator && canAccessStudent(creator, student)));
    if (!teacherReachable) {
      return false;
    }
    if (plan.assignment_scope === 'class') {
      return Boolean(plan.class_id && student.class_id === plan.class_id);
    }
    if (plan.assignment_scope === 'year_group') {
      return Boolean(plan.target_year_group && matchesStudentYearGroup(student, plan.target_year_group));
    }
    if (plan.assignment_scope === 'selected') {
      return Boolean(Array.isArray(plan.student_ids) && plan.student_ids.includes(student.id));
    }
    return true;
  }

  function sanitizeWeeklyPlanDays(rawDays: unknown) {
    if (!Array.isArray(rawDays)) return [];
    const cleaned: Array<{ day: string; focus: string; activities: string; homework?: string }> = [];
    for (const row of rawDays) {
      if (!row || typeof row !== 'object') continue;
      const day = String((row as { day?: unknown }).day || '').trim().slice(0, 40);
      const focus = String((row as { focus?: unknown }).focus || '').trim().slice(0, 300);
      const activities = String((row as { activities?: unknown }).activities || '').trim().slice(0, 1200);
      const homework = String((row as { homework?: unknown }).homework || '').trim().slice(0, 600);
      if (!day) continue;
      if (!focus && !activities && !homework) continue;
      cleaned.push({
        day,
        focus,
        activities,
        ...(homework ? { homework } : {}),
      });
    }
    return cleaned.slice(0, 10);
  }

  function enrichWeeklyPlan(
    plan: StoredDatabase['weekly_plans'][number],
    actor: StoredUser,
    matchedChildNames?: string[],
  ) {
    const db = getDb();
    const teacherName = db.users.find((u) => u.id === plan.teacher_id)?.full_name || 'Teacher';
    const subjectName = plan.subject_id
      ? db.subjects.find((s) => s.id === plan.subject_id)?.name || undefined
      : undefined;
    const className = plan.class_id
      ? db.classes.find((c) => c.id === plan.class_id)?.name || 'Class'
      : undefined;
    const targetLabel =
      plan.assignment_scope === 'selected'
        ? `${plan.student_ids?.length || 0} Selected Student(s)`
        : plan.assignment_scope === 'class' && className
          ? `Class: ${className}`
          : plan.assignment_scope === 'year_group' && plan.target_year_group
            ? `Year Group: ${plan.target_year_group}`
            : 'All Students';
    const isStaff = actor.role === 'owner' || actor.role === 'admin' || actor.role === 'teacher';
    return {
      ...plan,
      ...(isStaff ? {} : { student_ids: undefined }),
      teacher_name: teacherName,
      subject_name: subjectName,
      class_name: className,
      target_label: targetLabel,
      ...(matchedChildNames && matchedChildNames.length > 0 ? { matched_child_names: matchedChildNames } : {}),
    };
  }

  app.get('/api/weekly-plans', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const allPlans = db.weekly_plans || [];
    const results: Array<ReturnType<typeof enrichWeeklyPlan>> = [];

    if (actor.role === 'owner') {
      const activeSchoolId = getActiveOwnerSchoolId();
      for (const p of allPlans) {
        const creator = db.users.find((u) => u.id === p.teacher_id);
        if (!activeSchoolId || isSameSchool(activeSchoolId, p.school_id ?? creator?.school_id)) {
          results.push(enrichWeeklyPlan(p, actor));
        }
      }
    } else if (actor.role === 'admin') {
      for (const p of allPlans) {
        const creator = db.users.find((u) => u.id === p.teacher_id);
        if (isSameSchool(actor.school_id, p.school_id ?? creator?.school_id)) {
          results.push(enrichWeeklyPlan(p, actor));
        }
      }
    } else if (actor.role === 'teacher') {
      const accessibleTeachers = getAccessibleTeacherIds(actor);
      const allowedSubjects = getTeacherSubjectIds(actor);
      for (const p of allPlans) {
        const creator = db.users.find((u) => u.id === p.teacher_id);
        if (!isSameSchool(actor.school_id, p.school_id ?? creator?.school_id)) continue;
        if (
          accessibleTeachers.has(p.teacher_id) ||
          (p.subject_id && allowedSubjects.has(p.subject_id))
        ) {
          results.push(enrichWeeklyPlan(p, actor));
        }
      }
    } else if (actor.role === 'student') {
      for (const p of allPlans) {
        if (!p.share_with_students) continue;
        if (doesPlanTargetStudent(actor, p)) {
          results.push(enrichWeeklyPlan(p, actor));
        }
      }
    } else if (actor.role === 'parent') {
      const children = db.users.filter(
        (u) => u.role === 'student' && actor.child_ids?.includes(u.id),
      );
      for (const p of allPlans) {
        if (!p.share_with_parents) continue;
        const matchedNames = children
          .filter((ch) => doesPlanTargetStudent(ch, p))
          .map((ch) => ch.full_name);
        if (matchedNames.length > 0) {
          results.push(enrichWeeklyPlan(p, actor, matchedNames));
        }
      }
    }

    results.sort((a, b) => b.week_start.localeCompare(a.week_start) || b.updated_at.localeCompare(a.updated_at));
    res.json({ weekly_plans: results });
  });

  app.post('/api/weekly-plans', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const title = String(req.body?.title || '').trim().slice(0, 160);
    const weekStart = String(req.body?.week_start || '').trim();
    const weekEnd = String(req.body?.week_end || '').trim();
    const subjectId = req.body?.subject_id ? String(req.body.subject_id).trim() : null;
    const summary = req.body?.summary ? String(req.body.summary).trim().slice(0, 2000) : '';
    const days = sanitizeWeeklyPlanDays(req.body?.days);

    if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(weekStart) || !/^\d{4}-\d{2}-\d{2}$/.test(weekEnd)) {
      res.status(400).json({ error: 'Plan title, week start date, and week end date are required.' });
      return;
    }
    if (weekEnd < weekStart) {
      res.status(400).json({ error: 'Week end date must be on or after week start date.' });
      return;
    }
    if (days.length === 0 && !summary) {
      res.status(400).json({ error: 'Add a weekly overview or at least one day entry.' });
      return;
    }
    if (subjectId) {
      const sub = db.subjects.find((s) => s.id === subjectId);
      if (!sub) {
        res.status(404).json({ error: 'Selected subject was not found.' });
        return;
      }
      if (actor.role === 'teacher' && !getTeacherSubjectIds(actor).has(subjectId)) {
        res.status(403).json({ error: 'Teachers can only create weekly plans for their assigned subjects.' });
        return;
      }
    }

    const assignment = resolveQuizAssignmentInput(actor, req.body || {});
    if (!assignment.ok) {
      res.status(assignment.status).json({ error: assignment.error });
      return;
    }

    const now = new Date().toISOString();
    const plan = {
      id: `wp-${crypto.randomUUID()}`,
      school_id: resolveCreateSchoolId(actor, req.body?.school_id, assignment.school_id_hint),
      teacher_id: actor.id,
      title,
      week_start: weekStart,
      week_end: weekEnd,
      subject_id: subjectId,
      assignment_scope: assignment.assignment_scope,
      class_id: assignment.class_id,
      target_year_group: assignment.target_year_group,
      ...(assignment.student_ids ? { student_ids: assignment.student_ids } : {}),
      ...(summary ? { summary } : {}),
      days,
      share_with_students: Boolean(req.body?.share_with_students),
      share_with_parents: Boolean(req.body?.share_with_parents),
      created_at: now,
      updated_at: now,
    };
    if (!Array.isArray(db.weekly_plans)) db.weekly_plans = [];
    db.weekly_plans.unshift(plan);
    saveDb();
    broadcastEvent('weekly_plans:updated', { weekly_plan_id: plan.id });

    if (plan.share_with_parents) {
      const planSub = plan.subject_id ? db.subjects.find((s) => s.id === plan.subject_id) : null;
      const isArPlan =
        req.body?.language === 'ar' ||
        containsArabicText(plan.title) ||
        containsArabicText(planSub?.name);
      const matchingStudents = db.users.filter(
        (u) => u.role === 'student' && doesPlanTargetStudent(u, plan),
      );
      const planPushTargets = new Set<string>();
      for (const st of matchingStudents) {
        planPushTargets.add(st.id);
        findParentsForStudent(st.id).forEach((p) => planPushTargets.add(p.id));
      }
      if (planPushTargets.size > 0) {
        void sendDevicePushToUsers(Array.from(planPushTargets), {
          title: isArPlan ? 'خطة أسبوعية جديدة' : 'New Weekly Learning Plan',
          body: isArPlan
            ? `تمت مشاركة خطة "${plan.title}"${planSub ? ` (${planSub.name})` : ''} للأسبوع (${plan.week_start} – ${plan.week_end}).`
            : `Weekly plan "${plan.title}"${planSub ? ` (${planSub.name})` : ''} (${plan.week_start} – ${plan.week_end}) is now available.`,
          tag: `plan-${plan.id}`,
          dir: isArPlan ? 'rtl' : 'ltr',
        });
      }
    }

    res.status(201).json({ weekly_plan: enrichWeeklyPlan(plan, actor) });
  });

  const updateWeeklyPlanHandler = (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const plan = (db.weekly_plans || []).find((p) => p.id === req.params.id);
    if (!plan) {
      res.status(404).json({ error: 'Weekly plan not found.' });
      return;
    }
    const creator = db.users.find((u) => u.id === plan.teacher_id);
    const planSchoolId = plan.school_id ?? creator?.school_id ?? null;
    if (actor.role !== 'owner' && !isSameSchool(actor.school_id, planSchoolId)) {
      res.status(403).json({ error: 'You can only edit weekly plans in your school.' });
      return;
    }
    if (actor.role === 'teacher') {
      const supervised = getSupervisedStaffIds(actor);
      if (plan.teacher_id !== actor.id && !supervised.has(plan.teacher_id)) {
        res.status(403).json({ error: 'You can only edit your own weekly plans (or supervised staff plans).' });
        return;
      }
    }

    const nextTitle = req.body?.title !== undefined ? String(req.body.title || '').trim().slice(0, 160) : plan.title;
    const nextWeekStart =
      req.body?.week_start !== undefined ? String(req.body.week_start || '').trim() : plan.week_start;
    const nextWeekEnd =
      req.body?.week_end !== undefined ? String(req.body.week_end || '').trim() : plan.week_end;
    const nextSubjectId =
      req.body?.subject_id !== undefined
        ? req.body.subject_id
          ? String(req.body.subject_id).trim()
          : null
        : plan.subject_id ?? null;

    if (!nextTitle || !/^\d{4}-\d{2}-\d{2}$/.test(nextWeekStart) || !/^\d{4}-\d{2}-\d{2}$/.test(nextWeekEnd)) {
      res.status(400).json({ error: 'Plan title, week start date, and week end date are required.' });
      return;
    }
    if (nextWeekEnd < nextWeekStart) {
      res.status(400).json({ error: 'Week end date must be on or after week start date.' });
      return;
    }
    if (nextSubjectId) {
      const sub = db.subjects.find((s) => s.id === nextSubjectId);
      if (!sub) {
        res.status(404).json({ error: 'Selected subject was not found.' });
        return;
      }
      if (actor.role === 'teacher' && !getTeacherSubjectIds(actor).has(nextSubjectId)) {
        res.status(403).json({ error: 'Teachers can only assign weekly plans to their assigned subjects.' });
        return;
      }
    }

    const hasAssignmentUpdate =
      req.body?.assignment_scope !== undefined ||
      req.body?.class_id !== undefined ||
      req.body?.target_year_group !== undefined ||
      req.body?.student_ids !== undefined;

    if (hasAssignmentUpdate) {
      const assignment = resolveQuizAssignmentInput(actor, req.body || {}, plan);
      if (!assignment.ok) {
        res.status(assignment.status).json({ error: assignment.error });
        return;
      }
      plan.assignment_scope = assignment.assignment_scope;
      plan.class_id = assignment.class_id;
      plan.target_year_group = assignment.target_year_group;
      if (assignment.student_ids) {
        plan.student_ids = assignment.student_ids;
      } else {
        delete plan.student_ids;
      }
    }

    if (req.body?.days !== undefined) {
      const cleanedDays = sanitizeWeeklyPlanDays(req.body.days);
      const nextSummary =
        req.body?.summary !== undefined
          ? String(req.body.summary || '').trim().slice(0, 2000)
          : plan.summary || '';
      if (cleanedDays.length === 0 && !nextSummary) {
        res.status(400).json({ error: 'Add a weekly overview or at least one day entry.' });
        return;
      }
      plan.days = cleanedDays;
    }

    if (req.body?.summary !== undefined) {
      const nextSummary = String(req.body.summary || '').trim().slice(0, 2000);
      if (nextSummary) {
        plan.summary = nextSummary;
      } else {
        delete plan.summary;
      }
    }

    plan.title = nextTitle;
    plan.week_start = nextWeekStart;
    plan.week_end = nextWeekEnd;
    plan.subject_id = nextSubjectId;
    const wasSharedWithParents = Boolean(plan.share_with_parents);
    if (req.body?.share_with_students !== undefined) {
      plan.share_with_students = Boolean(req.body.share_with_students);
    }
    if (req.body?.share_with_parents !== undefined) {
      plan.share_with_parents = Boolean(req.body.share_with_parents);
    }
    plan.updated_at = new Date().toISOString();
    saveDb();
    broadcastEvent('weekly_plans:updated', { weekly_plan_id: plan.id });

    if (plan.share_with_parents && !wasSharedWithParents) {
      const planSub = plan.subject_id ? db.subjects.find((s) => s.id === plan.subject_id) : null;
      const isArPlan =
        req.body?.language === 'ar' ||
        containsArabicText(plan.title) ||
        containsArabicText(planSub?.name);
      const matchingStudents = db.users.filter(
        (u) => u.role === 'student' && doesPlanTargetStudent(u, plan),
      );
      const planPushTargets = new Set<string>();
      for (const st of matchingStudents) {
        planPushTargets.add(st.id);
        findParentsForStudent(st.id).forEach((p) => planPushTargets.add(p.id));
      }
      if (planPushTargets.size > 0) {
        void sendDevicePushToUsers(Array.from(planPushTargets), {
          title: isArPlan ? 'تمت مشاركة الخطة الأسبوعية' : 'Weekly Learning Plan Shared',
          body: isArPlan
            ? `أصبحت خطة "${plan.title}"${planSub ? ` (${planSub.name})` : ''} للأسبوع (${plan.week_start} – ${plan.week_end}) متاحة الآن.`
            : `Weekly plan "${plan.title}"${planSub ? ` (${planSub.name})` : ''} (${plan.week_start} – ${plan.week_end}) is now available.`,
          tag: `plan-${plan.id}`,
          dir: isArPlan ? 'rtl' : 'ltr',
        });
      }
    }

    res.json({ weekly_plan: enrichWeeklyPlan(plan, actor) });
  };

  app.put('/api/weekly-plans/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), updateWeeklyPlanHandler);
  app.patch('/api/weekly-plans/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), updateWeeklyPlanHandler);

  app.delete('/api/weekly-plans/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const plan = (db.weekly_plans || []).find((p) => p.id === req.params.id);
    if (!plan) {
      res.status(404).json({ error: 'Weekly plan not found.' });
      return;
    }
    const creator = db.users.find((u) => u.id === plan.teacher_id);
    const planSchoolId = plan.school_id ?? creator?.school_id ?? null;
    if (actor.role !== 'owner' && !isSameSchool(actor.school_id, planSchoolId)) {
      res.status(403).json({ error: 'You can only delete weekly plans in your school.' });
      return;
    }
    if (actor.role === 'teacher') {
      const supervised = getSupervisedStaffIds(actor);
      if (plan.teacher_id !== actor.id && !supervised.has(plan.teacher_id)) {
        res.status(403).json({ error: 'You can only delete your own weekly plans.' });
        return;
      }
    }
    db.weekly_plans = (db.weekly_plans || []).filter((p) => p.id !== plan.id);
    saveDb();
    broadcastEvent('weekly_plans:updated', { deletedId: plan.id });
    res.json({ ok: true });
  });

  // --- HOMEWORK TRACKING & AUTO PARENT MESSAGING ---
  function canActorAccessHomework(
    actor: StoredUser,
    hw: StoredDatabase['homework_assignments'][number],
  ): boolean {
    const db = getDb();
    const creator = db.users.find((u) => u.id === hw.teacher_id);
    const hwSchoolId = hw.school_id ?? creator?.school_id ?? null;

    if (actor.role === 'owner') {
      const activeSchoolId = getActiveOwnerSchoolId();
      return !activeSchoolId || isSameSchool(activeSchoolId, hwSchoolId);
    }
    if (actor.role === 'admin') {
      return isSameSchool(actor.school_id, hwSchoolId);
    }
    if (actor.role === 'teacher') {
      if (!isSameSchool(actor.school_id, hwSchoolId)) return false;
      const accessibleTeachers = getAccessibleTeacherIds(actor);
      const teacherClassIds = getTeacherClassIds(actor);
      const allowedSubjects = getTeacherSubjectIds(actor);
      if (accessibleTeachers.has(hw.teacher_id)) return true;
      if (hw.class_id && teacherClassIds.has(hw.class_id)) return true;
      if (hw.subject_id && allowedSubjects.has(hw.subject_id)) return true;
      return false;
    }
    if (actor.role === 'student') {
      if (!isSameSchool(actor.school_id, hwSchoolId)) return false;
      const teacherIds = getStudentTeacherIds(actor);
      if (creator?.role !== 'owner' && creator?.role !== 'admin' && !teacherIds.has(hw.teacher_id)) {
        return false;
      }
      if (hw.subject_id && !isSubjectAllowedForStudent(actor, hw.subject_id)) return false;
      if (hw.class_id && actor.class_id !== hw.class_id) return false;
      if (hw.target_year_group && !matchesStudentYearGroup(actor, hw.target_year_group)) return false;
      return true;
    }
    if (actor.role === 'parent') {
      const childIds = Array.isArray(actor.child_ids) ? actor.child_ids : [];
      return childIds.some((cid) => {
        const ch = db.users.find((u) => u.id === cid && u.role === 'student');
        return Boolean(ch && canActorAccessHomework(ch, hw));
      });
    }
    return false;
  }

  app.get('/api/homework', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    if (!Array.isArray(db.homework_assignments)) db.homework_assignments = [];
    if (!Array.isArray(db.homework_checks)) db.homework_checks = [];

    const assignments = db.homework_assignments
      .filter((hw) => canActorAccessHomework(actor, hw))
      .map((hw) => ({
        ...hw,
        teacher_name: db.users.find((u) => u.id === hw.teacher_id)?.full_name || 'Teacher',
        class_name: hw.class_id ? db.classes.find((c) => c.id === hw.class_id)?.name || 'Class' : 'All Students',
        subject_name: hw.subject_id ? db.subjects.find((s) => s.id === hw.subject_id)?.name || 'Subject' : undefined,
      }))
      .sort((a, b) => b.due_date.localeCompare(a.due_date) || b.created_at.localeCompare(a.created_at));

    const visibleHwIds = new Set(assignments.map((a) => a.id));
    const checks = db.homework_checks
      .filter((chk) => {
        if (!visibleHwIds.has(chk.homework_id)) return false;
        if (actor.role === 'student') return chk.student_id === actor.id;
        if (actor.role === 'parent') return Boolean(actor.child_ids?.includes(chk.student_id));
        const st = db.users.find((u) => u.id === chk.student_id && u.role === 'student');
        return Boolean(st && canAccessStudent(actor, st));
      })
      .map((chk) => {
        const st = db.users.find((u) => u.id === chk.student_id);
        const parentNames = (chk.notified_parent_ids || [])
          .map((pid) => db.users.find((u) => u.id === pid)?.full_name)
          .filter((name): name is string => Boolean(name));
        return {
          ...chk,
          student_name: st?.full_name || 'Student',
          class_id: st?.class_id ?? null,
          ...(parentNames.length > 0 ? { notified_parent_names: parentNames } : {}),
        };
      });

    const isStaff = actor.role === 'owner' || actor.role === 'admin' || actor.role === 'teacher';
    const parentLinks: Record<string, { has_parent: boolean; parent_names: string[] }> = {};
    if (isStaff) {
      const accessibleStudents = db.users.filter((u) => u.role === 'student' && canAccessStudent(actor, u));
      for (const st of accessibleStudents) {
        const parents = db.users.filter(
          (u) => u.role === 'parent' && Array.isArray(u.child_ids) && u.child_ids.includes(st.id),
        );
        parentLinks[st.id] = {
          has_parent: parents.length > 0,
          parent_names: parents.map((p) => p.full_name),
        };
      }
    }

    res.json({ assignments, checks, ...(isStaff ? { parent_links: parentLinks } : {}) });
  });

  app.post('/api/homework', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    if (!Array.isArray(db.homework_assignments)) db.homework_assignments = [];
    const title = String(req.body?.title || '').trim().slice(0, 160);
    if (!title) {
      res.status(400).json({ error: 'Homework title is required.' });
      return;
    }
    const description = req.body?.description ? String(req.body.description).trim().slice(0, 1000) : '';
    const assignedPages = req.body?.assigned_pages ? String(req.body.assigned_pages).trim().slice(0, 160) : '';
    const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body?.due_date || ''))
      ? String(req.body.due_date)
      : new Date().toISOString().slice(0, 10);
    const classId = req.body?.class_id ? String(req.body.class_id).trim() : null;
    const rawYg = req.body?.target_year_group ? String(req.body.target_year_group).trim() : '';
    const targetYearGroup = rawYg && rawYg.toLowerCase() !== 'all' ? rawYg : null;
    const subjectId = req.body?.subject_id ? String(req.body.subject_id).trim() : null;

    let cls: StoredDatabase['classes'][number] | null = null;
    if (classId) {
      cls = db.classes.find((c) => c.id === classId) || null;
      if (!cls || (actor.role !== 'owner' && !isSameSchool(actor.school_id, cls.school_id))) {
        res.status(403).json({ error: 'Selected class does not belong to your school.' });
        return;
      }
      if (actor.role === 'teacher' && !getTeacherClassIds(actor).has(cls.id)) {
        res.status(403).json({ error: 'Teachers can only create homework for their own classes.' });
        return;
      }
    }
    if (subjectId && actor.role === 'teacher' && !getTeacherSubjectIds(actor).has(subjectId)) {
      res.status(403).json({ error: 'Teachers can only create homework for their assigned subjects.' });
      return;
    }

    const now = new Date().toISOString();
    const hw = {
      id: `hw-${crypto.randomUUID()}`,
      school_id: resolveCreateSchoolId(actor, req.body?.school_id, cls?.school_id),
      teacher_id: actor.id,
      class_id: classId,
      target_year_group: targetYearGroup,
      subject_id: subjectId,
      title,
      ...(description ? { description } : {}),
      ...(assignedPages ? { assigned_pages: assignedPages } : {}),
      due_date: dueDate,
      created_at: now,
      updated_at: now,
    };
    db.homework_assignments.unshift(hw);
    saveDb();
    broadcastEvent('homework:updated', { homework_id: hw.id });

    const hwSubName = subjectId ? db.subjects.find((s) => s.id === subjectId)?.name || 'Subject' : '';
    const hwSchool = db.schools.find((s) => s.id === hw.school_id);
    const isArHw = req.body?.language === 'ar' || containsArabicText(title) || containsArabicText(hwSubName);
    const matchingStudents = db.users.filter(
      (u) => u.role === 'student' && canActorAccessHomework(u, hw),
    );
    const hwPushTargets = new Set<string>();
    for (const st of matchingStudents) {
      hwPushTargets.add(st.id);
      const parents = findParentsForStudent(st.id);
      parents.forEach((p) => hwPushTargets.add(p.id));
    }
    if (hwPushTargets.size > 0) {
      void sendDevicePushToUsers(Array.from(hwPushTargets), {
        title: isArHw ? 'واجب منزلي جديد' : 'New Homework Assigned',
        body: isArHw
          ? `تم إسناد واجب "${hw.title}"${hwSubName ? ` (${hwSubName})` : ''} — موعد التسليم: ${hw.due_date}.`
          : `"${hw.title}"${hwSubName ? ` (${hwSubName})` : ''} assigned — Due ${hw.due_date}.`,
        tag: `hw-${hw.id}`,
        dir: isArHw ? 'rtl' : 'ltr',
      });
    }

    res.json({
      assignment: {
        ...hw,
        teacher_name: actor.full_name,
        class_name: cls?.name || 'All Students',
        subject_name: hwSubName || undefined,
      },
    });
  });

  app.delete('/api/homework/:id', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    const hw = (db.homework_assignments || []).find((h) => h.id === req.params.id);
    if (!hw) {
      res.status(404).json({ error: 'Homework assignment not found.' });
      return;
    }
    if (!canActorAccessHomework(actor, hw)) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    if (actor.role === 'teacher' && hw.teacher_id !== actor.id && !getSupervisedStaffIds(actor).has(hw.teacher_id)) {
      res.status(403).json({ error: 'You can only delete your own homework assignments.' });
      return;
    }
    db.homework_assignments = (db.homework_assignments || []).filter((h) => h.id !== hw.id);
    db.homework_checks = (db.homework_checks || []).filter((c) => c.homework_id !== hw.id);
    saveDb();
    broadcastEvent('homework:updated', { deleted_id: hw.id });
    res.json({ ok: true });
  });

  app.post('/api/homework/:id/check', requireAuth, requireRole('owner', 'admin', 'teacher'), (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const actor = req.authUser!;
    if (!Array.isArray(db.homework_assignments)) db.homework_assignments = [];
    if (!Array.isArray(db.homework_checks)) db.homework_checks = [];

    const hw = db.homework_assignments.find((h) => h.id === req.params.id);
    if (!hw) {
      res.status(404).json({ error: 'Homework assignment not found.' });
      return;
    }
    if (!canActorAccessHomework(actor, hw)) {
      res.status(403).json({ error: 'You do not have permission to check this homework.' });
      return;
    }

    const entries = Array.isArray(req.body?.entries)
      ? req.body.entries
      : [
          {
            student_id: req.body?.student_id,
            status: req.body?.status,
            missing_pages: req.body?.missing_pages,
            note: req.body?.note,
            force_notify: req.body?.force_notify,
          },
        ];

    if (entries.length === 0) {
      res.status(400).json({ error: 'Provide at least one student homework check.' });
      return;
    }

    const now = new Date().toISOString();
    const subjectName = hw.subject_id ? db.subjects.find((s) => s.id === hw.subject_id)?.name : undefined;
    const savedChecks: unknown[] = [];
    const autoMessagesSent: Array<{
      student_id: string;
      student_name: string;
      parent_id: string;
      parent_name: string;
      pages: string;
      status: HomeworkStatus;
    }> = [];
    const skippedNoParent: Array<{ student_id: string; student_name: string }> = [];

    for (const rawEntry of entries) {
      const studentId = String(rawEntry?.student_id || '').trim();
      const status = String(rawEntry?.status || '') as HomeworkStatus;
      if (!studentId || !['completed', 'missing_pages', 'not_done'].includes(status)) continue;

      const student = db.users.find((u) => u.id === studentId && u.role === 'student');
      if (!student || !canAccessStudent(actor, student)) continue;

      const rawMissing = String(rawEntry?.missing_pages || '').trim().slice(0, 160);
      const nextNote = String(rawEntry?.note || '').trim().slice(0, 400);

      if (status === 'missing_pages' && !rawMissing) {
        res.status(400).json({
          error: `Please enter the missing page numbers for ${student.full_name}.`,
        });
        return;
      }

      const effectiveMissingPages =
        status === 'completed'
          ? ''
          : rawMissing || hw.assigned_pages || 'All assigned pages';

      let record = db.homework_checks.find(
        (c) => c.homework_id === hw.id && c.student_id === student.id,
      );

      if (record && req.isAddOnlyStaffView) {
        if (
          record.status !== status ||
          (record.missing_pages || '') !== (status === 'completed' ? '' : effectiveMissingPages)
        ) {
          res.status(403).json({
            error: 'Add-only staff view: existing homework check records cannot be edited.',
          });
          return;
        }
      }

      if (!record) {
        record = {
          id: `hwc-${crypto.randomUUID()}`,
          homework_id: hw.id,
          student_id: student.id,
          school_id: hw.school_id ?? student.school_id ?? actor.school_id ?? null,
          status,
          missing_pages: status === 'completed' ? '' : effectiveMissingPages,
          ...(nextNote ? { note: nextNote } : {}),
          notified_parent_ids: [],
          last_notified_at: null,
          last_notified_signature: null,
          marked_by: actor.id,
          updated_at: now,
        };
        db.homework_checks.push(record);
      } else {
        record.status = status;
        record.missing_pages = status === 'completed' ? '' : effectiveMissingPages;
        if (nextNote) {
          record.note = nextNote;
        } else {
          delete record.note;
        }
        record.marked_by = actor.id;
        record.updated_at = now;
      }

      // Automatic message to linked Parent account(s) & Device Push when student has missing pages, didn't do, or completed homework
      if (status === 'missing_pages' || status === 'not_done') {
        const linkedParents = db.users.filter(
          (u) => u.role === 'parent' && Array.isArray(u.child_ids) && u.child_ids.includes(student.id),
        );
        const signature = `${status}::${effectiveMissingPages}`;
        const isArNotice =
          req.body?.language === 'ar' ||
          containsArabicText(hw.title) ||
          containsArabicText(student.full_name) ||
          containsArabicText(subjectName) ||
          containsArabicText(effectiveMissingPages);
        const subjectPart = subjectName ? ` (${subjectName})` : '';
        const notePartEn = nextNote ? ` Note: ${nextNote}` : '';
        const notePartAr = nextNote ? ` ملاحظة: ${nextNote}` : '';
        const msgBody = isArNotice
          ? status === 'missing_pages'
            ? `إشعار واجب منزلي للطالب/ة ${student.full_name}: في واجب "${hw.title}"${subjectPart} (موعد التسليم ${hw.due_date})، لم يحل الطالب الصفحات التالية: ${effectiveMissingPages}.${notePartAr}`
            : `إشعار واجب منزلي للطالب/ة ${student.full_name}: لم يقم الطالب بحل واجب "${hw.title}"${subjectPart} (موعد التسليم ${hw.due_date}). الصفحات غير المحلولة: ${effectiveMissingPages}.${notePartAr}`
          : status === 'missing_pages'
            ? `Homework Notice for ${student.full_name}: For "${hw.title}"${subjectPart} (Due ${hw.due_date}), your child did not solve page(s): ${effectiveMissingPages}.${notePartEn}`
            : `Homework Notice for ${student.full_name}: Your child did not complete "${hw.title}"${subjectPart} (Due ${hw.due_date}). Unsolved page(s): ${effectiveMissingPages}.${notePartEn}`;
        void sendDevicePushToUsers([student.id, ...linkedParents.map((p) => p.id)], {
          title: isArNotice ? 'تنبيه الواجب المنزلي' : 'Homework Alert',
          body: msgBody,
          tag: `hw-chk-${hw.id}-${student.id}`,
          dir: isArNotice ? 'rtl' : 'ltr',
        });
        if (linkedParents.length === 0) {
          skippedNoParent.push({ student_id: student.id, student_name: student.full_name });
        } else if (record.last_notified_signature !== signature || Boolean(rawEntry?.force_notify)) {
          const notifiedIds: string[] = [];
          for (const parent of linkedParents) {
            const msg = {
              id: `msg-${crypto.randomUUID()}`,
              sender_id: actor.id,
              recipient_id: parent.id,
              broadcast_label: isArNotice ? 'تنبيه الواجب' : 'Homework Alert',
              body: msgBody,
              read: false,
              read_at: null,
              created_at: now,
            };
            db.messages.push(msg);
            notifiedIds.push(parent.id);
            autoMessagesSent.push({
              student_id: student.id,
              student_name: student.full_name,
              parent_id: parent.id,
              parent_name: parent.full_name,
              pages: effectiveMissingPages,
              status,
            });
            broadcastEvent(
              'message:new',
              {
                message: {
                  ...msg,
                  sender_name: actor.full_name,
                  sender_role: actor.role,
                  sender_avatar_url: actor.avatar_url ?? null,
                },
              },
              (u) => u.id === parent.id || u.id === actor.id,
            );
          }
          record.notified_parent_ids = notifiedIds;
          record.last_notified_at = now;
          record.last_notified_signature = signature;
        }
      } else if (status === 'completed') {
        const linkedParents = db.users.filter(
          (u) => u.role === 'parent' && Array.isArray(u.child_ids) && u.child_ids.includes(student.id),
        );
        const isArDone =
          req.body?.language === 'ar' ||
          containsArabicText(hw.title) ||
          containsArabicText(student.full_name);
        const doneTitle = isArDone ? 'تم إتمام الواجب' : 'Homework Completed';
        const doneBody = isArDone
          ? `أتمّ الطالب/ة ${student.full_name} واجب "${hw.title}"${subjectName ? ` (${subjectName})` : ''} بالكامل.`
          : `${student.full_name} completed homework "${hw.title}"${subjectName ? ` (${subjectName})` : ''}.`;
        void sendDevicePushToUsers([student.id, ...linkedParents.map((p) => p.id)], {
          title: doneTitle,
          body: doneBody,
          tag: `hw-done-${hw.id}-${student.id}`,
          dir: isArDone ? 'rtl' : 'ltr',
        });
      }

      const notifiedNames = (record.notified_parent_ids || [])
        .map((pid) => db.users.find((u) => u.id === pid)?.full_name)
        .filter((n): n is string => Boolean(n));

      savedChecks.push({
        ...record,
        student_name: student.full_name,
        class_id: student.class_id ?? null,
        ...(notifiedNames.length > 0 ? { notified_parent_names: notifiedNames } : {}),
      });
    }

    saveDb();
    broadcastEvent('homework:updated', { homework_id: hw.id });
    res.json({
      checks: savedChecks,
      auto_messages_sent: autoMessagesSent,
      skipped_no_parent: skippedNoParent,
    });
  });

  function resolveRequestedSchoolForHtml(req: Request) {
    if (req.method !== 'GET') return null;
    if (
      req.path.startsWith('/api/') ||
      req.path.startsWith('/uploads/') ||
      req.path.startsWith('/games/') ||
      req.path.startsWith('/@') ||
      req.path.startsWith('/src/') ||
      req.path.includes('.')
    ) {
      return null;
    }
    let schoolId = '';
    const pathMatch = /^\/s\/([a-zA-Z0-9_-]{3,80})\/?$/.exec(req.path);
    if (pathMatch) {
      schoolId = pathMatch[1];
    } else if (typeof req.query?.school === 'string' && /^[a-zA-Z0-9_-]{3,80}$/.test(req.query.school)) {
      schoolId = req.query.school;
    }
    if (!schoolId) return null;
    return getDb().schools.find((s) => s.id === schoolId) || null;
  }

  function resolveAuthenticatedSchoolRedirectPath(req: Request): string | null {
    if (req.method !== 'GET' || req.path !== '/') return null;
    if (typeof req.query?.school === 'string' && req.query.school.trim()) return null;
    const cookies = parseCookies(req);
    const cookieToken = cookies[SESSION_COOKIE_NAME]?.trim();
    if (!cookieToken) return null;
    const verified = verifyPersistentSessionToken(cookieToken);
    if (!verified) return null;
    const db = getDb();
    const user = db.users.find((u) => u.id === verified.uid);
    if (!user || (user.session_version ?? 1) !== (verified.sv ?? 1)) return null;
    if (user.role === 'owner' || !user.school_id) return null;
    const school = db.schools.find((s) => s.id === user.school_id);
    if (!school) return null;
    return `/s/${school.id}`;
  }

  function applySchoolPwaMetaToHtml(
    html: string,
    school: StoredDatabase['schools'][number],
  ): string {
    const safeId = escapeHtmlAttr(school.id);
    const safeTitle = escapeHtmlAttr(school.name);
    const safeShort = escapeHtmlAttr(makeSchoolShortName(school.name));
    const safeDesc = escapeHtmlAttr(`${school.name} — Dedicated School & Classroom Application`);
    const ver = encodeURIComponent(school.updated_at || school.logo_updated_at || school.logo_url || '1');
    const manifestHref = `/api/schools/${safeId}/manifest.webmanifest?v=${ver}`;
    const touchHref = `/api/schools/${safeId}/pwa-icon/180.png?v=${ver}`;
    const icon192Href = `/api/schools/${safeId}/pwa-icon/192.png?v=${ver}`;
    const themeColor = escapeHtmlAttr(
      normalizeSchoolHexColor(school.theme_secondary) ||
        normalizeSchoolHexColor(school.theme_primary) ||
        '#0D9488',
    );

    let out = html
      .replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
      .replace(
        /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="description" content="${safeDesc}" />`,
      )
      .replace(
        /<meta\s+name="theme-color"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="theme-color" content="${themeColor}" />`,
      )
      .replace(
        /<meta\s+name="apple-mobile-web-app-title"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="apple-mobile-web-app-title" content="${safeShort}" />`,
      )
      .replace(
        /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
        `<meta property="og:title" content="${safeTitle}" />`,
      )
      .replace(
        /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
        `<meta property="og:description" content="${safeDesc}" />`,
      )
      .replace(
        /<link\s+rel="apple-touch-icon"[^>]*\/?>/i,
        `<link rel="apple-touch-icon" sizes="180x180" href="${touchHref}" />`,
      )
      .replace(
        /<link\s+rel="icon"\s+type="image\/png"[^>]*\/?>/i,
        `<link rel="icon" type="image/png" sizes="192x192" href="${icon192Href}" />`,
      )
      .replace(/<link\s+rel="icon"\s+type="image\/svg\+xml"[^>]*\/?>\s*/i, '')
      .replace(/<link\s+rel="alternate icon"[^>]*\/?>\s*/i, '')
      .replace(/<link\s+rel="manifest"[^>]*\/?>\s*/gi, '');

    out = out.replace(
      /<\/head>/i,
      `    <link rel="manifest" href="${manifestHref}" />\n  </head>`,
    );
    return out;
  }

  // Vite dev / static production serving
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server },
      },
      appType: 'spa',
    });
    app.use(async (req, res, next) => {
      const redirectTo = resolveAuthenticatedSchoolRedirectPath(req);
      if (redirectTo) {
        res.redirect(302, redirectTo);
        return;
      }
      const school = resolveRequestedSchoolForHtml(req);
      if (!school) {
        next();
        return;
      }
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        const rawHtml = fs.readFileSync(indexPath, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const brandedHtml = applySchoolPwaMetaToHtml(transformed, school);
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').end(brandedHtml);
      } catch (e) {
        next(e);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (req, res) => {
      const redirectTo = resolveAuthenticatedSchoolRedirectPath(req);
      if (redirectTo) {
        res.redirect(302, redirectTo);
        return;
      }
      const indexPath = path.join(distDir, 'index.html');
      const school = resolveRequestedSchoolForHtml(req);
      if (!school || !fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
        return;
      }
      const rawHtml = fs.readFileSync(indexPath, 'utf8');
      res
        .status(200)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .end(applySchoolPwaMetaToHtml(rawHtml, school));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });

  const shutdownGracefully = async () => {
    await flushCloudSync();
    server.close(() => process.exit(0));
  };
  process.once('SIGTERM', () => void shutdownGracefully());
  process.once('SIGINT', () => void shutdownGracefully());
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
