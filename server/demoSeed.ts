import {
  getDb,
  hashPassword,
  saveDb,
  type StoredDatabase,
  type StoredUser,
} from './store.ts';

export const DEMO_SCHOOL_ID = 'sch-demo-academy';
export const DEMO_SCHOOL_NAME = 'Campfire Demo Academy';
export const DEMO_SCHOOL_DISTRICT = 'Sandbox & QA Campus';
export const DEMO_DEFAULT_PASSWORD = 'Demo@2026!';

export const DEMO_SUBJECT_DEFINITIONS = [
  {
    id: 'sub-english',
    name: 'English',
    icon: '📖',
    description: 'Reading comprehension, grammar, vocabulary, and creative writing.',
  },
  {
    id: 'sub-arabic',
    name: 'اللغة العربية (Arabic)',
    icon: '🌙',
    description: 'القراءة والنحو والإملاء والبلاغة والأدب العربي.',
  },
  {
    id: 'sub-math',
    name: 'Mathematics',
    icon: '📐',
    description: 'Number sense, fractions, algebra, geometry, and problem solving.',
  },
  {
    id: 'sub-science',
    name: 'Science',
    icon: '🔬',
    description: 'Biology, chemistry, physics, and scientific investigation.',
  },
  {
    id: 'sub-islamic',
    name: 'التربية الدينية الإسلامية (Islamic Religion)',
    icon: '🕌',
    description: 'القرآن الكريم والحديث الشريف والعقيدة والفقه والقيم الإسلامية باللغة العربية.',
  },
  {
    id: 'sub-christian',
    name: 'التربية الدينية المسيحية (Christian Religion)',
    icon: '✝️',
    description: 'الكتاب المقدس والقيم الأخلاقية والمحبة والسلام والتاريخ الكنسي باللغة العربية.',
  },
  {
    id: 'sub-social-ar',
    name: 'الدراسات الاجتماعية (Social Studies)',
    icon: '🗺️',
    description: 'الجغرافيا والتاريخ والتربية الوطنية باللغة العربية.',
  },
  {
    id: 'sub-french',
    name: 'Français (French)',
    icon: '🥐',
    description: 'Vocabulaire, grammaire, conjugaison et expression française.',
  },
  {
    id: 'sub-german',
    name: 'Deutsch (German)',
    icon: '🥨',
    description: 'Wortschatz, Grammatik, Artikel und Alltagskommunikation auf Deutsch.',
  },
] as const;

export interface DemoCredentialInfo {
  role: 'admin' | 'teacher' | 'student' | 'parent';
  full_name: string;
  username_or_email: string;
  password: string;
  notes: string;
}

const DEMO_USERS_BLUEPRINT: Array<{
  id: string;
  role: 'admin' | 'teacher' | 'student' | 'parent';
  full_name: string;
  identifier: string;
  staff_title?: string;
  class_id?: string | null;
  year_group?: string | null;
  department_id?: string | null;
  subject_ids?: string[];
  child_ids?: string[];
  score?: number;
  questions_solved?: number;
  notes: string;
}> = [
  {
    id: 'usr-demo-admin',
    role: 'admin',
    full_name: 'Nour Mansour',
    identifier: 'nour.mansour@campfiredemoacademy.com',
    staff_title: 'Demo School Principal',
    subject_ids: DEMO_SUBJECT_DEFINITIONS.map((s) => s.id),
    notes: 'School Admin (approves classes, staff, timetable & reports)',
  },
  {
    id: 'usr-demo-teacher-stem',
    role: 'teacher',
    full_name: 'Karim Farouk',
    identifier: 'karim.farouk@campfiredemoacademy.com',
    staff_title: 'Head of Math & Science',
    department_id: 'dept-demo-stem',
    subject_ids: ['sub-math', 'sub-science'],
    notes: 'Mathematics & Science teacher',
  },
  {
    id: 'usr-demo-teacher-lang',
    role: 'teacher',
    full_name: 'Claire Dubois',
    identifier: 'claire.dubois@campfiredemoacademy.com',
    staff_title: 'Modern Languages Lead',
    department_id: 'dept-demo-languages',
    subject_ids: ['sub-english', 'sub-french', 'sub-german'],
    notes: 'English, French & German teacher',
  },
  {
    id: 'usr-demo-teacher-ar-islamic',
    role: 'teacher',
    full_name: 'Ahmed Elsayed',
    identifier: 'ahmed.elsayed@campfiredemoacademy.com',
    staff_title: 'Arabic & Islamic Studies Teacher',
    department_id: 'dept-demo-arabic',
    subject_ids: ['sub-arabic', 'sub-islamic'],
    notes: 'Arabic & Islamic Religion (in Arabic) teacher',
  },
  {
    id: 'usr-demo-teacher-chr-soc',
    role: 'teacher',
    full_name: 'Mina Gerges',
    identifier: 'mina.gerges@campfiredemoacademy.com',
    staff_title: 'Christian Religion & Social Studies Teacher',
    department_id: 'dept-demo-arabic',
    subject_ids: ['sub-christian', 'sub-social-ar'],
    notes: 'Christian Religion & Social Studies (in Arabic) teacher',
  },
  {
    id: 'usr-demo-stu-1',
    role: 'student',
    full_name: 'Omar Hassan',
    identifier: 'omar.hassan@campfiredemoacademy.com',
    class_id: 'cls-demo-stage5',
    year_group: 'Primary Stage 5',
    score: 145,
    questions_solved: 9,
    notes: 'Demo Stage 5 Student',
  },
  {
    id: 'usr-demo-stu-2',
    role: 'student',
    full_name: 'Salma Ibrahim',
    identifier: 'salma.ibrahim@campfiredemoacademy.com',
    class_id: 'cls-demo-stage5',
    year_group: 'Primary Stage 5',
    score: 170,
    questions_solved: 11,
    notes: 'Demo Stage 5 Student',
  },
  {
    id: 'usr-demo-stu-3',
    role: 'student',
    full_name: 'Youssef Adel',
    identifier: 'youssef.adel@campfiredemoacademy.com',
    class_id: 'cls-demo-stage7',
    year_group: 'Lower Secondary Stage 7',
    score: 195,
    questions_solved: 13,
    notes: 'Demo Stage 7 Student',
  },
  {
    id: 'usr-demo-stu-4',
    role: 'student',
    full_name: 'Mariam Hany',
    identifier: 'mariam.hany@campfiredemoacademy.com',
    class_id: 'cls-demo-stage7',
    year_group: 'Lower Secondary Stage 7',
    score: 160,
    questions_solved: 10,
    notes: 'Demo Stage 7 Student',
  },
  {
    id: 'usr-demo-par-1',
    role: 'parent',
    full_name: 'Hassan Omar',
    identifier: 'hassan.omar@campfiredemoacademy.com',
    child_ids: ['usr-demo-stu-1', 'usr-demo-stu-2'],
    notes: 'Parent of Omar & Salma (Stage 5)',
  },
  {
    id: 'usr-demo-par-2',
    role: 'parent',
    full_name: 'Adel Youssef',
    identifier: 'adel.youssef@campfiredemoacademy.com',
    child_ids: ['usr-demo-stu-3', 'usr-demo-stu-4'],
    notes: 'Parent of Youssef & Mariam (Stage 7)',
  },
];

