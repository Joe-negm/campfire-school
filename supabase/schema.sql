-- ============================================================================
-- Campfire — Supabase PostgreSQL Schema & RLS
-- Supports 5 Roles: owner, admin, teacher, student, parent
-- ============================================================================

create extension if not exists "pgcrypto";

-- 1. Schools
create table if not exists public.schools (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  district text,
  created_at timestamptz not null default now()
);

-- 2. Profiles (linked to auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'teacher', 'student', 'parent')),
  full_name text not null,
  email text,
  username text unique,
  school_id uuid references public.schools(id) on delete set null,
  school_name text,
  teacher_id uuid references public.profiles(id) on delete set null,
  class_id uuid,
  department_id uuid,
  staff_title text,
  score integer not null default 0,
  questions_solved integer not null default 0,
  trial_ends_at timestamptz,
  subscription_waived boolean not null default false,
  avatar_url text,
  created_at timestamptz not null default now()
);

-- 2b. Departments (Heads of Departments & Department Staff)
create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text,
  school_id uuid references public.schools(id) on delete cascade,
  head_user_id uuid references public.profiles(id) on delete set null,
  subject_ids uuid[] not null default '{}',
  created_at timestamptz not null default now()
);

-- 3. Parent-Student Links
create table if not exists public.parent_students (
  parent_id uuid references public.profiles(id) on delete cascade,
  student_id uuid references public.profiles(id) on delete cascade,
  primary key (parent_id, student_id)
);

