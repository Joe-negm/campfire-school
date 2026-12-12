import type { Department, Subject, UserProfile } from '../types';

/**
 * School hierarchy ranks (higher number = higher authority):
 * 5 = Platform Owner
 * 4 = Principal (admin with staff_title 'Principal')
 * 3 = School Admin (admin)
 * 2 = Head of Department
 * 1 = Head of Subject
 * 0 = Department Staff / Subject Staff / Subject Teacher
 * -1 = Student / Parent
 */
export function getHierarchyRank(
  user: UserProfile,
  departments: Department[],
  subjects: Subject[],
): number {
  if (user.role === 'owner') return 5;
  if (user.role === 'admin') {
    return user.staff_title === 'Principal' ? 4 : 3;
  }
  if (user.role !== 'teacher') return -1;
  const isHoD =
    departments.some((d) => d.head_user_id === user.id) ||
    user.staff_title === 'Head of Department';
  if (isHoD) return 2;
  const isHoS =
    subjects.some((s) => s.head_user_id === user.id) ||
    user.staff_title === 'Head of Subject';
  if (isHoS) return 1;
  return 0;
}

export function getHierarchyLabel(
  user: UserProfile,
  departments: Department[],
  subjects: Subject[],
  lang: 'en' | 'ar' = 'en',
): string {
  const rank = getHierarchyRank(user, departments, subjects);
  const ar = lang === 'ar';
  switch (rank) {
    case 5:
      return ar ? 'مالك المنصة' : 'Platform Owner';
    case 4:
      return ar ? 'مدير المدرسة' : 'Principal';
    case 3:
      return user.staff_title || (ar ? 'مدير / مسؤول المدرسة' : 'Principal / School Admin');
    case 2:
      return ar ? 'رئيس القسم' : 'Head of Department';
    case 1:
      return ar ? 'رئيس المادة' : 'Head of Subject';
    case 0:
      return user.staff_title || (ar ? 'هيئة تدريس المادة' : 'Subject Staff');
    default:
      return user.role === 'parent'
        ? ar ? 'ولي أمر' : 'Parent / Guardian'
        : ar ? 'طالب' : 'Student';
  }
}

export function getHeadedDepartments(
  user: UserProfile,
  departments: Department[],
): Department[] {
  return departments.filter((d) => d.head_user_id === user.id);
}

export function getHeadedSubjects(user: UserProfile, subjects: Subject[]): Subject[] {
  return subjects.filter((s) => s.head_user_id === user.id);
}

export function isHeadOfDepartment(
  user: UserProfile,
  departments: Department[],
): boolean {
  return user.role === 'teacher' && getHeadedDepartments(user, departments).length > 0;
}

export function isHeadOfSubject(user: UserProfile, subjects: Subject[]): boolean {
  return user.role === 'teacher' && getHeadedSubjects(user, subjects).length > 0;
}

export function getDepartmentSubjectIds(
  dept: Department,
  users: UserProfile[],
  subjects: Subject[],
): Set<string> {
  const ids = new Set<string>(dept.subject_ids || []);
  const staffSet = new Set(dept.staff_ids || []);
  for (const u of users) {
    if (u.department_id === dept.id || staffSet.has(u.id)) {
      for (const sid of u.subject_ids || []) ids.add(sid);
      for (const sub of subjects) {
        if (sub.head_user_id === u.id) ids.add(sub.id);
      }
    }
  }
  return ids;
}

export function getAccessibleSubjectIds(
  actor: UserProfile,
  departments: Department[],
  subjects: Subject[],
  users: UserProfile[],
): Set<string> {
  if (actor.role === 'owner' || actor.role === 'admin') {
    return new Set(subjects.map((s) => s.id));
  }
  const ids = new Set<string>(actor.subject_ids || []);
  for (const s of subjects) {
    if (s.head_user_id === actor.id) ids.add(s.id);
  }
  for (const dept of getHeadedDepartments(actor, departments)) {
    for (const sid of getDepartmentSubjectIds(dept, users, subjects)) {
      ids.add(sid);
    }
  }
  return ids;
}

export function getSupervisedStaffIds(
  actor: UserProfile,
  users: UserProfile[],
  departments: Department[],
  subjects: Subject[],
): Set<string> {
  const ids = new Set<string>();
  const actorRank = getHierarchyRank(actor, departments, subjects);
  if (actorRank <= 0) return ids;

  if (actor.role === 'owner') {
    for (const u of users) {
      if (u.id !== actor.id && (u.role === 'admin' || u.role === 'teacher')) ids.add(u.id);
    }
    return ids;
  }

  if (actor.role === 'admin') {
    for (const u of users) {
      if (u.id === actor.id || (u.role !== 'teacher' && u.role !== 'admin')) continue;
      if ((actor.school_id ?? null) !== (u.school_id ?? null)) continue;
      if (getHierarchyRank(u, departments, subjects) < actorRank || (actorRank === 3 && u.role === 'teacher')) {
        ids.add(u.id);
      }
    }
    return ids;
  }

  const headedDepts = getHeadedDepartments(actor, departments);
  const headedDeptIds = new Set(headedDepts.map((d) => d.id));
  const headedDeptStaffIds = new Set(headedDepts.flatMap((d) => d.staff_ids || []));
  const headedDeptSubjectIds = new Set<string>();
  for (const d of headedDepts) {
    for (const sid of getDepartmentSubjectIds(d, users, subjects)) {
      headedDeptSubjectIds.add(sid);
    }
  }
  const headedSubjectIds = new Set(getHeadedSubjects(actor, subjects).map((s) => s.id));

  for (const u of users) {
    if (u.id === actor.id || u.role !== 'teacher') continue;
    if ((actor.school_id ?? null) !== (u.school_id ?? null)) continue;
    const uRank = getHierarchyRank(u, departments, subjects);
    if (uRank >= actorRank) continue;

    if (
      headedDepts.length > 0 &&
      ((u.department_id && headedDeptIds.has(u.department_id)) ||
        headedDeptStaffIds.has(u.id) ||
        (u.subject_ids || []).some((sid) => headedDeptSubjectIds.has(sid)) ||
        subjects.some((s) => headedDeptSubjectIds.has(s.id) && s.head_user_id === u.id))
    ) {
      ids.add(u.id);
      continue;
    }

    if (
      headedSubjectIds.size > 0 &&
      (u.subject_ids || []).some((sid) => headedSubjectIds.has(sid))
    ) {
      ids.add(u.id);
    }
  }
  return ids;
}

export function getAccessibleTeacherIds(
  actor: UserProfile,
  users: UserProfile[],
  departments: Department[],
  subjects: Subject[],
): Set<string> {
  const ids = getSupervisedStaffIds(actor, users, departments, subjects);
  ids.add(actor.id);
  return ids;
}
