import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  downloadCloudDbJson,
  flushCloudSync,
  isCloudSyncConfigured,
  queueCloudDbUpload,
} from './cloudSync.ts';

export type UserRole = 'owner' | 'admin' | 'teacher' | 'student' | 'parent';
export type AttendanceStatus = 'present' | 'late' | 'absent' | 'excused';
export type HomeworkStatus = 'completed' | 'missing_pages' | 'not_done';
export type MaterialType = 'pdf' | 'ppt' | 'interactive' | 'audio';
export type VirtualPlatform = 'zoom' | 'teams' | 'google_classroom';
export type WhatsAppNotificationCategory =
  | 'attendance'
  | 'homework'
  | 'marks'
  | 'messages'
  | 'weekly_plans'
  | 'certificates'
  | 'lessons'
  | 'test';

export interface WhatsAppNotificationPreferences {
  attendance?: boolean;
  homework?: boolean;
  marks?: boolean;
  messages?: boolean;
  weekly_plans?: boolean;
  certificates?: boolean;
  lessons?: boolean;
}

export interface WhatsAppNotificationRecord {
  id: string;
  parent_id: string;
  parent_name: string;
  student_id?: string | null;
  student_name?: string | null;
  school_id?: string | null;
  phone: string;
  category: WhatsAppNotificationCategory;
  title: string;
  message: string;
  status: 'sending' | 'sent' | 'queued_no_provider' | 'failed';
  provider: 'meta_cloud' | 'twilio' | 'webhook' | 'none';
  provider_message_id?: string | null;
  error_detail?: string | null;
  created_at: string;
}

export type WhatsAppGatewayProvider = 'meta_cloud' | 'twilio' | 'webhook';

export interface StoredWhatsAppGatewayConfig {
  provider: WhatsAppGatewayProvider;
  display_phone?: string | null;
  cloud_phone_number_id?: string | null;
  cloud_access_token?: string | null;
  cloud_api_version?: string | null;
  twilio_account_sid?: string | null;
  twilio_auth_token?: string | null;
  twilio_whatsapp_from?: string | null;
  webhook_url?: string | null;
  webhook_secret?: string | null;
  updated_at: string;
}

export interface StoredUser {
  id: string;
  role: UserRole;
  full_name: string;
  email?: string;
  username?: string;
  password_salt: string;
  password_hash: string;
  school_id?: string | null;
  school_name?: string;
  teacher_id?: string | null;
  class_id?: string | null;
  year_group?: string | null;
  department_id?: string | null;
  staff_title?: string;
  subject_ids?: string[];
  child_ids?: string[];
  score: number;
  questions_solved: number;
  trial_ends_at?: string | null;
  subscription_waived?: boolean;
  subscription_status?: 'trial' | 'active' | 'pending_payment' | 'waived' | 'expired';
  subscription_plan?: 'teacher_annual' | 'parent_annual' | null;
  subscription_student_limit?: number | null;
  subscription_expires_at?: string | null;
  waiver_expires_at?: string | null;
  redeemed_promo_code?: string | null;
  avatar_url?: string | null;
  last_seen_at?: string | null;
  whatsapp_phone?: string | null;
  whatsapp_enabled?: boolean;
  whatsapp_linked_at?: string | null;
  whatsapp_preferences?: WhatsAppNotificationPreferences;
  created_by?: string | null;
  created_by_name?: string | null;
  created_by_role?: string | null;
  session_version?: number;
  created_at: string;
}

export interface PublicUser {
  id: string;
  role: UserRole;
  full_name: string;
  email?: string;
  username?: string;
  credentials_pending?: boolean;
  school_id?: string | null;
  school_name?: string;
  teacher_id?: string | null;
  class_id?: string | null;
  year_group?: string | null;
  department_id?: string | null;
  staff_title?: string;
  subject_ids?: string[];
  child_ids?: string[];
  score: number;
  questions_solved: number;
  trial_ends_at?: string | null;
  subscription_waived?: boolean;
  subscription_status?: 'trial' | 'active' | 'pending_payment' | 'waived' | 'expired';
  subscription_plan?: 'teacher_annual' | 'parent_annual' | null;
  subscription_student_limit?: number | null;
  subscription_expires_at?: string | null;
  waiver_expires_at?: string | null;
  redeemed_promo_code?: string | null;
  avatar_url?: string | null;
  last_seen_at?: string | null;
  whatsapp_phone?: string | null;
  whatsapp_enabled?: boolean;
  whatsapp_linked_at?: string | null;
  whatsapp_preferences?: WhatsAppNotificationPreferences;
  created_by?: string | null;
  created_by_name?: string | null;
  created_by_role?: string | null;
  created_at: string;
}

export interface SchoolCreationRequest {
  id: string;
  name: string;
  district?: string;
  notes?: string;
  requested_by: string;
  requested_by_name: string;
  requested_by_role: UserRole;
  requested_by_email?: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewed_by?: string | null;
  reviewed_by_name?: string | null;
  reviewed_at?: string | null;
  rejection_reason?: string | null;
  created_school_id?: string | null;
  created_at: string;
}

export interface RestrictedAccountRecord {
  id: string;
  original_user_id: string;
  role: UserRole;
  full_name: string;
  school_id?: string | null;
  school_name?: string;
  class_id?: string | null;
  year_group?: string | null;
  department_id?: string | null;
  staff_title?: string;
  subject_ids?: string[];
  child_ids?: string[];
  former_identifier_hint: string;
  blocked_identifiers_hmac: string[];
  status: 'restricted' | 'reestablished';
  removed_by: string;
  removed_by_name: string;
  removed_by_role: string;
  removed_at: string;
  reestablished_by?: string | null;
  reestablished_by_name?: string | null;
  reestablished_at?: string | null;
  restored_user_id?: string | null;
}

export interface PushSubscriptionRecord {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent?: string;
  created_at: string;
  updated_at: string;
}

export interface OwnerAuditAlertRecord {
  id: string;
  event_type: 'school_added' | 'school_requested' | 'teacher_added' | 'user_removed' | 'user_reestablished';
  actor_id: string;
  actor_name: string;
  actor_role: string;
  summary: string;
  school_id?: string | null;
  school_name?: string | null;
  target_id?: string | null;
  target_name?: string | null;
  created_at: string;
}

export interface StoredSessionRecord {
  id: string;
  token_hash: string;
  user_id: string;
  session_version: number;
  user_agent?: string;
  created_at: string;
  last_used_at: string;
}

export type PromoAllowedRole = 'teacher' | 'parent' | 'student';

export interface BillingSettings {
  instapay_handle: string;
  instapay_link: string;
  instapay_account_name: string;
  teacher_annual_fee_per_student: number;
  teacher_min_students: number;
  parent_annual_fee: number;
  currency: string;
}

export interface PromoCodeRecord {
  id: string;
  code: string;
  duration_type: 'timed' | 'lifetime';
  duration_days: number | null;
  allowed_roles: PromoAllowedRole[];
  max_uses: number;
  used_count: number;
  redeemed_by: Array<{
    user_id: string;
    user_name: string;
    role: UserRole;
    redeemed_at: string;
  }>;
  gift_note?: string;
  active: boolean;
  expires_at?: string | null;
  created_by: string;
  created_at: string;
}

export interface SubscriptionOrderRecord {
  id: string;
  subscriber_id: string;
  subscriber_name: string;
  subscriber_email?: string;
  subscriber_role: PromoAllowedRole;
  plan_type: 'teacher_annual' | 'parent_annual';
  student_count: number;
  unit_price: number;
  base_amount: number;
  total_amount: number;
  promo_code?: string | null;
  discount_type: 'none' | 'timed' | 'lifetime' | 'owner_waived';
  duration_days?: number | null;
  instapay_sender?: string;
  instapay_reference?: string;
  status: 'pending_verification' | 'active' | 'rejected';
  child_name?: string;
  child_username?: string;
  created_at: string;
  verified_at?: string | null;
  verified_by?: string | null;
}

export type TrackedContentType = 'material' | 'question' | 'quiz';

export interface ContentViewRecord {
  id: string;
  content_type: TrackedContentType;
  content_id: string;
  viewer_id: string;
  viewer_role: 'student' | 'parent';
  school_id?: string | null;
  first_seen_at: string;
  last_seen_at: string;
  view_count: number;
}

export type DayOfWeek =
  | 'Monday'
  | 'Tuesday'
  | 'Wednesday'
  | 'Thursday'
  | 'Friday'
  | 'Saturday'
  | 'Sunday';

