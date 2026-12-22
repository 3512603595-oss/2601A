"use client";

import React from "react";
import { LeftOutlined } from "@ant-design/icons";
import { WORKBENCH_TITLE } from "@/components/Correct/Workbench/constant";

export const WorkbenchCrumb: React.FC<{ title: string; onBack: () => void }> = ({ title, onBack }) => (
  <div className="ml-[10px] flex items-center gap-[8px] text-[16px] leading-[24px] font-[600]">
    <span
      role="button"
      tabIndex={0}
      className="flex items-center gap-[4px] text-[#999999] cursor-pointer hover:text-[#2B72FF] transition-colors"
      onClick={onBack}
      onKeyDown={(e) => {
        if (e.key === "Enter") onBack();
      }}
    >
      <LeftOutlined className="text-[12px]" />
      {WORKBENCH_TITLE}
    </span>
    <span className="text-[#999999]">/</span>
    <span className="text-[#1F1F1F]">{title}</span>
  </div>
);
