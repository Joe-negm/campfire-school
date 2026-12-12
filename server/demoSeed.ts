import {
  getDb,
  hashPassword,
  saveDb,
  type DayOfWeek,
  type StoredDatabase,
  type StoredUser,
} from './store.ts';

export const DEMO_SCHOOL_ID = 'sch-demo-academy';
export const DEMO_SCHOOL_NAME = 'Campfire Demo Academy';
export const DEMO_SCHOOL_DISTRICT = 'New Cairo Model Campus';
export const DEMO_DEFAULT_PASSWORD = 'Demo@2026!';
export const DEMO_SEED_VERSION = 2;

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
  category: 'principal' | 'admin' | 'teacher' | 'student' | 'parent';
  full_name: string;
  title: string;
  username_or_email: string;
  password: string;
  class_name?: string;
  notes: string;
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

interface DemoUserBlueprint {
  id: string;
  role: 'admin' | 'teacher' | 'student' | 'parent';
  category: 'principal' | 'admin' | 'teacher' | 'student' | 'parent';
  full_name: string;
  identifier: string;
  staff_title?: string;
  display_title: string;
  class_id?: string | null;
  class_name?: string;
  year_group?: string | null;
  department_id?: string | null;
  subject_ids?: string[];
  child_ids?: string[];
  homeroom_teacher_id?: string | null;
  score?: number;
  questions_solved?: number;
  notes: string;
}

const DEMO_USERS_BLUEPRINT: DemoUserBlueprint[] = [
  // ======================================================
  // 1. PRINCIPAL (Rank 4 — exact staff_title: 'Principal')
  // ======================================================
  {
    id: 'usr-demo-principal',
    role: 'admin',
    category: 'principal',
    full_name: 'Dr. Tarek El-Masry',
    identifier: 'tarek.elmasry@campfiredemoacademy.com',
    staff_title: 'Principal',
    display_title: 'School Principal',
    subject_ids: DEMO_SUBJECT_DEFINITIONS.map((s) => s.id),
    notes: 'Top school authority — oversees admins, heads of departments, teachers, students, reports & approvals.',
  },

  // ======================================================
  // 2. SCHOOL ADMINS (Rank 3 — supervised by Principal)
  // ======================================================
  {
    id: 'usr-demo-admin-academic',
    role: 'admin',
    category: 'admin',
    full_name: 'Nour Mansour',
    identifier: 'nour.mansour@campfiredemoacademy.com',
    staff_title: 'Vice Principal & Academic Admin',
    display_title: 'Vice Principal & Academic Admin',
    subject_ids: DEMO_SUBJECT_DEFINITIONS.map((s) => s.id),
    notes: 'Manages academic departments, timetables, assessments, weekly plans & teacher schedules.',
  },
  {
    id: 'usr-demo-admin-ops',
    role: 'admin',
    category: 'admin',
    full_name: 'Rania Khalil',
    identifier: 'rania.khalil@campfiredemoacademy.com',
    staff_title: 'Student Affairs & Attendance Admin',
    display_title: 'Student Affairs & Attendance Admin',
    subject_ids: DEMO_SUBJECT_DEFINITIONS.map((s) => s.id),
    notes: 'Manages student rosters, login cards, daily attendance, parent communication & certificates.',
  },

  // ======================================================
  // 3. TEACHERS (3 HoDs, 2 HoS, 3 Subject Teachers — all 9 subjects)
  // ======================================================
  {
    id: 'usr-demo-teacher-math',
    role: 'teacher',
    category: 'teacher',
    full_name: 'Karim Farouk',
    identifier: 'karim.farouk@campfiredemoacademy.com',
    staff_title: 'Head of Department',
    display_title: 'Head of STEM Dept · Mathematics',
    department_id: 'dept-demo-stem',
    subject_ids: ['sub-math', 'sub-science'],
    notes: 'Head of STEM Department; teaches Mathematics for Stages 5 & 7.',
  },
  {
    id: 'usr-demo-teacher-science',
    role: 'teacher',
    category: 'teacher',
    full_name: 'Dr. Hoda Salem',
    identifier: 'hoda.salem@campfiredemoacademy.com',
    staff_title: 'Head of Subject',
    display_title: 'Head of Science · Lab Lead',
    department_id: 'dept-demo-stem',
    subject_ids: ['sub-science'],
    notes: 'Head of Science; runs lab sessions, interactive materials & standards analysis.',
  },
  {
    id: 'usr-demo-teacher-lang',
    role: 'teacher',
    category: 'teacher',
    full_name: 'Claire Dubois',
    identifier: 'claire.dubois@campfiredemoacademy.com',
    staff_title: 'Head of Department',
    display_title: 'Head of Languages · English & French',
    department_id: 'dept-demo-languages',
    subject_ids: ['sub-english', 'sub-french'],
    notes: 'Head of World Languages Department; teaches English & French.',
  },
  {
    id: 'usr-demo-teacher-german',
    role: 'teacher',
    category: 'teacher',
    full_name: 'Lukas Weber',
    identifier: 'lukas.weber@campfiredemoacademy.com',
    staff_title: 'Subject Teacher',
    display_title: 'German & English Teacher',
    department_id: 'dept-demo-languages',
    subject_ids: ['sub-german', 'sub-english'],
    notes: 'Teaches German (Deutsch) and English writing workshops.',
  },
  {
    id: 'usr-demo-teacher-arabic',
    role: 'teacher',
    category: 'teacher',
    full_name: 'Ahmed Elsayed',
    identifier: 'ahmed.elsayed@campfiredemoacademy.com',
    staff_title: 'Head of Department',
    display_title: 'Head of Arabic & Humanities · Arabic',
    department_id: 'dept-demo-arabic',
    subject_ids: ['sub-arabic'],
    notes: 'Head of Arabic & Humanities Department; teaches Arabic grammar & reading.',
  },
  {
    id: 'usr-demo-teacher-islamic',
    role: 'teacher',
    category: 'teacher',
    full_name: 'Mahmoud Nassar',
    identifier: 'mahmoud.nassar@campfiredemoacademy.com',
    staff_title: 'Subject Teacher',
    display_title: 'Islamic Religion Teacher (Arabic)',
    department_id: 'dept-demo-arabic',
    subject_ids: ['sub-islamic'],
    notes: 'Teaches Islamic Religion in Arabic (التربية الدينية الإسلامية).',
  },
  {
    id: 'usr-demo-teacher-christian',
    role: 'teacher',
    category: 'teacher',
    full_name: 'Mina Gerges',
    identifier: 'mina.gerges@campfiredemoacademy.com',
    staff_title: 'Subject Teacher',
    display_title: 'Christian Religion Teacher (Arabic)',
    department_id: 'dept-demo-arabic',
    subject_ids: ['sub-christian'],
    notes: 'Teaches Christian Religion in Arabic (التربية الدينية المسيحية).',
  },
  {
    id: 'usr-demo-teacher-social',
    role: 'teacher',
    category: 'teacher',
    full_name: 'Dina Abdelrahman',
    identifier: 'dina.abdelrahman@campfiredemoacademy.com',
    staff_title: 'Head of Subject',
    display_title: 'Head of Social Studies (Arabic)',
    department_id: 'dept-demo-arabic',
    subject_ids: ['sub-social-ar'],
    notes: 'Head of Social Studies in Arabic (الدراسات الاجتماعية).',
  },

  // ======================================================
  // 4. STUDENTS (12 realistic students across 4 classes: 5A, 5B, 7A, 7B)
  // ======================================================
  {
    id: 'usr-demo-stu-1',
    role: 'student',
    category: 'student',
    full_name: 'Omar Hassan',
    identifier: 'omar.hassan@campfiredemoacademy.com',
    display_title: 'Student · Class 5A',
    class_id: 'cls-demo-5a',
    class_name: 'Stage 5 — Class 5A',
    year_group: 'Primary Stage 5',
    homeroom_teacher_id: 'usr-demo-teacher-math',
    score: 215,
    questions_solved: 14,
    notes: 'Class 5A (Primary Stage 5) — Strong in Math & Science',
  },
  {
    id: 'usr-demo-stu-2',
    role: 'student',
    category: 'student',
    full_name: 'Salma Ibrahim',
    identifier: 'salma.ibrahim@campfiredemoacademy.com',
    display_title: 'Student · Class 5A',
    class_id: 'cls-demo-5a',
    class_name: 'Stage 5 — Class 5A',
    year_group: 'Primary Stage 5',
    homeroom_teacher_id: 'usr-demo-teacher-math',
    score: 260,
    questions_solved: 17,
    notes: 'Class 5A (Primary Stage 5) — Stage 5 Rank #1 Honor Student',
  },
  {
    id: 'usr-demo-stu-3',
    role: 'student',
    category: 'student',
    full_name: 'Ziad Mostafa',
    identifier: 'ziad.mostafa@campfiredemoacademy.com',
    display_title: 'Student · Class 5A',
    class_id: 'cls-demo-5a',
    class_name: 'Stage 5 — Class 5A',
    year_group: 'Primary Stage 5',
    homeroom_teacher_id: 'usr-demo-teacher-math',
    score: 95,
    questions_solved: 6,
    notes: 'Class 5A (Primary Stage 5) — Developing student (great for testing support alerts)',
  },
  {
    id: 'usr-demo-stu-4',
    role: 'student',
    category: 'student',
    full_name: 'Farida Amr',
    identifier: 'farida.amr@campfiredemoacademy.com',
    display_title: 'Student · Class 5B',
    class_id: 'cls-demo-5b',
    class_name: 'Stage 5 — Class 5B',
    year_group: 'Primary Stage 5',
    homeroom_teacher_id: 'usr-demo-teacher-arabic',
    score: 230,
    questions_solved: 15,
    notes: 'Class 5B (Primary Stage 5) — Excels in Arabic, Social Studies & Science',
  },
  {
    id: 'usr-demo-stu-5',
    role: 'student',
    category: 'student',
    full_name: 'Kareem Wael',
    identifier: 'kareem.wael@campfiredemoacademy.com',
    display_title: 'Student · Class 5B',
    class_id: 'cls-demo-5b',
    class_name: 'Stage 5 — Class 5B',
    year_group: 'Primary Stage 5',
    homeroom_teacher_id: 'usr-demo-teacher-arabic',
    score: 175,
    questions_solved: 11,
    notes: 'Class 5B (Primary Stage 5) — Most Improved Award winner',
  },
  {
    id: 'usr-demo-stu-6',
    role: 'student',
    category: 'student',
    full_name: 'Laila Sherif',
    identifier: 'laila.sherif@campfiredemoacademy.com',
    display_title: 'Student · Class 5B',
    class_id: 'cls-demo-5b',
    class_name: 'Stage 5 — Class 5B',
    year_group: 'Primary Stage 5',
    homeroom_teacher_id: 'usr-demo-teacher-arabic',
    score: 205,
    questions_solved: 13,
    notes: 'Class 5B (Primary Stage 5) — Strong in English, French & Science',
  },
  {
    id: 'usr-demo-stu-7',
    role: 'student',
    category: 'student',
    full_name: 'Youssef Adel',
    identifier: 'youssef.adel@campfiredemoacademy.com',
    display_title: 'Student · Class 7A',
    class_id: 'cls-demo-7a',
    class_name: 'Stage 7 — Class 7A',
    year_group: 'Lower Secondary Stage 7',
    homeroom_teacher_id: 'usr-demo-teacher-lang',
    score: 285,
    questions_solved: 18,
    notes: 'Class 7A (Lower Secondary Stage 7) — Stage 7 Rank #1 Honor Student',
  },
  {
    id: 'usr-demo-stu-8',
    role: 'student',
    category: 'student',
    full_name: 'Mariam Hany',
    identifier: 'mariam.hany@campfiredemoacademy.com',
    display_title: 'Student · Class 7A',
    class_id: 'cls-demo-7a',
    class_name: 'Stage 7 — Class 7A',
    year_group: 'Lower Secondary Stage 7',
    homeroom_teacher_id: 'usr-demo-teacher-lang',
    score: 240,
    questions_solved: 16,
    notes: 'Class 7A (Lower Secondary Stage 7) — Top in French, German & English',
  },
  {
    id: 'usr-demo-stu-9',
    role: 'student',
    category: 'student',
    full_name: 'Adam Tamer',
    identifier: 'adam.tamer@campfiredemoacademy.com',
    display_title: 'Student · Class 7A',
    class_id: 'cls-demo-7a',
    class_name: 'Stage 7 — Class 7A',
    year_group: 'Lower Secondary Stage 7',
    homeroom_teacher_id: 'usr-demo-teacher-lang',
    score: 110,
    questions_solved: 7,
    notes: 'Class 7A (Lower Secondary Stage 7) — Needs follow-up on homework & algebra',
  },
  {
    id: 'usr-demo-stu-10',
    role: 'student',
    category: 'student',
    full_name: 'Nouran Khaled',
    identifier: 'nouran.khaled@campfiredemoacademy.com',
    display_title: 'Student · Class 7B',
    class_id: 'cls-demo-7b',
    class_name: 'Stage 7 — Class 7B',
    year_group: 'Lower Secondary Stage 7',
    homeroom_teacher_id: 'usr-demo-teacher-science',
    score: 255,
    questions_solved: 16,
    notes: 'Class 7B (Lower Secondary Stage 7) — High achiever across all 9 subjects',
  },
  {
    id: 'usr-demo-stu-11',
    role: 'student',
    category: 'student',
    full_name: 'Seif Eldin',
    identifier: 'seif.eldin@campfiredemoacademy.com',
    display_title: 'Student · Class 7B',
    class_id: 'cls-demo-7b',
    class_name: 'Stage 7 — Class 7B',
    year_group: 'Lower Secondary Stage 7',
    homeroom_teacher_id: 'usr-demo-teacher-science',
    score: 190,
    questions_solved: 12,
    notes: 'Class 7B (Lower Secondary Stage 7) — Strong in Science & German',
  },
  {
    id: 'usr-demo-stu-12',
    role: 'student',
    category: 'student',
    full_name: 'Hana Magdy',
    identifier: 'hana.magdy@campfiredemoacademy.com',
    display_title: 'Student · Class 7B',
    class_id: 'cls-demo-7b',
    class_name: 'Stage 7 — Class 7B',
    year_group: 'Lower Secondary Stage 7',
    homeroom_teacher_id: 'usr-demo-teacher-science',
    score: 225,
    questions_solved: 15,
    notes: 'Class 7B (Lower Secondary Stage 7) — Strong in Arabic, Christian Religion & Social Studies',
  },

  // ======================================================
  // 5. PARENTS (6 parents linked to all 12 students)
  // ======================================================
  {
    id: 'usr-demo-par-1',
    role: 'parent',
    category: 'parent',
    full_name: 'Hassan Omar',
    identifier: 'hassan.omar@campfiredemoacademy.com',
    display_title: 'Parent (Omar & Salma · 5A)',
    child_ids: ['usr-demo-stu-1', 'usr-demo-stu-2'],
    notes: 'Parent of Omar Hassan & Salma Ibrahim (Class 5A)',
  },
  {
    id: 'usr-demo-par-2',
    role: 'parent',
    category: 'parent',
    full_name: 'Mostafa Ziad',
    identifier: 'mostafa.ziad@campfiredemoacademy.com',
    display_title: 'Parent (Ziad · 5A & Farida · 5B)',
    child_ids: ['usr-demo-stu-3', 'usr-demo-stu-4'],
    notes: 'Parent of Ziad Mostafa (5A) & Farida Amr (5B)',
  },
  {
    id: 'usr-demo-par-3',
    role: 'parent',
    category: 'parent',
    full_name: 'Wael Kareem',
    identifier: 'wael.kareem@campfiredemoacademy.com',
    display_title: 'Parent (Kareem & Laila · 5B)',
    child_ids: ['usr-demo-stu-5', 'usr-demo-stu-6'],
    notes: 'Parent of Kareem Wael & Laila Sherif (Class 5B)',
  },
  {
    id: 'usr-demo-par-4',
    role: 'parent',
    category: 'parent',
    full_name: 'Adel Youssef',
    identifier: 'adel.youssef@campfiredemoacademy.com',
    display_title: 'Parent (Youssef & Mariam · 7A)',
    child_ids: ['usr-demo-stu-7', 'usr-demo-stu-8'],
    notes: 'Parent of Youssef Adel & Mariam Hany (Class 7A)',
  },
  {
    id: 'usr-demo-par-5',
    role: 'parent',
    category: 'parent',
    full_name: 'Tamer Adam',
    identifier: 'tamer.adam@campfiredemoacademy.com',
    display_title: 'Parent (Adam · 7A & Nouran · 7B)',
    child_ids: ['usr-demo-stu-9', 'usr-demo-stu-10'],
    notes: 'Parent of Adam Tamer (7A) & Nouran Khaled (7B)',
  },
  {
    id: 'usr-demo-par-6',
    role: 'parent',
    category: 'parent',
    full_name: 'Magdy Hana',
    identifier: 'magdy.hana@campfiredemoacademy.com',
    display_title: 'Parent (Seif & Hana · 7B)',
    child_ids: ['usr-demo-stu-11', 'usr-demo-stu-12'],
    notes: 'Parent of Seif Eldin & Hana Magdy (Class 7B)',
  },
];