export interface StoredDatabase {
  schools: Array<{
    id: string;
    name: string;
    district?: string;
    whatsapp_enabled?: boolean;
    logo_url?: string | null;
    logo_updated_at?: string | null;
    background_url?: string | null;
    theme_primary?: string | null;
    theme_secondary?: string | null;
    theme_accent?: string | null;
    created_by?: string | null;
    created_by_name?: string | null;
    created_by_role?: string | null;
    approved_by?: string | null;
    approved_by_name?: string | null;
    approved_at?: string | null;
    is_demo?: boolean;
    updated_at?: string | null;
    created_at: string;
  }>;
  classes: Array<{
    id: string;
    name: string;
    stage?: string;
    year_group?: string | null;
    teacher_id: string;
    teacher_ids?: string[];
    subject_ids?: string[];
    school_id?: string | null;
    created_at: string;
  }>;
  year_groups: Array<{ id: string; school_id?: string | null; name: string; created_by?: string | null; created_at: string }>;
  departments: Array<{
    id: string;
    name: string;
    description: string;
    school_id?: string | null;
    head_user_id?: string | null;
    staff_ids: string[];
    subject_ids?: string[];
    created_at: string;
  }>;
  users: StoredUser[];
  subjects: Array<{
    id: string;
    name: string;
    icon: string;
    description: string;
    head_user_id?: string | null;
    created_at: string;
  }>;
  topics: Array<{ id: string; subject_id: string; name: string; icon: string; stage_group: string; description: string }>;
  questions: Array<{
    id: string;
    topic_id: string;
    title: string;
    stage: string;
    target_year_group?: string | null;
    image_url: string;
    points: number;
    require_multi: boolean;
    image_width_cm: number | null;
    audio_url?: string | null;
    audio_name?: string | null;
    answer_mode?: 'short' | 'explanation' | 'mcq' | 'match';
    mcq_options?: string[];
    match_pairs?: Array<{ left: string; right: string }>;
    standards?: string[];
    answer_groups: Array<{ values: string[]; prompt?: string }>;
    created_by?: string | null;
    created_by_name?: string | null;
    created_at: string;
  }>;
  schedule: Array<{
    id: string;
    school_id?: string | null;
    entry_type?: 'lesson' | 'duty';
    recurrence?: 'fixed' | 'one_time';
    one_time_date?: string | null;
    tz_offset_min?: number;
    class_id?: string | null;
    subject_id?: string | null;
    subject_label?: string;
    teacher_id?: string | null;
    day_of_week: DayOfWeek;
    start_time: string;
    end_time: string;
    room?: string;
    notes?: string;
    created_at: string;
  }>;
  attempts: Array<{
    id: string;
    student_id: string;
    question_id: string;
    answer: string;
    is_correct: boolean;
    points_awarded: number;
    created_at: string;
  }>;
  attendance: Array<{
    id: string;
    student_id: string;
    class_id: string;
    school_id?: string | null;
    date: string;
    status: AttendanceStatus;
    note?: string;
    marked_by: string;
    updated_at: string;
  }>;
  materials: Array<{
    id: string;
    title: string;
    description: string;
    type: MaterialType;
    class_id?: string | null;
    target_year_group?: string | null;
    topic_id?: string | null;
    teacher_id: string;
    school_id?: string | null;
    file_url?: string;
    file_name?: string;
    audio_url?: string;
    audio_name?: string;
    slides?: Array<{
      title: string;
      body: string;
      formula?: string;
      checkQuestion?: string;
      checkAnswer?: string;
      hint?: string;
      audioUrl?: string;
      audioName?: string;
    }>;
    created_at: string;
  }>;
  lessons: Array<{
    id: string;
    title: string;
    platform: VirtualPlatform;
    meeting_url: string;
    scheduled_at: string;
    duration_min: number;
    class_id?: string | null;
    target_year_group?: string | null;
    topic_id?: string | null;
    teacher_id: string;
    school_id?: string | null;
    notes?: string;
    created_at: string;
  }>;
  quizzes: Array<{
    id: string;
    teacher_id: string;
    school_id?: string | null;
    title: string;
    description?: string;
    max_mark: number;
    quiz_date: string;
    assignment_scope?: 'all' | 'class' | 'year_group' | 'selected';
    class_id?: string | null;
    target_year_group?: string | null;
    student_ids?: string[];
    topic_id?: string | null;
    published?: boolean;
    time_limit_min?: number | null;
    anti_cheat_enabled?: boolean;
    max_tab_switches?: number | null;
    questions?: Array<{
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
    created_at: string;
  }>;
  quiz_marks: Array<{
    id: string;
    quiz_id: string;
    student_id: string;
    mark: number | null;
    note?: string | null;
    ai_feedback?: string | null;
    updated_at: string;
  }>;
  quiz_submissions: Array<{
    id: string;
    quiz_id: string;
    student_id: string;
    answers: Array<{
      question_id: string;
      answer: string;
      is_correct: boolean;
      points_awarded: number;
      max_points: number;
      ai_feedback?: string;
    }>;
    total_score: number;
    max_mark: number;
    integrity_summary?: {
      tab_switches: number;
      window_blurs: number;
      copy_attempts: number;
      paste_attempts: number;
      shortcut_attempts: number;
      right_clicks: number;
      total_flags: number;
      auto_locked: boolean;
      auto_lock_reason?: string | null;
      events: Array<{
        type: string;
        detail?: string;
        created_at: string;
      }>;
    };
    submitted_at: string;
  }>;
  quiz_integrity_logs: Array<{
    id: string;
    quiz_id: string;
    student_id: string;
    school_id?: string | null;
    event_type:
      | 'tab_switch'
      | 'window_blur'
      | 'copy_attempt'
      | 'paste_attempt'
      | 'shortcut_attempt'
      | 'right_click'
      | 'print_attempt';
    detail?: string;
    created_at: string;
  }>;
  posts: Array<{
    id: string;
    author_id: string;
    school_id?: string | null;
    target_year_group?: string | null;
    content: string | null;
    image_url: string | null;
    video_url?: string | null;
    media?: Array<{ kind: 'image' | 'video'; url: string; name?: string }>;
    reactions?: Record<string, string[]>;
    created_at: string;
  }>;
  messages: Array<{
    id: string;
    sender_id: string;
    recipient_id: string;
    broadcast_label?: string | null;
    body: string;
    attachments?: Array<{
      kind: 'image' | 'pdf' | 'ppt' | 'file' | 'link';
      url: string;
      name?: string;
    }>;
    read: boolean;
    read_at?: string | null;
    created_at: string;
  }>;
  challenges: Array<{
    id: string;
    challenger_id: string;
    opponent_id: string;
    subject_id?: string | null;
    subject_name?: string | null;
    status: 'pending' | 'active' | 'completed' | 'declined' | 'cancelled';
    challenger_question_id: string;
    opponent_question_id: string;
    challenger_result: 'correct' | 'wrong' | 'timeout' | null;
    opponent_result: 'correct' | 'wrong' | 'timeout' | null;
    challenger_steal_result: 'correct' | 'wrong' | null;
    opponent_steal_result: 'correct' | 'wrong' | null;
    challenger_points: number;
    opponent_points: number;
    winner_id: string | null;
    round_started_at: string;
    round_duration_sec: number;
    created_at: string;
    completed_at?: string | null;
  }>;
  crossword_challenges: Array<{
    id: string;
    challenger_id: string;
    opponent_id: string;
    subject_id?: string | null;
    subject_name?: string | null;
    status: 'pending' | 'active' | 'completed' | 'declined';
    question_ids: string[];
    challenger_progress: Record<string, boolean>;
    opponent_progress: Record<string, boolean>;
    winner_id: string | null;
    round_started_at: string;
    round_duration_sec: number;
    created_at: string;
  }>;
  certificates: Array<{
    id: string;
    certificate_type?: 'weekly' | 'custom';
    title?: string;
    reason?: string;
    awarded_by?: string | null;
    awarded_by_name?: string | null;
    week_start: string;
    week_end: string;
    student_id: string;
    student_name: string;
    school_id?: string | null;
    school_name: string;
    year_group?: string | null;
    rank: number;
    score?: number;
    questions_solved: number;
    generated_at: string;
  }>;
  student_notes: Array<{
    id: string;
    student_id: string;
    teacher_id: string;
    date: string;
    category: string;
    note: string;
    created_at: string;
  }>;
  student_evaluations: Array<{
    id: string;
    student_id: string;
    teacher_id: string;
    criterion: string;
    score: number;
    max_score: number;
    date: string;
    note?: string;
    updated_at: string;
  }>;
  deployed_games: Array<{
    id: string;
    title: string;
    description: string;
    cover_image_url?: string | null;
    entry_url: string;
    file_name: string;
    deployed_by: string;
    created_at: string;
  }>;
  question_assignments: Array<{
    id: string;
    question_id: string;
    teacher_id: string;
    scope: 'all' | 'class' | 'year_group' | 'selected';
    class_id?: string | null;
    year_group?: string | null;
    student_ids: string[];
    assigned_at: string;
    updated_at: string;
  }>;
  question_teacher_shares: Array<{
    id: string;
    question_id: string;
    shared_by: string;
    target_teacher_id: string;
    note?: string | null;
    created_at: string;
  }>;
  weekly_plans: Array<{
    id: string;
    school_id?: string | null;
    teacher_id: string;
    title: string;
    week_start: string;
    week_end: string;
    subject_id?: string | null;
    assignment_scope: 'all' | 'class' | 'year_group' | 'selected';
    class_id?: string | null;
    target_year_group?: string | null;
    student_ids?: string[];
    summary?: string;
    days: Array<{
      day: string;
      focus: string;
      activities: string;
      homework?: string;
    }>;
    share_with_students: boolean;
    share_with_parents: boolean;
    created_at: string;
    updated_at: string;
  }>;
  standard_assessments: Array<{
    id: string;
    teacher_id: string;
    school_id?: string | null;
    title: string;
    subject_id?: string | null;
    class_id?: string | null;
    assessment_date: string;
    source_quiz_id?: string | null;
    papers?: Array<{ id: string; name: string }>;
    standards_catalog?: Array<{ code: string; board?: string; meaning?: string }>;
    questions: Array<{
      id: string;
      label: string;
      prompt?: string;
      max_mark: number;
      paper_id?: string | null;
      standards: string[];
    }>;
    scores: Record<string, Record<string, number | null>>;
    created_at: string;
    updated_at: string;
  }>;
  tasks: Array<{
    id: string;
    school_id?: string | null;
    title: string;
    description: string;
    created_by: string;
    created_by_name?: string;
    created_by_role?: string;
    created_by_role_label?: string;
    assigned_to: string;
    assigned_to_name?: string;
    due_date: string;
    urgency: 'low' | 'medium' | 'high' | 'urgent';
    status: 'pending' | 'in_progress' | 'completed';
    teacher_note?: string | null;
    completed_at?: string | null;
    created_at: string;
    updated_at: string;
  }>;
  chat_groups: Array<{
    id: string;
    name: string;
    subject_id?: string | null;
    school_id?: string | null;
    created_by: string;
    member_ids: string[];
    created_at: string;
  }>;
  group_messages: Array<{
    id: string;
    group_id: string;
    sender_id: string;
    body: string;
    attachments?: Array<{
      kind: 'image' | 'pdf' | 'ppt' | 'file' | 'link';
      url: string;
      name?: string;
    }>;
    created_at: string;
  }>;
  arcade_runs: Array<{
    id: string;
    game_id: string;
    game_title: string;
    student_id: string;
    student_name: string;
    school_id?: string | null;
    mode: 'solo' | 'challenge';
    score?: number | null;
    elapsed_ms?: number | null;
    won: boolean;
    opponent_id?: string | null;
    opponent_name?: string | null;
    challenge_id?: string | null;
    finished_at: string;
  }>;
  arcade_challenges: Array<{
    id: string;
    game_id: string;
    game_title: string;
    school_id?: string | null;
    challenger_id: string;
    opponent_id: string;
    status: 'pending' | 'active' | 'completed' | 'declined' | 'cancelled';
    winner_id: string | null;
    started_at?: string | null;
    finished_at?: string | null;
    challenger_elapsed_ms?: number | null;
    opponent_elapsed_ms?: number | null;
    challenger_score?: number | null;
    opponent_score?: number | null;
    created_at: string;
  }>;
  billing_settings: BillingSettings;
  promo_codes: PromoCodeRecord[];
  subscription_orders: SubscriptionOrderRecord[];
  content_views: ContentViewRecord[];
  homework_assignments: Array<{
    id: string;
    school_id?: string | null;
    teacher_id: string;
    class_id?: string | null;
    target_year_group?: string | null;
    subject_id?: string | null;
    title: string;
    description?: string;
    assigned_pages?: string;
    due_date: string;
    created_at: string;
    updated_at: string;
  }>;
  homework_checks: Array<{
    id: string;
    homework_id: string;
    student_id: string;
    school_id?: string | null;
    status: HomeworkStatus;
    missing_pages?: string;
    note?: string;
    notified_parent_ids?: string[];
    last_notified_at?: string | null;
    last_notified_signature?: string | null;
    marked_by: string;
    updated_at: string;
  }>;
  whatsapp_notifications: WhatsAppNotificationRecord[];
  platform_whatsapp_config?: StoredWhatsAppGatewayConfig | null;
  school_whatsapp_configs?: Record<string, StoredWhatsAppGatewayConfig>;
  school_creation_requests?: SchoolCreationRequest[];
  restricted_accounts?: RestrictedAccountRecord[];
  push_subscriptions?: PushSubscriptionRecord[];
  vapid_keys?: { publicKey: string; privateKey: string } | null;
  owner_audit_alerts?: OwnerAuditAlertRecord[];
  sessions?: StoredSessionRecord[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'arena-db.json');

const EPHEMERAL_SESSION_KEY = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const explicit = process.env.SESSION_SECRET?.trim();
  if (explicit) return explicit;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (serviceKey) {
    return crypto.createHmac('sha256', serviceKey).update('campfire-session-key-v1').digest('hex');
  }
  return EPHEMERAL_SESSION_KEY;
}

export function hashPassword(password: string, existingSalt?: string): { salt: string; hash: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function hashIdentifierForRestriction(raw: string): string {
  const normalized = raw.trim().toLowerCase();
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(`restrict-id-v1:${normalized}`)
    .digest('hex');
}

export function maskIdentifierHint(raw?: string | null): string {
  const s = (raw || '').trim();
  if (!s) return '—';
  const atIdx = s.indexOf('@');
  if (atIdx > 0) {
    const local = s.slice(0, atIdx);
    const domain = s.slice(atIdx + 1);
    const head = local.slice(0, 2);
    return `${head}•••@${domain}`;
  }
  return `${s.slice(0, 2)}•••`;
}

export function signSessionToken(userId: string, role: UserRole, sessionVersion = 1): string {
  const payload = Buffer.from(
    JSON.stringify({
      uid: userId,
      role,
      sv: sessionVersion,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    }),
    'utf8',
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string): { uid: string; role: UserRole; sv: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed.uid || !parsed.role || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return {
      uid: parsed.uid,
      role: parsed.role,
      sv: typeof parsed.sv === 'number' ? parsed.sv : 1,
    };
  } catch {
    return null;
  }
}

export function hashPersistentSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function createPersistentSession(user: StoredUser, userAgent?: string): string {
  const db = getDb();
  if (!Array.isArray(db.sessions)) {
    db.sessions = [];
  }
  const rawToken = `cps_${crypto.randomBytes(32).toString('base64url')}`;
  const nowIso = new Date().toISOString();
  db.sessions.push({
    id: `ses-${crypto.randomUUID()}`,
    token_hash: hashPersistentSessionToken(rawToken),
    user_id: user.id,
    session_version: user.session_version ?? 1,
    user_agent: (userAgent || '').slice(0, 180) || undefined,
    created_at: nowIso,
    last_used_at: nowIso,
  });
  // Keep up to 25 active device sessions per user so multiple devices stay signed in indefinitely
  const userSessions = db.sessions.filter((s) => s.user_id === user.id);
  if (userSessions.length > 25) {
    userSessions.sort((a, b) => a.last_used_at.localeCompare(b.last_used_at));
    const dropIds = new Set(userSessions.slice(0, userSessions.length - 25).map((s) => s.id));
    db.sessions = db.sessions.filter((s) => !dropIds.has(s.id));
  }
  saveDb();
  return rawToken;
}

export function verifyPersistentSessionToken(
  rawToken: string,
): { uid: string; role: UserRole; sv: number; sessionId?: string } | null {
  if (!rawToken) return null;
  if (rawToken.startsWith('cps_')) {
    const db = getDb();
    if (!Array.isArray(db.sessions) || db.sessions.length === 0) return null;
    const tokenHash = hashPersistentSessionToken(rawToken);
    const session = db.sessions.find((s) => s.token_hash === tokenHash);
    if (!session) return null;
    const user = db.users.find((u) => u.id === session.user_id);
    if (!user) return null;
    if ((user.session_version ?? 1) !== session.session_version) {
      return null;
    }
    const lastUsedMs = Date.parse(session.last_used_at || '');
    if (!Number.isFinite(lastUsedMs) || Date.now() - lastUsedMs > 60 * 60 * 1000) {
      session.last_used_at = new Date().toISOString();
      saveDb();
    }
    return {
      uid: user.id,
      role: user.role,
      sv: session.session_version,
      sessionId: session.id,
    };
  }
  return verifySessionToken(rawToken);
}

export function revokePersistentSession(rawToken: string): boolean {
  if (!rawToken || !rawToken.startsWith('cps_')) return false;
  const db = getDb();
  if (!Array.isArray(db.sessions) || db.sessions.length === 0) return false;
  const tokenHash = hashPersistentSessionToken(rawToken);
  const before = db.sessions.length;
  db.sessions = db.sessions.filter((s) => s.token_hash !== tokenHash);
  if (db.sessions.length !== before) {
    saveDb();
    return true;
  }
  return false;
}

export function revokeAllUserSessions(userId: string): void {
  const db = getDb();
  if (!Array.isArray(db.sessions) || db.sessions.length === 0) return;
  const before = db.sessions.length;
  db.sessions = db.sessions.filter((s) => s.user_id !== userId);
  if (db.sessions.length !== before) {
    saveDb();
  }
}

export function toPublicUser(user: StoredUser): PublicUser {
  const { password_salt: _s, password_hash: _h, session_version: _sv, ...pub } = user;
  return {
    ...pub,
    credentials_pending:
      user.role === 'student' ? Boolean(!user.username || !user.password_hash) : false,
  };
}

export const DEFAULT_BILLING_SETTINGS: BillingSettings = {
  instapay_handle: '',
  instapay_link: '',
  instapay_account_name: 'Campfire Education',
  teacher_annual_fee_per_student: 500,
  teacher_min_students: 20,
  parent_annual_fee: 1000,
  currency: 'EGP',
};

function createInitialSeed(): StoredDatabase {
  const now = new Date().toISOString();
  const school1Id = 'sch-oakridge';
  const school2Id = 'sch-sunrise';

  const subjects = [
    {
      id: 'sub-math',
      name: 'Mathematics',
      icon: '📐',
      description: 'Number, geometry, measurement, algebra, and problem solving.',
      created_at: now,
    },
    {
      id: 'sub-science',
      name: 'Science',
      icon: '🔬',
      description: 'Physics, chemistry, biology, and scientific enquiry.',
      created_at: now,
    },
    {
      id: 'sub-english',
      name: 'English',
      icon: '📖',
      description: 'Reading comprehension, grammar, vocabulary, and writing.',
      created_at: now,
    },
    {
      id: 'sub-computing',
      name: 'Computing',
      icon: '💻',
      description: 'Algorithms, logic, digital literacy, and programming.',
      created_at: now,
    },
    {
      id: 'sub-arabic',
      name: 'اللغة العربية (Arabic)',
      icon: '🌙',
      description: 'القراءة والنحو والإملاء والأدب العربي — Arabic reading, grammar, and writing.',
      created_at: now,
    },
  ];

  const topics = [
    {
      id: 'top-angles',
      subject_id: 'sub-math',
      name: 'Angles & Geometry',
      icon: '📐',
      stage_group: 'Primary & Lower Secondary',
      description: 'Triangle interior angles, straight lines, and protractor measurement.',
    },
    {
      id: 'top-fractions',
      subject_id: 'sub-math',
      name: 'Fractions & Decimals',
      icon: '🥧',
      stage_group: 'Primary Stages 3–6',
      description: 'Visual grid fractions, equivalence, and shaded area ratios.',
    },
    {
      id: 'top-measurement',
      subject_id: 'sub-math',
      name: 'Measurement & Scale',
      icon: '📏',
      stage_group: 'Primary & Lower Secondary',
      description: 'Perimeter, area, and calibrated ruler measurements.',
    },
    {
      id: 'top-ratio',
      subject_id: 'sub-math',
      name: 'Ratio & Proportion',
      icon: '⚖️',
      stage_group: 'Stage 6 & Lower Secondary',
      description: 'Comparing quantities, simplifying ratios, and proportional scaling.',
    },
    {
      id: 'top-algebra',
      subject_id: 'sub-math',
      name: 'Algebra & Sequences',
      icon: '🔢',
      stage_group: 'Lower Secondary Stages 7–9',
      description: 'Balance scale equations, linear sequences, and unknown variables.',
    },
    {
      id: 'top-forces',
      subject_id: 'sub-science',
      name: 'Forces & Motion',
      icon: '🧲',
      stage_group: 'Primary & Lower Secondary',
      description: 'Balanced and unbalanced forces, friction, gravity, and speed.',
    },
    {
      id: 'top-grammar',
      subject_id: 'sub-english',
      name: 'Grammar & Comprehension',
      icon: '✍️',
      stage_group: 'Primary & Lower Secondary',
      description: 'Sentence structure, parts of speech, and close reading.',
    },
    {
      id: 'top-arabic-grammar',
      subject_id: 'sub-arabic',
      name: 'النحو والقراءة (Arabic Grammar & Reading)',
      icon: '🌙',
      stage_group: 'Primary & Lower Secondary',
      description: 'قواعد النحو والإملاء وفهم المقروء والتعبير باللغة العربية.',
    },
  ];

  const questions = [
    {
      id: 'q-tri-angle',
      topic_id: 'top-angles',
      title: 'Find missing angle x in triangle ABC',
      stage: 'Primary Stage 6',
      image_url: '/src/assets/images/math_angles_triangle_1796152402628.jpg',
      points: 15,
      require_multi: false,
      image_width_cm: null,
      answer_groups: [{ values: ['60', '60°', '60 deg', '60 degrees'] }],
      created_at: now,
    },
    {
      id: 'q-frac-grid',
      topic_id: 'top-fractions',
      title: 'What fraction of the 12-square grid is shaded blue?',
      stage: 'Primary Stage 5',
      image_url: '/src/assets/images/math_fractions_grid_1796152403051.jpg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_groups: [{ values: ['5/12', '5 / 12'] }],
      created_at: now,
    },
    {
      id: 'q-proto-angle',
      topic_id: 'top-angles',
      title: 'Use the Protractor tool to measure acute angle AOB (degrees)',
      stage: 'Primary Stage 5',
      image_url: '/src/assets/images/math_protractor_angle_1796152403982.jpg',
      points: 15,
      require_multi: false,
      image_width_cm: null,
      answer_groups: [{ values: ['43', '44', '45', '46', '47', '45°'] }],
      created_at: now,
    },
    {
      id: 'q-rect-pa',
      topic_id: 'top-measurement',
      title: 'Enter (1) Perimeter in cm and (2) Area in cm² of the rectangle',
      stage: 'Primary Stage 5',
      image_url: '/diagrams/rectangle_area.svg',
      points: 20,
      require_multi: true,
      image_width_cm: null,
      answer_groups: [
        { values: ['38', '38 cm', '38cm'] },
        { values: ['84', '84 cm2', '84cm2', '84 cm²'] },
      ],
      created_at: now,
    },
    {
      id: 'q-ratio-1',
      topic_id: 'top-ratio',
      title: 'Write the ratio of Red counters to Blue counters (Red : Blue)',
      stage: 'Primary Stage 6',
      image_url: '/diagrams/ratio_counters.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_groups: [{ values: ['3:5', '3 : 5'] }],
      created_at: now,
    },
    {
      id: 'q-alg-bal',
      topic_id: 'top-algebra',
      title: 'Balance scale: solve for x',
      stage: 'Lower Secondary Stage 7',
      image_url: '/diagrams/algebra_balance.svg',
      points: 15,
      require_multi: false,
      image_width_cm: null,
      answer_groups: [{ values: ['12', 'x=12', 'x = 12'] }],
      created_at: now,
    },
    {
      id: 'q-ruler-seg',
      topic_id: 'top-measurement',
      title: 'Use the Ruler tool to measure segment AB in cm (round to nearest 0.5 cm)',
      stage: 'Primary Stage 4',
      image_url: '/diagrams/measure_segment.svg',
      points: 15,
      require_multi: false,
      image_width_cm: 12,
      answer_groups: [{ values: ['7.5', '7.5 cm', '7.5cm', '7', '8'] }],
      created_at: now,
    },
    {
      id: 'q-straight-y',
      topic_id: 'top-angles',
      title: 'Angles on a straight line: find angle y',
      stage: 'Lower Secondary Stage 7',
      image_url: '/diagrams/straight_line_angle.svg',
      points: 15,
      require_multi: false,
      image_width_cm: null,
      answer_groups: [{ values: ['48', '48°', '48 deg'] }],
      created_at: now,
    },
    {
      id: 'q-seq-next',
      topic_id: 'top-algebra',
      title: 'Find the next number in the linear sequence 4, 9, 14, ...',
      stage: 'Primary Stage 5',
      image_url: '/diagrams/number_sequence.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_groups: [{ values: ['19'] }],
      created_at: now,
    },
  ];

  const materials = [
    {
      id: 'mat-angles-interactive',
      title: 'Interactive Lesson: Triangle & Straight-Line Angle Rules',
      description: 'Step-by-step interactive slides with quick concept checks and formulas.',
      type: 'interactive' as MaterialType,
      class_id: null,
      topic_id: 'top-angles',
      teacher_id: 'system',
      school_id: null,
      slides: [
        {
          title: 'Rule 1: Angles in Any Triangle',
          body: 'The three interior angles inside every triangle always add up to 180 degrees. To find a missing angle, add the two known angles and subtract from 180.',
          formula: 'a + b + c = 180°',
          checkQuestion: 'A triangle has angles 50° and 70°. What is the third angle?',
          checkAnswer: '60',
          hint: 'Add 50 + 70 = 120, then subtract from 180.',
        },
        {
          title: 'Rule 2: Angles on a Straight Line',
          body: 'Adjacent angles sitting on a straight line form a half-turn and always sum to 180 degrees.',
          formula: 'x + y = 180°',
          checkQuestion: 'If one angle on a straight line is 132°, what is the other angle?',
          checkAnswer: '48',
          hint: 'Calculate 180 - 132.',
        },
        {
          title: 'Rule 3: Using a Protractor Accurately',
          body: 'Place the center crosshair directly on the vertex, align the baseline with 0° along one ray, and read the scale starting from 0°.',
          formula: 'Read from the 0° baseline',
          checkQuestion: 'What angle is exactly half of a straight line?',
          checkAnswer: '90',
          hint: 'Divide 180° by 2.',
        },
      ],
      created_at: now,
    },
  ];

  return {
    schools: [
      { id: school1Id, name: 'Oakridge International Academy', district: 'North Campus', logo_url: null, created_at: now },
      { id: school2Id, name: 'Sunrise Cambridge School', district: 'Central District', logo_url: null, created_at: now },
    ],
    classes: [
      { id: 'cls-stage5-alpha', name: 'Stage 5 Alpha', stage: 'Primary Stage 5', year_group: 'Primary Stage 5', teacher_id: 'system', school_id: school1Id, created_at: now },
      { id: 'cls-stage7-beta', name: 'Stage 7 Beta', stage: 'Lower Secondary Stage 7', year_group: 'Lower Secondary Stage 7', teacher_id: 'system', school_id: school1Id, created_at: now },
    ],
    year_groups: [
      { id: 'yg-p4', school_id: null, name: 'Primary Stage 4', created_by: 'system', created_at: now },
      { id: 'yg-p5', school_id: null, name: 'Primary Stage 5', created_by: 'system', created_at: now },
      { id: 'yg-p6', school_id: null, name: 'Primary Stage 6', created_by: 'system', created_at: now },
      { id: 'yg-s7', school_id: null, name: 'Lower Secondary Stage 7', created_by: 'system', created_at: now },
      { id: 'yg-s8', school_id: null, name: 'Lower Secondary Stage 8', created_by: 'system', created_at: now },
      { id: 'yg-s9', school_id: null, name: 'Lower Secondary Stage 9', created_by: 'system', created_at: now },
    ],
    departments: [
      {
        id: 'dept-stem',
        name: 'STEM Department',
        description: 'Mathematics, Science, and Computing faculty.',
        school_id: school1Id,
        head_user_id: null,
        staff_ids: [],
        created_at: now,
      },
      {
        id: 'dept-humanities',
        name: 'Languages & Humanities',
        description: 'English, Literature, and Humanities faculty.',
        school_id: school1Id,
        head_user_id: null,
        staff_ids: [],
        created_at: now,
      },
    ],
    users: [],
    subjects,
    topics,
    questions,
    schedule: [
      {
        id: 'sch-mon-math',
        school_id: school1Id,
        class_id: 'cls-stage5-alpha',
        subject_id: 'sub-math',
        teacher_id: null,
        day_of_week: 'Monday',
        start_time: '08:30',
        end_time: '09:15',
        room: 'Room 104',
        notes: 'Visual geometry and fractions practice',
        created_at: now,
      },
      {
        id: 'sch-tue-sci',
        school_id: school1Id,
        class_id: 'cls-stage5-alpha',
        subject_id: 'sub-science',
        teacher_id: null,
        day_of_week: 'Tuesday',
        start_time: '09:30',
        end_time: '10:15',
        room: 'Science Lab A',
        notes: 'Forces & Motion experiment',
        created_at: now,
      },
      {
        id: 'sch-wed-eng',
        school_id: school1Id,
        class_id: 'cls-stage5-alpha',
        subject_id: 'sub-english',
        teacher_id: null,
        day_of_week: 'Wednesday',
        start_time: '10:30',
        end_time: '11:15',
        room: 'Room 108',
        notes: 'Reading comprehension & grammar workshop',
        created_at: now,
      },
      {
        id: 'sch-thu-comp',
        school_id: school1Id,
        class_id: 'cls-stage7-beta',
        subject_id: 'sub-computing',
        teacher_id: null,
        day_of_week: 'Thursday',
        start_time: '11:30',
        end_time: '12:15',
        room: 'Computing Lab 2',
        notes: 'Algorithms & problem solving',
        created_at: now,
      },
    ],
    attempts: [],
    attendance: [],
    materials,
    lessons: [],
    quizzes: [],
    quiz_marks: [],
    quiz_submissions: [],
    posts: [],
    messages: [],
    challenges: [],
    crossword_challenges: [],
    certificates: [],
    student_notes: [],
    student_evaluations: [],
    deployed_games: [],
    question_assignments: [],
    question_teacher_shares: [],
    standard_assessments: [],
    tasks: [],
    chat_groups: [],
    group_messages: [],
    arcade_runs: [],
    arcade_challenges: [],
    quiz_integrity_logs: [],
    weekly_plans: [],
    billing_settings: { ...DEFAULT_BILLING_SETTINGS },
    promo_codes: [],
    subscription_orders: [],
    content_views: [],
    homework_assignments: [],
    homework_checks: [],
    whatsapp_notifications: [],
    platform_whatsapp_config: null,
    school_whatsapp_configs: {},
    school_creation_requests: [],
    restricted_accounts: [],
    push_subscriptions: [],
    vapid_keys: null,
    owner_audit_alerts: [],
    sessions: [],
  };
}

let dbCache: StoredDatabase | null = null;

function ensureSchemaMigrations(db: StoredDatabase): boolean {
  let dirty = false;
  const now = new Date().toISOString();
  if (!Array.isArray(db.subjects) || db.subjects.length === 0) {
    db.subjects = [
      {
        id: 'sub-math',
        name: 'Mathematics',
        icon: '📐',
        description: 'Number, geometry, measurement, algebra, and problem solving.',
        head_user_id: null,
        created_at: now,
      },
      {
        id: 'sub-science',
        name: 'Science',
        icon: '🔬',
        description: 'Physics, chemistry, biology, and scientific enquiry.',
        head_user_id: null,
        created_at: now,
      },
      {
        id: 'sub-english',
        name: 'English',
        icon: '📖',
        description: 'Reading comprehension, grammar, vocabulary, and writing.',
        head_user_id: null,
        created_at: now,
      },
      {
        id: 'sub-computing',
        name: 'Computing',
        icon: '💻',
        description: 'Algorithms, logic, digital literacy, and programming.',
        head_user_id: null,
        created_at: now,
      },
      {
        id: 'sub-arabic',
        name: 'اللغة العربية (Arabic)',
        icon: '🌙',
        description: 'القراءة والنحو والإملاء والأدب العربي — Arabic reading, grammar, and writing.',
        head_user_id: null,
        created_at: now,
      },
    ];
    dirty = true;
  } else if (!db.subjects.some((s) => s.id === 'sub-arabic')) {
    db.subjects.push({
      id: 'sub-arabic',
      name: 'اللغة العربية (Arabic)',
      icon: '🌙',
      description: 'القراءة والنحو والإملاء والأدب العربي — Arabic reading, grammar, and writing.',
      head_user_id: null,
      created_at: now,
    });
    if (Array.isArray(db.topics) && !db.topics.some((t) => t.id === 'top-arabic-grammar')) {
      db.topics.push({
        id: 'top-arabic-grammar',
        subject_id: 'sub-arabic',
        name: 'النحو والقراءة (Arabic Grammar & Reading)',
        icon: '🌙',
        stage_group: 'Primary & Lower Secondary',
        description: 'قواعد النحو والإملاء وفهم المقروء والتعبير باللغة العربية.',
      });
    }
    dirty = true;
  }
  if (!Array.isArray(db.departments)) {
    db.departments = [
      {
        id: 'dept-stem',
        name: 'STEM Department',
        description: 'Mathematics, Science, and Computing faculty.',
        school_id: db.schools[0]?.id || null,
        head_user_id: null,
        staff_ids: [],
        created_at: now,
      },
      {
        id: 'dept-humanities',
        name: 'Languages & Humanities',
        description: 'English, Literature, and Humanities faculty.',
        school_id: db.schools[0]?.id || null,
        head_user_id: null,
        staff_ids: [],
        created_at: now,
      },
    ];
    dirty = true;
  }
  if (!Array.isArray(db.schedule)) {
    const firstClassId = db.classes[0]?.id || 'cls-stage5-alpha';
    const firstSchoolId = db.schools[0]?.id || null;
    db.schedule = [
      {
        id: 'sch-mon-math',
        school_id: firstSchoolId,
        class_id: firstClassId,
        subject_id: db.subjects[0]?.id || null,
        teacher_id: null,
        day_of_week: 'Monday',
        start_time: '08:30',
        end_time: '09:15',
        room: 'Room 104',
        notes: 'Core lesson',
        created_at: now,
      },
      {
        id: 'sch-wed-sci',
        school_id: firstSchoolId,
        class_id: firstClassId,
        subject_id: db.subjects[1]?.id || null,
        teacher_id: null,
        day_of_week: 'Wednesday',
        start_time: '09:30',
        end_time: '10:15',
        room: 'Science Lab A',
        notes: 'Practical session',
        created_at: now,
      },
    ];
    dirty = true;
  }
  const fallbackSubId = db.subjects[0].id;
  for (const t of db.topics) {
    if (!t.subject_id) {
      t.subject_id = fallbackSubId;
      dirty = true;
    }
  }
  if (!Array.isArray(db.student_notes)) {
    db.student_notes = [];
    dirty = true;
  }
  if (!Array.isArray(db.student_evaluations)) {
    db.student_evaluations = [];
    dirty = true;
  }
  if (!Array.isArray(db.deployed_games)) {
    db.deployed_games = [];
    dirty = true;
  }
  if (!Array.isArray(db.question_assignments)) {
    db.question_assignments = [];
    dirty = true;
  }
  if (!Array.isArray(db.question_teacher_shares)) {
    db.question_teacher_shares = [];
    dirty = true;
  }
  if (!Array.isArray(db.quiz_submissions)) {
    db.quiz_submissions = [];
    dirty = true;
  }
  if (!Array.isArray(db.standard_assessments)) {
    db.standard_assessments = [];
    dirty = true;
  }
  if (!Array.isArray(db.year_groups) || db.year_groups.length === 0) {
    db.year_groups = [
      { id: 'yg-p4', school_id: null, name: 'Primary Stage 4', created_by: 'system', created_at: now },
      { id: 'yg-p5', school_id: null, name: 'Primary Stage 5', created_by: 'system', created_at: now },
      { id: 'yg-p6', school_id: null, name: 'Primary Stage 6', created_by: 'system', created_at: now },
      { id: 'yg-s7', school_id: null, name: 'Lower Secondary Stage 7', created_by: 'system', created_at: now },
      { id: 'yg-s8', school_id: null, name: 'Lower Secondary Stage 8', created_by: 'system', created_at: now },
      { id: 'yg-s9', school_id: null, name: 'Lower Secondary Stage 9', created_by: 'system', created_at: now },
    ];
    dirty = true;
  }
  if (!Array.isArray(db.tasks)) {
    db.tasks = [];
    dirty = true;
  }
  if (!Array.isArray(db.chat_groups)) {
    db.chat_groups = [];
    dirty = true;
  }
  if (!Array.isArray(db.group_messages)) {
    db.group_messages = [];
    dirty = true;
  }
  if (!Array.isArray(db.arcade_runs)) {
    db.arcade_runs = [];
    dirty = true;
  }
  if (!Array.isArray(db.arcade_challenges)) {
    db.arcade_challenges = [];
    dirty = true;
  }
  if (!Array.isArray(db.quiz_integrity_logs)) {
    db.quiz_integrity_logs = [];
    dirty = true;
  }
  if (!Array.isArray(db.weekly_plans)) {
    db.weekly_plans = [];
    dirty = true;
  }
  if (!db.billing_settings || typeof db.billing_settings !== 'object') {
    db.billing_settings = { ...DEFAULT_BILLING_SETTINGS };
    dirty = true;
  } else {
    if (typeof db.billing_settings.teacher_annual_fee_per_student !== 'number') {
      db.billing_settings.teacher_annual_fee_per_student = DEFAULT_BILLING_SETTINGS.teacher_annual_fee_per_student;
      dirty = true;
    }
    if (typeof db.billing_settings.teacher_min_students !== 'number') {
      db.billing_settings.teacher_min_students = DEFAULT_BILLING_SETTINGS.teacher_min_students;
      dirty = true;
    }
    if (typeof db.billing_settings.parent_annual_fee !== 'number') {
      db.billing_settings.parent_annual_fee = DEFAULT_BILLING_SETTINGS.parent_annual_fee;
      dirty = true;
    }
    if (!db.billing_settings.currency) {
      db.billing_settings.currency = DEFAULT_BILLING_SETTINGS.currency;
      dirty = true;
    }
  }
  if (!Array.isArray(db.promo_codes)) {
    db.promo_codes = [];
    dirty = true;
  }
  if (!Array.isArray(db.subscription_orders)) {
    db.subscription_orders = [];
    dirty = true;
  }
  if (!Array.isArray(db.content_views)) {
    db.content_views = [];
    dirty = true;
  }
  if (!Array.isArray(db.homework_assignments)) {
    db.homework_assignments = [];
    dirty = true;
  }
  if (!Array.isArray(db.homework_checks)) {
    db.homework_checks = [];
    dirty = true;
  }
  if (!Array.isArray(db.whatsapp_notifications)) {
    db.whatsapp_notifications = [];
    dirty = true;
  }
  if (db.platform_whatsapp_config === undefined) {
    db.platform_whatsapp_config = null;
    dirty = true;
  }
  if (
    !db.school_whatsapp_configs ||
    typeof db.school_whatsapp_configs !== 'object' ||
    Array.isArray(db.school_whatsapp_configs)
  ) {
    db.school_whatsapp_configs = {};
    dirty = true;
  }
  if (!Array.isArray(db.school_creation_requests)) {
    db.school_creation_requests = [];
    dirty = true;
  }
  if (!Array.isArray(db.restricted_accounts)) {
    db.restricted_accounts = [];
    dirty = true;
  }
  if (!Array.isArray(db.push_subscriptions)) {
    db.push_subscriptions = [];
    dirty = true;
  }
  if (db.vapid_keys === undefined) {
    db.vapid_keys = null;
    dirty = true;
  }
  if (!Array.isArray(db.owner_audit_alerts)) {
    db.owner_audit_alerts = [];
    dirty = true;
  }
  if (!Array.isArray(db.sessions)) {
    db.sessions = [];
    dirty = true;
  }
  // Enforce strictly ONE Platform Owner account across the entire platform
  const ownerUsers = db.users.filter((u) => u.role === 'owner');
  if (ownerUsers.length > 1) {
    const preferredEmail = process.env.OWNER_EMAIL?.trim().toLowerCase();
    const sortedOwners = [...ownerUsers].sort((a, b) => {
      if (preferredEmail) {
        const aPref = a.email?.toLowerCase() === preferredEmail ? 0 : 1;
        const bPref = b.email?.toLowerCase() === preferredEmail ? 0 : 1;
        if (aPref !== bPref) return aPref - bPref;
      }
      return (a.created_at || '').localeCompare(b.created_at || '');
    });
    const primaryOwner = sortedOwners[0];
    const duplicateOwnerIds = new Set(sortedOwners.slice(1).map((u) => u.id));
    db.users = db.users.filter((u) => !duplicateOwnerIds.has(u.id));
    db.push_subscriptions = db.push_subscriptions.filter((s) => !duplicateOwnerIds.has(s.user_id));
    db.sessions = db.sessions.filter((s) => !duplicateOwnerIds.has(s.user_id));
    for (const q of db.questions) {
      if (q.created_by && duplicateOwnerIds.has(q.created_by)) q.created_by = primaryOwner.id;
    }
    for (const c of db.classes) {
      if (c.teacher_id && duplicateOwnerIds.has(c.teacher_id)) c.teacher_id = primaryOwner.id;
      if (Array.isArray(c.teacher_ids)) {
        c.teacher_ids = Array.from(
          new Set(c.teacher_ids.map((tid) => (duplicateOwnerIds.has(tid) ? primaryOwner.id : tid))),
        );
      }
    }
    for (const s of db.schools) {
      if (s.created_by && duplicateOwnerIds.has(s.created_by)) s.created_by = primaryOwner.id;
      if (s.approved_by && duplicateOwnerIds.has(s.approved_by)) s.approved_by = primaryOwner.id;
    }
    for (const u of db.users) {
      if (u.created_by && duplicateOwnerIds.has(u.created_by)) u.created_by = primaryOwner.id;
      if (u.teacher_id && duplicateOwnerIds.has(u.teacher_id)) u.teacher_id = primaryOwner.id;
    }
    dirty = true;
  }
  for (const c of db.classes) {
    if (!Array.isArray(c.teacher_ids)) {
      c.teacher_ids = c.teacher_id ? [c.teacher_id] : [];
      dirty = true;
    }
    if (!Array.isArray(c.subject_ids)) {
      c.subject_ids = [];
      dirty = true;
    }
  }
  return dirty;
}

function writeLocalDbFile(): void {
  if (!dbCache) return;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(dbCache), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

export async function initStore(): Promise<{ persistence: 'supabase' | 'local' }> {
  if (!isCloudSyncConfigured()) {
    getDb();
    return { persistence: 'local' };
  }

  let res = await downloadCloudDbJson();
  if (res.status === 'error') {
    await new Promise((resolve) => setTimeout(resolve, 600));
    res = await downloadCloudDbJson();
  }

  if (res.status === 'ok') {
    try {
      dbCache = JSON.parse(res.text) as StoredDatabase;
      const migrated = ensureSchemaMigrations(dbCache);
      writeLocalDbFile();
      if (migrated) {
        await queueCloudDbUpload(() => (dbCache ? JSON.stringify(dbCache) : null));
      }
      console.log('[CloudSync] Restored database from Supabase Storage.');
      return { persistence: 'supabase' };
    } catch (err: any) {
      console.error('[CloudSync] Failed to parse cloud database JSON:', err?.message || err);
    }
  }

  if (res.status === 'not_found') {
    getDb();
    await queueCloudDbUpload(() => (dbCache ? JSON.stringify(dbCache) : null));
    console.log('[CloudSync] Initialized Supabase Storage database snapshot.');
    return { persistence: 'supabase' };
  }

  // Transient cloud error at startup: load local disk without overwriting cloud snapshot
  if (!dbCache) {
    if (fs.existsSync(DB_FILE)) {
      try {
        dbCache = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) as StoredDatabase;
        ensureSchemaMigrations(dbCache);
        return { persistence: 'local' };
      } catch {
        // Ignore corrupt local file
      }
    }
    dbCache = createInitialSeed();
    writeLocalDbFile();
  }
  return { persistence: 'local' };
}

export { flushCloudSync };

export function getDb(): StoredDatabase {
  if (dbCache) return dbCache;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      dbCache = JSON.parse(raw) as StoredDatabase;
      if (ensureSchemaMigrations(dbCache)) {
        saveDb();
      }
      return dbCache;
    } catch {
      dbCache = createInitialSeed();
      saveDb();
      return dbCache;
    }
  }
  dbCache = createInitialSeed();
  saveDb();
  return dbCache;
}

