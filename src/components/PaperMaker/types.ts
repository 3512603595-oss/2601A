export type SheetMode = "online" | "manual";
export type ColumnCount = 1 | 2 | 3;
export type ExamNoType = "ticket" | "barcode";
export type TfType = "tf" | "ab";
export type ObjArrange = "horizontal" | "vertical";
export type SectionType = "objective" | "fill" | "solve" | "cnEssay" | "enEssay" | "optional";
export type ObjectiveTopicId = 10 | 11 | 12;
export type FillingType = 1 | 2 | 3;

export interface ObjectiveStage {
  topicId: ObjectiveTopicId;
  tmStart: number;
  tmEnd: number;
  optionsNum: number;
  score: number;
}

export interface FillStage {
  tmStart: number;
  tmEnd: number;
  score: number;
  spaceNum: number;
}

export interface SolveStage {
  tmStart: number;
  tmEnd: number;
  score: number;
}

export interface OptionalStage {
  tmStart: number;
  tmEnd: number;
  score: number;
  selectRule: string;
  fillingType: FillingType;
}

export interface EssayConfig {
  tmId: number;
  score: number;
  wordCount?: number;
  markCount?: number;
  minCount?: number;
  rowCount?: number;
  isOptional?: boolean;
  xzNum?: number;
}

export type RichAlign = "left" | "center" | "right";

export type RichBlock =
  | { id: string; type: "text"; text: string; html?: string }
  | { id: string; type: "image"; src: string; width: number; height: number }
  | { id: string; type: "blank"; width: number }
  | { id: string; type: "formula"; latex: string }
  | { id: string; type: "style"; align?: RichAlign; lineHeight?: string };

export interface SheetSection {
  id: string;
  type: SectionType;
  title: string;
  indexName: string;
  showDetailScore: boolean;
  halfScore: boolean;
  groupNum?: number;
  rowCount?: number;
  needUnderline?: boolean;
  underlineRows?: number;
  stages?: Array<ObjectiveStage | FillStage | SolveStage | OptionalStage>;
  essay?: EssayConfig;
  /** 解答题/选做题按题号单独设置的答题区高度（px） */
  itemHeights?: Record<number, number>;
  /** 按题号存放的答题区富文本块（文本 / 图片 / 空） */
  itemContents?: Record<number, RichBlock[]>;
}

export interface SheetSettings {
  mode: SheetMode;
  columns: ColumnCount;
  examNoType: ExamNoType;
  showNotice: boolean;
  showPageNum: boolean;
  tfType: TfType;
  objArrange: ObjArrange;
  showSectionScore: boolean;
  showSeal: boolean;
  // 注意事项里缺考标记旁是否加作弊标记（旧数据没有该字段，按 false）
  showCheatMark: boolean;
  // 标题下的考生信息栏：每行若干字段名，按行换行（旧数据没有该字段，按默认一行「年级 班级 姓名」）
  infoFields: string[][];
  // 贴条形码区拖动后的尺寸（px，含边框）；没有该字段时高 145、宽度撑满单元格
  barcodeSize?: BarcodeSize;
  // 贴条形码区相对默认位置向下移动的距离（px）；只在显示注意事项时生效
  barcodeTop?: number;
  // 目标总分：分数汇总里用来核对分数分配，不影响卡面
  targetScore?: number;
}

export interface BarcodeSize {
  width: number;
  height: number;
}

export interface AnswerSheet {
  // 后端答题卡 ID（24 位小写字母和数字），未保存到后端时为空串
  id: string;
  // 纯文本标题：列表、PDF 文件名等处使用；有 titleBlocks 时由其文字同步而来
  title: string;
  // 卡面标题富文本（可多行、每行不同字号）；旧数据没有该字段，按 title 纯文本显示
  titleBlocks?: RichBlock[];
  creator: string;
  creatorId?: number;
  createdAt: string;
  isPublic: boolean;
  settings: SheetSettings;
  sections: SheetSection[];
}

export const DEFAULT_SETTINGS: SheetSettings = {
  mode: "online",
  columns: 3,
  examNoType: "barcode",
  showNotice: true,
  showPageNum: true,
  tfType: "tf",
  objArrange: "horizontal",
  showSectionScore: true,
  showSeal: false,
  showCheatMark: false,
  infoFields: [["年级", "班级", "姓名"]],
};

/** 考生信息栏文本（每行一组，字段用空格或逗号分隔）→ 按行的字段名；空行和空字段丢掉 */
export function parseInfoFields(text: string): string[][] {
  return text
    .split(/\r?\n/)
    .map((line) =>
      line
        .split(/[\s,，、]+/)
        .map((field) => field.trim().slice(0, 20))
        .filter(Boolean),
    )
    .filter((line) => line.length > 0);
}

/** 按行的字段名 → 编辑用文本 */
export function formatInfoFields(lines: string[][]): string {
  return lines.map((line) => line.join(" ")).join("\n");
}

export const DEFAULT_NOTICE = [
  "1. 答题前请将学校、姓名、年级、班级等填写清楚。",
  "2. 客观题必须使用2B铅笔填涂,作图部分必须使用2B铅笔作图,修改时用橡皮擦干净。",
  "3. 主观题（除作图部分）必须使用黑色签字笔书写。",
  "4. 必须在题号对应的答题区域内作答,超出答题区域书写无效。",
  "5. 保持答卷清洁完整。",
];
