"use client";

import React from "react";
import { App, ConfigProvider } from "antd";
import type { ThemeConfig } from "antd";

/**
 * 答题卡制作的视觉基调，向批改模块看齐：
 * 主色取批改模块新建按钮（PaperOperate / DailyOperate）与异常处理页操作文字的 #165DFF，
 * 圆角取批改模块按钮、输入框的 8px。
 */
export const PM_PRIMARY = "#165DFF";

const PM_THEME: ThemeConfig = {
  token: { colorPrimary: PM_PRIMARY, borderRadius: 8 },
};

/** 答题卡制作页面的外层：统一 antd 主题，并提供 App.useApp() 的 message / modal（随主题着色） */
export const PaperMakerTheme: React.FC<React.PropsWithChildren> = ({ children }) => (
  <ConfigProvider theme={PM_THEME}>
    <App component={false}>{children}</App>
  </ConfigProvider>
);

/** 顶部操作按钮（配合 ButCom 使用），与「+ 试卷批改」「+ 日常批改」同款 */
const BTN_BASE =
  "h-[32px] px-[16px] rounded-[8px] inline-flex items-center justify-center gap-[4px] text-[14px] leading-[18px] font-[500] select-none";
export const PM_BTN_PRIMARY = `${BTN_BASE} bg-[#165DFF] text-[#FFFFFF] hover:opacity-90 transition-opacity`;
export const PM_BTN_SECONDARY = `${BTN_BASE} border border-[#EFEFEF] bg-[#FFFFFF] text-[#1F1F1F] hover:bg-[#F6F6F6] transition-colors`;