export function getDemoCredentialsOverview(): DemoCredentialInfo[] {
  return DEMO_USERS_BLUEPRINT.map((u) => ({
    role: u.role,
    category: u.category,
    full_name: u.full_name,
    title: u.display_title,
    username_or_email: u.identifier,
    password: DEMO_DEFAULT_PASSWORD,
    class_name: u.class_name,
    notes: u.notes,
  }));
}

export function getDemoCredentialsGrouped(): DemoCredentialsGrouped {
  const toItem = (u: DemoUserBlueprint): DemoCredentialGroupItem => ({
    full_name: u.full_name,
    title: u.display_title,
    identifier: u.identifier,
    class_name: u.class_name,
    notes: u.notes,
  });

  const principalBp = DEMO_USERS_BLUEPRINT.find((u) => u.category === 'principal') || DEMO_USERS_BLUEPRINT[0];

  return {
    school_id: DEMO_SCHOOL_ID,
    school_name: DEMO_SCHOOL_NAME,
    password: DEMO_DEFAULT_PASSWORD,
    principal: toItem(principalBp),
    admins: DEMO_USERS_BLUEPRINT.filter((u) => u.category === 'admin').map(toItem),
    teachers: DEMO_USERS_BLUEPRINT.filter((u) => u.category === 'teacher').map(toItem),
    students: DEMO_USERS_BLUEPRINT.filter((u) => u.category === 'student').map(toItem),
    parents: DEMO_USERS_BLUEPRINT.filter((u) => u.category === 'parent').map(toItem),
  };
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
          id.startsWith('yg-demo-') ||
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
          id.startsWith('attp-demo-') ||
          id.startsWith('sa-demo-') ||
          id.startsWith('cg-demo-') ||
          id.startsWith('gm-demo-') ||
          id.startsWith('ch-demo-')),
    );

  db.schools = db.schools.filter((s) => s.id !== DEMO_SCHOOL_ID);
  db.classes = db.classes.filter((c) => c.school_id !== DEMO_SCHOOL_ID && !isDemoId(c.id));
  db.year_groups = (db.year_groups || []).filter((yg) => yg.school_id !== DEMO_SCHOOL_ID && !isDemoId(yg.id));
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
  db.standard_assessments = (db.standard_assessments || []).filter(
    (sa) => sa.school_id !== DEMO_SCHOOL_ID && !isDemoId(sa.id),
  );
  db.chat_groups = (db.chat_groups || []).filter((g) => g.school_id !== DEMO_SCHOOL_ID && !isDemoId(g.id));
  db.group_messages = (db.group_messages || []).filter(
    (gm) => !isDemoId(gm.id) && !isDemoId(gm.group_id) && !isDemoId(gm.sender_id),
  );
  db.challenges = (db.challenges || []).filter(
    (c) => !isDemoId(c.id) && !isDemoId(c.challenger_id) && !isDemoId(c.opponent_id),
  );
  if (db.school_whatsapp_configs && db.school_whatsapp_configs[DEMO_SCHOOL_ID]) {
    delete db.school_whatsapp_configs[DEMO_SCHOOL_ID];
  }
}

export function removeDemoSchool(): { removed: boolean } {
  const db = getDb() as StoredDatabase & { demo_school_removed?: boolean; demo_school_version?: number };
  const existed = isDemoSchoolPresent(db);
  purgeDemoRecordsFromDb(db);
  db.demo_school_removed = true;
  saveDb();
  return { removed: existed };
}

function isoDateDaysAgo(daysAgo: number): string {
  return new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10);
}