export function saveDb(): void {
  if (!dbCache) return;
  writeLocalDbFile();
  void queueCloudDbUpload(() => (dbCache ? JSON.stringify(dbCache) : null));
}

const ARABIC_INDIC_DIGIT_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
  '٫': '.',
  '٬': ',',
  '٪': '%',
  '،': ',',
  '؟': '?',
  '؛': ';',
};

export function convertArabicDigitsAndPunctuation(val: string): string {
  return val.replace(/[٠-٩۰-۹٫٬٪،؟؛]/g, (ch) => ARABIC_INDIC_DIGIT_MAP[ch] ?? ch);
}

export function normalizeArabicLetters(val: string): string {
  return convertArabicDigitsAndPunctuation(val)
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function normalizeAnswerText(val: string): string {
  return convertArabicDigitsAndPunctuation(val)
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

const ONES_WORDS: Record<string, number> = {
  zero: 0,
  nought: 0,
  nil: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};

const TENS_WORDS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fourty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const SCALE_WORDS: Record<string, number> = {
  hundred: 100,
  thousand: 1000,
  million: 1_000_000,
};

const ARABIC_NUMBER_WORDS: Record<string, number> = {
  صفر: 0,
  واحد: 1,
  واحده: 1,
  احد: 1,
  اثنان: 2,
  اثنين: 2,
  اتنين: 2,
  ثلاثه: 3,
  ثلاث: 3,
  تلاته: 3,
  اربعه: 4,
  اربع: 4,
  خمسه: 5,
  خمس: 5,
  سته: 6,
  ست: 6,
  سبعه: 7,
  سبع: 7,
  ثمانيه: 8,
  ثمان: 8,
  تمانيه: 8,
  تسعه: 9,
  تسع: 9,
  عشره: 10,
  عشر: 10,
  عشرون: 20,
  عشرين: 20,
  ثلاثون: 30,
  ثلاثين: 30,
  اربعون: 40,
  اربعين: 40,
  خمسون: 50,
  خمسين: 50,
  ستون: 60,
  ستين: 60,
  سبعون: 70,
  سبعين: 70,
  ثمانون: 80,
  ثمانين: 80,
  تسعون: 90,
  تسعين: 90,
  مئه: 100,
  مائه: 100,
  ميه: 100,
  الف: 1000,
  نصف: 0.5,
  نص: 0.5,
  ربع: 0.25,
  'ثلاثه ارباع': 0.75,
  'تلات تربع': 0.75,
};

function parseIntegerWords(tokens: string[]): number | null {
  if (tokens.length === 0) return null;
  let total = 0;
  let current = 0;
  let seenNumberWord = false;

  for (const token of tokens) {
    if (token === 'and') continue;
    if (token in ONES_WORDS) {
      current += ONES_WORDS[token];
      seenNumberWord = true;
    } else if (token in TENS_WORDS) {
      current += TENS_WORDS[token];
      seenNumberWord = true;
    } else if (token === 'hundred') {
      current = (current === 0 ? 1 : current) * 100;
      seenNumberWord = true;
    } else if (token in SCALE_WORDS) {
      current = (current === 0 ? 1 : current) * SCALE_WORDS[token];
      total += current;
      current = 0;
      seenNumberWord = true;
    } else {
      return null;
    }
  }

  return seenNumberWord ? total + current : null;
}

const SUPERSCRIPT_CHAR_MAP: Record<string, string> = {
  '⁰': '0',
  '¹': '1',
  '²': '2',
  '³': '3',
  '⁴': '4',
  '⁵': '5',
  '⁶': '6',
  '⁷': '7',
  '⁸': '8',
  '⁹': '9',
  '⁺': '+',
  '⁻': '-',
};

function replaceUnicodeSuperscripts(val: string): string {
  return val.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+/g, (seq) => {
    const converted = Array.from(seq)
      .map((ch) => SUPERSCRIPT_CHAR_MAP[ch] ?? ch)
      .join('');
    return `^${converted}`;
  });
}

function normalizeLatexFractions(val: string): string {
  return val
    .replace(/([+-]?\d+)\s*\\(?:d|t)?frac\s*\{\s*([+-]?\d+)\s*\}\s*\{\s*(\d+)\s*\}/gi, '$1 $2/$3')
    .replace(/\\(?:d|t)?frac\s*\{\s*([+-]?\d+)\s*\}\s*\{\s*(\d+)\s*\}/gi, '$1/$2');
}

export function parseNumericOrWordValue(raw: string): number | null {
  let cleaned = replaceUnicodeSuperscripts(normalizeLatexFractions(normalizeAnswerText(raw)))
    .replace(/^(?:[a-zسص]\s*=\s*|answer\s*[:=]\s*|ans\s*[:=]\s*|الاجابة\s*[:=]\s*|الإجابة\s*[:=]\s*)/i, '')
    .replace(/[.,;!?]+$/g, '')
    .trim();

  if (!cleaned) return null;

  // Strip degree symbol/word (EN + AR) when checking pure numeric answers
  cleaned = cleaned.replace(/(?:°|\s*(?:degrees?|degs?|درجة|درجه))$/i, '').trim();

  // Direct numeric literal (handles commas like 1,000 and leading + / -)
  const numericCandidate = cleaned.replace(/,/g, '');
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(numericCandidate)) {
    const n = Number(numericCandidate);
    return Number.isFinite(n) ? n : null;
  }

  // Mixed number e.g. "2 3/4" or "-1 1/2"
  const mixedMatch = cleaned.match(/^([+-]?\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixedMatch) {
    const whole = Number(mixedMatch[1]);
    const num = Number(mixedMatch[2]);
    const den = Number(mixedMatch[3]);
    if (Number.isFinite(whole) && Number.isFinite(num) && Number.isFinite(den) && den !== 0) {
      const sign = whole < 0 || mixedMatch[1].startsWith('-') ? -1 : 1;
      const val = sign * (Math.abs(whole) + num / den);
      return Number.isFinite(val) ? val : null;
    }
  }

  // Simple fraction e.g. "3/4", "-5/2"
  const fracMatch = cleaned.match(/^([+-]?\d+)\s*\/\s*(\d+)$/);
  if (fracMatch) {
    const num = Number(fracMatch[1]);
    const den = Number(fracMatch[2]);
    if (Number.isFinite(num) && Number.isFinite(den) && den !== 0) {
      const val = num / den;
      return Number.isFinite(val) ? val : null;
    }
  }

  // Numeric power / index e.g. "2^5", "(-3)^2", "10 ^ -2"
  const powerMatch = cleaned.match(
    /^(?:\(\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*\)|([+-]?(?:\d+\.?\d*|\.\d+)))\s*\^\s*(?:\(\s*([+-]?\d+)\s*\)|([+-]?\d+))$/,
  );
  if (powerMatch) {
    const base = Number(powerMatch[1] ?? powerMatch[2]);
    const exp = Number(powerMatch[3] ?? powerMatch[4]);
    if (Number.isFinite(base) && Number.isFinite(exp) && Math.abs(exp) <= 20) {
      const val = Math.pow(base, exp);
      return Number.isFinite(val) ? val : null;
    }
  }

  // Handle Arabic number words & negative Arabic prefix ("سالب خمسة")
  const arClean = normalizeArabicLetters(cleaned);
  let arSign = 1;
  let arNumBody = arClean;
  if (/^(?:سالب|ناقص)\s+/.test(arNumBody)) {
    arSign = -1;
    arNumBody = arNumBody.replace(/^(?:سالب|ناقص)\s+/, '').trim();
    if (/^(?:\d+\.?\d*|\.\d+)$/.test(arNumBody.replace(/,/g, ''))) {
      return -Number(arNumBody.replace(/,/g, ''));
    }
  }
  if (arNumBody in ARABIC_NUMBER_WORDS) {
    return arSign * ARABIC_NUMBER_WORDS[arNumBody];
  }

  // Handle common English fraction words
  const fractionWordMap: Record<string, number> = {
    half: 0.5,
    'a half': 0.5,
    'one half': 0.5,
    quarter: 0.25,
    'a quarter': 0.25,
    'one quarter': 0.25,
    'three quarters': 0.75,
    'three-quarters': 0.75,
  };
  if (cleaned in fractionWordMap) {
    return fractionWordMap[cleaned];
  }

  // Handle negative/minus prefix for word numbers
  let sign = 1;
  if (/^(?:minus|negative)\s+/.test(cleaned)) {
    sign = -1;
    cleaned = cleaned.replace(/^(?:minus|negative)\s+/, '').trim();
    if (/^(?:\d+\.?\d*|\.\d+)$/.test(cleaned.replace(/,/g, ''))) {
      return -Number(cleaned.replace(/,/g, ''));
    }
  }

  // Handle "three point five"
  const pointParts = cleaned.split(/\s+point\s+/);
  if (pointParts.length === 2) {
    const intPart = parseIntegerWords(pointParts[0].replace(/-/g, ' ').split(/\s+/).filter(Boolean));
    const decTokens = pointParts[1].replace(/-/g, ' ').split(/\s+/).filter(Boolean);
    if (intPart !== null && decTokens.length > 0 && decTokens.every((t) => t in ONES_WORDS && ONES_WORDS[t] < 10)) {
      const decStr = decTokens.map((t) => String(ONES_WORDS[t])).join('');
      return sign * Number(`${intPart}.${decStr}`);
    }
    return null;
  }

  const wordTokens = cleaned.replace(/-/g, ' ').split(/\s+/).filter(Boolean);
  const parsedWords = parseIntegerWords(wordTokens);
  return parsedWords !== null ? sign * parsedWords : null;
}

function canonicalizeExpressionAndUnits(val: string): string {
  return replaceUnicodeSuperscripts(normalizeLatexFractions(normalizeArabicLetters(val)))
    .replace(/^(?:[a-zسص]\s*=\s*|answer\s*[:=]\s*|ans\s*[:=]\s*|الاجابه\s*[:=]\s*)/i, '')
    .replace(/[.,;!?]+$/g, '')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s*\^\s*/g, '^')
    .replace(/\^\{([^}]+)\}/g, '^$1')
    .replace(/\s*:\s*/g, ':')
    .replace(/\s*°\s*/g, '°')
    .replace(/(?:degrees?|degs?|درجه)/g, '°')
    .replace(/(?:centimetres?|centimeters?|سنتيمترات|سنتيمتر|سم)/g, 'cm')
    .replace(/(?:millimetres?|millimeters?|ملليمترات|ملليمتر|مليمتر|مم)/g, 'mm')
    .replace(/(?:kilometres?|kilometers?|كيلومترات|كيلومتر|كم)/g, 'km')
    .replace(/(?:kilograms?|كيلوجرام|كيلوغرام|كجم)/g, 'kg')
    .replace(/(?:grams?|جرام|غرام|جم)/g, 'g')
    .replace(/(?:\bmetres?\b|\bmeters?\b|امتار|متر)/g, 'm')
    .replace(/\s*%\s*/g, '%')
    .replace(/\s*(?:percent|بالمئه|في المئه)\b/g, '%')
    .replace(/(\d)\s+(cm|mm|km|m|kg|g|°|%)\b/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

export function singleAnswerMatches(expectedRaw: string, submittedRaw: string): boolean {
  const expNorm = normalizeAnswerText(expectedRaw);
  const subNorm = normalizeAnswerText(submittedRaw);
  if (!expNorm || !subNorm) return false;
  if (expNorm === subNorm) return true;

  const expArNorm = normalizeArabicLetters(expectedRaw);
  const subArNorm = normalizeArabicLetters(submittedRaw);
  if (expArNorm && expArNorm === subArNorm) return true;

  const expCanon = canonicalizeExpressionAndUnits(expectedRaw);
  const subCanon = canonicalizeExpressionAndUnits(submittedRaw);
  if (expCanon === subCanon) return true;

  // Compare numeric/word values (e.g. "9" === "Nine", "60°" === "sixty", "09" === "9.0", "٣/٤" === "0.75")
  const expNum = parseNumericOrWordValue(expectedRaw);
  const subNum = parseNumericOrWordValue(submittedRaw);
  if (expNum !== null && subNum !== null && Math.abs(expNum - subNum) < 1e-9) {
    // Only avoid matching conflicting non-degree units like "9 cm" vs "9 kg"
    const expUnitMatch = expCanon.match(/(cm|mm|km|kg|m|g|%)$/);
    const subUnitMatch = subCanon.match(/(cm|mm|km|kg|m|g|%)$/);
    if (expUnitMatch && subUnitMatch && expUnitMatch[1] !== subUnitMatch[1]) {
      return false;
    }
    return true;
  }

  return false;
}

export function checkAnswerGroups(
  answerGroups: Array<{ values: string[]; prompt?: string }>,
  rawAnswer: string,
): boolean {
  let submitted: string[] = [];
  try {
    const parsed = JSON.parse(rawAnswer);
    if (Array.isArray(parsed)) {
      submitted = parsed.map((v) => String(v));
    } else {
      submitted = [String(parsed)];
    }
  } catch {
    submitted = [rawAnswer];
  }

  if (answerGroups.length === 0) return false;
  if (submitted.length !== answerGroups.length) {
    if (answerGroups.length === 1 && submitted.length > 0) {
      submitted = [submitted[0]];
    } else {
      return false;
    }
  }

  return answerGroups.every((group, idx) => {
    const allowed = group.values || [];
    return allowed.some((expected) => singleAnswerMatches(expected, submitted[idx] || ''));
  });
}

export function checkMcqAnswer(expectedChoice: string, rawAnswer: string): boolean {
  let submitted = rawAnswer;
  try {
    const parsed = JSON.parse(rawAnswer);
    if (Array.isArray(parsed) && parsed.length > 0) {
      submitted = String(parsed[0] ?? '');
    } else if (parsed !== null && parsed !== undefined) {
      submitted = String(parsed);
    }
  } catch {
    submitted = rawAnswer;
  }
  const exp = normalizeAnswerText(expectedChoice);
  const sub = normalizeAnswerText(submitted);
  if (Boolean(exp && sub && exp === sub)) return true;
  const expAr = normalizeArabicLetters(expectedChoice);
  const subAr = normalizeArabicLetters(submitted);
  return Boolean(expAr && subAr && expAr === subAr);
}

export function shuffleStrings(items: string[]): string[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function parseSubmittedMatchMap(
  expectedLefts: string[],
  rawAnswer: string,
): Record<string, string> {
  const result: Record<string, string> = {};
  if (!rawAnswer) return result;
  try {
    const parsed = JSON.parse(rawAnswer);
    if (Array.isArray(parsed)) {
      if (parsed.every((item) => item && typeof item === 'object' && 'left' in item && 'right' in item)) {
        for (const item of parsed) {
          const leftKey = String((item as { left?: unknown }).left ?? '').trim();
          const rightVal = String((item as { right?: unknown }).right ?? '').trim();
          if (leftKey) result[leftKey] = rightVal;
        }
      } else {
        expectedLefts.forEach((leftKey, idx) => {
          const val = parsed[idx];
          if (val !== undefined && val !== null) {
            result[leftKey] = String(val).trim();
          }
        });
      }
    } else if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        result[String(k).trim()] = String(v ?? '').trim();
      }
    }
  } catch {
    // Support fallback formatted text like "Left1 -> Right1; Left2 -> Right2"
    const segments = rawAnswer.split(';').map((s) => s.trim()).filter(Boolean);
    for (const seg of segments) {
      const arrowIdx = seg.indexOf('->');
      if (arrowIdx > 0) {
        const l = seg.slice(0, arrowIdx).trim();
        const r = seg.slice(arrowIdx + 2).trim();
        if (l) result[l] = r;
      }
    }
  }
  return result;
}

