import type { CurriculumSystemId, YearGroupPresetId } from './lib/yearGroupPresets';

export type UserRole = 'owner' | 'admin' | 'teacher' | 'student' | 'parent';

export interface UserProfile {
  id: string;
  role: UserRole;
  full_name: string;
  email?: string;
  username?: string;
  credentials_pending?: boolean;
  has_password?: boolean;
  password_updated_at?: string | null;
  school_id?: string | null;
  school_name?: string;
  teacher_id?: string | null;
  assigned_teacher_ids?: string[];
  class_id?: string | null;
  year_group?: string | null;
  gender?: 'male' | 'female' | null;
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
  created_by?: string | null;
  created_by_name?: string | null;
  created_by_role?: string | null;
  created_at: string;
}

export interface LeaderboardStudent {
  id: string;
  role: 'student';
  full_name: string;
  avatar_url?: string | null;
  school_id?: string | null;
  school_name?: string;
  class_id?: string | null;
  year_group?: string | null;
  score: number;
  questions_solved: number;
}

export interface School {
  id: string;
  name: string;
  district?: string;
  logo_url?: string | null;
  logo_updated_at?: string | null;
  background_url?: string | null;
  theme_primary?: string | null;
  theme_secondary?: string | null;
  theme_accent?: string | null;
  curriculum_system?: CurriculumSystemId | 'custom' | null;
  year_group_preset?: YearGroupPresetId | 'custom' | null;
  created_by?: string | null;
  created_by_name?: string | null;
  created_by_role?: string | null;
  approved_by?: string | null;
  approved_by_name?: string | null;
  approved_at?: string | null;
  is_demo?: boolean;
  updated_at?: string | null;
  created_at: string;
}