function isoTimestampHoursAgo(hoursAgo: number): string {
  return new Date(Date.now() - hoursAgo * 3600000).toISOString();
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
  classes_count: number;
  credentials: DemoCredentialInfo[];
  credentials_grouped: DemoCredentialsGrouped;
} {
  const db = getDb() as StoredDatabase & {
    demo_school_initialized?: boolean;
    demo_school_version?: number;
    demo_school_removed?: boolean;
  };
  const alreadyPresent = isDemoSchoolPresent(db);
  if (alreadyPresent && !opts?.reset) {
    return {
      created: false,
      school_id: DEMO_SCHOOL_ID,
      school_name: DEMO_SCHOOL_NAME,
      subjects_count: DEMO_SUBJECT_DEFINITIONS.length,
      questions_count: db.questions.filter((q) => q.id.startsWith('q-demo-')).length,
      users_count: db.users.filter((u) => u.school_id === DEMO_SCHOOL_ID).length,
      classes_count: db.classes.filter((c) => c.school_id === DEMO_SCHOOL_ID).length,
      credentials: getDemoCredentialsOverview(),
      credentials_grouped: getDemoCredentialsGrouped(),
    };
  }

  if (alreadyPresent && opts?.reset) {
    purgeDemoRecordsFromDb(db);
  }

  const now = new Date().toISOString();
  const today = isoDateDaysAgo(0);
  const weekStartDate = isoDateDaysAgo(3);
  const weekEndDate = isoDateDaysAgo(-4);
  const actorId = opts?.actor?.id || 'system';
  const actorName = opts?.actor?.full_name || 'Platform Owner';
  const actorRole = opts?.actor?.role || 'owner';

  // 1. Add missing subjects WITHOUT modifying any existing live subjects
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

  // 3. Add isolated Demo Year Groups
  db.year_groups = db.year_groups || [];
  db.year_groups.push(
    {
      id: 'yg-demo-stage5',
      school_id: DEMO_SCHOOL_ID,
      name: 'Primary Stage 5',
      created_by: 'usr-demo-principal',
      created_at: now,
    },
    {
      id: 'yg-demo-stage7',
      school_id: DEMO_SCHOOL_ID,
      name: 'Lower Secondary Stage 7',
      created_by: 'usr-demo-principal',
      created_at: now,
    },
  );

  // 4. Add isolated Demo Academic Departments (3 departments with HoDs + Subject Teachers)
  db.departments.push(
    {
      id: 'dept-demo-stem',
      name: 'STEM & Inquiry Department',
      description: 'Mathematics & Science labs, numeracy, and Cambridge inquiry standards.',
      school_id: DEMO_SCHOOL_ID,
      head_user_id: 'usr-demo-teacher-math',
      staff_ids: ['usr-demo-teacher-math', 'usr-demo-teacher-science'],
      subject_ids: ['sub-math', 'sub-science'],
      created_at: now,
    },
    {
      id: 'dept-demo-languages',
      name: 'World Languages Department',
      description: 'English, French (Français), and German (Deutsch) communication & literature.',
      school_id: DEMO_SCHOOL_ID,
      head_user_id: 'usr-demo-teacher-lang',
      staff_ids: ['usr-demo-teacher-lang', 'usr-demo-teacher-german'],
      subject_ids: ['sub-english', 'sub-french', 'sub-german'],
      created_at: now,
    },
    {
      id: 'dept-demo-arabic',
      name: 'قسم اللغة العربية والدراسات والتربية الدينية',
      description: 'اللغة العربية، التربية الدينية الإسلامية والمسيحية، والدراسات الاجتماعية.',
      school_id: DEMO_SCHOOL_ID,
      head_user_id: 'usr-demo-teacher-arabic',
      staff_ids: [
        'usr-demo-teacher-arabic',
        'usr-demo-teacher-islamic',
        'usr-demo-teacher-christian',
        'usr-demo-teacher-social',
      ],
      subject_ids: ['sub-arabic', 'sub-islamic', 'sub-christian', 'sub-social-ar'],
      created_at: now,
    },
  );

  // 5. Add 4 Realistic Classes across 2 Year Groups covering all 9 subjects
  const all9SubjectIds = DEMO_SUBJECT_DEFINITIONS.map((s) => s.id);
  const allDemoTeacherIds = DEMO_USERS_BLUEPRINT.filter((u) => u.role === 'teacher').map((u) => u.id);

  db.classes.push(
    {
      id: 'cls-demo-5a',
      name: 'Stage 5 — Class 5A',
      stage: 'Primary Stage 5',
      year_group: 'Primary Stage 5',
      teacher_id: 'usr-demo-teacher-math',
      teacher_ids: allDemoTeacherIds,
      subject_ids: all9SubjectIds,
      school_id: DEMO_SCHOOL_ID,
      created_at: now,
    },
    {
      id: 'cls-demo-5b',
      name: 'Stage 5 — Class 5B',
      stage: 'Primary Stage 5',
      year_group: 'Primary Stage 5',
      teacher_id: 'usr-demo-teacher-arabic',
      teacher_ids: allDemoTeacherIds,
      subject_ids: all9SubjectIds,
      school_id: DEMO_SCHOOL_ID,
      created_at: now,
    },
    {
      id: 'cls-demo-7a',
      name: 'Stage 7 — Class 7A',
      stage: 'Lower Secondary Stage 7',
      year_group: 'Lower Secondary Stage 7',
      teacher_id: 'usr-demo-teacher-lang',
      teacher_ids: allDemoTeacherIds,
      subject_ids: all9SubjectIds,
      school_id: DEMO_SCHOOL_ID,
      created_at: now,
    },
    {
      id: 'cls-demo-7b',
      name: 'Stage 7 — Class 7B',
      stage: 'Lower Secondary Stage 7',
      year_group: 'Lower Secondary Stage 7',
      teacher_id: 'usr-demo-teacher-science',
      teacher_ids: allDemoTeacherIds,
      subject_ids: all9SubjectIds,
      school_id: DEMO_SCHOOL_ID,
      created_at: now,
    },
  );

  // 6. Seed all 29 Demo Users (1 Principal, 2 Admins, 8 Teachers, 12 Students, 6 Parents)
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
      teacher_id: bp.role === 'student' ? bp.homeroom_teacher_id || 'usr-demo-teacher-math' : null,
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
      last_seen_at: isoTimestampHoursAgo(Math.floor(Math.random() * 6)),
      created_by: bp.category === 'principal' ? actorId : 'usr-demo-principal',
      created_by_name: bp.category === 'principal' ? actorName : 'Dr. Tarek El-Masry',
      created_by_role: bp.category === 'principal' ? actorRole : 'admin',
      created_at: now,
    };
    db.users.push(user);
  }

  // 7. Add Dedicated Demo Topics (all 9 subjects)
  const demoTopics = [
    {
      id: 'top-demo-english',
      subject_id: 'sub-english',
      name: 'Grammar, Literary Devices & Reading Skills',
      icon: '📖',
      stage_group: 'Stages 5 & 7',
      description: 'Parts of speech, verb tenses, similes, metaphors, and reading inference.',
    },
    {
      id: 'top-demo-arabic',
      subject_id: 'sub-arabic',
      name: 'النحو والإعراب والبلاغة العربية',
      icon: '🌙',
      stage_group: 'المرحلتان الخامسة والسابعة',
      description: 'الجملة الاسمية والفعلية، المبتدأ والخبر، الجموع، والأساليب البلاغية.',
    },
    {
      id: 'top-demo-math',
      subject_id: 'sub-math',
      name: 'Fractions, Linear Equations & Triangle Geometry',
      icon: '📐',
      stage_group: 'Stages 5 & 7',
      description: 'Equivalent fractions, solving equations, area/perimeter, and angle sums.',
    },
    {
      id: 'top-demo-science',
      subject_id: 'sub-science',
      name: 'Cells, Photosynthesis & States of Matter',
      icon: '🔬',
      stage_group: 'Stages 5 & 7',
      description: 'Plant & animal cell organelles, photosynthesis, particle theory, and mixtures.',
    },
    {
      id: 'top-demo-islamic',
      subject_id: 'sub-islamic',
      name: 'أركان الإسلام والعبادات والأخلاق النبوية',
      icon: '🕌',
      stage_group: 'المرحلتان الخامسة والسابعة',
      description: 'أركان الإسلام الخمسة، الصدق والأمانة، والعبادات اليومية.',
    },
    {
      id: 'top-demo-christian',
      subject_id: 'sub-christian',
      name: 'المحبة والتسامح وأمثال الكتاب المقدس',
      icon: '✝️',
      stage_group: 'المرحلتان الخامسة والسابعة',
      description: 'وصية المحبة، مثل السامري الصالح، وقيم العطاء والتسامح والتواضع.',
    },
    {
      id: 'top-demo-social-ar',
      subject_id: 'sub-social-ar',
      name: 'جغرافية مصر والوطن العربي والحضارة القديمة',
      icon: '🗺️',
      stage_group: 'المرحلتان الخامسة والسابعة',
      description: 'نهر النيل، قناة السويس، القارات والمناخ، والحضارة المصرية القديمة.',
    },
    {
      id: 'top-demo-french',
      subject_id: 'sub-french',
      name: 'Verbes Être & Avoir, Salutations & Vocabulaire',
      icon: '🥐',
      stage_group: 'Stages 5 & 7',
      description: 'Conjugaison au présent, articles définis, famille et vie scolaire.',
    },
    {
      id: 'top-demo-german',
      subject_id: 'sub-german',
      name: 'Artikel (der/die/das), Begrüßung & Schulalltag',
      icon: '🥨',
      stage_group: 'Stages 5 & 7',
      description: 'Bestimmte Artikel, Verben im Präsens, Zahlen und Alltagssätze.',
    },
  ];
  db.topics.push(...demoTopics);

  // 8. Add 36 Realistic Questions (4 per subject across all 9 subjects, owned by Demo teachers for 100% isolation)
  const demoQuestions: StoredDatabase['questions'] = [
    // --- ENGLISH (4) ---
    {
      id: 'q-demo-eng-1',
      topic_id: 'top-demo-english',
      title: 'Which underlined word in the diagram shows a VERB (action word)?',
      stage: 'Primary Stage 5',
      target_year_group: 'Primary Stage 5',
      image_url: '/diagrams/demo_english.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['quickly', 'ran', 'red', 'library'],
      standards: ['5Rg.01'],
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
      target_year_group: 'Primary Stage 5',
      image_url: '/diagrams/demo_english.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'short',
      standards: ['5Wg.04'],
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
      target_year_group: 'Lower Secondary Stage 7',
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
      standards: ['7Ra.02'],
      answer_groups: [{ values: ['matched'] }],
      created_by: 'usr-demo-teacher-lang',
      created_by_name: 'Claire Dubois',
      created_at: now,
    },
    {
      id: 'q-demo-eng-4',
      topic_id: 'top-demo-english',
      title: 'Choose the sentence that uses a subordinate clause correctly.',
      stage: 'Lower Secondary Stage 7',
      target_year_group: 'Lower Secondary Stage 7',
      image_url: '/diagrams/demo_english.svg',
      points: 15,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: [
        'Although it was raining, the students finished the outdoor science walk.',
        'Although it was raining. The students finished the walk.',
        'Finished the students although raining.',
        'Because rain outdoor science walk.',
      ],
      standards: ['7Wg.02'],
      answer_groups: [{ values: ['Although it was raining, the students finished the outdoor science walk.'] }],
      created_by: 'usr-demo-teacher-german',
      created_by_name: 'Lukas Weber',
      created_at: now,
    },

    // --- ARABIC (4) ---
    {
      id: 'q-demo-ar-1',
      topic_id: 'top-demo-arabic',
      title: 'في الجملة الاسمية «الشمسُ مشرقةٌ»، ما إعراب كلمة (مشرقةٌ)؟',
      stage: 'Primary Stage 5',
      target_year_group: 'Primary Stage 5',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['مبتدأ مرفوع', 'خبر مرفوع', 'فاعل مرفوع', 'مفعول به منصوب'],
      standards: ['AR-5.1'],
      answer_groups: [{ values: ['خبر مرفوع'] }],
      created_by: 'usr-demo-teacher-arabic',
      created_by_name: 'Ahmed Elsayed',
      created_at: now,
    },
    {
      id: 'q-demo-ar-2',
      topic_id: 'top-demo-arabic',
      title: 'اكتب جمع التكسير الصحيح لكلمة (كتاب):',
      stage: 'Primary Stage 5',
      target_year_group: 'Primary Stage 5',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'short',
      standards: ['AR-5.2'],
      answer_groups: [{ values: ['كتب', 'الكتب'], prompt: 'الجمع' }],
      created_by: 'usr-demo-teacher-arabic',
      created_by_name: 'Ahmed Elsayed',
      created_at: now,
    },
    {
      id: 'q-demo-ar-3',
      topic_id: 'top-demo-arabic',
      title: 'طابق كل كلمة بنوعها الصحيح في اللغة العربية:',
      stage: 'Lower Secondary Stage 7',
      target_year_group: 'Lower Secondary Stage 7',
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
      standards: ['AR-7.1'],
      answer_groups: [{ values: ['matched'] }],
      created_by: 'usr-demo-teacher-arabic',
      created_by_name: 'Ahmed Elsayed',
      created_at: now,
    },
    {
      id: 'q-demo-ar-4',
      topic_id: 'top-demo-arabic',
      title: 'في جملة «قرأَ الطالبُ القصةَ باهتمامٍ»، ما إعراب كلمة (القصةَ)؟',
      stage: 'Lower Secondary Stage 7',
      target_year_group: 'Lower Secondary Stage 7',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 15,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['فاعل مرفوع', 'مفعول به منصوب', 'اسم مجرور', 'مبتدأ مرفوع'],
      standards: ['AR-7.2'],
      answer_groups: [{ values: ['مفعول به منصوب'] }],
      created_by: 'usr-demo-teacher-arabic',
      created_by_name: 'Ahmed Elsayed',
      created_at: now,
    },

    // --- MATHEMATICS (4) ---
    {
      id: 'q-demo-math-1',
      topic_id: 'top-demo-math',
      title: 'Solve the balance equation shown: if 2x + 4 = 28, what is x?',
      stage: 'Lower Secondary Stage 7',
      target_year_group: 'Lower Secondary Stage 7',
      image_url: '/diagrams/algebra_balance.svg',
      points: 15,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'short',
      standards: ['7Ae.01'],
      answer_groups: [{ values: ['12', 'x=12', 'x = 12'], prompt: 'Value of x' }],
      created_by: 'usr-demo-teacher-math',
      created_by_name: 'Karim Farouk',
      created_at: now,
    },
    {
      id: 'q-demo-math-2',
      topic_id: 'top-demo-math',
      title: 'What fraction of the 12-square grid is shaded?',
      stage: 'Primary Stage 5',
      target_year_group: 'Primary Stage 5',
      image_url: '/src/assets/images/math_fractions_grid_1796152403051.jpg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['5/12', '7/12', '1/3', '3/4'],
      standards: ['5Nf.01'],
      answer_groups: [{ values: ['5/12'] }],
      created_by: 'usr-demo-teacher-math',
      created_by_name: 'Karim Farouk',
      created_at: now,
    },
    {
      id: 'q-demo-math-3',
      topic_id: 'top-demo-math',
      title: 'In triangle ABC, two angles are 75° and 45°. Find the third angle x.',
      stage: 'Primary Stage 5',
      target_year_group: 'Primary Stage 5',
      image_url: '/src/assets/images/math_angles_triangle_1796152402628.jpg',
      points: 15,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'short',
      standards: ['5Gg.02'],
      answer_groups: [{ values: ['60', '60°'], prompt: 'Missing angle in degrees' }],
      created_by: 'usr-demo-teacher-math',
      created_by_name: 'Karim Farouk',
      created_at: now,
    },
    {
      id: 'q-demo-math-4',
      topic_id: 'top-demo-math',
      title: 'A rectangle has length 9 cm and width 4 cm. What is its perimeter in cm?',
      stage: 'Primary Stage 5',
      target_year_group: 'Primary Stage 5',
      image_url: '/diagrams/algebra_balance.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'short',
      standards: ['5Gg.03'],
      answer_groups: [{ values: ['26', '26 cm', '26cm'], prompt: 'Perimeter (cm)' }],
      created_by: 'usr-demo-teacher-math',
      created_by_name: 'Karim Farouk',
      created_at: now,
    },

    // --- SCIENCE (4) ---
    {
      id: 'q-demo-sci-1',
      topic_id: 'top-demo-science',
      title: 'Which organelle in a plant cell carries out photosynthesis using sunlight?',
      stage: 'Primary Stage 5',
      target_year_group: 'Primary Stage 5',
      image_url: '/diagrams/demo_science.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['Chloroplast', 'Vacuole', 'Nucleus', 'Cell membrane'],
      standards: ['5Bs.01'],
      answer_groups: [{ values: ['Chloroplast'] }],
      created_by: 'usr-demo-teacher-science',
      created_by_name: 'Dr. Hoda Salem',
      created_at: now,
    },
    {
      id: 'q-demo-sci-2',
      topic_id: 'top-demo-science',
      title: 'What gas do plants release into the air during photosynthesis?',
      stage: 'Primary Stage 5',
      target_year_group: 'Primary Stage 5',
      image_url: '/diagrams/demo_science.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'short',
      standards: ['5Bs.02'],
      answer_groups: [{ values: ['oxygen', 'o2', 'الأكسجين'], prompt: 'Gas name' }],
      created_by: 'usr-demo-teacher-science',
      created_by_name: 'Dr. Hoda Salem',
      created_at: now,
    },
    {
      id: 'q-demo-sci-3',
      topic_id: 'top-demo-science',
      title: 'Explain briefly why solids keep a fixed shape while liquids take the shape of their container.',
      stage: 'Lower Secondary Stage 7',
      target_year_group: 'Lower Secondary Stage 7',
      image_url: '/diagrams/demo_science.svg',
      points: 15,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'explanation',
      standards: ['7Cp.02'],
      answer_groups: [
        {
          values: [
            'Particles in a solid are tightly packed in fixed positions and vibrate, whereas particles in a liquid can slide past each other.',
          ],
          prompt: 'Particle arrangement explanation',
        },
      ],
      created_by: 'usr-demo-teacher-science',
      created_by_name: 'Dr. Hoda Salem',
      created_at: now,
    },
    {
      id: 'q-demo-sci-4',
      topic_id: 'top-demo-science',
      title: 'Which organelle acts as the control center of both plant and animal cells?',
      stage: 'Lower Secondary Stage 7',
      target_year_group: 'Lower Secondary Stage 7',
      image_url: '/diagrams/demo_science.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['Nucleus', 'Cell wall', 'Chloroplast', 'Cytoplasm'],
      standards: ['7Bs.01'],
      answer_groups: [{ values: ['Nucleus'] }],
      created_by: 'usr-demo-teacher-science',
      created_by_name: 'Dr. Hoda Salem',
      created_at: now,
    },

    // --- ISLAMIC RELIGION IN ARABIC (4) ---
    {
      id: 'q-demo-isl-1',
      topic_id: 'top-demo-islamic',
      title: 'كم عدد أركان الإسلام التي بُني عليها الإسلام؟',
      stage: 'Primary Stage 5',
      target_year_group: 'Primary Stage 5',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['أربعة أركان', 'خمسة أركان', 'ستة أركان', 'ثلاثة أركان'],
      answer_groups: [{ values: ['خمسة أركان'] }],
      created_by: 'usr-demo-teacher-islamic',
      created_by_name: 'Mahmoud Nassar',
      created_at: now,
    },
    {
      id: 'q-demo-isl-2',
      topic_id: 'top-demo-islamic',
      title: 'ما أول ركن من أركان الإسلام الخمسة؟',
      stage: 'Primary Stage 5',
      target_year_group: 'Primary Stage 5',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'short',
      answer_groups: [{ values: ['الشهادتان', 'شهادة أن لا إله إلا الله وأن محمدا رسول الله'], prompt: 'الركن الأول' }],
      created_by: 'usr-demo-teacher-islamic',
      created_by_name: 'Mahmoud Nassar',
      created_at: now,
    },
    {
      id: 'q-demo-isl-3',
      topic_id: 'top-demo-islamic',
      title: 'طابق كل عبادة بوقتها أو حكمها الصحيح:',
      stage: 'Lower Secondary Stage 7',
      target_year_group: 'Lower Secondary Stage 7',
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
      created_by: 'usr-demo-teacher-islamic',
      created_by_name: 'Mahmoud Nassar',
      created_at: now,
    },
    {
      id: 'q-demo-isl-4',
      topic_id: 'top-demo-islamic',
      title: 'بمَ كان يُلقَّب النبي محمد ﷺ قبل البعثة لحُسن خُلقه؟',
      stage: 'Lower Secondary Stage 7',
      target_year_group: 'Lower Secondary Stage 7',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['الصادق الأمين', 'ذو النورين', 'الفاروق', 'سيف الله'],
      answer_groups: [{ values: ['الصادق الأمين'] }],
      created_by: 'usr-demo-teacher-islamic',
      created_by_name: 'Mahmoud Nassar',
      created_at: now,
    },

    // --- CHRISTIAN RELIGION IN ARABIC (4) ---
    {
      id: 'q-demo-chr-1',
      topic_id: 'top-demo-christian',
      title: 'ما القيمة الأخلاقية الأساسية التي يعلّمنا إياها مثل «السامري الصالح»؟',
      stage: 'Primary Stage 5',
      target_year_group: 'Primary Stage 5',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['محبة القريب ومساعدة المحتاج', 'الابتعاد عن الآخرين', 'جمع المال فقط', 'الانتقام من المخطئ'],
      answer_groups: [{ values: ['محبة القريب ومساعدة المحتاج'] }],
      created_by: 'usr-demo-teacher-christian',
      created_by_name: 'Mina Gerges',
      created_at: now,
    },
    {
      id: 'q-demo-chr-2',
      topic_id: 'top-demo-christian',
      title: 'أكمل الآية الذهبية: «اللهُ ......» (رسالة يوحنا الأولى ٤: ٨)',
      stage: 'Primary Stage 5',
      target_year_group: 'Primary Stage 5',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'short',
      answer_groups: [{ values: ['محبة', 'محبه'], prompt: 'الكلمة الناقصة' }],
      created_by: 'usr-demo-teacher-christian',
      created_by_name: 'Mina Gerges',
      created_at: now,
    },
    {
      id: 'q-demo-chr-3',
      topic_id: 'top-demo-christian',
      title: 'طابق كل فضيلة مسيحية بمعناها التطبيقي في الحياة اليومية:',
      stage: 'Lower Secondary Stage 7',
      target_year_group: 'Lower Secondary Stage 7',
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
      created_by: 'usr-demo-teacher-christian',
      created_by_name: 'Mina Gerges',
      created_at: now,
    },
    {
      id: 'q-demo-chr-4',
      topic_id: 'top-demo-christian',
      title: 'في أي مدينة وُلد السيد المسيح بحسب الإنجيل؟',
      stage: 'Lower Secondary Stage 7',
      target_year_group: 'Lower Secondary Stage 7',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['بيت لحم', 'الإسكندرية', 'دمشق', 'روما'],
      answer_groups: [{ values: ['بيت لحم'] }],
      created_by: 'usr-demo-teacher-christian',
      created_by_name: 'Mina Gerges',
      created_at: now,
    },

    // --- SOCIAL STUDIES IN ARABIC (4) ---
    {
      id: 'q-demo-soc-1',
      topic_id: 'top-demo-social-ar',
      title: 'ما أطول أنهار العالم والذي يمر عبر مصر والسودان؟',
      stage: 'Primary Stage 5',
      target_year_group: 'Primary Stage 5',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['نهر النيل', 'نهر الفرات', 'نهر الأمازون', 'نهر دجلة'],
      answer_groups: [{ values: ['نهر النيل'] }],
      created_by: 'usr-demo-teacher-social',
      created_by_name: 'Dina Abdelrahman',
      created_at: now,
    },
    {
      id: 'q-demo-soc-2',
      topic_id: 'top-demo-social-ar',
      title: 'ما القارة التي تقع فيها جمهورية مصر العربية وتُعد من قارات العالم القديم؟',
      stage: 'Primary Stage 5',
      target_year_group: 'Primary Stage 5',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'short',
      answer_groups: [{ values: ['أفريقيا', 'افريقيا', 'قارة أفريقيا'], prompt: 'اسم القارة' }],
      created_by: 'usr-demo-teacher-social',
      created_by_name: 'Dina Abdelrahman',
      created_at: now,
    },
    {
      id: 'q-demo-soc-3',
      topic_id: 'top-demo-social-ar',
      title: 'طابق كل معلم جغرافي أو تاريخي بموقعه أو وصفه الصحيح:',
      stage: 'Lower Secondary Stage 7',
      target_year_group: 'Lower Secondary Stage 7',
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
      created_by: 'usr-demo-teacher-social',
      created_by_name: 'Dina Abdelrahman',
      created_at: now,
    },
    {
      id: 'q-demo-soc-4',
      topic_id: 'top-demo-social-ar',
      title: 'ما اسم الملك الذي وحّد مملكتي الشمال والجنوب في مصر القديمة عام ٣٢٠٠ ق.م؟',
      stage: 'Lower Secondary Stage 7',
      target_year_group: 'Lower Secondary Stage 7',
      image_url: '/diagrams/demo_arabic_subjects.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['الملك مينا (نعرمر)', 'الملك خوفو', 'الملك رمسيس الثاني', 'الملك أحمس'],
      answer_groups: [{ values: ['الملك مينا (نعرمر)'] }],
      created_by: 'usr-demo-teacher-social',
      created_by_name: 'Dina Abdelrahman',
      created_at: now,
    },

    // --- FRENCH (4) ---
    {
      id: 'q-demo-fr-1',
      topic_id: 'top-demo-french',
      title: 'Choisis la bonne forme du verbe « être » : Nous ____ élèves à l’école.',
      stage: 'Primary Stage 5',
      target_year_group: 'Primary Stage 5',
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
      target_year_group: 'Primary Stage 5',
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
      target_year_group: 'Lower Secondary Stage 7',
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
    {
      id: 'q-demo-fr-4',
      topic_id: 'top-demo-french',
      title: 'Complète avec le verbe « avoir » : J’____ deux cahiers dans mon sac.',
      stage: 'Lower Secondary Stage 7',
      target_year_group: 'Lower Secondary Stage 7',
      image_url: '/diagrams/demo_languages.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['ai', 'as', 'a', 'avons'],
      answer_groups: [{ values: ['ai'] }],
      created_by: 'usr-demo-teacher-lang',
      created_by_name: 'Claire Dubois',
      created_at: now,
    },

    // --- GERMAN (4) ---
    {
      id: 'q-demo-de-1',
      topic_id: 'top-demo-german',
      title: 'Welcher Artikel passt zu „Buch“ (das / der / die)?',
      stage: 'Primary Stage 5',
      target_year_group: 'Primary Stage 5',
      image_url: '/diagrams/demo_languages.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['das', 'der', 'die', 'den'],
      answer_groups: [{ values: ['das'] }],
      created_by: 'usr-demo-teacher-german',
      created_by_name: 'Lukas Weber',
      created_at: now,
    },
    {
      id: 'q-demo-de-2',
      topic_id: 'top-demo-german',
      title: 'Wie sagt man „Thank you“ auf Deutsch?',
      stage: 'Primary Stage 5',
      target_year_group: 'Primary Stage 5',
      image_url: '/diagrams/demo_languages.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'short',
      answer_groups: [{ values: ['danke', 'danke schön', 'vielen dank'], prompt: 'Antwort auf Deutsch' }],
      created_by: 'usr-demo-teacher-german',
      created_by_name: 'Lukas Weber',
      created_at: now,
    },
    {
      id: 'q-demo-de-3',
      topic_id: 'top-demo-german',
      title: 'Ordne jedes deutsche Wort der richtigen englischen Bedeutung zu:',
      stage: 'Lower Secondary Stage 7',
      target_year_group: 'Lower Secondary Stage 7',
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
      created_by: 'usr-demo-teacher-german',
      created_by_name: 'Lukas Weber',
      created_at: now,
    },
    {
      id: 'q-demo-de-4',
      topic_id: 'top-demo-german',
      title: 'Ergänze das Verb „sein“: Wir ____ in der Klasse 7A.',
      stage: 'Lower Secondary Stage 7',
      target_year_group: 'Lower Secondary Stage 7',
      image_url: '/diagrams/demo_languages.svg',
      points: 10,
      require_multi: false,
      image_width_cm: null,
      answer_mode: 'mcq',
      mcq_options: ['sind', 'bist', 'ist', 'seid'],
      answer_groups: [{ values: ['sind'] }],
      created_by: 'usr-demo-teacher-german',
      created_by_name: 'Lukas Weber',
      created_at: now,
    },
  ];
  db.questions.push(...demoQuestions);

  // 9. Assign Demo Questions by Year Group so all 4 Demo Classes (5A, 5B, 7A, 7B) see their stage's questions cleanly
  demoQuestions.forEach((q, idx) => {
    const yg = q.stage.includes('Stage 7') ? 'Lower Secondary Stage 7' : 'Primary Stage 5';
    db.question_assignments.push({
      id: `qa-demo-${idx + 1}`,
      question_id: q.id,
      teacher_id: q.created_by || 'usr-demo-teacher-math',
      scope: 'year_group',
      class_id: null,
      year_group: yg,
      student_ids: [],
      assigned_at: now,
      updated_at: now,
    });
  });

  // 10. Realistic Practice Attempts across all 12 students & all 9 subjects (mix of correct & wrong for real analytics!)
  const attemptSeeds: Array<[string, string, string, boolean, number, number]> = [
    ['usr-demo-stu-1', 'q-demo-math-2', '5/12', true, 10, 48],
    ['usr-demo-stu-1', 'q-demo-math-3', '60', true, 15, 36],
    ['usr-demo-stu-1', 'q-demo-sci-1', 'Chloroplast', true, 10, 24],
    ['usr-demo-stu-1', 'q-demo-ar-1', 'خبر مرفوع', true, 10, 18],
    ['usr-demo-stu-1', 'q-demo-eng-1', 'ran', true, 10, 10],
    ['usr-demo-stu-2', 'q-demo-math-2', '5/12', true, 10, 50],
    ['usr-demo-stu-2', 'q-demo-math-3', '60', true, 15, 42],
    ['usr-demo-stu-2', 'q-demo-sci-1', 'Chloroplast', true, 10, 30],
    ['usr-demo-stu-2', 'q-demo-eng-2', 'wrote', true, 10, 20],
    ['usr-demo-stu-2', 'q-demo-fr-1', 'sommes', true, 10, 12],
    ['usr-demo-stu-2', 'q-demo-soc-1', 'نهر النيل', true, 10, 5],
    ['usr-demo-stu-3', 'q-demo-math-2', '7/12', false, 0, 40],
    ['usr-demo-stu-3', 'q-demo-math-3', '55', false, 0, 28],
    ['usr-demo-stu-3', 'q-demo-sci-1', 'Chloroplast', true, 10, 15],
    ['usr-demo-stu-3', 'q-demo-isl-1', 'خمسة أركان', true, 10, 6],
    ['usr-demo-stu-4', 'q-demo-ar-1', 'خبر مرفوع', true, 10, 35],
    ['usr-demo-stu-4', 'q-demo-ar-2', 'كتب', true, 10, 22],
    ['usr-demo-stu-4', 'q-demo-soc-1', 'نهر النيل', true, 10, 14],
    ['usr-demo-stu-4', 'q-demo-sci-2', 'oxygen', true, 10, 8],
    ['usr-demo-stu-5', 'q-demo-math-2', '5/12', true, 10, 30],
    ['usr-demo-stu-5', 'q-demo-eng-1', 'quickly', false, 0, 25],
    ['usr-demo-stu-5', 'q-demo-eng-1', 'ran', true, 10, 16],
    ['usr-demo-stu-5', 'q-demo-de-1', 'das', true, 10, 7],
    ['usr-demo-stu-6', 'q-demo-eng-1', 'ran', true, 10, 32],
    ['usr-demo-stu-6', 'q-demo-fr-2', 'bonjour', true, 10, 19],
    ['usr-demo-stu-6', 'q-demo-sci-1', 'Chloroplast', true, 10, 9],
    ['usr-demo-stu-7', 'q-demo-math-1', '12', true, 15, 45],
    ['usr-demo-stu-7', 'q-demo-sci-4', 'Nucleus', true, 10, 34],
    ['usr-demo-stu-7', 'q-demo-ar-4', 'مفعول به منصوب', true, 15, 20],
    ['usr-demo-stu-7', 'q-demo-de-4', 'sind', true, 10, 8],
    ['usr-demo-stu-8', 'q-demo-fr-4', 'ai', true, 10, 38],
    ['usr-demo-stu-8', 'q-demo-de-4', 'sind', true, 10, 26],
    ['usr-demo-stu-8', 'q-demo-eng-4', 'Although it was raining, the students finished the outdoor science walk.', true, 15, 11],
    ['usr-demo-stu-9', 'q-demo-math-1', '10', false, 0, 36],
    ['usr-demo-stu-9', 'q-demo-sci-4', 'Cytoplasm', false, 0, 24],
    ['usr-demo-stu-9', 'q-demo-isl-4', 'الصادق الأمين', true, 10, 10],
    ['usr-demo-stu-10', 'q-demo-math-1', '12', true, 15, 44],
    ['usr-demo-stu-10', 'q-demo-sci-4', 'Nucleus', true, 10, 29],
    ['usr-demo-stu-10', 'q-demo-soc-4', 'الملك مينا (نعرمر)', true, 10, 15],
    ['usr-demo-stu-11', 'q-demo-sci-4', 'Nucleus', true, 10, 31],
    ['usr-demo-stu-11', 'q-demo-de-4', 'sind', true, 10, 18],
    ['usr-demo-stu-11', 'q-demo-math-1', '14', false, 0, 9],
    ['usr-demo-stu-12', 'q-demo-ar-4', 'مفعول به منصوب', true, 15, 33],
    ['usr-demo-stu-12', 'q-demo-chr-4', 'بيت لحم', true, 10, 21],
    ['usr-demo-stu-12', 'q-demo-soc-4', 'الملك مينا (نعرمر)', true, 10, 7],
  ];
  attemptSeeds.forEach(([student_id, question_id, answer, is_correct, points_awarded, hrsAgo], idx) => {
    db.attempts.push({
      id: `attp-demo-${idx + 1}`,
      student_id,
      question_id,
      answer,
      is_correct,
      points_awarded,
      created_at: isoTimestampHoursAgo(hrsAgo),
    });
  });

  // 11. Four Realistic Published Online Quizzes + Marks + Submissions
  db.quizzes.push(
    {
      id: 'qz-demo-math-s5',
      teacher_id: 'usr-demo-teacher-math',
      school_id: DEMO_SCHOOL_ID,
      title: 'Stage 5 Unit Checkup: Fractions & Triangle Angles',
      description: '30-mark diagnostic quiz covering equivalent fractions, angle sum of triangles, and perimeter.',
      max_mark: 30,
      quiz_date: isoDateDaysAgo(2),
      assignment_scope: 'year_group',
      target_year_group: 'Primary Stage 5',
      topic_id: 'top-demo-math',
      published: true,
      time_limit_min: 20,
      anti_cheat_enabled: true,
      max_tab_switches: 3,
      questions: [
        {
          id: 'qzq-demo-m1',
          prompt: 'Which fraction is equivalent to 5/12 when doubled (numerator & denominator × 2)?',
          answer_mode: 'mcq',
          points: 10,
          mcq_options: ['10/24', '10/12', '5/24', '7/14'],
          correct_answer: '10/24',
          standards: ['5Nf.01'],
        },
        {
          id: 'qzq-demo-m2',
          prompt: 'In triangle ABC, two angles measure 75° and 45°. Enter the third angle in degrees.',
          answer_mode: 'short',
          points: 10,
          correct_answer: '60',
          standards: ['5Gg.02'],
        },
        {
          id: 'qzq-demo-m3',
          prompt: 'A rectangle is 9 cm long and 4 cm wide. What is its perimeter in cm?',
          answer_mode: 'short',
          points: 10,
          correct_answer: '26',
          standards: ['5Gg.03'],
        },
      ],
      created_at: isoTimestampHoursAgo(52),
    },
    {
      id: 'qz-demo-ar-s5',
      teacher_id: 'usr-demo-teacher-arabic',
      school_id: DEMO_SCHOOL_ID,
      title: 'اختبار الوحدة الأولى: الجملة الاسمية والدراسات',
      description: 'تقييم قصير من ٢٠ درجة في قواعد النحو العربي وجغرافية مصر.',
      max_mark: 20,
      quiz_date: isoDateDaysAgo(1),
      assignment_scope: 'year_group',
      target_year_group: 'Primary Stage 5',
      topic_id: 'top-demo-arabic',
      published: true,
      time_limit_min: 15,
      anti_cheat_enabled: false,
      questions: [
        {
          id: 'qzq-demo-a1',
          prompt: 'ما جمع التكسير الصحيح لكلمة (كتاب)؟',
          answer_mode: 'short',
          points: 10,
          correct_answer: 'كتب',
          standards: ['AR-5.2'],
        },
        {
          id: 'qzq-demo-a2',
          prompt: 'ما أطول أنهار العالم ويمر عبر مصر؟',
          answer_mode: 'mcq',
          points: 10,
          mcq_options: ['نهر النيل', 'نهر الفرات', 'نهر دجلة', 'نهر الأمازون'],
          correct_answer: 'نهر النيل',
          standards: ['SOC-5.1'],
        },
      ],
      created_at: isoTimestampHoursAgo(30),
    },
    {
      id: 'qz-demo-sci-s7',
      teacher_id: 'usr-demo-teacher-science',
      school_id: DEMO_SCHOOL_ID,
      title: 'Stage 7 Science Quiz: Cell Organelles & Particle Theory',
      description: '30-mark interactive checkpoint on eukaryotic cell structure and states of matter.',
      max_mark: 30,
      quiz_date: isoDateDaysAgo(1),
      assignment_scope: 'year_group',
      target_year_group: 'Lower Secondary Stage 7',
      topic_id: 'top-demo-science',
      published: true,
      time_limit_min: 20,
      anti_cheat_enabled: true,
      max_tab_switches: 3,
      questions: [
        {
          id: 'qzq-demo-s1',
          prompt: 'Which organelle performs photosynthesis in plant cells?',
          answer_mode: 'mcq',
          points: 10,
          mcq_options: ['Chloroplast', 'Nucleus', 'Mitochondria', 'Ribosome'],
          correct_answer: 'Chloroplast',
          standards: ['7Bs.01'],
        },
        {
          id: 'qzq-demo-s2',
          prompt: 'Which organelle controls cell activities and stores genetic material?',
          answer_mode: 'mcq',
          points: 10,
          mcq_options: ['Nucleus', 'Vacuole', 'Cell wall', 'Chloroplast'],
          correct_answer: 'Nucleus',
          standards: ['7Bs.01'],
        },
        {
          id: 'qzq-demo-s3',
          prompt: 'What gas is released by green plants during photosynthesis?',
          answer_mode: 'short',
          points: 10,
          correct_answer: 'Oxygen',
          standards: ['7Bs.02'],
        },
      ],
      created_at: isoTimestampHoursAgo(26),
    },
    {
      id: 'qz-demo-lang-s7',
      teacher_id: 'usr-demo-teacher-lang',
      school_id: DEMO_SCHOOL_ID,
      title: 'Stage 7 World Languages Checkup (English · French · German)',
      description: '20-mark multi-language review quiz covering clauses, être/avoir, and German articles.',
      max_mark: 20,
      quiz_date: today,
      assignment_scope: 'year_group',
      target_year_group: 'Lower Secondary Stage 7',
      topic_id: 'top-demo-english',
      published: true,
      time_limit_min: 15,
      anti_cheat_enabled: false,
      questions: [
        {
          id: 'qzq-demo-l1',
          prompt: 'Choose the correct French verb form: Nous ____ élèves.',
          answer_mode: 'mcq',
          points: 10,
          mcq_options: ['sommes', 'êtes', 'suis', 'sont'],
          correct_answer: 'sommes',
        },
        {
          id: 'qzq-demo-l2',
          prompt: 'Choose the correct German article for „Buch“:',
          answer_mode: 'mcq',
          points: 10,
          mcq_options: ['das', 'der', 'die', 'den'],
          correct_answer: 'das',
        },
      ],
      created_at: isoTimestampHoursAgo(8),
    },
  );

  // Realistic quiz marks across all 12 students
  const quizMarkSeeds: Array<[string, string, number, string]> = [
    // Stage 5 Math (/30)
    ['qz-demo-math-s5', 'usr-demo-stu-1', 27, 'Strong geometry reasoning; double-check fraction steps.'],
    ['qz-demo-math-s5', 'usr-demo-stu-2', 30, 'Full mark — outstanding mastery across all standards!'],
    ['qz-demo-math-s5', 'usr-demo-stu-3', 15, 'Needs extra guided practice on equivalent fractions.'],
    ['qz-demo-math-s5', 'usr-demo-stu-4', 26, 'Very solid work on perimeter and angles.'],
    ['qz-demo-math-s5', 'usr-demo-stu-5', 22, 'Clear improvement since last week!'],
    ['qz-demo-math-s5', 'usr-demo-stu-6', 25, 'Accurate calculations and neat steps.'],
    // Stage 5 Arabic (/20)
    ['qz-demo-ar-s5', 'usr-demo-stu-1', 18, 'ممتاز في الإعراب والقراءة.'],
    ['qz-demo-ar-s5', 'usr-demo-stu-2', 20, 'درجة كاملة وتعبير رائع.'],
    ['qz-demo-ar-s5', 'usr-demo-stu-3', 13, 'يحتاج مراجعة جمع التكسير.'],
    ['qz-demo-ar-s5', 'usr-demo-stu-4', 20, 'تفوق ملحوظ في النحو والدراسات.'],
    ['qz-demo-ar-s5', 'usr-demo-stu-5', 16, 'جيد جداً ومشاركة نشطة.'],
    ['qz-demo-ar-s5', 'usr-demo-stu-6', 17, 'مستوى ثابت ومميز.'],
    // Stage 7 Science (/30)
    ['qz-demo-sci-s7', 'usr-demo-stu-7', 30, 'Full mark — exemplary lab explanations.'],
    ['qz-demo-sci-s7', 'usr-demo-stu-8', 26, 'Great accuracy on organelles.'],
    ['qz-demo-sci-s7', 'usr-demo-stu-9', 14, 'Needs review of cell functions before midterms.'],
    ['qz-demo-sci-s7', 'usr-demo-stu-10', 29, 'Near-perfect scientific vocabulary.'],
    ['qz-demo-sci-s7', 'usr-demo-stu-11', 24, 'Strong lab understanding.'],
    ['qz-demo-sci-s7', 'usr-demo-stu-12', 25, 'Consistent effort and clear answers.'],
    // Stage 7 Languages (/20)
    ['qz-demo-lang-s7', 'usr-demo-stu-7', 19, 'Excellent command of French and German basics.'],
    ['qz-demo-lang-s7', 'usr-demo-stu-8', 20, 'Top score in World Languages!'],
    ['qz-demo-lang-s7', 'usr-demo-stu-9', 11, 'Review German articles (der/die/das).'],
    ['qz-demo-lang-s7', 'usr-demo-stu-10', 18, 'Very well done.'],
    ['qz-demo-lang-s7', 'usr-demo-stu-11', 17, 'Strong German grammar.'],
    ['qz-demo-lang-s7', 'usr-demo-stu-12', 16, 'Good progress in French verbs.'],
  ];
  quizMarkSeeds.forEach(([quiz_id, student_id, mark, note], idx) => {
    db.quiz_marks.push({
      id: `qzm-demo-${idx + 1}`,
      quiz_id,
      student_id,
      mark,
      note,
      updated_at: isoTimestampHoursAgo(4 + idx),
    });
  });

  // Sample online quiz submissions for Stage 5 Math & Stage 7 Science
  db.quiz_submissions.push(
    {
      id: 'qzs-demo-1',
      quiz_id: 'qz-demo-math-s5',
      student_id: 'usr-demo-stu-2',
      answers: [
        { question_id: 'qzq-demo-m1', answer: '10/24', is_correct: true, points_awarded: 10, max_points: 10 },
        { question_id: 'qzq-demo-m2', answer: '60', is_correct: true, points_awarded: 10, max_points: 10 },
        { question_id: 'qzq-demo-m3', answer: '26', is_correct: true, points_awarded: 10, max_points: 10 },
      ],
      total_score: 30,
      max_mark: 30,
      integrity_summary: {
        tab_switches: 0,
        window_blurs: 0,
        copy_attempts: 0,
        paste_attempts: 0,
        shortcut_attempts: 0,
        right_clicks: 0,
        total_flags: 0,
        auto_locked: false,
        events: [],
      },
      submitted_at: isoTimestampHoursAgo(40),
    },
    {
      id: 'qzs-demo-2',
      quiz_id: 'qz-demo-sci-s7',
      student_id: 'usr-demo-stu-7',
      answers: [
        { question_id: 'qzq-demo-s1', answer: 'Chloroplast', is_correct: true, points_awarded: 10, max_points: 10 },
        { question_id: 'qzq-demo-s2', answer: 'Nucleus', is_correct: true, points_awarded: 10, max_points: 10 },
        { question_id: 'qzq-demo-s3', answer: 'Oxygen', is_correct: true, points_awarded: 10, max_points: 10 },
      ],
      total_score: 30,
      max_mark: 30,
      integrity_summary: {
        tab_switches: 0,
        window_blurs: 0,
        copy_attempts: 0,
        paste_attempts: 0,
        shortcut_attempts: 0,
        right_clicks: 0,
        total_flags: 0,
        auto_locked: false,
        events: [],
      },
      submitted_at: isoTimestampHoursAgo(20),
    },
  );

  // 12. Multi-Paper Standards Assessments for Data Analysis & Standards Mastery charts!
  db.standard_assessments = db.standard_assessments || [];
  db.standard_assessments.push(
    {
      id: 'sa-demo-math-midterm',
      teacher_id: 'usr-demo-teacher-math',
      school_id: DEMO_SCHOOL_ID,
      title: 'Cambridge Stage 5 Mathematics — Term 1 Checkpoint',
      subject_id: 'sub-math',
      class_id: 'cls-demo-5a',
      assessment_date: isoDateDaysAgo(3),
      papers: [
        { id: 'p-demo-1', name: 'Paper 1 (Non-Calculator)' },
        { id: 'p-demo-2', name: 'Paper 2 (Reasoning & Geometry)' },
      ],
      standards_catalog: [
        { code: '5Nf.01', board: 'Cambridge', meaning: 'Understand and represent equivalent fractions' },
        { code: '5Gg.02', board: 'Cambridge', meaning: 'Calculate missing angles in triangles and on straight lines' },
        { code: '5Gg.03', board: 'Cambridge', meaning: 'Measure and calculate perimeter and area of 2D shapes' },
      ],
      questions: [
        { id: 'saq-1', label: 'Q1', prompt: 'Equivalent fractions grid', max_mark: 10, paper_id: 'p-demo-1', standards: ['5Nf.01'] },
        { id: 'saq-2', label: 'Q2', prompt: 'Comparing fractions & decimals', max_mark: 10, paper_id: 'p-demo-1', standards: ['5Nf.01'] },
        { id: 'saq-3', label: 'Q3', prompt: 'Missing angle in triangle ABC', max_mark: 10, paper_id: 'p-demo-2', standards: ['5Gg.02'] },
        { id: 'saq-4', label: 'Q4', prompt: 'Composite rectangle perimeter', max_mark: 10, paper_id: 'p-demo-2', standards: ['5Gg.03'] },
      ],
      scores: {
        'usr-demo-stu-1': { 'saq-1': 9, 'saq-2': 8, 'saq-3': 10, 'saq-4': 9 },
        'usr-demo-stu-2': { 'saq-1': 10, 'saq-2': 10, 'saq-3': 10, 'saq-4': 10 },
        'usr-demo-stu-3': { 'saq-1': 4, 'saq-2': 5, 'saq-3': 6, 'saq-4': 5 },
      },
      created_at: isoTimestampHoursAgo(72),
      updated_at: isoTimestampHoursAgo(24),
    },
    {
      id: 'sa-demo-sci-midterm',
      teacher_id: 'usr-demo-teacher-science',
      school_id: DEMO_SCHOOL_ID,
      title: 'Cambridge Stage 7 Science — Biology & Chemistry Diagnostic',
      subject_id: 'sub-science',
      class_id: 'cls-demo-7a',
      assessment_date: isoDateDaysAgo(2),
      papers: [
        { id: 'p-demo-s1', name: 'Paper 1 (Biology & Cells)' },
        { id: 'p-demo-s2', name: 'Paper 2 (States of Matter)' },
      ],
      standards_catalog: [
        { code: '7Bs.01', board: 'Cambridge', meaning: 'Identify plant and animal cell organelles and their functions' },
        { code: '7Cp.02', board: 'Cambridge', meaning: 'Use the particle model to explain properties of solids, liquids, and gases' },
      ],
      questions: [
        { id: 'sasq-1', label: 'Q1', prompt: 'Plant vs animal cell diagram', max_mark: 10, paper_id: 'p-demo-s1', standards: ['7Bs.01'] },
        { id: 'sasq-2', label: 'Q2', prompt: 'Chloroplast & photosynthesis', max_mark: 10, paper_id: 'p-demo-s1', standards: ['7Bs.01'] },
        { id: 'sasq-3', label: 'Q3', prompt: 'Particle spacing in states of matter', max_mark: 10, paper_id: 'p-demo-s2', standards: ['7Cp.02'] },
      ],
      scores: {
        'usr-demo-stu-7': { 'sasq-1': 10, 'sasq-2': 10, 'sasq-3': 9 },
        'usr-demo-stu-8': { 'sasq-1': 9, 'sasq-2': 8, 'sasq-3': 9 },
        'usr-demo-stu-9': { 'sasq-1': 5, 'sasq-2': 4, 'sasq-3': 6 },
      },
      created_at: isoTimestampHoursAgo(48),
      updated_at: isoTimestampHoursAgo(18),
    },
  );

  // 13. Realistic 5-Day Attendance History across all 12 students (60 records!)
  const demoStudents = DEMO_USERS_BLUEPRINT.filter((u) => u.role === 'student');
  let attCounter = 1;
  for (let dayOffset = 4; dayOffset >= 0; dayOffset--) {
    const dateStr = isoDateDaysAgo(dayOffset);
    for (const st of demoStudents) {
      let status: 'present' | 'late' | 'absent' | 'excused' = 'present';
      let note: string | undefined;
      if (st.id === 'usr-demo-stu-3' && dayOffset === 2) {
        status = 'absent';
        note = 'Unexcused absence — parent notified';
      } else if (st.id === 'usr-demo-stu-9' && dayOffset === 1) {
        status = 'absent';
        note = 'Missed morning registration';
      } else if (st.id === 'usr-demo-stu-8' && dayOffset === 0) {
        status = 'late';
        note = 'Arrived 10 mins late (traffic)';
      } else if (st.id === 'usr-demo-stu-5' && dayOffset === 3) {
        status = 'excused';
        note = 'Medical appointment note received';
      } else if (st.id === 'usr-demo-stu-11' && dayOffset === 0) {
        status = 'late';
        note = '5 mins late after bus delay';
      }
      db.attendance.push({
        id: `att-demo-${attCounter++}`,
        student_id: st.id,
        class_id: st.class_id || 'cls-demo-5a',
        school_id: DEMO_SCHOOL_ID,
        date: dateStr,
        status,
        note,
        marked_by: 'usr-demo-admin-ops',
        updated_at: isoTimestampHoursAgo(dayOffset * 24 + 2),
      });
    }
  }

  // 14. Six Realistic Homework Assignments + Student Checks
  db.homework_assignments.push(
    {
      id: 'hw-demo-1',
      school_id: DEMO_SCHOOL_ID,
      teacher_id: 'usr-demo-teacher-math',
      class_id: 'cls-demo-5a',
      subject_id: 'sub-math',
      title: 'Workbook: Equivalent Fractions & Triangle Angles',
      description: 'Complete exercises 1–8 on pages 14 and 15 showing all calculation steps.',
      assigned_pages: 'Pages 14–15',
      due_date: weekEndDate,
      created_at: isoTimestampHoursAgo(36),
      updated_at: isoTimestampHoursAgo(36),
    },
    {
      id: 'hw-demo-2',
      school_id: DEMO_SCHOOL_ID,
      teacher_id: 'usr-demo-teacher-arabic',
      class_id: 'cls-demo-5a',
      subject_id: 'sub-arabic',
      title: 'تدريب الجملة الاسمية والمبتدأ والخبر',
      description: 'حل تدريبات صفحة ٢٢ وكتابة ٥ جمل اسمية مضبوطة بالشكل.',
      assigned_pages: 'صفحة ٢٢',
      due_date: weekEndDate,
      created_at: isoTimestampHoursAgo(28),
      updated_at: isoTimestampHoursAgo(28),
    },
    {
      id: 'hw-demo-3',
      school_id: DEMO_SCHOOL_ID,
      teacher_id: 'usr-demo-teacher-social',
      class_id: 'cls-demo-5b',
      subject_id: 'sub-social-ar',
      title: 'خريطة نهر النيل والمحافظات المصرية',
      description: 'تحديد مجرى نهر النيل والدلتا والبحرين الأحمر والمتوسط على خريطة صماء.',
      assigned_pages: 'صفحة ١٨ (الأطلس)',
      due_date: weekEndDate,
      created_at: isoTimestampHoursAgo(24),
      updated_at: isoTimestampHoursAgo(24),
    },
    {
      id: 'hw-demo-4',
      school_id: DEMO_SCHOOL_ID,
      teacher_id: 'usr-demo-teacher-science',
      class_id: 'cls-demo-7a',
      subject_id: 'sub-science',
      title: 'Lab Sheet: Labeling Plant vs. Animal Cells',
      description: 'Draw and label chloroplast, nucleus, vacuole, and cell membrane with 1-sentence functions.',
      assigned_pages: 'Lab Booklet p. 9',
      due_date: weekEndDate,
      created_at: isoTimestampHoursAgo(20),
      updated_at: isoTimestampHoursAgo(20),
    },
    {
      id: 'hw-demo-5',
      school_id: DEMO_SCHOOL_ID,
      teacher_id: 'usr-demo-teacher-lang',
      class_id: 'cls-demo-7a',
      subject_id: 'sub-french',
      title: 'Cahier d’exercices : Les verbes être et avoir',
      description: 'Complétez les exercices 1 à 4 à la page 11.',
      assigned_pages: 'Page 11',
      due_date: weekEndDate,
      created_at: isoTimestampHoursAgo(16),
      updated_at: isoTimestampHoursAgo(16),
    },
    {
      id: 'hw-demo-6',
      school_id: DEMO_SCHOOL_ID,
      teacher_id: 'usr-demo-teacher-german',
      class_id: 'cls-demo-7b',
      subject_id: 'sub-german',
      title: 'Arbeitsbuch: Artikel der, die, das im Klassenzimmer',
      description: 'Schreibe 10 Nomen aus dem Klassenzimmer mit dem richtigen Artikel.',
      assigned_pages: 'Seite 12',
      due_date: weekEndDate,
      created_at: isoTimestampHoursAgo(12),
      updated_at: isoTimestampHoursAgo(12),
    },
  );

  const hwCheckSeeds: Array<[string, string, 'completed' | 'missing_pages' | 'not_done', string, string?]> = [
    ['hw-demo-1', 'usr-demo-stu-1', 'completed', 'usr-demo-teacher-math', 'Neat work!'],
    ['hw-demo-1', 'usr-demo-stu-2', 'completed', 'usr-demo-teacher-math', 'All bonus questions solved.'],
    ['hw-demo-1', 'usr-demo-stu-3', 'missing_pages', 'usr-demo-teacher-math', 'Page 15 still incomplete'],
    ['hw-demo-2', 'usr-demo-stu-1', 'completed', 'usr-demo-teacher-arabic', 'أحسنت'],
    ['hw-demo-2', 'usr-demo-stu-2', 'completed', 'usr-demo-teacher-arabic', 'خط جميل وإجابات دقيقة'],
    ['hw-demo-3', 'usr-demo-stu-4', 'completed', 'usr-demo-teacher-social', 'خريطة رائعة'],
    ['hw-demo-3', 'usr-demo-stu-5', 'completed', 'usr-demo-teacher-social'],
    ['hw-demo-3', 'usr-demo-stu-6', 'completed', 'usr-demo-teacher-social'],
    ['hw-demo-4', 'usr-demo-stu-7', 'completed', 'usr-demo-teacher-science', 'Accurate diagram'],
    ['hw-demo-4', 'usr-demo-stu-8', 'completed', 'usr-demo-teacher-science'],
    ['hw-demo-4', 'usr-demo-stu-9', 'not_done', 'usr-demo-teacher-science', 'Please submit by tomorrow morning'],
    ['hw-demo-6', 'usr-demo-stu-10', 'completed', 'usr-demo-teacher-german'],
    ['hw-demo-6', 'usr-demo-stu-11', 'completed', 'usr-demo-teacher-german'],
    ['hw-demo-6', 'usr-demo-stu-12', 'completed', 'usr-demo-teacher-german'],
  ];
  hwCheckSeeds.forEach(([homework_id, student_id, status, marked_by, note], idx) => {
    db.homework_checks.push({
      id: `hwc-demo-${idx + 1}`,
      homework_id,
      student_id,
      school_id: DEMO_SCHOOL_ID,
      status,
      note,
      marked_by,
      updated_at: isoTimestampHoursAgo(6),
    });
  });

  // 15. Complete Realistic Sun–Thu School Timetable across 5A, 5B, 7A, 7B + Staff Duties
  const scheduleRows: Array<{
    entry_type?: 'lesson' | 'duty';
    class_id?: string | null;
    subject_id?: string | null;
    subject_label?: string;
    teacher_id: string;
    day_of_week: DayOfWeek;
    start_time: string;
    end_time: string;
    room: string;
    notes: string;
  }> = [
    // Sunday
    { class_id: 'cls-demo-5a', subject_id: 'sub-arabic', teacher_id: 'usr-demo-teacher-arabic', day_of_week: 'Sunday', start_time: '08:00', end_time: '08:45', room: 'Room 101', notes: 'النحو والجملة الاسمية' },
    { class_id: 'cls-demo-5a', subject_id: 'sub-math', teacher_id: 'usr-demo-teacher-math', day_of_week: 'Sunday', start_time: '08:50', end_time: '09:35', room: 'Room 101', notes: 'Equivalent Fractions' },
    { class_id: 'cls-demo-5a', subject_id: 'sub-english', teacher_id: 'usr-demo-teacher-lang', day_of_week: 'Sunday', start_time: '09:45', end_time: '10:30', room: 'Room 101', notes: 'Reading Comprehension' },
    { class_id: 'cls-demo-5b', subject_id: 'sub-math', teacher_id: 'usr-demo-teacher-math', day_of_week: 'Sunday', start_time: '08:00', end_time: '08:45', room: 'Room 102', notes: 'Fractions & Grids' },
    { class_id: 'cls-demo-5b', subject_id: 'sub-arabic', teacher_id: 'usr-demo-teacher-arabic', day_of_week: 'Sunday', start_time: '08:50', end_time: '09:35', room: 'Room 102', notes: 'قراءة ونصوص' },
    { class_id: 'cls-demo-7a', subject_id: 'sub-science', teacher_id: 'usr-demo-teacher-science', day_of_week: 'Sunday', start_time: '08:00', end_time: '08:45', room: 'Science Lab 1', notes: 'Microscopy & Plant Cells' },
    { class_id: 'cls-demo-7b', subject_id: 'sub-german', teacher_id: 'usr-demo-teacher-german', day_of_week: 'Sunday', start_time: '08:50', end_time: '09:35', room: 'Lang Lab 2', notes: 'Bestimmte Artikel' },

    // Monday
    { class_id: 'cls-demo-5a', subject_id: 'sub-science', teacher_id: 'usr-demo-teacher-science', day_of_week: 'Monday', start_time: '08:00', end_time: '08:45', room: 'Science Lab 1', notes: 'Photosynthesis Lab' },
    { class_id: 'cls-demo-5a', subject_id: 'sub-french', teacher_id: 'usr-demo-teacher-lang', day_of_week: 'Monday', start_time: '08:50', end_time: '09:35', room: 'Lang Lab 1', notes: 'Verbe être & salutations' },
    { class_id: 'cls-demo-5b', subject_id: 'sub-social-ar', teacher_id: 'usr-demo-teacher-social', day_of_week: 'Monday', start_time: '09:45', end_time: '10:30', room: 'Room 102', notes: 'نهر النيل وجغرافية مصر' },
    { class_id: 'cls-demo-7a', subject_id: 'sub-math', teacher_id: 'usr-demo-teacher-math', day_of_week: 'Monday', start_time: '08:50', end_time: '09:35', room: 'Room 201', notes: 'Linear Equations (2x + 4 = 28)' },
    { class_id: 'cls-demo-7b', subject_id: 'sub-english', teacher_id: 'usr-demo-teacher-german', day_of_week: 'Monday', start_time: '09:45', end_time: '10:30', room: 'Room 202', notes: 'Subordinate Clauses Workshop' },

    // Tuesday
    { class_id: 'cls-demo-5a', subject_id: 'sub-social-ar', teacher_id: 'usr-demo-teacher-social', day_of_week: 'Tuesday', start_time: '08:00', end_time: '08:45', room: 'Room 101', notes: 'خريطة مصر والوطن العربي' },
    { class_id: 'cls-demo-5b', subject_id: 'sub-science', teacher_id: 'usr-demo-teacher-science', day_of_week: 'Tuesday', start_time: '08:50', end_time: '09:35', room: 'Science Lab 1', notes: 'Why Leaves Are Green' },
    { class_id: 'cls-demo-7a', subject_id: 'sub-french', teacher_id: 'usr-demo-teacher-lang', day_of_week: 'Tuesday', start_time: '09:45', end_time: '10:30', room: 'Lang Lab 1', notes: 'Verbe avoir & dialogue' },
    { class_id: 'cls-demo-7b', subject_id: 'sub-math', teacher_id: 'usr-demo-teacher-math', day_of_week: 'Tuesday', start_time: '10:40', end_time: '11:25', room: 'Room 202', notes: 'Algebraic Balance Models' },

    // Wednesday (Religion parallel classes + Languages)
    { class_id: 'cls-demo-5a', subject_id: 'sub-islamic', teacher_id: 'usr-demo-teacher-islamic', day_of_week: 'Wednesday', start_time: '09:45', end_time: '10:30', room: 'Room 104', notes: 'أركان الإسلام الخمسة' },
    { class_id: 'cls-demo-5a', subject_id: 'sub-christian', teacher_id: 'usr-demo-teacher-christian', day_of_week: 'Wednesday', start_time: '09:45', end_time: '10:30', room: 'Room 105', notes: 'مثل السامري الصالح والمحبة' },
    { class_id: 'cls-demo-7a', subject_id: 'sub-arabic', teacher_id: 'usr-demo-teacher-arabic', day_of_week: 'Wednesday', start_time: '08:00', end_time: '08:45', room: 'Room 201', notes: 'إعراب الفاعل والمفعول به' },
    { class_id: 'cls-demo-7b', subject_id: 'sub-islamic', teacher_id: 'usr-demo-teacher-islamic', day_of_week: 'Wednesday', start_time: '10:40', end_time: '11:25', room: 'Room 204', notes: 'الأخلاق النبوية: الصدق والأمانة' },
    { class_id: 'cls-demo-7b', subject_id: 'sub-christian', teacher_id: 'usr-demo-teacher-christian', day_of_week: 'Wednesday', start_time: '10:40', end_time: '11:25', room: 'Room 205', notes: 'فضائل التسامح والعطاء' },

    // Thursday
    { class_id: 'cls-demo-5a', subject_id: 'sub-german', teacher_id: 'usr-demo-teacher-german', day_of_week: 'Thursday', start_time: '08:00', end_time: '08:45', room: 'Lang Lab 2', notes: 'Begrüßung & Zahlen' },
    { class_id: 'cls-demo-5b', subject_id: 'sub-english', teacher_id: 'usr-demo-teacher-lang', day_of_week: 'Thursday', start_time: '08:50', end_time: '09:35', room: 'Room 102', notes: 'Past Tense Storytelling' },
    { class_id: 'cls-demo-7a', subject_id: 'sub-social-ar', teacher_id: 'usr-demo-teacher-social', day_of_week: 'Thursday', start_time: '09:45', end_time: '10:30', room: 'Room 201', notes: 'قناة السويس وتوحيد القطرين' },
    { class_id: 'cls-demo-7b', subject_id: 'sub-science', teacher_id: 'usr-demo-teacher-science', day_of_week: 'Thursday', start_time: '10:40', end_time: '11:25', room: 'Science Lab 2', notes: 'States of Matter Experiment' },

    // Staff Duties (realistic school operations)
    { entry_type: 'duty', class_id: null, subject_id: null, subject_label: 'Morning Gate Supervision', teacher_id: 'usr-demo-teacher-math', day_of_week: 'Sunday', start_time: '07:30', end_time: '07:55', room: 'Main Gate', notes: 'Welcome arriving students with Student Affairs' },
    { entry_type: 'duty', class_id: null, subject_id: null, subject_label: 'Courtyard Break Duty', teacher_id: 'usr-demo-teacher-lang', day_of_week: 'Tuesday', start_time: '10:30', end_time: '10:50', room: 'Central Courtyard', notes: 'Primary & Lower Secondary recess supervision' },
  ];
  scheduleRows.forEach((row, idx) => {
    db.schedule.push({
      id: `sch-demo-${idx + 1}`,
      school_id: DEMO_SCHOOL_ID,
      entry_type: row.entry_type || 'lesson',
      recurrence: 'fixed',
      class_id: row.class_id ?? null,
      subject_id: row.subject_id ?? null,
      subject_label: row.subject_label,
      teacher_id: row.teacher_id,
      day_of_week: row.day_of_week,
      start_time: row.start_time,
      end_time: row.end_time,
      room: row.room,
      notes: row.notes,
      created_at: now,
    });
  });

  // 16. Three Realistic Weekly Plans (English STEM, Arabic Humanities, Stage 7 Languages)
  db.weekly_plans.push(
    {
      id: 'wp-demo-1',
      school_id: DEMO_SCHOOL_ID,
      teacher_id: 'usr-demo-teacher-math',
      title: 'Stage 5 STEM Weekly Plan — Fractions, Geometry & Plant Biology',
      week_start: weekStartDate,
      week_end: weekEndDate,
      subject_id: 'sub-math',
      assignment_scope: 'year_group',
      target_year_group: 'Primary Stage 5',
      summary: 'Hands-on equivalent fractions, triangle angle sums, and microscope lab observations of leaf cells.',
      days: [
        { day: 'Sunday', focus: 'Equivalent Fractions with Visual Grids', activities: '12-square fraction model pairs', homework: 'Workbook p.14' },
        { day: 'Monday', focus: 'Plant Cell Organelles & Chloroplasts', activities: 'Lab slide sketching & group Q&A', homework: 'Review chloroplast notes' },
        { day: 'Tuesday', focus: 'Angles in a Triangle (Sum = 180°)', activities: 'Protractor measuring lab', homework: 'Workbook p.15' },
        { day: 'Wednesday', focus: 'Perimeter & Area Word Problems', activities: 'Classroom floor measurement challenge', homework: 'Practice 3 online questions' },
        { day: 'Thursday', focus: 'Unit Checkup & Peer Review', activities: '30-mark interactive quiz & reflection', homework: 'Weekend revision card' },
      ],
      share_with_students: true,
      share_with_parents: true,
      created_at: isoTimestampHoursAgo(48),
      updated_at: isoTimestampHoursAgo(12),
    },
    {
      id: 'wp-demo-2',
      school_id: DEMO_SCHOOL_ID,
      teacher_id: 'usr-demo-teacher-arabic',
      title: 'الخطة الأسبوعية — اللغة العربية والدراسات والتربية الدينية (الصف الخامس)',
      week_start: weekStartDate,
      week_end: weekEndDate,
      subject_id: 'sub-arabic',
      assignment_scope: 'year_group',
      target_year_group: 'Primary Stage 5',
      summary: 'إتقان الجملة الاسمية والمبتدأ والخبر، وخريطة نهر النيل، والقيم الأخلاقية.',
      days: [
        { day: 'Sunday', focus: 'الجملة الاسمية: المبتدأ والخبر', activities: 'إعراب جماعي على السبورة الذكية', homework: 'كراسة التدريبات ص ٢٢' },
        { day: 'Monday', focus: 'جمع التكسير وجمع المذكر السالم', activities: 'بطاقات تصنيف الكلمات', homework: 'كتابة ٥ أمثلة' },
        { day: 'Tuesday', focus: 'نهر النيل وجغرافية مصر', activities: 'تلوين الخريطة الصماء وتحديد الدلتا', homework: 'أطلس الدراسات ص ١٨' },
        { day: 'Wednesday', focus: 'القيم الأخلاقية في التربية الدينية', activities: 'حلقة نقاش حول الصدق والمحبة والتعاون', homework: 'نشاط أسري' },
        { day: 'Thursday', focus: 'تقييم قصير وقراءة حرة', activities: 'اختبار إلكتروني من ٢٠ درجة', homework: 'قصة الأسبوع' },
      ],
      share_with_students: true,
      share_with_parents: true,
      created_at: isoTimestampHoursAgo(44),
      updated_at: isoTimestampHoursAgo(10),
    },
    {
      id: 'wp-demo-3',
      school_id: DEMO_SCHOOL_ID,
      teacher_id: 'usr-demo-teacher-lang',
      title: 'Stage 7 World Languages Plan — English Clauses, French & German',
      week_start: weekStartDate,
      week_end: weekEndDate,
      subject_id: 'sub-english',
      assignment_scope: 'year_group',
      target_year_group: 'Lower Secondary Stage 7',
      summary: 'Building complex sentences in English, conjugating être/avoir in French, and mastering German articles.',
      days: [
        { day: 'Sunday', focus: 'Literary Devices: Simile vs. Metaphor', activities: 'Short poem annotation', homework: 'Write 3 metaphors' },
        { day: 'Monday', focus: 'Subordinate Clauses & Punctuation', activities: 'Sentence-combining relay', homework: 'Paragraph draft' },
        { day: 'Tuesday', focus: 'Français : Être & Avoir au présent', activities: 'Partner school-bag dialogues', homework: 'Cahier p. 11' },
        { day: 'Wednesday', focus: 'Deutsch : Artikel (der/die/das)', activities: 'Classroom label scavenger hunt', homework: 'Arbeitsbuch S. 12' },
        { day: 'Thursday', focus: 'Multi-Language Interactive Checkup', activities: 'Online quiz + listening review', homework: 'Vocabulary flashcards' },
      ],
      share_with_students: true,
      share_with_parents: true,
      created_at: isoTimestampHoursAgo(36),
      updated_at: isoTimestampHoursAgo(8),
    },
  );

  // 17. Three Interactive Materials + Three Upcoming Live Virtual Lessons
  db.materials.push(
    {
      id: 'mat-demo-science',
      title: 'Interactive Slides: How Plants Make Food (Photosynthesis)',
      description: 'Visual biology slides with built-in self-check questions for Stage 5 & Stage 7.',
      type: 'interactive',
      class_id: 'cls-demo-5a',
      target_year_group: 'Primary Stage 5',
      topic_id: 'top-demo-science',
      teacher_id: 'usr-demo-teacher-science',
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
      created_at: isoTimestampHoursAgo(48),
    },
    {
      id: 'mat-demo-math',
      title: 'Interactive Guide: Solving 2-Step Linear Equations',
      description: 'Step-by-step balance scale method for Stage 7 algebra.',
      type: 'interactive',
      class_id: 'cls-demo-7a',
      target_year_group: 'Lower Secondary Stage 7',
      topic_id: 'top-demo-math',
      teacher_id: 'usr-demo-teacher-math',
      school_id: DEMO_SCHOOL_ID,
      slides: [
        {
          title: '1. Keep Both Sides Balanced',
          body: 'Whatever operation you apply to the left side of an equation, apply the exact same operation to the right side.',
          formula: '2x + 4 = 28  →  subtract 4 from both sides  →  2x = 24',
          checkQuestion: 'After subtracting 4 from both sides of 2x + 4 = 28, what does 2x equal?',
          checkAnswer: '24',
          hint: '28 - 4',
        },
        {
          title: '2. Isolate the Variable x',
          body: 'Divide both sides by the coefficient in front of x to find the value of one x.',
          formula: '2x ÷ 2 = 24 ÷ 2  →  x = 12',
          checkQuestion: 'If 3x = 27, what is x?',
          checkAnswer: '9',
          hint: '27 ÷ 3',
        },
      ],
      created_at: isoTimestampHoursAgo(36),
    },
    {
      id: 'mat-demo-arabic',
      title: 'درس تفاعلي: أركان الجملة الاسمية في اللغة العربية',
      description: 'شرح مبسط للمبتدأ والخبر مع أسئلة تطبيقية فورية.',
      type: 'interactive',
      class_id: 'cls-demo-5b',
      target_year_group: 'Primary Stage 5',
      topic_id: 'top-demo-arabic',
      teacher_id: 'usr-demo-teacher-arabic',
      school_id: DEMO_SCHOOL_ID,
      slides: [
        {
          title: '١. ما هي الجملة الاسمية؟',
          body: 'الجملة الاسمية هي الجملة التي تبدأ باسم، وتتكون من ركنين أساسيين هما: المبتدأ والخبر، وكلاهما مرفوع.',
          formula: 'المبتدأ (مرفوع) + الخبر (مرفوع) = جملة اسمية مفيدة',
          checkQuestion: 'ما الركن الأول الذي تبدأ به الجملة الاسمية؟',
          checkAnswer: 'المبتدأ',
          hint: 'يُبدأ به الكلام',
        },
      ],
      created_at: isoTimestampHoursAgo(24),
    },
  );

  db.lessons.push(
    {
      id: 'les-demo-1',
      title: 'Live Math Clinic: Fractions & Geometry Revision (Stage 5)',
      platform: 'zoom',
      meeting_url: 'https://zoom.us/',
      scheduled_at: new Date(Date.now() + 3 * 3600 * 1000).toISOString(),
      duration_min: 45,
      class_id: 'cls-demo-5a',
      target_year_group: 'Primary Stage 5',
      topic_id: 'top-demo-math',
      teacher_id: 'usr-demo-teacher-math',
      school_id: DEMO_SCHOOL_ID,
      notes: 'Bring your protractor and workbook pages 14–15.',
      created_at: now,
    },
    {
      id: 'les-demo-2',
      title: 'Virtual Science Lab: Plant & Animal Cells Under the Microscope',
      platform: 'teams',
      meeting_url: 'https://teams.microsoft.com/',
      scheduled_at: new Date(Date.now() + 26 * 3600 * 1000).toISOString(),
      duration_min: 45,
      class_id: 'cls-demo-7a',
      target_year_group: 'Lower Secondary Stage 7',
      topic_id: 'top-demo-science',
      teacher_id: 'usr-demo-teacher-science',
      school_id: DEMO_SCHOOL_ID,
      notes: 'Interactive microscope screen-share & live Q&A.',
      created_at: now,
    },
    {
      id: 'les-demo-3',
      title: 'Conversation Club: French & German Everyday Dialogues',
      platform: 'google_classroom',
      meeting_url: 'https://classroom.google.com/',
      scheduled_at: new Date(Date.now() + 50 * 3600 * 1000).toISOString(),
      duration_min: 40,
      class_id: 'cls-demo-7b',
      target_year_group: 'Lower Secondary Stage 7',
      topic_id: 'top-demo-french',
      teacher_id: 'usr-demo-teacher-lang',
      school_id: DEMO_SCHOOL_ID,
      notes: 'Joint speaking practice with Ms. Claire and Mr. Lukas.',
      created_at: now,
    },
  );

  // 18. Realistic Student Notes & Behavior/Criteria Evaluations
  db.student_notes.push(
    {
      id: 'note-demo-1',
      student_id: 'usr-demo-stu-1',
      teacher_id: 'usr-demo-teacher-math',
      date: today,
      category: 'Participation',
      note: 'Great teamwork helping classmates solve the triangle angles challenge.',
      created_at: isoTimestampHoursAgo(6),
    },
    {
      id: 'note-demo-2',
      student_id: 'usr-demo-stu-2',
      teacher_id: 'usr-demo-teacher-science',
      date: isoDateDaysAgo(1),
      category: 'Academic Excellence',
      note: 'Presented an exemplary diagram of chloroplast structure to Class 5A.',
      created_at: isoTimestampHoursAgo(24),
    },
    {
      id: 'note-demo-3',
      student_id: 'usr-demo-stu-3',
      teacher_id: 'usr-demo-teacher-math',
      date: isoDateDaysAgo(1),
      category: 'Support Plan',
      note: 'Scheduled 15-minute extra support on equivalent fractions during Thursday break.',
      created_at: isoTimestampHoursAgo(22),
    },
    {
      id: 'note-demo-4',
      student_id: 'usr-demo-stu-7',
      teacher_id: 'usr-demo-teacher-science',
      date: today,
      category: 'Leadership',
      note: 'Led the Stage 7A lab group smoothly and assisted peers with microscope focus.',
      created_at: isoTimestampHoursAgo(5),
    },
    {
      id: 'note-demo-5',
      student_id: 'usr-demo-stu-9',
      teacher_id: 'usr-demo-teacher-lang',
      date: today,
      category: 'Homework Follow-up',
      note: 'Encouraged Adam to complete missing lab sheet and practice German articles.',
      created_at: isoTimestampHoursAgo(4),
    },
  );

  const evalSeeds: Array<[string, string, string, number, number, string]> = [
    ['usr-demo-stu-1', 'usr-demo-teacher-math', 'Class Participation', 9, 10, 'Active problem-solver'],
    ['usr-demo-stu-1', 'usr-demo-teacher-math', 'Behavior & Respect', 10, 10, 'Model classroom conduct'],
    ['usr-demo-stu-2', 'usr-demo-teacher-math', 'Class Participation', 10, 10, 'Consistently leads discussions'],
    ['usr-demo-stu-2', 'usr-demo-teacher-science', 'Lab Teamwork', 10, 10, 'Careful and thorough'],
    ['usr-demo-stu-3', 'usr-demo-teacher-math', 'Class Participation', 7, 10, 'Growing confidence when prompted'],
    ['usr-demo-stu-4', 'usr-demo-teacher-arabic', 'المشاركة الصفية', 10, 10, 'قراءة معبرة ومتميزة'],
    ['usr-demo-stu-5', 'usr-demo-teacher-arabic', 'Homework Diligence', 9, 10, 'Steady weekly improvement'],
    ['usr-demo-stu-7', 'usr-demo-teacher-science', 'Scientific Inquiry', 10, 10, 'Top analytical thinking in 7A'],
    ['usr-demo-stu-8', 'usr-demo-teacher-lang', 'Oral Fluency', 10, 10, 'Excellent pronunciation in French & English'],
    ['usr-demo-stu-9', 'usr-demo-teacher-science', 'Homework Diligence', 6, 10, 'Needs closer home follow-up'],
    ['usr-demo-stu-10', 'usr-demo-teacher-science', 'Class Participation', 9.5, 10, 'Insightful questions'],
    ['usr-demo-stu-12', 'usr-demo-teacher-social', 'المشاركة الصفية', 9.5, 10, 'متميزة في الخرائط والتاريخ'],
  ];
  evalSeeds.forEach(([student_id, teacher_id, criterion, score, max_score, note], idx) => {
    db.student_evaluations.push({
      id: `eval-demo-${idx + 1}`,
      student_id,
      teacher_id,
      criterion,
      score,
      max_score,
      date: today,
      note,
      updated_at: isoTimestampHoursAgo(5),
    });
  });

  // 19. Three Realistic Certificates
  db.certificates.push(
    {
      id: 'cert-demo-1',
      certificate_type: 'weekly',
      title: 'Primary Stage 5 — Weekly Leaderboard #1',
      reason: '1st place in Primary Stage 5 with top marks in Mathematics, Arabic, and Science.',
      awarded_by: 'usr-demo-principal',
      awarded_by_name: 'Dr. Tarek El-Masry',
      week_start: weekStartDate,
      week_end: weekEndDate,
      student_id: 'usr-demo-stu-2',
      student_name: 'Salma Ibrahim',
      school_id: DEMO_SCHOOL_ID,
      school_name: DEMO_SCHOOL_NAME,
      year_group: 'Primary Stage 5',
      rank: 1,
      score: 260,
      questions_solved: 17,
      generated_at: isoTimestampHoursAgo(12),
    },
    {
      id: 'cert-demo-2',
      certificate_type: 'weekly',
      title: 'Lower Secondary Stage 7 — Weekly Leaderboard #1',
      reason: '1st place in Stage 7 for excellence across Algebra, Science Labs, and World Languages.',
      awarded_by: 'usr-demo-principal',
      awarded_by_name: 'Dr. Tarek El-Masry',
      week_start: weekStartDate,
      week_end: weekEndDate,
      student_id: 'usr-demo-stu-7',
      student_name: 'Youssef Adel',
      school_id: DEMO_SCHOOL_ID,
      school_name: DEMO_SCHOOL_NAME,
      year_group: 'Lower Secondary Stage 7',
      rank: 1,
      score: 285,
      questions_solved: 18,
      generated_at: isoTimestampHoursAgo(11),
    },
    {
      id: 'cert-demo-3',
      certificate_type: 'custom',
      title: 'Most Improved Learner Award',
      reason: 'Recognized for remarkable weekly growth in Mathematics and German vocabulary.',
      awarded_by: 'usr-demo-admin-ops',
      awarded_by_name: 'Rania Khalil',
      week_start: weekStartDate,
      week_end: weekEndDate,
      student_id: 'usr-demo-stu-5',
      student_name: 'Kareem Wael',
      school_id: DEMO_SCHOOL_ID,
      school_name: DEMO_SCHOOL_NAME,
      year_group: 'Primary Stage 5',
      rank: 2,
      score: 175,
      questions_solved: 11,
      generated_at: isoTimestampHoursAgo(8),
    },
  );

  // 20. Four Realistic School Feed Posts with Reactions
  db.posts.push(
    {
      id: 'post-demo-1',
      author_id: 'usr-demo-principal',
      school_id: DEMO_SCHOOL_ID,
      content:
        'Welcome to Term 1 at Campfire Demo Academy! Congratulations to Salma Ibrahim (Stage 5) and Youssef Adel (Stage 7) for earning this week’s Honor Roll Certificates. Parents can review updated attendance, weekly plans, and quiz analytics directly from their dashboard.',
      image_url: null,
      reactions: {
        '🎉': ['usr-demo-admin-academic', 'usr-demo-teacher-math', 'usr-demo-stu-1', 'usr-demo-stu-2'],
        '👏': ['usr-demo-par-1', 'usr-demo-par-4', 'usr-demo-teacher-lang'],
      },
      created_at: isoTimestampHoursAgo(18),
    },
    {
      id: 'post-demo-2',
      author_id: 'usr-demo-teacher-science',
      school_id: DEMO_SCHOOL_ID,
      target_year_group: 'Primary Stage 5',
      content:
        'Science Lab Highlight: Stage 5A & 5B completed their leaf microscopy investigation today! Don’t forget to review the interactive Photosynthesis slides in Materials before Thursday’s lab reflection.',
      image_url: null,
      reactions: { '🔬': ['usr-demo-stu-1', 'usr-demo-stu-4', 'usr-demo-stu-6'] },
      created_at: isoTimestampHoursAgo(10),
    },
    {
      id: 'post-demo-3',
      author_id: 'usr-demo-teacher-arabic',
      school_id: DEMO_SCHOOL_ID,
      content:
        'أسبوع القراءة العربية في المدرسة التجريبية: نشكر طلاب المرحلتين الخامسة والسابعة على تفاعلهم المميز في مسابقات النحو والدراسات الاجتماعية وحلقات القيم الأخلاقية.',
      image_url: null,
      reactions: { '❤️': ['usr-demo-principal', 'usr-demo-teacher-social', 'usr-demo-stu-4', 'usr-demo-stu-12'] },
      created_at: isoTimestampHoursAgo(6),
    },
    {
      id: 'post-demo-4',
      author_id: 'usr-demo-teacher-lang',
      school_id: DEMO_SCHOOL_ID,
      target_year_group: 'Lower Secondary Stage 7',
      content:
        'Bonjour & Guten Tag Stage 7! Our joint French & German Conversation Club is live on Google Classroom this week. Practice your être/avoir verbs and der/die/das articles!',
      image_url: null,
      reactions: { '🌍': ['usr-demo-teacher-german', 'usr-demo-stu-7', 'usr-demo-stu-8', 'usr-demo-stu-10'] },
      created_at: isoTimestampHoursAgo(3),
    },
  );

  // 21. Realistic Direct Messages + Staff Faculty Group Chat
  db.messages.push(
    {
      id: 'msg-demo-1',
      sender_id: 'usr-demo-teacher-math',
      recipient_id: 'usr-demo-par-1',
      body: 'Hello Mr. Hassan! Omar and Salma both did wonderfully on the Stage 5 Fractions & Angles quiz this week. Salma achieved a full 30/30!',
      read: false,
      created_at: isoTimestampHoursAgo(9),
    },
    {
      id: 'msg-demo-2',
      sender_id: 'usr-demo-teacher-math',
      recipient_id: 'usr-demo-par-2',
      body: 'Good afternoon Mr. Mostafa — Ziad is showing great enthusiasm in class, and we have added a short Thursday support clinic to strengthen his equivalent fractions skills.',
      read: false,
      created_at: isoTimestampHoursAgo(7),
    },
    {
      id: 'msg-demo-3',
      sender_id: 'usr-demo-principal',
      recipient_id: 'usr-demo-admin-academic',
      body: 'Hi Nour, please confirm all 3 departments have published their Term 1 weekly plans and Stage 5/7 checkpoint marks before Thursday afternoon.',
      read: true,
      read_at: isoTimestampHoursAgo(4),
      created_at: isoTimestampHoursAgo(5),
    },
    {
      id: 'msg-demo-4',
      sender_id: 'usr-demo-admin-academic',
      recipient_id: 'usr-demo-principal',
      body: 'Confirmed Dr. Tarek! STEM, World Languages, and Arabic & Humanities have all published their plans, quizzes, and standards analysis.',
      read: false,
      created_at: isoTimestampHoursAgo(3),
    },
  );

  db.chat_groups = db.chat_groups || [];
  db.group_messages = db.group_messages || [];
  db.chat_groups.push({
    id: 'cg-demo-faculty',
    name: 'Demo Academy — Faculty & Leadership Lounge',
    subject_id: null,
    school_id: DEMO_SCHOOL_ID,
    created_by: 'usr-demo-principal',
    member_ids: [
      'usr-demo-principal',
      'usr-demo-admin-academic',
      'usr-demo-admin-ops',
      ...allDemoTeacherIds,
    ],
    created_at: isoTimestampHoursAgo(48),
  });
  db.group_messages.push(
    {
      id: 'gm-demo-1',
      group_id: 'cg-demo-faculty',
      sender_id: 'usr-demo-principal',
      body: 'Good morning team! Thank you for uploading all 9 subject question banks and Term 1 timetables on schedule.',
      created_at: isoTimestampHoursAgo(20),
    },
    {
      id: 'gm-demo-2',
      group_id: 'cg-demo-faculty',
      sender_id: 'usr-demo-admin-ops',
      body: 'Attendance registration for Classes 5A, 5B, 7A, and 7B is up to date for the entire week. Let me know if any parent needs login cards reprinted.',
      created_at: isoTimestampHoursAgo(12),
    },
    {
      id: 'gm-demo-3',
      group_id: 'cg-demo-faculty',
      sender_id: 'usr-demo-teacher-science',
      body: 'Stage 7 Science standards diagnostic is now live in Data Analysis — ready for department review!',
      created_at: isoTimestampHoursAgo(4),
    },
  );

  // 22. Four Realistic Leadership Tasks (Principal & Vice Principal -> HoDs & Teachers)
  db.tasks.push(
    {
      id: 'task-demo-1',
      school_id: DEMO_SCHOOL_ID,
      title: 'Review Stage 5 Math Standards Mastery & Support Plan for 5A',
      description: 'Inspect Q1/Q2 equivalent fraction results in Data Analysis and schedule a short clinic for developing students.',
      created_by: 'usr-demo-principal',
      created_by_name: 'Dr. Tarek El-Masry',
      created_by_role: 'admin',
      created_by_role_label: 'Principal',
      assigned_to: 'usr-demo-teacher-math',
      assigned_to_name: 'Karim Farouk',
      due_date: weekEndDate,
      urgency: 'high',
      status: 'in_progress',
      teacher_note: 'Thursday break clinic scheduled for Ziad and peers.',
      created_at: isoTimestampHoursAgo(30),
      updated_at: isoTimestampHoursAgo(8),
    },
    {
      id: 'task-demo-2',
      school_id: DEMO_SCHOOL_ID,
      title: 'Finalize Arabic Reading Week & Religious Values Showcase',
      description: 'Coordinate with Arabic, Islamic Religion, Christian Religion, and Social Studies teachers on Thursday’s assembly.',
      created_by: 'usr-demo-admin-academic',
      created_by_name: 'Nour Mansour',
      created_by_role: 'admin',
      created_by_role_label: 'Vice Principal & Academic Admin',
      assigned_to: 'usr-demo-teacher-arabic',
      assigned_to_name: 'Ahmed Elsayed',
      due_date: weekEndDate,
      urgency: 'medium',
      status: 'pending',
      created_at: isoTimestampHoursAgo(24),
      updated_at: isoTimestampHoursAgo(24),
    },
    {
      id: 'task-demo-3',
      school_id: DEMO_SCHOOL_ID,
      title: 'Publish Stage 7 French & German Conversation Club Links',
      description: 'Add the Google Classroom live link to Virtual Lessons and notify Stage 7 parents.',
      created_by: 'usr-demo-admin-academic',
      created_by_name: 'Nour Mansour',
      created_by_role: 'admin',
      created_by_role_label: 'Vice Principal & Academic Admin',
      assigned_to: 'usr-demo-teacher-lang',
      assigned_to_name: 'Claire Dubois',
      due_date: today,
      urgency: 'medium',
      status: 'completed',
      teacher_note: 'Published under Lessons & shared on the School Feed.',
      completed_at: isoTimestampHoursAgo(3),
      created_at: isoTimestampHoursAgo(48),
      updated_at: isoTimestampHoursAgo(3),
    },
    {
      id: 'task-demo-4',
      school_id: DEMO_SCHOOL_ID,
      title: 'Verify Term 1 Science Lab Safety Checklist (Labs 1 & 2)',
      description: 'Confirm microscope kits and safety goggles are ready for next week’s Stage 7 experiments.',
      created_by: 'usr-demo-principal',
      created_by_name: 'Dr. Tarek El-Masry',
      created_by_role: 'admin',
      created_by_role_label: 'Principal',
      assigned_to: 'usr-demo-teacher-science',
      assigned_to_name: 'Dr. Hoda Salem',
      due_date: weekEndDate,
      urgency: 'low',
      status: 'in_progress',
      teacher_note: 'Lab 1 checked; finishing Lab 2 inventory today.',
      created_at: isoTimestampHoursAgo(18),
      updated_at: isoTimestampHoursAgo(5),
    },
  );

  // 23. Two Student 1v1 Challenges (1 completed, 1 pending invite)
  db.challenges = db.challenges || [];
  db.challenges.push(
    {
      id: 'ch-demo-1',
      challenger_id: 'usr-demo-stu-1',
      opponent_id: 'usr-demo-stu-2',
      subject_id: 'sub-math',
      subject_name: 'Mathematics',
      status: 'completed',
      challenger_question_id: 'q-demo-math-2',
      opponent_question_id: 'q-demo-math-3',
      challenger_result: 'correct',
      opponent_result: 'correct',
      challenger_steal_result: null,
      opponent_steal_result: null,
      challenger_points: 10,
      opponent_points: 15,
      winner_id: 'usr-demo-stu-2',
      round_started_at: isoTimestampHoursAgo(14),
      round_duration_sec: 120,
      created_at: isoTimestampHoursAgo(15),
      completed_at: isoTimestampHoursAgo(14),
    },
    {
      id: 'ch-demo-2',
      challenger_id: 'usr-demo-stu-7',
      opponent_id: 'usr-demo-stu-8',
      subject_id: 'sub-science',
      subject_name: 'Science',
      status: 'pending',
      challenger_question_id: 'q-demo-sci-4',
      opponent_question_id: 'q-demo-sci-3',
      challenger_result: null,
      opponent_result: null,
      challenger_steal_result: null,
      opponent_steal_result: null,
      challenger_points: 0,
      opponent_points: 0,
      winner_id: null,
      round_started_at: now,
      round_duration_sec: 120,
      created_at: isoTimestampHoursAgo(2),
      completed_at: null,
    },
  );

  db.demo_school_initialized = true;
  db.demo_school_version = DEMO_SEED_VERSION;
  db.demo_school_removed = false;

  saveDb();

  return {
    created: true,
    school_id: DEMO_SCHOOL_ID,
    school_name: DEMO_SCHOOL_NAME,
    subjects_count: DEMO_SUBJECT_DEFINITIONS.length,
    questions_count: demoQuestions.length,
    users_count: DEMO_USERS_BLUEPRINT.length,
    classes_count: 4,
    credentials: getDemoCredentialsOverview(),
    credentials_grouped: getDemoCredentialsGrouped(),
  };
}