export function getDemoCredentialsOverview(): DemoCredentialInfo[] {
  return DEMO_USERS_BLUEPRINT.map((u) => ({
    role: u.role,
    full_name: u.full_name,
    username_or_email: u.identifier,
    password: DEMO_DEFAULT_PASSWORD,
    notes: u.notes,
  }));
}

export function isDemoSchoolPresent(db: StoredDatabase = getDb()): boolean {
  return db.schools.some((s) => s.id === DEMO_SCHOOL_ID);
}

function purgeDemoRecordsFromDb(db: StoredDatabase): void {
  const isDemoId = (id?: string | null) =>
    Boolean(
      id &&
        (id === DEMO_SCHOOL_ID ||
          id.startsWith('usr-demo-') ||
          id.startsWith('cls-demo-') ||
          id.startsWith('dept-demo-') ||
          id.startsWith('top-demo-') ||
          id.startsWith('q-demo-') ||
          id.startsWith('qa-demo-') ||
          id.startsWith('qz-demo-') ||
          id.startsWith('qzm-demo-') ||
          id.startsWith('qzs-demo-') ||
          id.startsWith('att-demo-') ||
          id.startsWith('hw-demo-') ||
          id.startsWith('hwc-demo-') ||
          id.startsWith('sch-demo-') ||
          id.startsWith('wp-demo-') ||
          id.startsWith('mat-demo-') ||
          id.startsWith('les-demo-') ||
          id.startsWith('note-demo-') ||
          id.startsWith('eval-demo-') ||
          id.startsWith('cert-demo-') ||
          id.startsWith('post-demo-') ||
          id.startsWith('msg-demo-') ||
          id.startsWith('task-demo-') ||
          id.startsWith('attp-demo-')),
    );

  db.schools = db.schools.filter((s) => s.id !== DEMO_SCHOOL_ID);
  db.classes = db.classes.filter((c) => c.school_id !== DEMO_SCHOOL_ID && !isDemoId(c.id));
  db.departments = db.departments.filter((d) => d.school_id !== DEMO_SCHOOL_ID && !isDemoId(d.id));
  db.users = db.users.filter((u) => u.school_id !== DEMO_SCHOOL_ID && !isDemoId(u.id));
  db.topics = db.topics.filter((t) => !isDemoId(t.id));
  db.questions = db.questions.filter((q) => !isDemoId(q.id));
  db.question_assignments = db.question_assignments.filter((qa) => !isDemoId(qa.id) && !isDemoId(qa.question_id));
  db.quizzes = db.quizzes.filter((q) => q.school_id !== DEMO_SCHOOL_ID && !isDemoId(q.id));
  db.quiz_marks = db.quiz_marks.filter((m) => !isDemoId(m.id) && !isDemoId(m.quiz_id));
  db.quiz_submissions = db.quiz_submissions.filter((s) => !isDemoId(s.id) && !isDemoId(s.quiz_id));
  db.attempts = db.attempts.filter((a) => !isDemoId(a.id) && !isDemoId(a.student_id) && !isDemoId(a.question_id));
  db.attendance = db.attendance.filter((a) => a.school_id !== DEMO_SCHOOL_ID && !isDemoId(a.id));
  db.homework_assignments = db.homework_assignments.filter((h) => h.school_id !== DEMO_SCHOOL_ID && !isDemoId(h.id));
  db.homework_checks = db.homework_checks.filter((c) => c.school_id !== DEMO_SCHOOL_ID && !isDemoId(c.id));
  db.schedule = db.schedule.filter((s) => s.school_id !== DEMO_SCHOOL_ID && !isDemoId(s.id));
  db.weekly_plans = db.weekly_plans.filter((w) => w.school_id !== DEMO_SCHOOL_ID && !isDemoId(w.id));
  db.materials = db.materials.filter((m) => m.school_id !== DEMO_SCHOOL_ID && !isDemoId(m.id));
  db.lessons = db.lessons.filter((l) => l.school_id !== DEMO_SCHOOL_ID && !isDemoId(l.id));
  db.student_notes = db.student_notes.filter((n) => !isDemoId(n.id) && !isDemoId(n.student_id));
  db.student_evaluations = db.student_evaluations.filter((e) => !isDemoId(e.id) && !isDemoId(e.student_id));
  db.certificates = db.certificates.filter((c) => c.school_id !== DEMO_SCHOOL_ID && !isDemoId(c.id));
  db.posts = db.posts.filter((p) => p.school_id !== DEMO_SCHOOL_ID && !isDemoId(p.id));
  db.messages = db.messages.filter((m) => !isDemoId(m.id) && !isDemoId(m.sender_id) && !isDemoId(m.recipient_id));
  db.tasks = db.tasks.filter((t) => t.school_id !== DEMO_SCHOOL_ID && !isDemoId(t.id));
  if (db.school_whatsapp_configs && db.school_whatsapp_configs[DEMO_SCHOOL_ID]) {
    delete db.school_whatsapp_configs[DEMO_SCHOOL_ID];
  }
}

export function removeDemoSchool(): { removed: boolean } {
  const db = getDb();
  const existed = isDemoSchoolPresent(db);
  purgeDemoRecordsFromDb(db);
  saveDb();
  return { removed: existed };
}