export function evaluateMatchAnswer(
  expectedPairs: Array<{ left: string; right: string }>,
  rawAnswer: string,
): { totalPairs: number; matchedCount: number; isCorrect: boolean } {
  if (!Array.isArray(expectedPairs) || expectedPairs.length === 0) {
    return { totalPairs: 0, matchedCount: 0, isCorrect: false };
  }
  const submittedMap = parseSubmittedMatchMap(
    expectedPairs.map((p) => p.left),
    rawAnswer,
  );
  // Build normalized lookup so slight spacing/casing/Arabic-letter differences on keys still resolve cleanly
  const normalizedSubmittedByLeft = new Map<string, string>();
  for (const [k, v] of Object.entries(submittedMap)) {
    normalizedSubmittedByLeft.set(normalizeAnswerText(k), v);
    normalizedSubmittedByLeft.set(normalizeArabicLetters(k), v);
  }

  let matchedCount = 0;
  for (const pair of expectedPairs) {
    const chosenRight =
      submittedMap[pair.left] ??
      normalizedSubmittedByLeft.get(normalizeAnswerText(pair.left)) ??
      normalizedSubmittedByLeft.get(normalizeArabicLetters(pair.left)) ??
      '';
    const expNorm = normalizeAnswerText(pair.right);
    const subNorm = normalizeAnswerText(chosenRight);
    const expAr = normalizeArabicLetters(pair.right);
    const subAr = normalizeArabicLetters(chosenRight);
    if ((expNorm && subNorm && expNorm === subNorm) || (expAr && subAr && expAr === subAr)) {
      matchedCount += 1;
    }
  }
  return {
    totalPairs: expectedPairs.length,
    matchedCount,
    isCorrect: matchedCount === expectedPairs.length,
  };
}

