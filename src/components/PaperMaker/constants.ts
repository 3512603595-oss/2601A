import type { ObjectiveTopicId, SectionType } from "./types";

export const STORAGE_KEY = "fd_paper_maker_sheets";

/** 后端对外答题卡 ID：24 位小写字母和数字 */
export const SHEET_ID_PATTERN = /^[0-9a-z]{24}$/;

export function isSheetId(value: unknown): value is string {
  return typeof value === "string" && SHEET_ID_PATTERN.test(value);
}

export const CN_INDEX = [
  "一",
  "二",
  "三",
  "四",
  "五",
  "六",
  "七",
  "八",
  "九",
  "十",
  "十一",
  "十二",
  "十三",
  "十四",
  "十五",
  "十六",
  "十七",
  "十八",
  "十九",
  "二十",
];

export const SECTION_LABEL: Record<SectionType, string> = {
  objective: "客观题",
  fill: "填空题",
  solve: "解答题",
  cnEssay: "语文作文",
  enEssay: "英语作文",
  optional: "选做题",
};

export const OBJECTIVE_TOPICS: { topicId: ObjectiveTopicId; topicName: string }[] = [
  { topicId: 11, topicName: "单选题" },
  { topicId: 12, topicName: "多选题" },
  { topicId: 10, topicName: "判断题" },
];

export const OPTION_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** 准考证号手写格与下方涂卡列数；识别区按整张涂卡表导出，位数由此统一控制 */
export const TICKET_DIGITS = 10;

export const SELECT_RULES = ["2选1", "3选1", "3选2", "4选1", "4选2", "5选1", "5选2", "6选1"];

export const MAX_SCORE_ONLINE = 99.5;
export const MAX_SCORE_MANUAL_3COL = 69.5;

/** AI 生成进度（genStage）的中文名 */
export const GEN_STAGE_LABEL: Record<string, string> = {
  queued: "排队中",
  preparing_source: "准备原卷",
  extracting_structure: "识别题目结构",
  compiling_answer_sheet: "编排答题卡",
  uploading_result: "上传结果",
  finished: "已完成",
};

export const genStageLabel = (stage?: string | null) => (stage ? GEN_STAGE_LABEL[stage] || stage : "排队中");

/** 生成进度轮询间隔 */
export const GEN_POLL_MS = 3000;