export function ensureDemoSchoolSeeded(opts?: {
  reset?: boolean;
  actor?: { id: string; full_name: string; role: string } | null;
}): {
  created: boolean;
  school_id: string;
  school_name: string;
  subjects_count: number;
  questions_count: number;
  users_count: number;
  credentials: DemoCredentialInfo[];
} {
  const db = getDb();
  const alreadyPresent = isDemoSchoolPresent(db);
  if (alreadyPresent && !opts?.reset) {
    return {
      created: false,
      school_id: DEMO_SCHOOL_ID,
      school_name: DEMO_SCHOOL_NAME,
      subjects_count: DEMO_SUBJECT_DEFINITIONS.length,
      questions_count: db.questions.filter((q) => q.id.startsWith('q-demo-')).length,
      users_count: db.users.filter((u) => u.school_id === DEMO_SCHOOL_ID).length,
      credentials: getDemoCredentialsOverview(),
    };
  }

  if (alreadyPresent && opts?.reset) {
    purgeDemoRecordsFromDb(db);
  }

  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const weekStartDate = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
  const weekEndDate = new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10);
  const actorId = opts?.actor?.id || 'system';
  const actorName = opts?.actor?.full_name || 'Platform Owner';
  const actorRole = opts?.actor?.role || 'owner';

  // 1. Add missing subjects WITHOUT modifying existing subjects (e.g., existing sub-math, sub-arabic remain intact)
  for (const def of DEMO_SUBJECT_DEFINITIONS) {
    if (!db.subjects.some((s) => s.id === def.id)) {
      db.subjects.push({
        id: def.id,
        name: def.name,
        icon: def.icon,
        description: def.description,
        head_user_id: null,
        created_at: now,
      });
    }
  }

  // 2. Add isolated Demo School
  db.schools.push({
    id: DEMO_SCHOOL_ID,
    name: DEMO_SCHOOL_NAME,
    district: DEMO_SCHOOL_DISTRICT,
    whatsapp_enabled: true,
    logo_url: null,
    theme_primary: '#0D9488',
    theme_secondary: '#0F2942',
    theme_accent: '#F59E0B',
    created_by: actorId,
    created_by_name: actorName,
    created_by_role: actorRole,
    approved_by: actorId,
    approved_by_name: actorName,
    approved_at: now,
    is_demo: true,
    created_at: now,
  });

  // 3. Add isolated Demo Departments
  db.departments.push(
    {
      id: 'dept-demo-stem',
      name: 'STEM & Inquiry (Demo)',
      description: 'Mathematics and Science interactive curriculum',
      school_id: DEMO_SCHOOL_ID,
      head_user_id: 'usr-demo-teacher-stem',
      staff_ids: ['usr-demo-teacher-stem'],
      subject_ids: ['sub-math', 'sub-science'],
      created_at: now,
    },
    {
      id: 'dept-demo-languages',
      name: 'World Languages (Demo)',
      description: 'English, French, and German language skills',
      school_id: DEMO_SCHOOL_ID,
      head_user_id: 'usr-demo-teacher-lang',
      staff_ids: ['usr-demo-teacher-lang'],
      subject_ids: ['sub-english', 'sub-french', 'sub-german'],
      created_at: now,
    },
    {
      id: 'dept-demo-arabic',
      name: 'الدراسات العربية والاجتماعية والدينية (Demo)',
      description: 'اللغة العربية، التربية الدينية الإسلامية والمسيحية، والدراسات الاجتماعية',
      school_id: DEMO_SCHOOL_ID,
      head_user_id: 'usr-demo-teacher-ar-islamic',
      staff_ids: ['usr-demo-teacher-ar-islamic', 'usr-demo-teacher-chr-soc'],
      subject_ids: ['sub-arabic', 'sub-islamic', 'sub-christian', 'sub-social-ar'],
      created_at: now,
    },
  );

  // 4. Add isolated Demo Classes covering all 9 subjects
  const all9SubjectIds = DEMO_SUBJECT_DEFINITIONS.map((s) => s.id);
  const allDemoTeacherIds = [
    'usr-demo-teacher-stem',
    'usr-demo-teacher-lang',
    'usr-demo-teacher-ar-islamic',
    'usr-demo-teacher-chr-soc',
  ];

  db.classes.push(
    {
      id: 'cls-demo-stage5',
      name: 'Stage 5 Demo',
      stage: 'Primary Stage 5',
      year_group: 'Primary Stage 5',
      teacher_id: 'usr-demo-teacher-stem',
      teacher_ids: allDemoTeacherIds,
      subject_ids: all9SubjectIds,
      school_id: DEMO_SCHOOL_ID,
      created_at: now,
    },
    {
      id: 'cls-demo-stage7',
      name: 'Stage 7 Demo',
      stage: 'Lower Secondary Stage 7',
      year_group: 'Lower Secondary Stage 7',
      teacher_id: 'usr-demo-teacher-lang',
      teacher_ids: allDemoTeacherIds,
      subject_ids: all9SubjectIds,
      school_id: DEMO_SCHOOL_ID,
      created_at: now,
    },
  );

  // 5. Add Demo Users (Admin, 4 Teachers, 4 Students, 2 Parents) with Name.surname@campfiredemoacademy.com
  const { salt: demoSalt, hash: demoHash } = hashPassword(DEMO_DEFAULT_PASSWORD);
  for (const bp of DEMO_USERS_BLUEPRINT) {
    const user: StoredUser = {
      id: bp.id,
      role: bp.role,
      full_name: bp.full_name,
      email: bp.role !== 'student' ? bp.identifier : undefined,
      username: bp.role === 'student' ? bp.identifier : undefined,
      password_salt: demoSalt,
      password_hash: demoHash,
      school_id: DEMO_SCHOOL_ID,
      school_name: DEMO_SCHOOL_NAME,
      teacher_id: bp.role === 'student' ? 'usr-demo-teacher-stem' : null,
      class_id: bp.class_id ?? null,
      year_group: bp.year_group ?? null,
      department_id: bp.department_id ?? null,
      staff_title: bp.staff_title,
      subject_ids: bp.subject_ids ?? [],
      child_ids: bp.child_ids ?? [],
      score: bp.score ?? 0,
      questions_solved: bp.questions_solved ?? 0,
      subscription_status: 'active',
      subscription_waived: true,
      session_version: 1,
      created_by: actorId,
      created_by_name: actorName,
      created_by_role: actorRole,
      created_at: now,
    };
    db.users.push(user);
  }

  // 6. Add Dedicated Demo Topics (all 9 subjects)
  const demoTopics = [
    {
      id: 'top-demo-english',
      subject_id: 'sub-english',
      name: 'Demo: Grammar, Parts of Speech & Reading',
      icon: '📖',
      stage_group: 'Stages 5 & 7',
      description: 'Sentence structures, clauses, metaphors, and inference.',
    },
    {
      id: 'top-demo-arabic',
      subject_id: 'sub-arabic',
      name: 'تجريبي: النحو والإعراب والبلاغة',
      icon: '🌙',
      stage_group: 'المرحلتان الخامسة والسابعة',
      description: 'الجملة الاسمية والفعلية، المبتدأ والخبر، والأساليب البلاغية.',
    },
    {
      id: 'top-demo-math',
      subject_id: 'sub-math',
      name: 'Demo: Fractions, Equations & Geometry',
      icon: '📐',
      stage_group: 'Stages 5 & 7',
      description: 'Linear equations, triangle angles, and fraction equivalence.',
    },
    {
      id: 'top-demo-science',
      subject_id: 'sub-science',
      name: 'Demo: Cells, Photosynthesis & Matter',
      icon: '🔬',
      stage_group: 'Stages 5 & 7',
      description: 'Plant & animal cells, photosynthesis, and states of matter.',
    },
    {
      id: 'top-demo-islamic',
      subject_id: 'sub-islamic',
      name: 'تجريبي: أركان الإسلام والعبادات والسيرة',
      icon: '🕌',
      stage_group: 'المرحلتان الخامسة والسابعة',
      description: 'أركان الإسلام الخمسة، الصدق والأمانة، وغزوات النبي ﷺ.',
    },
    {
      id: 'top-demo-christian',
      subject_id: 'sub-christian',
      name: 'تجريبي: المحبة والتسامح والكتاب المقدس',
      icon: '✝️',
      stage_group: 'المرحلتان الخامسة والسابعة',
      description: 'وصية المحبة، مثل السامري الصالح، وقيم العطاء والتواضع.',
    },
    {
      id: 'top-demo-social-ar',
      subject_id: 'sub-social-ar',
      name: 'تجريبي: جغرافية مصر والوطن العربي والتاريخ',
      icon: '🗺️',
      stage_group: 'المرحلتان الخامسة والسابعة',
      description: 'نهر النيل، القارات والمناخ، والحضارة المصرية القديمة.',
    },
    {
      id: 'top-demo-french',
      subject_id: 'sub-french',
      name: 'Démo : Verbes, Salutations & Vocabulaire',
      icon: '🥐',
      stage_group: 'Stages 5 & 7',
      description: 'Les verbes être et avoir, la famille et les nombres en français.',
    },
    {
      id: 'top-demo-german',
      subject_id: 'sub-german',
      name: 'Demo: Artikel, Begrüßung & Alltag',
      icon: '🥨',
      stage_group: 'Stages 5 & 7',
      description: 'Bestimmte Artikel (der/die/das), Zahlen und einfache Sätze.',
    },
  ];
  db.topics.push(...demoTopics);

  // 7. Add 27 Demo Questions (3 per subject across all 9 subjects, owned by Demo School teachers for 100% isolation!)
  const demoQuestions: StoredDatabase['questions'] = [
    // --- ENGLISH (3) ---
    {
      id: 'q-demo-eng-1',
      topic_id: 'top-demo-english',
      title: 'Which underlined word in the diagram shows a VERB (action word)?',
      stage: 'Primary Stage 5',
      image_url: '/diagrams/demo_english.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['quickly', 'ran', 'red', 'library'],
      answer_groups: [{ values: ['ran'] }],
      created_by: 'usr-demo-teacher-lang',
      created_by_name: 'Claire Dubois',
      created_at: now,
    },
    {
      id: 'q-demo-eng-2',
      topic_id: 'top-demo-english',
      title: 'Complete the sentence with the correct past tense of "write": Yesterday, Salma ____ a summary.',
      stage: 'Primary Stage 5',
      image_url: '/diagrams/demo_english.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'short',
      answer_groups: [{ values: ['wrote'], prompt: 'Past tense verb' }],
      created_by: 'usr-demo-teacher-lang',
      created_by_name: 'Claire Dubois',
      created_at: now,
    },
    {
      id: 'q-demo-eng-3',
      topic_id: 'top-demo-english',
      title: 'Match each literary device to its definition.',
      stage: 'Lower Secondary Stage 7',
      image_url: '/diagrams/demo_english.svg',
      points: 15,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'match',
      match_pairs: [
        { left: 'Simile', right: 'Compares using like or as' },
        { left: 'Metaphor', right: 'Direct comparison without like or as' },
        { left: 'Adjective', right: 'Describes a noun' },
      ],
      answer_groups: [{ values: ['matched'] }],
      created_by: 'usr-demo-teacher-lang',
      created_by_name: 'Claire Dubois',
      created_at: now,
    },

    // --- ARABIC (3) ---
    {
      id: 'q-demo-ar-1',
      topic_id: 'top-demo-arabic',
      title: 'في الجملة الاسمية «الشمسُ مشرقةٌ»، ما إعراب كلمة (مشرقةٌ)؟',
      stage: 'Primary Stage 5',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['مبتدأ مرفوع', 'خبر مرفوع', 'فاعل مرفوع', 'مفعول به منصوب'],
      answer_groups: [{ values: ['خبر مرفوع'] }],
      created_by: 'usr-demo-teacher-ar-islamic',
      created_by_name: 'Ahmed Elsayed',
      created_at: now,
    },
    {
      id: 'q-demo-ar-2',
      topic_id: 'top-demo-arabic',
      title: 'اكتب جمع التكسير الصحيح لكلمة (كتاب):',
      stage: 'Primary Stage 5',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'short',
      answer_groups: [{ values: ['كتب', 'الكتب'], prompt: 'الجمع' }],
      created_by: 'usr-demo-teacher-ar-islamic',
      created_by_name: 'Ahmed Elsayed',
      created_at: now,
    },
    {
      id: 'q-demo-ar-3',
      topic_id: 'top-demo-arabic',
      title: 'طابق كل كلمة بنوعها الصحيح في اللغة العربية:',
      stage: 'Lower Secondary Stage 7',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 15,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'match',
      match_pairs: [
        { left: 'يكتبُ', right: 'فعل مضارع' },
        { left: 'المدرسةُ', right: 'اسم' },
        { left: 'في', right: 'حرف جر' },
      ],
      answer_groups: [{ values: ['matched'] }],
      created_by: 'usr-demo-teacher-ar-islamic',
      created_by_name: 'Ahmed Elsayed',
      created_at: now,
    },

    // --- MATHEMATICS (3) ---
    {
      id: 'q-demo-math-1',
      topic_id: 'top-demo-math',
      title: 'Solve the balance equation shown: if 2x + 4 = 28, what is x?',
      stage: 'Lower Secondary Stage 7',
      image_url: '/diagrams/algebra_balance.svg',
      points: 15,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'short',
      answer_groups: [{ values: ['12', 'x=12', 'x = 12'], prompt: 'Value of x' }],
      created_by: 'usr-demo-teacher-stem',
      created_by_name: 'Karim Farouk',
      created_at: now,
    },
    {
      id: 'q-demo-math-2',
      topic_id: 'top-demo-math',
      title: 'What fraction of the 12-square grid is shaded?',
      stage: 'Primary Stage 5',
      image_url: '/src/assets/images/math_fractions_grid_1796152403051.jpg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['5/12', '7/12', '1/3', '3/4'],
      answer_groups: [{ values: ['5/12'] }],
      created_by: 'usr-demo-teacher-stem',
      created_by_name: 'Karim Farouk',
      created_at: now,
    },
    {
      id: 'q-demo-math-3',
      topic_id: 'top-demo-math',
      title: 'In triangle ABC, two angles are 75° and 45°. Find the third angle x.',
      stage: 'Primary Stage 5',
      image_url: '/src/assets/images/math_angles_triangle_1796152402628.jpg',
      points: 15,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'short',
      answer_groups: [{ values: ['60', '60°'], prompt: 'Missing angle in degrees' }],
      created_by: 'usr-demo-teacher-stem',
      created_by_name: 'Karim Farouk',
      created_at: now,
    },

    // --- SCIENCE (3) ---
    {
      id: 'q-demo-sci-1',
      topic_id: 'top-demo-science',
      title: 'Which organelle in a plant cell carries out photosynthesis using sunlight?',
      stage: 'Primary Stage 5',
      image_url: '/diagrams/demo_science.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['Chloroplast', 'Vacuole', 'Nucleus', 'Cell membrane'],
      answer_groups: [{ values: ['Chloroplast'] }],
      created_by: 'usr-demo-teacher-stem',
      created_by_name: 'Karim Farouk',
      created_at: now,
    },
    {
      id: 'q-demo-sci-2',
      topic_id: 'top-demo-science',
      title: 'What gas do plants release into the air during photosynthesis?',
      stage: 'Primary Stage 5',
      image_url: '/diagrams/demo_science.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'short',
      answer_groups: [{ values: ['oxygen', 'o2', 'الأكسجين'], prompt: 'Gas name' }],
      created_by: 'usr-demo-teacher-stem',
      created_by_name: 'Karim Farouk',
      created_at: now,
    },
    {
      id: 'q-demo-sci-3',
      topic_id: 'top-demo-science',
      title: 'Explain briefly why solids keep a fixed shape while liquids take the shape of their container.',
      stage: 'Lower Secondary Stage 7',
      image_url: '/diagrams/demo_science.svg',
      points: 15,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'explanation',
      answer_groups: [
        {
          values: [
            'Particles in a solid are tightly packed in fixed positions and vibrate, whereas particles in a liquid can slide past each other.',
          ],
          prompt: 'Particle arrangement explanation',
        },
      ],
      created_by: 'usr-demo-teacher-stem',
      created_by_name: 'Karim Farouk',
      created_at: now,
    },

    // --- ISLAMIC RELIGION IN ARABIC (3) ---
    {
      id: 'q-demo-isl-1',
      topic_id: 'top-demo-islamic',
      title: 'كم عدد أركان الإسلام التي بُني عليها الإسلام؟',
      stage: 'Primary Stage 5',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['أربعة أركان', 'خمسة أركان', 'ستة أركان', 'ثلاثة أركان'],
      answer_groups: [{ values: ['خمسة أركان'] }],
      created_by: 'usr-demo-teacher-ar-islamic',
      created_by_name: 'Ahmed Elsayed',
      created_at: now,
    },
    {
      id: 'q-demo-isl-2',
      topic_id: 'top-demo-islamic',
      title: 'ما أول ركن من أركان الإسلام الخمسة؟',
      stage: 'Primary Stage 5',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'short',
      answer_groups: [{ values: ['الشهادتان', 'شهادة أن لا إله إلا الله وأن محمدا رسول الله'], prompt: 'الركن الأول' }],
      created_by: 'usr-demo-teacher-ar-islamic',
      created_by_name: 'Ahmed Elsayed',
      created_at: now,
    },
    {
      id: 'q-demo-isl-3',
      topic_id: 'top-demo-islamic',
      title: 'طابق كل عبادة بوقتها أو حكمها الصحيح:',
      stage: 'Lower Secondary Stage 7',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 15,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'match',
      match_pairs: [
        { left: 'الصلوات المفروضة', right: 'خمس صلوات في اليوم والليلة' },
        { left: 'صوم شهر رمضان', right: 'من الفجر إلى غروب الشمس' },
        { left: 'الزكاة', right: 'إخراج حق الفقراء والمستحقين' },
      ],
      answer_groups: [{ values: ['matched'] }],
      created_by: 'usr-demo-teacher-ar-islamic',
      created_by_name: 'Ahmed Elsayed',
      created_at: now,
    },

    // --- CHRISTIAN RELIGION IN ARABIC (3) ---
    {
      id: 'q-demo-chr-1',
      topic_id: 'top-demo-christian',
      title: 'ما القيمة الأخلاقية الأساسية التي يعلّمنا إياها مثل «السامري الصالح»؟',
      stage: 'Primary Stage 5',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['محبة القريب ومساعدة المحتاج', 'الابتعاد عن الآخرين', 'جمع المال فقط', 'الانتقام من المخطئ'],
      answer_groups: [{ values: ['محبة القريب ومساعدة المحتاج'] }],
      created_by: 'usr-demo-teacher-chr-soc',
      created_by_name: 'Mina Gerges',
      created_at: now,
    },
    {
      id: 'q-demo-chr-2',
      topic_id: 'top-demo-christian',
      title: 'أكمل الآية الذهبية: «اللهُ ......» (رسالة يوحنا الأولى ٤: ٨)',
      stage: 'Primary Stage 5',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'short',
      answer_groups: [{ values: ['محبة', 'محبه'], prompt: 'الكلمة الناقصة' }],
      created_by: 'usr-demo-teacher-chr-soc',
      created_by_name: 'Mina Gerges',
      created_at: now,
    },
    {
      id: 'q-demo-chr-3',
      topic_id: 'top-demo-christian',
      title: 'طابق كل فضيلة مسيحية بمعناها التطبيقي في الحياة اليومية:',
      stage: 'Lower Secondary Stage 7',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 15,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'match',
      match_pairs: [
        { left: 'التسامح', right: 'العفو عن المخطئ بقلب نقي' },
        { left: 'العطاء', right: 'مشاركة الخير مع المحتاجين' },
        { left: 'الأمانة', right: 'الصدق وحفظ حقوق الآخرين' },
      ],
      answer_groups: [{ values: ['matched'] }],
      created_by: 'usr-demo-teacher-chr-soc',
      created_by_name: 'Mina Gerges',
      created_at: now,
    },

    // --- SOCIAL STUDIES IN ARABIC (3) ---
    {
      id: 'q-demo-soc-1',
      topic_id: 'top-demo-social-ar',
      title: 'ما أطول أنهار العالم والذي يمر عبر مصر والسودان؟',
      stage: 'Primary Stage 5',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['نهر النيل', 'نهر الفرات', 'نهر الأمازون', 'نهر دجلة'],
      answer_groups: [{ values: ['نهر النيل'] }],
      created_by: 'usr-demo-teacher-chr-soc',
      created_by_name: 'Mina Gerges',
      created_at: now,
    },
    {
      id: 'q-demo-soc-2',
      topic_id: 'top-demo-social-ar',
      title: 'ما القارة التي تقع فيها جمهورية مصر العربية وتُعد من قارات العالم القديم؟',
      stage: 'Primary Stage 5',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'short',
      answer_groups: [{ values: ['أفريقيا', 'افريقيا', 'قارة أفريقيا'], prompt: 'اسم القارة' }],
      created_by: 'usr-demo-teacher-chr-soc',
      created_by_name: 'Mina Gerges',
      created_at: now,
    },
    {
      id: 'q-demo-soc-3',
      topic_id: 'top-demo-social-ar',
      title: 'طابق كل معلم جغرافي أو تاريخي بموقعه أو وصفه الصحيح:',
      stage: 'Lower Secondary Stage 7',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 15,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'match',
      match_pairs: [
        { left: 'قناة السويس', right: 'تربط البحر الأحمر بالبحر المتوسط' },
        { left: 'الأهرامات', right: 'من آثار الحضارة المصرية القديمة بالجيزة' },
        { left: 'الصحراء الغربية', right: 'تضم الواحات المصرية مثل سيوة والداخلة' },
      ],
      answer_groups: [{ values: ['matched'] }],
      created_by: 'usr-demo-teacher-chr-soc',
      created_by_name: 'Mina Gerges',
      created_at: now,
    },

    // --- FRENCH (3) ---
    {
      id: 'q-demo-fr-1',
      topic_id: 'top-demo-french',
      title: 'Choisis la bonne forme du verbe « être » : Nous ____ élèves à l’école.',
      stage: 'Primary Stage 5',
      image_url: '/diagrams/demo_languages.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['sommes', 'êtes', 'suis', 'sont'],
      answer_groups: [{ values: ['sommes'] }],
      created_by: 'usr-demo-teacher-lang',
      created_by_name: 'Claire Dubois',
      created_at: now,
    },
    {
      id: 'q-demo-fr-2',
      topic_id: 'top-demo-french',
      title: 'Comment dit-on « Good morning » en français ?',
      stage: 'Primary Stage 5',
      image_url: '/diagrams/demo_languages.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'short',
      answer_groups: [{ values: ['bonjour'], prompt: 'Mot en français' }],
      created_by: 'usr-demo-teacher-lang',
      created_by_name: 'Claire Dubois',
      created_at: now,
    },
    {
      id: 'q-demo-fr-3',
      topic_id: 'top-demo-french',
      title: 'Associe chaque mot français à sa traduction en anglais :',
      stage: 'Lower Secondary Stage 7',
      image_url: '/diagrams/demo_languages.svg',
      points: 15,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'match',
      match_pairs: [
        { left: 'le livre', right: 'the book' },
        { left: 'l’école', right: 'the school' },
        { left: 'merci', right: 'thank you' },
      ],
      answer_groups: [{ values: ['matched'] }],
      created_by: 'usr-demo-teacher-lang',
      created_by_name: 'Claire Dubois',
      created_at: now,
    },

    // --- GERMAN (3) ---
    {
      id: 'q-demo-de-1',
      topic_id: 'top-demo-german',
      title: 'Welcher Artikel passt zu „Buch“ (das / der / die)?',
      stage: 'Primary Stage 5',
      image_url: '/diagrams/demo_languages.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['das', 'der', 'die', 'den'],
      answer_groups: [{ values: ['das'] }],
      created_by: 'usr-demo-teacher-lang',
      created_by_name: 'Claire Dubois',
      created_at: now,
    },
    {
      id: 'q-demo-de-2',
      topic_id: 'top-demo-german',
      title: 'Wie sagt man „Thank you“ auf Deutsch?',
      stage: 'Primary Stage 5',
      image_url: '/diagrams/demo_languages.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'short',
      answer_groups: [{ values: ['danke', 'danke schön', 'vielen dank'], prompt: 'Antwort auf Deutsch' }],
      created_by: 'usr-demo-teacher-lang',
      created_by_name: 'Claire Dubois',
      created_at: now,
    },
    {
      id: 'q-demo-de-3',
      topic_id: 'top-demo-german',
      title: 'Ordne jedes deutsche Wort der richtigen englischen Bedeutung zu:',
      stage: 'Lower Secondary Stage 7',
      image_url: '/diagrams/demo_languages.svg',
      points: 15,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'match',
      match_pairs: [
        { left: 'die Schule', right: 'the school' },
        { left: 'der Lehrer', right: 'the teacher' },
        { left: 'Guten Morgen', right: 'Good morning' },
      ],
      answer_groups: [{ values: ['matched'] }],
      created_by: 'usr-demo-teacher-lang',
      created_by_name: 'Claire Dubois',
      created_at: now,
    },
  ];
  db.questions.push(...demoQuestions);

  // 8. Assign Demo Questions exclusively to Demo Classes (Stage 5 & Stage 7 Demo)
  demoQuestions.forEach((q, idx) => {
    const isStage7 = q.stage.includes('Stage 7');
    db.question_assignments.push({
      id: `qa-demo-${idx + 1}`,
      question_id: q.id,
      teacher_id: q.created_by || 'usr-demo-teacher-stem',
      scope: 'class',
      class_id: isStage7 ? 'cls-demo-stage7' : 'cls-demo-stage5',
      year_group: null,
      student_ids: [],
      assigned_at: now,
      updated_at: now,
    });
  });

  // 9. Demo Attempts so leaderboard, mastery, and analytics work immediately
  db.attempts.push(
    {
      id: 'attp-demo-1',
      student_id: 'usr-demo-stu-1',
      question_id: 'q-demo-math-2',
      answer: '5/12',
      is_correct: true,
      points_awarded: 10,
      created_at: now,
    },
    {
      id: 'attp-demo-2',
      student_id: 'usr-demo-stu-1',
      question_id: 'q-demo-ar-1',
      answer: 'خبر مرفوع',
      is_correct: true,
      points_awarded: 10,
      created_at: now,
    },
    {
      id: 'attp-demo-3',
      student_id: 'usr-demo-stu-2',
      question_id: 'q-demo-sci-1',
      answer: 'Chloroplast',
      is_correct: true,
      points_awarded: 10,
      created_at: now,
    },
    {
      id: 'attp-demo-4',
      student_id: 'usr-demo-stu-3',
      question_id: 'q-demo-math-1',
      answer: '12',
      is_correct: true,
      points_awarded: 15,
      created_at: now,
    },
  );

  // 10. Demo Quizzes + Marks + Submissions
  db.quizzes.push(
    {
      id: 'qz-demo-stem-1',
      teacher_id: 'usr-demo-teacher-stem',
      school_id: DEMO_SCHOOL_ID,
      title: 'Demo Checkup: Math & Science Foundations',
      description: 'Quick 30-mark interactive assessment covering equations and cells.',
      max_mark: 30,
      quiz_date: today,
      assignment_scope: 'class',
      class_id: 'cls-demo-stage5',
      topic_id: 'top-demo-math',
      published: true,
      time_limit_min: 15,
      anti_cheat_enabled: false,
      questions: [
        {
          id: 'qzq-demo-1',
          prompt: 'Solve for x: 2x + 4 = 28',
          answer_mode: 'short',
          points: 15,
          correct_answer: '12',
        },
        {
          id: 'qzq-demo-2',
          prompt: 'Which plant cell organelle performs photosynthesis?',
          answer_mode: 'mcq',
          points: 15,
          mcq_options: ['Chloroplast', 'Nucleus', 'Ribosome', 'Cell wall'],
          correct_answer: 'Chloroplast',
        },
      ],
      created_at: now,
    },
    {
      id: 'qz-demo-ar-rel-1',
      teacher_id: 'usr-demo-teacher-ar-islamic',
      school_id: DEMO_SCHOOL_ID,
      title: 'اختبار تجريبي: اللغة العربية والدراسات',
      description: 'اختبار قصير لقياس فهم الجملة الاسمية ومفاهيم الدراسات الاجتماعية.',
      max_mark: 20,
      quiz_date: today,
      assignment_scope: 'class',
      class_id: 'cls-demo-stage5',
      topic_id: 'top-demo-arabic',
      published: true,
      time_limit_min: 15,
      anti_cheat_enabled: false,
      questions: [
        {
          id: 'qzq-demo-3',
          prompt: 'ما جمع كلمة (كتاب)؟',
          answer_mode: 'short',
          points: 10,
          correct_answer: 'كتب',
        },
        {
          id: 'qzq-demo-4',
          prompt: 'ما أطول أنهار العالم ويمر عبر مصر؟',
          answer_mode: 'mcq',
          points: 10,
          mcq_options: ['نهر النيل', 'نهر الفرات', 'نهر دجلة', 'نهر الأمازون'],
          correct_answer: 'نهر النيل',
        },
      ],
      created_at: now,
    },
  );

  db.quiz_marks.push(
    {
      id: 'qzm-demo-1',
      quiz_id: 'qz-demo-stem-1',
      student_id: 'usr-demo-stu-1',
      mark: 28,
      note: 'Excellent accuracy on balance scale equation!',
      updated_at: now,
    },
    {
      id: 'qzm-demo-2',
      quiz_id: 'qz-demo-stem-1',
      student_id: 'usr-demo-stu-2',
      mark: 30,
      note: 'Full mark — thorough understanding.',
      updated_at: now,
    },
  );

  // 11. Demo Attendance
  db.attendance.push(
    {
      id: 'att-demo-1',
      student_id: 'usr-demo-stu-1',
      class_id: 'cls-demo-stage5',
      school_id: DEMO_SCHOOL_ID,
      date: today,
      status: 'present',
      note: 'Arrived on time',
      marked_by: 'usr-demo-admin',
      updated_at: now,
    },
    {
      id: 'att-demo-2',
      student_id: 'usr-demo-stu-2',
      class_id: 'cls-demo-stage5',
      school_id: DEMO_SCHOOL_ID,
      date: today,
      status: 'present',
      marked_by: 'usr-demo-admin',
      updated_at: now,
    },
    {
      id: 'att-demo-3',
      student_id: 'usr-demo-stu-3',
      class_id: 'cls-demo-stage7',
      school_id: DEMO_SCHOOL_ID,
      date: today,
      status: 'present',
      marked_by: 'usr-demo-admin',
      updated_at: now,
    },
    {
      id: 'att-demo-4',
      student_id: 'usr-demo-stu-4',
      class_id: 'cls-demo-stage7',
      school_id: DEMO_SCHOOL_ID,
      date: today,
      status: 'late',
      note: '10 mins late',
      marked_by: 'usr-demo-admin',
      updated_at: now,
    },
  );

  // 12. Demo Homework + Checks
  db.homework_assignments.push(
    {
      id: 'hw-demo-1',
      school_id: DEMO_SCHOOL_ID,
      teacher_id: 'usr-demo-teacher-stem',
      class_id: 'cls-demo-stage5',
      subject_id: 'sub-math',
      title: 'Workbook: Equivalent Fractions Practice',
      description: 'Complete pages 14 and 15 in the Math workbook.',
      assigned_pages: 'Pages 14–15',
      due_date: weekEndDate,
      created_at: now,
      updated_at: now,
    },
    {
      id: 'hw-demo-2',
      school_id: DEMO_SCHOOL_ID,
      teacher_id: 'usr-demo-teacher-ar-islamic',
      class_id: 'cls-demo-stage5',
      subject_id: 'sub-arabic',
      title: 'تدريب الجملة الاسمية والإعراب',
      description: 'حل صفحة ٢٢ في كراسة التدريبات.',
      assigned_pages: 'صفحة ٢٢',
      due_date: weekEndDate,
      created_at: now,
      updated_at: now,
    },
  );
  db.homework_checks.push({
    id: 'hwc-demo-1',
    homework_id: 'hw-demo-1',
    student_id: 'usr-demo-stu-1',
    school_id: DEMO_SCHOOL_ID,
    status: 'completed',
    marked_by: 'usr-demo-teacher-stem',
    updated_at: now,
  });

  // 13. Demo Schedule covering all 9 subjects across the week
  db.schedule.push(
    {
      id: 'sch-demo-sun-1',
      school_id: DEMO_SCHOOL_ID,
      class_id: 'cls-demo-stage5',
      subject_id: 'sub-arabic',
      teacher_id: 'usr-demo-teacher-ar-islamic',
      day_of_week: 'Sunday',
      start_time: '08:00',
      end_time: '08:45',
      room: 'Room D-101',
      notes: 'قواعد النحو والقراءة',
      created_at: now,
    },
    {
      id: 'sch-demo-sun-2',
      school_id: DEMO_SCHOOL_ID,
      class_id: 'cls-demo-stage5',
      subject_id: 'sub-math',
      teacher_id: 'usr-demo-teacher-stem',
      day_of_week: 'Sunday',
      start_time: '09:00',
      end_time: '09:45',
      room: 'Room D-102',
      notes: 'Fractions & Geometry',
      created_at: now,
    },
    {
      id: 'sch-demo-mon-1',
      school_id: DEMO_SCHOOL_ID,
      class_id: 'cls-demo-stage5',
      subject_id: 'sub-english',
      teacher_id: 'usr-demo-teacher-lang',
      day_of_week: 'Monday',
      start_time: '08:00',
      end_time: '08:45',
      room: 'Room D-103',
      notes: 'Grammar & Writing Workshop',
      created_at: now,
    },
    {
      id: 'sch-demo-tue-1',
      school_id: DEMO_SCHOOL_ID,
      class_id: 'cls-demo-stage5',
      subject_id: 'sub-science',
      teacher_id: 'usr-demo-teacher-stem',
      day_of_week: 'Tuesday',
      start_time: '09:00',
      end_time: '09:45',
      room: 'Science Lab D',
      notes: 'Plant Cells & Photosynthesis',
      created_at: now,
    },
    {
      id: 'sch-demo-wed-1',
      school_id: DEMO_SCHOOL_ID,
      class_id: 'cls-demo-stage5',
      subject_id: 'sub-islamic',
      teacher_id: 'usr-demo-teacher-ar-islamic',
      day_of_week: 'Wednesday',
      start_time: '10:00',
      end_time: '10:45',
      room: 'Room D-104',
      notes: 'أركان الإسلام والقيم',
      created_at: now,
    },
    {
      id: 'sch-demo-wed-2',
      school_id: DEMO_SCHOOL_ID,
      class_id: 'cls-demo-stage5',
      subject_id: 'sub-christian',
      teacher_id: 'usr-demo-teacher-chr-soc',
      day_of_week: 'Wednesday',
      start_time: '10:00',
      end_time: '10:45',
      room: 'Room D-105',
      notes: 'المحبة والتسامح والكتاب المقدس',
      created_at: now,
    },
    {
      id: 'sch-demo-thu-1',
      school_id: DEMO_SCHOOL_ID,
      class_id: 'cls-demo-stage5',
      subject_id: 'sub-social-ar',
      teacher_id: 'usr-demo-teacher-chr-soc',
      day_of_week: 'Thursday',
      start_time: '08:00',
      end_time: '08:45',
      room: 'Room D-106',
      notes: 'نهر النيل وجغرافية مصر',
      created_at: now,
    },
    {
      id: 'sch-demo-thu-2',
      school_id: DEMO_SCHOOL_ID,
      class_id: 'cls-demo-stage7',
      subject_id: 'sub-french',
      teacher_id: 'usr-demo-teacher-lang',
      day_of_week: 'Thursday',
      start_time: '09:00',
      end_time: '09:45',
      room: 'Lang Lab 1',
      notes: 'Les verbes être et avoir',
      created_at: now,
    },
    {
      id: 'sch-demo-thu-3',
      school_id: DEMO_SCHOOL_ID,
      class_id: 'cls-demo-stage7',
      subject_id: 'sub-german',
      teacher_id: 'usr-demo-teacher-lang',
      day_of_week: 'Thursday',
      start_time: '10:00',
      end_time: '10:45',
      room: 'Lang Lab 2',
      notes: 'Bestimmte Artikel & Alltag',
      created_at: now,
    },
  );

  // 14. Demo Weekly Plan
  db.weekly_plans.push({
    id: 'wp-demo-1',
    school_id: DEMO_SCHOOL_ID,
    teacher_id: 'usr-demo-teacher-stem',
    title: 'Week 1 Multi-Subject Demo Plan',
    week_start: weekStartDate,
    week_end: weekEndDate,
    subject_id: 'sub-math',
    assignment_scope: 'class',
    class_id: 'cls-demo-stage5',
    summary: 'Exploring fractions, plant cells, grammar, and Arabic social & religious studies.',
    days: [
      { day: 'Sunday', focus: 'Fractions & Arabic Noun Clauses', activities: 'Grid models + group reading', homework: 'Workbook p.14' },
      { day: 'Monday', focus: 'English Verbs & Past Tense', activities: 'Story sentence breakdown', homework: '5 example sentences' },
      { day: 'Tuesday', focus: 'Plant Cell Microscopes', activities: 'Chloroplast diagram labeling', homework: 'Review science notes' },
      { day: 'Wednesday', focus: 'Religious Values & Ethics', activities: 'Story reflection circle', homework: 'Family discussion' },
      { day: 'Thursday', focus: 'Nile Geography + French/German', activities: 'Map quest & greetings dialogue', homework: 'Vocabulary cards' },
    ],
    share_with_students: true,
    share_with_parents: true,
    created_at: now,
    updated_at: now,
  });

  // 15. Demo Interactive Material + Live Lesson Link
  db.materials.push({
    id: 'mat-demo-science',
    title: 'Interactive Demo: How Plants Make Food (Photosynthesis)',
    description: 'Bilingual-friendly interactive slides with mini self-check questions.',
    type: 'interactive',
    class_id: 'cls-demo-stage5',
    topic_id: 'top-demo-science',
    teacher_id: 'usr-demo-teacher-stem',
    school_id: DEMO_SCHOOL_ID,
    slides: [
      {
        title: '1. Inputs of Photosynthesis',
        body: 'Leaves absorb sunlight using green chlorophyll inside chloroplasts, take in carbon dioxide from the air, and draw water from the roots.',
        formula: 'Sunlight + CO₂ + Water → Glucose + O₂',
        checkQuestion: 'Which gas does a plant take in from the air?',
        checkAnswer: 'Carbon dioxide',
        hint: 'Starts with Carbon...',
      },
      {
        title: '2. Why Leaves Are Green',
        body: 'Chlorophyll captures light energy to convert water and carbon dioxide into glucose food and oxygen gas.',
        formula: 'Chloroplast = Solar Kitchen',
        checkQuestion: 'What helpful gas is released for animals and humans to breathe?',
        checkAnswer: 'Oxygen',
        hint: 'Symbol O2',
      },
    ],
    created_at: now,
  });

  db.lessons.push({
    id: 'les-demo-1',
    title: 'Demo Live Revision: All 9 Subjects Walkthrough',
    platform: 'zoom',
    meeting_url: 'https://zoom.us/',
    scheduled_at: new Date(Date.now() + 2 * 3600 * 1000).toISOString(),
    duration_min: 45,
    class_id: 'cls-demo-stage5',
    topic_id: 'top-demo-math',
    teacher_id: 'usr-demo-teacher-stem',
    school_id: DEMO_SCHOOL_ID,
    notes: 'Sample live classroom session for QA walkthroughs.',
    created_at: now,
  });

  // 16. Demo Notes, Evaluations, Certificate, Post, Message & Task
  db.student_notes.push({
    id: 'note-demo-1',
    student_id: 'usr-demo-stu-1',
    teacher_id: 'usr-demo-teacher-stem',
    date: today,
    category: 'Participation',
    note: 'Great teamwork helping classmates during the fractions challenge.',
    created_at: now,
  });

  db.student_evaluations.push({
    id: 'eval-demo-1',
    student_id: 'usr-demo-stu-1',
    teacher_id: 'usr-demo-teacher-stem',
    criterion: 'Class Participation & Inquiry',
    score: 9,
    max_score: 10,
    date: today,
    note: 'Consistent effort across activities.',
    updated_at: now,
  });

  db.certificates.push({
    id: 'cert-demo-1',
    certificate_type: 'custom',
    title: 'Multi-Subject Explorer Award',
    reason: 'Outstanding engagement across Science, Arabic, and Mathematics in Demo Academy.',
    awarded_by: 'usr-demo-admin',
    awarded_by_name: 'Nour Mansour',
    week_start: weekStartDate,
    week_end: weekEndDate,
    student_id: 'usr-demo-stu-2',
    student_name: 'Salma Ibrahim',
    school_id: DEMO_SCHOOL_ID,
    school_name: DEMO_SCHOOL_NAME,
    year_group: 'Primary Stage 5',
    rank: 1,
    score: 170,
    questions_solved: 11,
    generated_at: now,
  });

  db.posts.push({
    id: 'post-demo-1',
    author_id: 'usr-demo-admin',
    school_id: DEMO_SCHOOL_ID,
    content:
      'Welcome to Campfire Demo Academy! Try interactive questions across all 9 subjects (English, Arabic, Math, Science, Islamic & Christian Religion in Arabic, Social Studies in Arabic, French & German) without touching live schools.',
    image_url: null,
    reactions: { '🎉': ['usr-demo-stu-1', 'usr-demo-teacher-lang'] },
    created_at: now,
  });

  db.messages.push({
    id: 'msg-demo-1',
    sender_id: 'usr-demo-teacher-stem',
    recipient_id: 'usr-demo-par-1',
    body: 'Hello! Omar and Salma did wonderfully in today’s Mathematics & Science demo session.',
    read: false,
    created_at: now,
  });

  db.tasks.push({
    id: 'task-demo-1',
    school_id: DEMO_SCHOOL_ID,
    title: 'Review Demo Quiz Marks & Parent Reports',
    description: 'Sample principal-to-teacher task request for QA testing.',
    created_by: 'usr-demo-admin',
    created_by_name: 'Nour Mansour',
    created_by_role: 'admin',
    created_by_role_label: 'Principal',
    assigned_to: 'usr-demo-teacher-stem',
    assigned_to_name: 'Karim Farouk',
    due_date: weekEndDate,
    urgency: 'medium',
    status: 'in_progress',
    teacher_note: 'Reviewing Stage 5 quiz marks now.',
    created_at: now,
    updated_at: now,
  });

  saveDb();

  return {
    created: true,
    school_id: DEMO_SCHOOL_ID,
    school_name: DEMO_SCHOOL_NAME,
    subjects_count: DEMO_SUBJECT_DEFINITIONS.length,
    questions_count: demoQuestions.length,
    users_count: DEMO_USERS_BLUEPRINT.length,
    credentials: getDemoCredentialsOverview(),
  };
}
