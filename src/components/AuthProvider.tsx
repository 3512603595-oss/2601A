"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
  DEFAULT_TEACHER,
  MOCK_TEACHERS,
  findMockTeacher,
  getCurrentMockUserId,
  setCurrentMockUserId,
  type MockTeacherAccount,
} from "@/lib/mockAuth";

export type AuthUser = MockTeacherAccount;

interface AuthContextValue {
  user: AuthUser | null;
  teachers: AuthUser[];
  switchUser: (userId: number) => void;
}

const AuthContext = createContext<AuthContextValue>({
  user: DEFAULT_TEACHER,
  teachers: MOCK_TEACHERS,
  switchUser: () => {},
});

export const AuthProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  const [user, setUser] = useState<AuthUser>(DEFAULT_TEACHER);

  useEffect(() => {
    setUser(findMockTeacher(getCurrentMockUserId()));
  }, []);

  const switchUser = useCallback((userId: number) => {
    const next = findMockTeacher(userId);
    setCurrentMockUserId(next.userId);
    setUser(next);
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  }, []);

  return <AuthContext.Provider value={{ user, teachers: MOCK_TEACHERS, switchUser }}>{children}</AuthContext.Provider>;
};

export const useAuth = () => useContext(AuthContext);