-- 4. Classes
create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  stage text,
  teacher_id uuid references public.profiles(id) on delete cascade,
  school_id uuid references public.schools(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- 5. Subjects, Teacher Assignments, Topics & Visual Questions
create table if not exists public.subjects (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  icon text not null default '📚',
  description text,
  head_user_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.teacher_subjects (
  teacher_id uuid references public.profiles(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete cascade,
  primary key (teacher_id, subject_id)
);

create table if not exists public.topics (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects(id) on delete cascade,
  name text not null,
  icon text not null default '📌',
  stage_group text not null,
  description text
);

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references public.topics(id) on delete cascade,
  title text not null,
  stage text not null,
  image_url text not null,
  points integer not null default 10,
  require_multi boolean not null default false,
  image_width_cm numeric,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- 5b. School Schedule (Weekly Timetable)
create table if not exists public.schedule (
  id uuid primary key default gen_random_uuid(),
  school_id uuid references public.schools(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  teacher_id uuid references public.profiles(id) on delete set null,
  day_of_week text not null check (day_of_week in ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday')),
  start_time text not null,
  end_time text not null,
  room text,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.question_answers (
  question_id uuid primary key references public.questions(id) on delete cascade,
  answer_groups jsonb not null default '[]'::jsonb
);

create table if not exists public.student_attempts (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  answer text not null,
  is_correct boolean not null default false,
  points_awarded integer not null default 0,
  created_at timestamptz not null default now()
);

-- 6. Real-Time Attendance
create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  class_id uuid references public.classes(id) on delete set null,
  school_id uuid references public.schools(id) on delete set null,
  date date not null default current_date,
  status text not null check (status in ('present', 'late', 'absent', 'excused')),
  note text,
  marked_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (student_id, class_id, date)
);

-- 7. Course Materials (PDF, PPT, Interactive)
create table if not exists public.course_materials (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  type text not null check (type in ('pdf', 'ppt', 'interactive')),
  class_id uuid references public.classes(id) on delete set null,
  topic_id uuid references public.topics(id) on delete set null,
  teacher_id uuid references public.profiles(id) on delete cascade,
  school_id uuid references public.schools(id) on delete set null,
  file_url text,
  file_name text,
  slides jsonb,
  created_at timestamptz not null default now()
);

-- 8. Virtual Lessons (Zoom, Microsoft Teams, Google Classroom)
create table if not exists public.virtual_lessons (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  platform text not null check (platform in ('zoom', 'teams', 'google_classroom')),
  meeting_url text not null,
  scheduled_at timestamptz not null,
  duration_min integer not null default 45,
  class_id uuid references public.classes(id) on delete set null,
  topic_id uuid references public.topics(id) on delete set null,
  teacher_id uuid references public.profiles(id) on delete cascade,
  school_id uuid references public.schools(id) on delete set null,
  notes text,
  created_at timestamptz not null default now()
);

-- 9. Quizzes & Marks
create table if not exists public.quizzes (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  max_mark numeric not null default 20,
  quiz_date date not null default current_date,
  class_id uuid references public.classes(id) on delete set null,
  topic_id uuid references public.topics(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.quiz_marks (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  mark numeric,
  note text,
  ai_feedback text,
  updated_at timestamptz not null default now(),
  unique (quiz_id, student_id)
);

-- 10. Feed, Messages, Challenges, Crosswords & Certificates
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  content text,
  image_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  body text not null,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.challenges (
  id uuid primary key default gen_random_uuid(),
  challenger_id uuid not null references public.profiles(id) on delete cascade,
  opponent_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending',
  challenger_question_id uuid references public.questions(id),
  opponent_question_id uuid references public.questions(id),
  challenger_result text,
  opponent_result text,
  challenger_steal_result text,
  opponent_steal_result text,
  challenger_points integer not null default 0,
  opponent_points integer not null default 0,
  winner_id uuid references public.profiles(id),
  round_started_at timestamptz,
  round_duration_sec integer not null default 60,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.crossword_challenges (
  id uuid primary key default gen_random_uuid(),
  challenger_id uuid not null references public.profiles(id) on delete cascade,
  opponent_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending',
  question_ids uuid[] not null,
  challenger_progress jsonb not null default '{}'::jsonb,
  opponent_progress jsonb not null default '{}'::jsonb,
  winner_id uuid references public.profiles(id),
  round_started_at timestamptz,
  round_duration_sec integer not null default 120,
  created_at timestamptz not null default now()
);

create table if not exists public.weekly_certificates (
  id uuid primary key default gen_random_uuid(),
  week_start date not null,
  week_end date not null,
  student_id uuid not null references public.profiles(id) on delete cascade,
  student_name text not null,
  school_name text,
  rank integer not null,
  questions_solved integer not null,
  generated_at timestamptz not null default now()
);

-- Enable Row Level Security across all tables
alter table public.schools enable row level security;
alter table public.profiles enable row level security;
alter table public.departments enable row level security;
alter table public.parent_students enable row level security;
alter table public.classes enable row level security;
alter table public.subjects enable row level security;
alter table public.teacher_subjects enable row level security;
alter table public.topics enable row level security;
alter table public.questions enable row level security;
alter table public.schedule enable row level security;
alter table public.question_answers enable row level security;
alter table public.student_attempts enable row level security;
alter table public.attendance_records enable row level security;
alter table public.course_materials enable row level security;
alter table public.virtual_lessons enable row level security;
alter table public.quizzes enable row level security;
alter table public.quiz_marks enable row level security;
alter table public.posts enable row level security;
alter table public.direct_messages enable row level security;
alter table public.challenges enable row level security;
alter table public.crossword_challenges enable row level security;
alter table public.weekly_certificates enable row level security;

-- Helper function for current user role
create or replace function public.current_role() returns text
language sql stable security definer as $$
  select role from public.profiles where id = auth.uid();
$$;

-- Helper function for hierarchy rank (5=Owner, 4=Principal, 3=Admin, 2=Head of Dept, 1=Head of Subject, 0=Staff)
create or replace function public.hierarchy_rank(uid uuid) returns integer
language sql stable security definer as $$
  select case
    when p.role = 'owner' then 5
    when p.role = 'admin' and p.staff_title = 'Principal' then 4
    when p.role = 'admin' then 3
    when p.role = 'teacher' and (
      exists (select 1 from public.departments d where d.head_user_id = p.id)
      or p.staff_title = 'Head of Department'
    ) then 2
    when p.role = 'teacher' and (
      exists (select 1 from public.subjects s where s.head_user_id = p.id)
      or p.staff_title = 'Head of Subject'
    ) then 1
    when p.role = 'teacher' then 0
    else -1
  end
  from public.profiles p where p.id = uid;
$$;

-- Helper function for teacher / HoS / HoD subject ownership
create or replace function public.teacher_has_subject(sub_id uuid) returns boolean
language sql stable security definer as $$
  select exists (
    select 1 from public.teacher_subjects ts
    where ts.teacher_id = auth.uid() and ts.subject_id = sub_id
  )
  or exists (
    select 1 from public.subjects s
    where s.id = sub_id and s.head_user_id = auth.uid()
  )
  or exists (
    select 1 from public.departments d
    where d.head_user_id = auth.uid()
      and (
        sub_id = any(d.subject_ids)
        or exists (
          select 1 from public.profiles staff
          join public.teacher_subjects ts2 on ts2.teacher_id = staff.id
          where staff.department_id = d.id and ts2.subject_id = sub_id
        )
      )
  );
$$;

-- Helper function checking whether current user supervises a given staff member by hierarchy
create or replace function public.can_supervise_staff(target_uid uuid) returns boolean
language sql stable security definer as $$
  select
    target_uid = auth.uid()
    or public.current_role() = 'owner'
    or (
      public.current_role() = 'admin'
      and public.hierarchy_rank(target_uid) < public.hierarchy_rank(auth.uid())
    )
    or (
      public.hierarchy_rank(target_uid) < public.hierarchy_rank(auth.uid())
      and (
        exists (
          select 1 from public.departments d
          join public.profiles t on t.id = target_uid
          where d.head_user_id = auth.uid()
            and (
              t.department_id = d.id
              or exists (
                select 1 from public.teacher_subjects ts
                where ts.teacher_id = target_uid and ts.subject_id = any(d.subject_ids)
              )
            )
        )
        or exists (
          select 1 from public.subjects s
          join public.teacher_subjects ts on ts.subject_id = s.id
          where s.head_user_id = auth.uid() and ts.teacher_id = target_uid
        )
      )
    );
$$;

-- Core RLS Policies
create policy "Authenticated read profiles" on public.profiles for select to authenticated using (true);
create policy "Hierarchy manages subordinate profiles" on public.profiles for all to authenticated
  using (public.can_supervise_staff(id));

create policy "Authenticated read departments" on public.departments for select to authenticated using (true);
create policy "Principal and HoD manage departments" on public.departments for all to authenticated
  using (public.current_role() in ('owner', 'admin') or head_user_id = auth.uid());

create policy "Subject visibility by role" on public.subjects for select to authenticated
  using (
    public.current_role() in ('owner', 'admin', 'student', 'parent')
    or (public.current_role() = 'teacher' and public.teacher_has_subject(id))
  );
create policy "Principal/Owner manage subjects" on public.subjects for all to authenticated
  using (public.current_role() in ('owner', 'admin'));

create policy "Topic visibility by role" on public.topics for select to authenticated
  using (
    public.current_role() in ('owner', 'admin', 'student', 'parent')
    or (public.current_role() = 'teacher' and public.teacher_has_subject(subject_id))
  );
create policy "Staff divide assigned subjects into topics" on public.topics for all to authenticated
  using (
    public.current_role() in ('owner', 'admin')
    or (public.current_role() = 'teacher' and public.teacher_has_subject(subject_id))
  );

create table if not exists public.question_assignments (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id) on delete cascade,
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  scope text not null check (scope in ('all', 'selected')),
  student_ids uuid[] not null default '{}',
  assigned_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (question_id, teacher_id)
);

alter table public.question_assignments enable row level security;

create policy "Question assignment visibility" on public.question_assignments for select to authenticated
  using (
    public.current_role() in ('owner', 'admin')
    or public.can_supervise_staff(teacher_id)
    or (
      public.current_role() = 'student'
      and (
        (scope = 'selected' and auth.uid() = any(student_ids))
        or (
          scope = 'all'
          and exists (
            select 1 from public.profiles st
            where st.id = auth.uid() and st.teacher_id = question_assignments.teacher_id
          )
        )
      )
    )
  );

create policy "Teachers manage own question assignments" on public.question_assignments for all to authenticated
  using (teacher_id = auth.uid() and public.current_role() = 'teacher')
  with check (teacher_id = auth.uid() and public.current_role() = 'teacher');

create policy "Question visibility by role" on public.questions for select to authenticated
  using (
    public.current_role() in ('owner', 'admin', 'parent')
    or (
      public.current_role() = 'teacher'
      and exists (
        select 1 from public.topics tp
        where tp.id = questions.topic_id and public.teacher_has_subject(tp.subject_id)
      )
    )
    or (
      public.current_role() = 'student'
      and (
        (
          exists (select 1 from public.profiles cr where cr.id = questions.created_by and cr.role = 'owner')
          and exists (
            select 1 from public.question_assignments qa
            where qa.question_id = questions.id
              and (
                (qa.scope = 'selected' and auth.uid() = any(qa.student_ids))
                or (
                  qa.scope = 'all'
                  and exists (
                    select 1 from public.profiles st
                    where st.id = auth.uid() and st.teacher_id = qa.teacher_id
                  )
                )
              )
          )
        )
        or (
          not exists (select 1 from public.profiles cr where cr.id = questions.created_by and cr.role = 'owner')
          and exists (
            select 1 from public.profiles st
            where st.id = auth.uid() and st.teacher_id = questions.created_by
          )
        )
      )
    )
  );
create policy "Teachers upload questions in assigned subjects" on public.questions for insert to authenticated
  with check (
    public.current_role() in ('owner', 'admin')
    or (
      public.current_role() = 'teacher'
      and exists (
        select 1 from public.topics tp
        where tp.id = questions.topic_id and public.teacher_has_subject(tp.subject_id)
      )
    )
  );
create policy "Owner/Admin remove any question; teachers remove own" on public.questions for delete to authenticated
  using (
    public.current_role() in ('owner', 'admin')
    or (
      public.current_role() = 'teacher'
      and created_by = auth.uid()
      and exists (
        select 1 from public.topics tp
        where tp.id = questions.topic_id and public.teacher_has_subject(tp.subject_id)
      )
    )
  );

create policy "Schedule visibility by role" on public.schedule for select to authenticated
  using (
    public.current_role() in ('owner', 'admin', 'student', 'parent')
    or (
      public.current_role() = 'teacher'
      and (
        (subject_id is not null and public.teacher_has_subject(subject_id))
        or (teacher_id is not null and public.can_supervise_staff(teacher_id))
      )
    )
  );
create policy "Staff manage own schedule" on public.schedule for all to authenticated
  using (
    public.current_role() in ('owner', 'admin')
    or (
      public.current_role() = 'teacher'
      and teacher_id = auth.uid()
      and subject_id is not null
      and public.teacher_has_subject(subject_id)
    )
  );

create policy "Staff read question answers" on public.question_answers for select to authenticated
  using (public.current_role() in ('owner', 'admin', 'teacher'));

create policy "Attendance visibility" on public.attendance_records for select to authenticated
  using (
    public.current_role() in ('owner', 'admin', 'teacher')
    or student_id = auth.uid()
    or exists (select 1 from public.parent_students ps where ps.parent_id = auth.uid() and ps.student_id = attendance_records.student_id)
  );
create policy "Staff mark attendance" on public.attendance_records for all to authenticated
  using (public.current_role() in ('owner', 'admin', 'teacher'));

create policy "Messaging privacy and leader read-only oversight" on public.direct_messages for select to authenticated
  using (
    sender_id = auth.uid()
    or recipient_id = auth.uid()
    or public.can_supervise_staff(sender_id)
    or public.can_supervise_staff(recipient_id)
  );
create policy "Send direct messages" on public.direct_messages for insert to authenticated
  with check (sender_id = auth.uid());

-- 11. Dated Student Notes, Criteria Evaluations & Owner-Deployed HTML Games
create table if not exists public.student_notes (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  date date not null default current_date,
  category text not null default 'General',
  note text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.student_evaluations (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  criterion text not null,
  score numeric not null,
  max_score numeric not null,
  date date not null default current_date,
  note text,
  updated_at timestamptz not null default now(),
  unique (student_id, criterion, date)
);

create table if not exists public.deployed_games (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  cover_image_url text,
  entry_url text not null,
  file_name text not null,
  deployed_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.student_notes enable row level security;
alter table public.student_evaluations enable row level security;
alter table public.deployed_games enable row level security;

create policy "Notes visibility" on public.student_notes for select to authenticated
  using (
    public.current_role() in ('owner', 'admin', 'teacher')
    or student_id = auth.uid()
    or exists (select 1 from public.parent_students ps where ps.parent_id = auth.uid() and ps.student_id = student_notes.student_id)
  );
create policy "Staff manage student notes" on public.student_notes for all to authenticated
  using (public.current_role() in ('owner', 'admin', 'teacher'));

create policy "Evaluations visibility" on public.student_evaluations for select to authenticated
  using (
    public.current_role() in ('owner', 'admin', 'teacher')
    or student_id = auth.uid()
    or exists (select 1 from public.parent_students ps where ps.parent_id = auth.uid() and ps.student_id = student_evaluations.student_id)
  );
create policy "Staff manage student evaluations" on public.student_evaluations for all to authenticated
  using (public.current_role() in ('owner', 'admin', 'teacher'));

create policy "Authenticated read deployed games" on public.deployed_games for select to authenticated using (true);
create policy "Owner deploys and manages games" on public.deployed_games for all to authenticated
  using (public.current_role() = 'owner');

-- Strict teacher-subject, leader supervision, and student-teacher scoping on materials and lessons
create policy "Materials strict role scoping" on public.course_materials for select to authenticated
  using (
    public.current_role() in ('owner', 'admin', 'parent')
    or (
      public.current_role() = 'teacher'
      and (
        (
          course_materials.topic_id is not null
          and exists (
            select 1 from public.topics tp
            where tp.id = course_materials.topic_id and public.teacher_has_subject(tp.subject_id)
          )
        )
        or public.can_supervise_staff(course_materials.teacher_id)
      )
    )
    or (
      public.current_role() = 'student'
      and exists (
        select 1 from public.profiles st
        where st.id = auth.uid() and st.teacher_id = course_materials.teacher_id
      )
      and (course_materials.class_id is null or course_materials.class_id = (select class_id from public.profiles where id = auth.uid()))
    )
  );

create policy "Staff manage own course materials" on public.course_materials for all to authenticated
  using (
    public.current_role() in ('owner', 'admin')
    or (public.current_role() = 'teacher' and teacher_id = auth.uid())
  );

create policy "Lessons strict role scoping" on public.virtual_lessons for select to authenticated
  using (
    public.current_role() in ('owner', 'admin', 'parent')
    or (
      public.current_role() = 'teacher'
      and (
        (
          virtual_lessons.topic_id is not null
          and exists (
            select 1 from public.topics tp
            where tp.id = virtual_lessons.topic_id and public.teacher_has_subject(tp.subject_id)
          )
        )
        or public.can_supervise_staff(virtual_lessons.teacher_id)
      )
    )
    or (
      public.current_role() = 'student'
      and exists (
        select 1 from public.profiles st
        where st.id = auth.uid() and st.teacher_id = virtual_lessons.teacher_id
      )
      and (virtual_lessons.class_id is null or virtual_lessons.class_id = (select class_id from public.profiles where id = auth.uid()))
    )
  );

create policy "Staff manage own virtual lessons" on public.virtual_lessons for all to authenticated
  using (
    public.current_role() in ('owner', 'admin')
    or (public.current_role() = 'teacher' and teacher_id = auth.uid())
  );
