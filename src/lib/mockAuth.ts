export interface MockTeacherAccount {
  userId: number;
  username: string;
  nickName: string;
}

export const MOCK_USER_STORAGE_KEY = "pm_interview_mock_user_id";
export const MOCK_USER_HEADER = "X-User-Id";

export const MOCK_TEACHERS: MockTeacherAccount[] = [
  { userId: 1001, username: "teacher_zhang", nickName: "张老师" },
  { userId: 1002, username: "teacher_li", nickName: "李老师" },
];

export const DEFAULT_TEACHER: MockTeacherAccount = MOCK_TEACHERS[0];

export function findMockTeacher(userId: number | string | null | undefined): MockTeacherAccount {
  const numeric = Number(userId);
  return MOCK_TEACHERS.find((item) => item.userId === numeric) ?? DEFAULT_TEACHER;
}

export function getCurrentMockUserId(): number {
  if (typeof window === "undefined") return DEFAULT_TEACHER.userId;
  try {
    const saved = window.localStorage.getItem(MOCK_USER_STORAGE_KEY);
    return findMockTeacher(saved).userId;
  } catch {
    return DEFAULT_TEACHER.userId;
  }
}

export function setCurrentMockUserId(userId: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MOCK_USER_STORAGE_KEY, String(findMockTeacher(userId).userId));
  } catch {
    // ignore storage errors
  }
}