export interface SchoolCreationRequest {
  id: string;
  name: string;
  district?: string;
  notes?: string;
  curriculum_system?: CurriculumSystemId | null;
  year_group_preset?: YearGroupPresetId | null;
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

export interface RestrictedAccountSummary {
  id: string;
  original_user_id: string;
  role: UserRole;
  full_name: string;
  school_id?: string | null;
  school_name?: string;
  staff_title?: string;
  year_group?: string | null;
  former_identifier_hint: string;
  status: 'restricted' | 'reestablished';
  removed_by: string;
  removed_by_name: string;
  removed_by_role: string;
  removed_at: string;
  reestablished_by?: string | null;
  reestablished_by_name?: string | null;
  reestablished_at?: string | null;
}

export interface OwnerAuditAlert {
  id: string;
  event_type:
    | 'school_added'
    | 'school_requested'
    | 'teacher_added'
    | 'user_removed'
    | 'user_reestablished'
    | 'credentials_updated';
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

export interface SchoolClass {
  id: string;
  name: string;
  stage?: string;
  year_group?: string | null;
  teacher_id: string;
  teacher_ids?: string[];
  subject_ids?: string[];
  school_id?: string | null;
  created_at: string;
}

export interface YearGroupConfig {
  id: string;
  school_id?: string | null;
  name: string;
  created_by?: string | null;
  created_at: string;
}

export interface Department {
  id: string;
  name: string;
  description: string;
  school_id?: string | null;
  head_user_id?: string | null;
  staff_ids: string[];
  subject_ids?: string[];
  created_at: string;
}

export interface Subject {
  id: string;
  name: string;
  icon: string;
  description: string;
  head_user_id?: string | null;
  created_at: string;
}

export interface Topic {
  id: string;
  subject_id: string;
  name: string;
  icon: string;
  stage_group: string;
  description: string;
}

export interface AnswerGroup {
  values: string[];
  prompt?: string;
}

export interface MatchPair {
  left: string;
  right: string;
}

export interface QuestionShareRecipient {
  teacher_id: string;
  teacher_name: string;
  school_id?: string | null;
  school_name?: string | null;
  shared_at: string;
}

export interface QuestionTeacherShare {
  id: string;
  question_id: string;
  shared_by: string;
  target_teacher_id: string;
  note?: string | null;
  created_at: string;
}

export interface MathQuestion {
  id: string;
  topic_id: string;
  topic_name?: string;
  subject_name?: string;
  title: string;
  stage: string;
  target_year_group?: string | null;
  image_url: string;
  audio_url?: string | null;
  audio_name?: string | null;
  points: number;
  slot_count: number;
  slot_prompts?: string[];
  image_width_cm?: number | null;
  require_multi?: boolean;
  answer_mode?: 'short' | 'explanation' | 'mcq' | 'match';
  mcq_options?: string[];
  match_pairs?: MatchPair[];
  match_left_items?: string[];
  match_right_items?: string[];
  standards?: string[];
  answer_groups?: AnswerGroup[];
  created_by?: string | null;
  created_by_name?: string | null;
  created_by_role?: UserRole | null;
  created_by_school_id?: string | null;
  created_by_school_name?: string | null;
  shared_by_owner?: boolean;
  shared_at?: string | null;
  shared_to_teachers?: QuestionShareRecipient[];
  seen_by?: ContentViewerInfo[];
  created_at: string;
}

export type AssignmentScope = 'all' | 'class' | 'year_group' | 'selected';

export interface QuestionAssignment {
  id: string;
  question_id: string;
  teacher_id: string;
  scope: AssignmentScope;
  class_id?: string | null;
  class_name?: string;
  year_group?: string | null;
  student_ids: string[];
  assigned_at: string;
  updated_at: string;
}

export type DayOfWeek =
  | 'Monday'
  | 'Tuesday'
  | 'Wednesday'
  | 'Thursday'
  | 'Friday'
  | 'Saturday'
  | 'Sunday';

export interface ScheduleEntry {
  id: string;
  school_id?: string | null;
  entry_type?: 'lesson' | 'duty';
  recurrence?: 'fixed' | 'one_time';
  one_time_date?: string | null;
  class_id?: string | null;
  class_name?: string;
  subject_id?: string | null;
  subject_label?: string;
  subject_name?: string;
  teacher_id?: string | null;
  matched_teacher_ids?: string[];
  auto_assigned_teacher?: boolean;
  teacher_name?: string;
  day_of_week: DayOfWeek;
  start_time: string;
  end_time: string;
  room?: string;
  notes?: string;
  created_at: string;
}

export interface AttemptResult {
  is_correct: boolean;
  points_awarded: number;
  new_score: number;
  questions_solved: number;
  ai_feedback?: string;
  ai_unavailable?: boolean;
}

export type AttendanceStatus = 'present' | 'late' | 'absent' | 'excused';

export interface AttendanceRecord {
  id: string;
  student_id: string;
  student_name?: string;
  class_id: string;
  class_name?: string;
  school_id?: string | null;
  date: string;
  status: AttendanceStatus;
  note?: string;
  marked_by: string;
  updated_at: string;
}

export type MaterialType = 'pdf' | 'ppt' | 'interactive' | 'audio';

export interface InteractiveSlide {
  title: string;
  body: string;
  formula?: string;
  checkQuestion?: string;
  checkAnswer?: string;
  hint?: string;
  audioUrl?: string;
  audioName?: string;
}

export interface CourseMaterial {
  id: string;
  title: string;
  description: string;
  type: MaterialType;
  class_id?: string | null;
  target_year_group?: string | null;
  topic_id?: string | null;
  teacher_id: string;
  teacher_name?: string;
  school_id?: string | null;
  file_url?: string;
  file_name?: string;
  audio_url?: string;
  audio_name?: string;
  slides?: InteractiveSlide[];
  seen_by?: ContentViewerInfo[];
  created_at: string;
}

export type VirtualPlatform = 'zoom' | 'teams' | 'google_classroom';

export interface VirtualLesson {
  id: string;
  title: string;
  platform: VirtualPlatform;
  meeting_url: string;
  scheduled_at: string;
  duration_min: number;
  class_id?: string | null;
  class_name?: string;
  target_year_group?: string | null;
  topic_id?: string | null;
  teacher_id: string;
  teacher_name?: string;
  school_id?: string | null;
  notes?: string;
  created_at: string;
}

export interface QuizQuestion {
  id: string;
  prompt: string;
  answer_mode: 'mcq' | 'short' | 'explanation' | 'match';
  points: number;
  mcq_options?: string[];
  match_pairs?: MatchPair[];
  match_left_items?: string[];
  match_right_items?: string[];
  correct_answer?: string;
  standards?: string[];
  image_url?: string | null;
  audio_url?: string | null;
  audio_name?: string | null;
}

export interface Quiz {
  id: string;
  teacher_id: string;
  teacher_name?: string;
  school_id?: string | null;
  title: string;
  description?: string;
  max_mark: number;
  quiz_date: string;
  assignment_scope?: AssignmentScope;
  class_id?: string | null;
  class_name?: string;
  target_year_group?: string | null;
  student_ids?: string[];
  target_label?: string;
  topic_id?: string | null;
  topic_name?: string;
  published?: boolean;
  time_limit_min?: number | null;
  anti_cheat_enabled?: boolean;
  max_tab_switches?: number | null;
  questions?: QuizQuestion[];
  seen_by?: ContentViewerInfo[];
  created_at: string;
}

export type QuizIntegrityEventType =
  | 'tab_switch'
  | 'window_blur'
  | 'copy_attempt'
  | 'paste_attempt'
  | 'shortcut_attempt'
  | 'right_click'
  | 'print_attempt';

export interface QuizIntegritySummary {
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
}

export interface QuizSubmissionAnswer {
  question_id: string;
  answer: string;
  is_correct: boolean;
  points_awarded: number;
  max_points: number;
  correct_answer?: string;
  ai_feedback?: string;
}

export interface QuizSubmission {
  id: string;
  quiz_id: string;
  student_id: string;
  student_name?: string;
  answers: QuizSubmissionAnswer[];
  total_score: number;
  max_mark: number;
  integrity_summary?: QuizIntegritySummary;
  submitted_at: string;
}

export interface QuizMark {
  quiz_id: string;
  student_id: string;
  mark: number | null;
  note?: string | null;
  ai_feedback?: string | null;
}

export interface FeedMediaItem {
  kind: 'image' | 'video';
  url: string;
  name?: string;
}

export interface FeedPost {
  id: string;
  author_id: string;
  school_id?: string | null;
  author_name: string;
  author_role: UserRole;
  author_avatar_url?: string | null;
  author_year_group?: string | null;
  target_year_group?: string | null;
  content: string | null;
  image_url: string | null;
  video_url?: string | null;
  media?: FeedMediaItem[];
  reactions?: Record<string, string[]>;
  created_at: string;
}

export interface MessageAttachment {
  kind: 'image' | 'pdf' | 'ppt' | 'file' | 'link';
  url: string;
  name?: string;
}

export interface DirectMessage {
  id: string;
  sender_id: string;
  sender_name: string;
  sender_role: UserRole;
  sender_avatar_url?: string | null;
  recipient_id: string;
  broadcast_label?: string | null;
  body: string;
  attachments?: MessageAttachment[];
  read: boolean;
  read_at?: string | null;
  created_at: string;
}

export interface Challenge {
  id: string;
  challenger_id: string;
  opponent_id: string;
  challenger_name?: string;
  opponent_name?: string;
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
}

export interface CrosswordChallenge {
  id: string;
  challenger_id: string;
  opponent_id: string;
  challenger_name?: string;
  opponent_name?: string;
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
}

export interface WeeklyCertificate {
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
  school_logo_url?: string | null;
  school_background_url?: string | null;
  school_theme_primary?: string | null;
  school_theme_secondary?: string | null;
  school_theme_accent?: string | null;
  year_group?: string | null;
  rank: number;
  score?: number;
  questions_solved: number;
  generated_at: string;
}

export interface StandardsAssessmentPaper {
  id: string;
  name: string;
}

export interface StandardsAssessmentCatalogItem {
  code: string;
  board?: string;
  meaning?: string;
}

export interface StandardsAssessmentQuestion {
  id: string;
  label: string;
  prompt?: string;
  max_mark: number;
  paper_id?: string | null;
  standards: string[];
}

export interface StandardsAssessment {
  id: string;
  teacher_id: string;
  teacher_name?: string;
  school_id?: string | null;
  title: string;
  subject_id?: string | null;
  subject_name?: string;
  class_id?: string | null;
  class_name?: string;
  assessment_date: string;
  source_quiz_id?: string | null;
  papers?: StandardsAssessmentPaper[];
  standards_catalog?: StandardsAssessmentCatalogItem[];
  questions: StandardsAssessmentQuestion[];
  scores: Record<string, Record<string, number | null>>;
  created_at: string;
  updated_at: string;
}

export type TaskUrgency = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'pending' | 'in_progress' | 'completed';

export interface TeacherTask {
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
  urgency: TaskUrgency;
  status: TaskStatus;
  teacher_note?: string | null;
  completed_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChatGroup {
  id: string;
  name: string;
  subject_id?: string | null;
  subject_name?: string;
  school_id?: string | null;
  created_by: string;
  created_by_name?: string;
  member_ids: string[];
  member_names?: Array<{ id: string; full_name: string; avatar_url?: string | null }>;
  last_message_at?: string | null;
  created_at: string;
}

export interface GroupMessage {
  id: string;
  group_id: string;
  sender_id: string;
  sender_name?: string;
  sender_avatar_url?: string | null;
  sender_role?: UserRole;
  body: string;
  attachments?: MessageAttachment[];
  created_at: string;
}

export interface OnlinePresenceUser {
  id: string;
  full_name: string;
  role: UserRole;
  staff_title?: string;
  class_id?: string | null;
  class_name?: string;
  year_group?: string | null;
  avatar_url?: string | null;
  school_id?: string | null;
  online: boolean;
  last_seen_at: string | null;
  offline_duration_sec?: number | null;
}

export interface StudentNote {
  id: string;
  student_id: string;
  teacher_id: string;
  teacher_name?: string;
  date: string;
  category: string;
  note: string;
  created_at: string;
}

export interface StudentEvaluation {
  id: string;
  student_id: string;
  teacher_id: string;
  teacher_name?: string;
  criterion: string;
  score: number;
  max_score: number;
  date: string;
  note?: string;
  updated_at: string;
}

export interface DeployedGame {
  id: string;
  title: string;
  description: string;
  cover_image_url?: string | null;
  entry_url: string;
  file_name: string;
  deployed_by: string;
  deployed_by_name?: string;
  created_at: string;
}

export interface ArcadeRun {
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
}

export interface ArcadeChallenge {
  id: string;
  game_id: string;
  game_title: string;
  school_id?: string | null;
  challenger_id: string;
  challenger_name?: string;
  opponent_id: string;
  opponent_name?: string;
  challenger_online?: boolean;
  opponent_online?: boolean;
  status: 'pending' | 'active' | 'completed' | 'declined' | 'cancelled';
  winner_id: string | null;
  winner_name?: string | null;
  started_at?: string | null;
  finished_at?: string | null;
  challenger_elapsed_ms?: number | null;
  opponent_elapsed_ms?: number | null;
  challenger_score?: number | null;
  opponent_score?: number | null;
  created_at: string;
}

export type FantasyPosition = 'GK' | 'DEF' | 'MID' | 'STR';
export type FantasySlotId = 'gk-1' | 'def-1' | 'mid-1' | 'mid-2' | 'str-1';

export interface FantasyDivisionInfo {
  id: 'bronze' | 'silver' | 'gold' | 'platinum' | 'champion';
  label_en: string;
  label_ar: string;
  min_pts: number;
  next_pts: number | null;
  progress_pct: number;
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

export interface FantasySquadSlotView {
  slot_id: FantasySlotId;
  slot_role: FantasyPosition;
  student_id: string;
  signed_price: number;
  signed_pts_baseline: number;
  signed_at: string;
  current_value: number;
  profit_coins: number;
  is_captain: boolean;
  is_vice_captain: boolean;
  chemistry_match: boolean;
  pending_raw_pts: number;
  pending_effective_pts: number;
  player: FantasyPlayerMarketItem | null;
}

export interface FantasyTransactionItem {
  id: string;
  type: 'buy' | 'sell' | 'captain' | 'vice_captain' | 'claim' | 'bonus' | 'rename' | 'penalty';
  student_id?: string | null;
  student_name?: string | null;
  coins_delta: number;
  pts_delta: number;
  note: string;
  created_at: string;
}

export interface FantasyManagerView {
  id: string;
  manager_id: string;
  manager_name: string;
  manager_avatar_url: string | null;
  school_id: string | null;
  team_name: string;
  coins: number;
  squad_value: number;
  net_worth: number;
  total_fantasy_pts: number;
  division: FantasyDivisionInfo;
  squad_ready_bonus_claimed: boolean;
  captain_id: string | null;
  captain_name: string | null;
  vice_captain_id: string | null;
  slots: FantasySquadSlotView[];
  pending: {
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
  };
  transactions: FantasyTransactionItem[];
  last_claimed_at: string | null;
  updated_at: string;
}

export interface PointDeductionRecord {
  id: string;
  school_id?: string | null;
  scope: 'student' | 'class';
  class_id?: string | null;
  class_name?: string | null;
  student_id: string;
  student_name: string;
  points_deducted: number;
  previous_score: number;
  new_score: number;
  fantasy_pts_deducted: number;
  affected_teams_count: number;
  affected_team_names?: string[];
  reason?: string | null;
  deducted_by: string;
  deducted_by_name: string;
  deducted_by_role: string;
  created_at: string;
}

export interface FantasyChampionStateResponse {
  school_id: string | null;
  available_schools: Array<{ id: string; name: string }>;
  available_classes?: Array<{ id: string; name: string; student_count: number }>;
  deductible_student_ids?: string[];
  can_manage: boolean;
  is_staff_viewer: boolean;
  formation: Array<{ slot_id: FantasySlotId; slot_role: FantasyPosition }>;
  my_team: FantasyManagerView | null;
  market: FantasyPlayerMarketItem[];
  leaderboard: FantasyManagerView[];
  recent_deductions?: PointDeductionRecord[];
}

export interface StudentDiagnosticRow {
  student_id: string;
  full_name: string;
  username?: string;
  class_name?: string;
  score: number;
  questions_solved: number;
  attempts: number;
  correct_attempts: number;
  last_active: string | null;
  quiz_avg_pct: number | null;
  quiz_count: number;
  attendance_rate: number | null;
  evaluation_avg_pct: number | null;
  notes_count: number;
}

export interface StudentFullReport {
  student: {
    id: string;
    full_name: string;
    username?: string;
    gender?: 'male' | 'female' | null;
    class_name?: string;
    school_name?: string;
    score: number;
    questions_solved: number;
  };
  totals: {
    attempts: number;
    correct: number;
    distinct_solved: number;
    distinct_attempted: number;
    last_active: string | null;
  };
  attendance: {
    total: number;
    present: number;
    late: number;
    absent: number;
    excused: number;
    rate: number | null;
  };
  topics: Array<{
    id: string;
    name: string;
    icon: string;
    attempts: number;
    correct: number;
    distinct_solved: number;
    distinct_attempted: number;
  }>;
  weekly: Array<{
    week: string;
    attempts: number;
    correct: number;
  }>;
  quizzes: Array<{
    id: string;
    title: string;
    quiz_date: string;
    mark: number;
    max_mark: number;
    pct: number;
    class_avg_pct: number | null;
    note?: string | null;
  }>;
  missed: Array<{
    question_id: string;
    title: string;
    topic_name: string;
    wrong_count: number;
    right_count: number;
    last_wrong_answer: string;
  }>;
  notes: StudentNote[];
  evaluations: Array<StudentEvaluation & { pct: number }>;
  evaluation_summary: {
    avg_pct: number | null;
    count: number;
    by_criterion: Array<{
      criterion: string;
      avg_pct: number;
      latest_score: number;
      latest_max: number;
      count: number;
    }>;
  };
}

export interface WeeklyPlanDayEntry {
  day: string;
  focus: string;
  activities: string;
  homework?: string;
}

export interface WeeklyPlan {
  id: string;
  school_id?: string | null;
  teacher_id: string;
  teacher_name?: string;
  title: string;
  week_start: string;
  week_end: string;
  subject_id?: string | null;
  subject_name?: string;
  assignment_scope: AssignmentScope;
  class_id?: string | null;
  class_name?: string;
  target_year_group?: string | null;
  student_ids?: string[];
  target_label?: string;
  matched_child_names?: string[];
  summary?: string;
  days: WeeklyPlanDayEntry[];
  share_with_students: boolean;
  share_with_parents: boolean;
  created_at: string;
  updated_at: string;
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

export interface PromoRedemptionEntry {
  user_id: string;
  user_name: string;
  role: UserRole;
  redeemed_at: string;
}

export interface PromoCode {
  id: string;
  code: string;
  duration_type: 'timed' | 'lifetime';
  duration_days: number | null;
  allowed_roles: PromoAllowedRole[];
  max_uses: number;
  used_count: number;
  redeemed_by: PromoRedemptionEntry[];
  gift_note?: string;
  active: boolean;
  expires_at?: string | null;
  created_by: string;
  created_at: string;
}

export interface SubscriptionOrder {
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

export interface ContentViewerInfo {
  viewer_id: string;
  viewer_name: string;
  viewer_role: 'student' | 'parent';
  first_seen_at: string;
  last_seen_at: string;
  view_count: number;
}

export interface SeenActivityItem {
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
}

export interface MessageReceiptItem {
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
}

export type HomeworkStatus = 'completed' | 'missing_pages' | 'not_done';

export interface HomeworkAssignment {
  id: string;
  school_id?: string | null;
  teacher_id: string;
  teacher_name?: string;
  class_id?: string | null;
  class_name?: string;
  target_year_group?: string | null;
  subject_id?: string | null;
  subject_name?: string;
  title: string;
  description?: string;
  assigned_pages?: string;
  due_date: string;
  created_at: string;
  updated_at: string;
}

export interface HomeworkCheckRecord {
  id: string;
  homework_id: string;
  student_id: string;
  student_name?: string;
  class_id?: string | null;
  school_id?: string | null;
  status: HomeworkStatus;
  missing_pages?: string;
  note?: string;
  notified_parent_ids?: string[];
  notified_parent_names?: string[];
  last_notified_at?: string | null;
  marked_by: string;
  updated_at: string;
}

export interface DemoCredentialGroupItem {
  full_name: string;
  title: string;
  identifier: string;
  class_name?: string;
  notes: string;
}

export interface DemoCredentialsGrouped {
  school_id: string;
  school_name: string;
  password: string;
  principal: DemoCredentialGroupItem;
  admins: DemoCredentialGroupItem[];
  teachers: DemoCredentialGroupItem[];
  students: DemoCredentialGroupItem[];
  parents: DemoCredentialGroupItem[];
}
