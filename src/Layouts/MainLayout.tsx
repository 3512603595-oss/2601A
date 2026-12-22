"use client";

import React from "react";
import { useAuth } from "@/components/AuthProvider";

const MainLayout: React.FC<React.PropsWithChildren> = ({ children }) => {
  const { user, teachers, switchUser } = useAuth();

  return (
    <div className="w-screen h-screen flex flex-col bg-[#F6F7FA] overflow-hidden">
      <div className="h-[36px] flex-none px-[20px] bg-[#1F2430] text-[#E5E7EB] text-[12px] flex items-center justify-between">
        <span className="text-[#9CA3AF]">PaperMaker 全栈面试沙箱（请求自动携带 X-User-Id）</span>
        <div className="flex items-center gap-[8px]">
          <span className="text-[#9CA3AF]">当前登录身份：</span>
          {teachers.map((teacher) => {
            const active = user?.userId === teacher.userId;
            return (
              <button
                key={teacher.userId}
                type="button"
                onClick={() => !active && switchUser(teacher.userId)}
                className={`px-[10px] py-[2px] rounded-[4px] border text-[12px] cursor-pointer transition-colors ${
                  active
                    ? "bg-[#165DFF] border-[#165DFF] text-white font-[500]"
                    : "bg-transparent border-[#4B5563] text-[#D1D5DB] hover:border-[#9CA3AF]"
                }`}
              >
                {teacher.nickName} ({teacher.userId})
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">{children}</div>
    </div>
  );
};

export default MainLayout;
