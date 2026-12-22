// 答题卡（制卷）接口类型，约定见 axon/docs/answer-sheet-api.md
import type { AnswerSheet } from "@/components/PaperMaker/types";

export type { AnswerSheet } from "@/components/PaperMaker/types";

// ==================== layout：保存时前端生成的版面坐标 ====================

// 坐标单位是对应页图 PNG 的像素，左上角为原点；page_index 从 0 起，对应一张物理纸面
export interface AnswerSheetBbox {
  page_index: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export type AnswerSheetQuestionKind = "objective" | "fill" | "solve" | "cnEssay" | "enEssay" | "optional";

export interface AnswerSheetLayoutPage {
  page_index: number;
  width: number;
  height: number;
}

export interface AnswerSheetLayoutQrcode {
  page_index: number;
  bbox: AnswerSheetBbox;
  // AXS1|{sheetId}|{version}|{page}，page 为物理页码，从 1 起
  code: string;
}

export interface AnswerSheetLayoutBlank {
  // 从 "1" 起
  blank_id: string;
  bbox: AnswerSheetBbox[];
}

export interface AnswerSheetLayoutQuestion {
  // 题号，与 content 中的题号一致
  tm: number;
  sectionId: string;
  kind: AnswerSheetQuestionKind;
  // 作答区；跨页的解答题有多个
  bbox: AnswerSheetBbox[];
  // 填空题每空
  blanks?: AnswerSheetLayoutBlank[];
}

export interface AnswerSheetLayout {
  schema: "axon.answer_sheet.layout/v1";
  // 本次保存后的版本，等于 baseVersion + 1
  version: number;
  // html2canvas 渲染倍率，固定 2
  scale: number;
  // 与 pages[] 文件一一对应
  pages: AnswerSheetLayoutPage[];
  // 定位点，每页 4 个，顺序为 左上、右上、左下、右下
  anchors: AnswerSheetBbox[];
  // 客观题每一横行选项左侧的长方形定位块，按页、自上而下排列（旧数据可能没有）
  rowMarks?: AnswerSheetBbox[];
  qrcodes: AnswerSheetLayoutQrcode[];
  // 贴条形码区，或准考证号涂卡区
  examNo?: { type: "barcode" | "ticket"; bbox: AnswerSheetBbox };
  // 缺考标记框
  absentMark?: AnswerSheetBbox;
  // 作弊标记框（settings.showCheatMark 打开时才有）
  cheatMark?: AnswerSheetBbox;
  questions: AnswerSheetLayoutQuestion[];
}

// ==================== VO ====================

// 0 手建，1 生成中，2 生成成功，3 生成失败
export type AnswerSheetGenStatus = 0 | 1 | 2 | 3;

// 取值来自 Omr
export type AnswerSheetGenStage =
  | "queued"
  | "preparing_source"
  | "extracting_structure"
  | "compiling_answer_sheet"
  | "uploading_result"
  | "finished";

export type AnswerSheetScope = "mine" | "public";

export interface AnswerSheetSummaryVO {
  // 对外答题卡 ID：24 位小写字母和数字
  id: string;
  title: string;
  creatorId: number;
  creatorName: string;
  isPublic: boolean;
  mine: boolean;
  // 0 表示从未保存过页图，此时不能下载，也不能关联考试
  version: number;
  genStatus: AnswerSheetGenStatus;
  genStage: AnswerSheetGenStage | string | null;
  genError: string | null;
  bindingCount: number;
  createTime: string;
  updateTime: string;
}

export interface AnswerSheetPageVO {
  pageIndex: number;
  width: number;
  height: number;
  imageUrl: string;
}

export interface AnswerSheetBindingVO {
  examId: string;
  examName: string;
  paperId: number;
  answerSheetId: string;
  sheetTitle: string;
  // 关联时使用的版本
  sheetVersion: number;
  // 答题卡当前版本
  currentVersion: number;
  // currentVersion > sheetVersion
  stale: boolean;
  bindTime: string;
  // 关联时的题目结构 JSON（原卷 AI 分析结果）地址；手建卡为 null
  questionStructureUrl?: string | null;
  // 仅关联接口返回：本次是否把答题卡原卷自动登记为原题
  originalAttached?: boolean | null;
}

export interface AnswerSheetDetailVO extends AnswerSheetSummaryVO {
  // 生成中或生成失败时可能为 null
  content: AnswerSheet | null;
  layout: AnswerSheetLayout | null;
  pages: AnswerSheetPageVO[];
  genWarnings: string[];
  bindings: AnswerSheetBindingVO[];
}

export interface AnswerSheetGenerationVO {
  id: string;
  genStatus: AnswerSheetGenStatus;
  genStage: AnswerSheetGenStage | string | null;
  genError: string | null;
  genWarnings: string[];
}

export interface AnswerSheetQrResolveVO {
  sheetId: string;
  version: number;
  page: number;
  title: string;
  currentVersion: number;
  bindings: AnswerSheetBindingVO[];
}

export interface AnswerSheetPageInfoVO {
  pageNum?: number;
  pageSize?: number;
  total?: number;
  totalPages?: number;
}

export interface PageResultVOAnswerSheetSummaryVO {
  records?: AnswerSheetSummaryVO[];
  pageInfo?: AnswerSheetPageInfoVO;
}

// ==================== DTO ====================

export interface AnswerSheetPageQueryDTO {
  // 默认 mine
  scope?: AnswerSheetScope;
  keyword?: string;
  // 默认 1
  pageNum?: number;
  // 默认 20
  pageSize?: number;
}

export interface AnswerSheetCreateDTO {
  title: string;
  content: AnswerSheet;
}

export interface AnswerSheetImportDTO {
  sheets: AnswerSheet[];
}

export interface AnswerSheetImportVO {
  imported: number;
  ids: string[];
}

export interface AnswerSheetGenerateDTO {
  // 单个 PDF/DOCX/DOC，或 page_001.png 起连续编号的图片
  files: File[];
  title: string;
  // 默认 3
  columns?: 1 | 2 | 3;
  // 默认 online
  mode?: "online" | "manual";
}

export interface AnswerSheetSaveDTO {
  baseVersion: number;
  content: AnswerSheet;
  layout: AnswerSheetLayout;
  // PNG，按页序
  pages: Blob[];
}

export interface AnswerSheetBindingDTO {
  paperId: number;
  answerSheetId: string;
}