export function checkMatchAnswer(
  expectedPairs: Array<{ left: string; right: string }>,
  rawAnswer: string,
): boolean {
  return evaluateMatchAnswer(expectedPairs, rawAnswer).isCorrect;
}

export function formatMatchSubmission(
  expectedPairs: Array<{ left: string; right: string }>,
  rawAnswer: string,
): string {
  if (!Array.isArray(expectedPairs) || expectedPairs.length === 0) return rawAnswer;
  const submittedMap = parseSubmittedMatchMap(
    expectedPairs.map((p) => p.left),
    rawAnswer,
  );
  const normalizedSubmittedByLeft = new Map<string, string>();
  for (const [k, v] of Object.entries(submittedMap)) {
    normalizedSubmittedByLeft.set(normalizeAnswerText(k), v);
  }
  return expectedPairs
    .map((p) => {
      const val =
        submittedMap[p.left] ?? normalizedSubmittedByLeft.get(normalizeAnswerText(p.left)) ?? '';
      return `${p.left} -> ${val || '—'}`;
    })
    .join('; ');
}

export function hasActiveSubscription(user: StoredUser): boolean {
  if (user.role === 'owner' || user.role === 'admin') return true;
  const now = Date.now();
  if (user.subscription_waived) {
    if (!user.waiver_expires_at) return true;
    if (new Date(user.waiver_expires_at).getTime() > now) return true;
  }
  if (user.subscription_status === 'active') {
    if (!user.subscription_expires_at) return true;
    if (new Date(user.subscription_expires_at).getTime() > now) return true;
  }
  if (user.subscription_status === 'pending_payment' || user.subscription_status === 'expired') {
    return Boolean(user.trial_ends_at && new Date(user.trial_ends_at).getTime() > now);
  }
  if (!user.trial_ends_at) return true;
  return new Date(user.trial_ends_at).getTime() > now;
}

export function isTeacherActive(user: StoredUser): boolean {
  return hasActiveSubscription(user);
}
