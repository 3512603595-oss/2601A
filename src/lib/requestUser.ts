import { MOCK_USER_HEADER, findMockTeacher, type MockTeacherAccount } from "@/lib/mockAuth";

/** 从 X-User-Id 解析当前教师；缺省/未知回落为张老师（1001），与前端一致 */
export function getRequestUser(request: Request): MockTeacherAccount {
  return findMockTeacher(request.headers.get(MOCK_USER_HEADER));
}
