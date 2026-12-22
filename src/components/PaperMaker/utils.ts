import { CN_INDEX, MAX_SCORE_MANUAL_3COL, MAX_SCORE_ONLINE, OPTION_LETTERS, SECTION_LABEL } from "./constants";
import type {
  AnswerSheet,
  FillStage,
  ObjectiveStage,
  OptionalStage,
  RichBlock,
  SectionType,
  SheetSection,
  SolveStage,
} from "./types";

export const DEFAULT_BLANK_WIDTH = 72;
export const BLANK_SPACE_STEP = 12;
export const MIN_BLANK_WIDTH = 24;
export const DEFAULT_FILL_ROW_H = 38;
const EST_COL_W = 360;
const FILL_LINE_H = 22;
/** 正文有换行的填空题行高（CSS px，8mm），与 sheet.css 的 .pm-fill-q.is-multiline 一致，保证换行后的空有书写高度 */
export const FILL_MULTILINE_LINE_H = 32;

/** 填空题正文是否有人工换行（有换行时放大行高） */
export function blocksHaveLineBreak(blocks: RichBlock[]): boolean {
  return blocks.some((block) => block.type === "text" && (block.text || "").includes("\n"));
}
const FILL_LABEL_W = 28;
const FILL_Q_GAP = 12;
const FILL_SCORE_W = 36;

export function nextSectionIndexName(sections: SheetSection[]): string {
  return CN_INDEX[sections.length] ?? String(sections.length + 1);
}

export function defaultSectionTitle(type: SectionType): string {
  return SECTION_LABEL[type];
}

export function optionLabels(topicId: number, optionsNum: number, tfType: "tf" | "ab"): string[] {
  if (topicId === 10) {
    return tfType === "ab" ? ["A", "B"] : ["T", "F"];
  }
  const n = Math.max(1, Math.min(26, Math.floor(Number(optionsNum) || 1)));
  return OPTION_LETTERS.slice(0, n).split("");
}

export function parseSelectRule(rule?: string): { total: number; pick: number } {
  const matched = String(rule || "").match(/(\d+)\s*选\s*(\d+)/);
  if (!matched) return { total: 0, pick: 1 };
  return { total: Number(matched[1]), pick: Number(matched[2]) };
}

export function optionalRulesForCount(count: number): string[] {
  const n = Math.max(2, count);
  const rules: string[] = [];
  for (let pick = 1; pick < n; pick += 1) rules.push(`${n}选${pick}`);
  return rules.length ? rules : [`${n}选1`];
}

export function keepNumber(value: number | string | null | undefined, current: number): number {
  if (value === null || value === undefined || value === "") return current;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : current;
}

export function expandStageIds(tmStart: number, tmEnd: number): number[] {
  const start = Math.min(tmStart, tmEnd);
  const end = Math.max(tmStart, tmEnd);
  // 历史脏数据里的超大 / 非法题号不能让前端陷入死循环
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end - start + 1 > 10000) {
    return [];
  }
  const ids: number[] = [];
  for (let i = 0; i < end - start + 1; i += 1) ids.push(start + i);
  return ids;
}

export function sectionQuestionIds(section: SheetSection): number[] {
  if (section.essay) return [section.essay.tmId];
  const ids: number[] = [];
  (section.stages ?? []).forEach((stage) => {
    ids.push(...expandStageIds(stage.tmStart, stage.tmEnd));
  });
  return ids;
}

const SCORE_SCALE = 100;

function toScoreUnits(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * SCORE_SCALE) : 0;
}

function sectionScoreUnits(section: SheetSection): number {
  if (section.essay) return toScoreUnits(section.essay.score);
  const rawUnits = (section.stages ?? []).reduce((sum, stage) => {
    const count = expandStageIds(stage.tmStart, stage.tmEnd).length;
    return sum + count * toScoreUnits(stage.score);
  }, 0);
  if (section.type !== "optional") return rawUnits;
  const ids = sectionQuestionIds(section);
  if (!ids.length) return 0;
  const first = section.stages?.find(isOptionalStage);
  const pick = Math.max(1, Math.min(ids.length, parseSelectRule(first?.selectRule).pick || 1));
  return Math.round((rawUnits * pick) / ids.length);
}

export function sectionScore(section: SheetSection): number {
  return sectionScoreUnits(section) / SCORE_SCALE;
}

export function sheetTotalScore(sheet: AnswerSheet): number {
  return sheet.sections.reduce((sum, section) => sum + sectionScoreUnits(section), 0) / SCORE_SCALE;
}

export function usedQuestionIds(sheet: AnswerSheet, excludeSectionId?: string): Set<number> {
  const used = new Set<number>();
  sheet.sections.forEach((section) => {
    if (section.id === excludeSectionId) return;
    sectionQuestionIds(section).forEach((id) => used.add(id));
  });
  return used;
}

export function nextQuestionStart(sheet: AnswerSheet): number {
  const used = usedQuestionIds(sheet);
  let n = 1;
  while (used.has(n)) n += 1;
  return n;
}

export function validateQuestionRange(
  sheet: AnswerSheet,
  tmStart: number,
  tmEnd: number,
  excludeSectionId?: string,
): string | null {
  if (!tmStart || !tmEnd || tmStart > tmEnd) return "题号范围不合法";
  const used = usedQuestionIds(sheet, excludeSectionId);
  for (let i = tmStart; i <= tmEnd; i += 1) {
    if (used.has(i)) return `题号 ${i} 已存在，请勿重复`;
  }
  return null;
}

export function scoreLimit(sheet: AnswerSheet): number {
  return sheet.settings.mode === "manual" && sheet.settings.columns === 3
    ? MAX_SCORE_MANUAL_3COL
    : MAX_SCORE_ONLINE;
}

export function formatSectionHeading(section: SheetSection, showScore: boolean): string {
  const score = sectionScore(section);
  let title = section.title;
  if (section.type === "optional") {
    const ids = sectionQuestionIds(section);
    const first = section.stages?.find(isOptionalStage);
    const parsed = parseSelectRule(first?.selectRule);
    const total = ids.length || parsed.total || 0;
    const pick = Math.max(1, Math.min(total || 1, parsed.pick || 1));
    if (!title || title === SECTION_LABEL.optional || title.startsWith("选做题，在以下")) {
      title = `选做题，在以下${total}题内选择${pick}题进行解答，并用2B铅笔将所选题目对应题号涂黑`;
    }
  }
  const base = `${section.indexName}、${title}`;
  return showScore ? `${base}（${trimScore(score)}分）` : base;
}

/** 富文本块里的文字拼成一行纯文本（换行、连续空白合成一个空格），用于同步纯文本标题 */
export function richPlainText(blocks: RichBlock[]): string {
  return blocks
    .map((block) => (block.type === "text" ? block.text : block.type === "blank" ? " " : ""))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

export function trimScore(score: number): string {
  return Number.isInteger(score) ? String(score) : String(Math.round(score * 10) / 10);
}

/** 页脚页码：按物理纸面编号「第 1 页（正面）、第 2 页（反面）……」，与栏数无关（pageIndex 从 0 起） */
export function pageLabel(pageIndex: number): string {
  return `第 ${pageIndex + 1} 页`;
}

type AnyStage = ObjectiveStage | FillStage | SolveStage | OptionalStage;

/** 从题号区间里摘掉一道小题，必要时把区间拆成两段 */
export function removeQuestionFromStages(stages: AnyStage[] = [], tmId: number): AnyStage[] {
  const next: AnyStage[] = [];
  stages.forEach((stage) => {
    if (tmId < stage.tmStart || tmId > stage.tmEnd) {
      next.push(stage);
      return;
    }
    if (stage.tmStart <= tmId - 1) next.push({ ...stage, tmEnd: tmId - 1 });
    if (tmId + 1 <= stage.tmEnd) next.push({ ...stage, tmStart: tmId + 1 });
  });
  return next;
}

/** 单独改一道小题的分数：把它从所在区间里拆出来 */
export function setQuestionScoreInStages(stages: AnyStage[] = [], tmId: number, score: number): AnyStage[] {
  const next: AnyStage[] = [];
  stages.forEach((stage) => {
    if (tmId < stage.tmStart || tmId > stage.tmEnd) {
      next.push(stage);
      return;
    }
    if (stage.tmStart <= tmId - 1) next.push({ ...stage, tmEnd: tmId - 1 });
    next.push({ ...stage, tmStart: tmId, tmEnd: tmId, score });
    if (tmId + 1 <= stage.tmEnd) next.push({ ...stage, tmStart: tmId + 1 });
  });
  return next;
}

export function isObjectiveStage(stage: unknown): stage is ObjectiveStage {
  return typeof stage === "object" && stage !== null && "optionsNum" in stage;
}

export function isFillStage(stage: unknown): stage is FillStage {
  return typeof stage === "object" && stage !== null && "spaceNum" in stage;
}

export function isOptionalStage(stage: unknown): stage is OptionalStage {
  return typeof stage === "object" && stage !== null && "selectRule" in stage;
}

export function isSolveStage(stage: unknown): stage is SolveStage {
  return typeof stage === "object" && stage !== null && "tmStart" in stage && !("optionsNum" in stage) && !("spaceNum" in stage) && !("selectRule" in stage);
}

export function createId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createTextBlock(text = "文本"): RichBlock {
  return { id: createId(), type: "text", text };
}

export function createBlankBlock(width = DEFAULT_BLANK_WIDTH): RichBlock {
  return { id: createId(), type: "blank", width };
}

export function createImageBlock(src: string, width: number, height: number): RichBlock {
  return { id: createId(), type: "image", src, width, height };
}

export function createFormulaBlock(latex: string): Extract<RichBlock, { type: "formula" }> {
  return { id: createId(), type: "formula", latex };
}

export function defaultFillBlocks(spaceNum: number, tmId: number): RichBlock[] {
  const n = Math.max(1, spaceNum || 1);
  return Array.from({ length: n }, (_, i) => ({
    id: `fill-${tmId}-blank-${i}`,
    type: "blank" as const,
    width: DEFAULT_BLANK_WIDTH,
  }));
}

export function resolveQuestionBlocks(section: SheetSection, tmId: number, spaceNum = 1): RichBlock[] {
  const stored = section.itemContents?.[tmId];
  if (stored) return stored;
  if (section.type === "fill") return defaultFillBlocks(spaceNum, tmId);
  return [];
}

export function questionHasImage(section: SheetSection, tmId: number): boolean {
  return (section.itemContents?.[tmId] ?? []).some((block) => block.type === "image" || block.type === "formula");
}

function charVisualWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    if (ch === "\n") continue;
    width += ch.charCodeAt(0) > 127 ? 12 : 7;
  }
  return width;
}

export function fillRowInnerWidth(columns = 1): number {
  return (columns === 3 ? 560 - 66 : 840 - 100) - 20;
}

export function estimateBlocksHeight(blocks: RichBlock[], colWidth = EST_COL_W, lineH = FILL_LINE_H): number {
  if (!blocks.length) return 0;
  let height = 8;
  let inlineW = 0;
  const flushInline = () => {
    if (inlineW <= 0) return;
    height += lineH;
    inlineW = 0;
  };
  blocks.forEach((block) => {
    if (block.type === "style") return;
    if (block.type === "image") {
      flushInline();
      height += block.height + 8;
      return;
    }
    if (block.type === "formula") {
      flushInline();
      height += 36;
      return;
    }
    // 人工换行：每个换行结束当前行（空行也占一行）
    if (block.type === "text" && (block.text || "").includes("\n")) {
      const parts = (block.text || "").split("\n");
      parts.forEach((part, idx) => {
        if (part) {
          const w = charVisualWidth(part);
          if (inlineW + w > colWidth && inlineW > 0) flushInline();
          inlineW += w;
        }
        if (idx < parts.length - 1) {
          if (inlineW > 0) flushInline();
          else height += lineH;
        }
      });
      return;
    }
    const w =
      block.type === "blank"
        ? (block.width || DEFAULT_BLANK_WIDTH) + 12
        : Math.max(16, charVisualWidth(block.text || " "));
    if (inlineW + w > colWidth && inlineW > 0) flushInline();
    inlineW += w;
  });
  flushInline();
  return height;
}

export function fillQuestionHeight(section: SheetSection, tmId: number, spaceNum: number): number {
  const blocks = resolveQuestionBlocks(section, tmId, spaceNum);
  if (!blocks.length) return DEFAULT_FILL_ROW_H;
  const lineH = blocksHaveLineBreak(blocks) ? FILL_MULTILINE_LINE_H : FILL_LINE_H;
  return Math.max(DEFAULT_FILL_ROW_H, estimateBlocksHeight(blocks, EST_COL_W, lineH) + 16);
}

export function defaultSolveHeight(section: SheetSection): number {
  return section.needUnderline ? 28 * (section.underlineRows || 6) + 40 : 168;
}

export function estimateFillQuestionWidth(section: SheetSection, tmId: number, spaceNum: number): number {
  const blocks = resolveQuestionBlocks(section, tmId, spaceNum);
  let line = 0;
  let maxLine = 0;
  const flush = () => {
    maxLine = Math.max(maxLine, line);
    line = 0;
  };
  blocks.forEach((block) => {
    if (block.type === "style") return;
    if (block.type === "image") {
      flush();
      maxLine = Math.max(maxLine, block.width);
      return;
    }
    if (block.type === "formula") {
      line += 72;
      return;
    }
    if (block.type === "blank") {
      line += (block.width || DEFAULT_BLANK_WIDTH) + 8;
      return;
    }
    const parts = (block.text || "").split("\n");
    parts.forEach((part, idx) => {
      line += charVisualWidth(part);
      if (idx < parts.length - 1) flush();
    });
  });
  flush();
  return Math.max(96, FILL_LABEL_W + (section.showDetailScore ? FILL_SCORE_W : 0) + maxLine + FILL_Q_GAP);
}

export function packFillRows<T extends { tmId: number; spaceNum: number }>(
  section: SheetSection,
  questions: T[],
  columns = 1,
): Array<{ items: T[]; height: number }> {
  const perRow = section.rowCount || 1;
  const rowW = fillRowInnerWidth(columns);
  const rows: Array<{ items: T[]; height: number }> = [];
  const widthOf = (item: T) => Math.min(rowW, estimateFillQuestionWidth(section, item.tmId, item.spaceNum));
  let i = 0;
  while (i < questions.length) {
    const current = questions[i];
    if (questionHasImage(section, current.tmId)) {
      rows.push({ items: [current], height: fillQuestionHeight(section, current.tmId, current.spaceNum) });
      i += 1;
      continue;
    }
    const items = [current];
    let used = widthOf(current);
    let height = fillQuestionHeight(section, current.tmId, current.spaceNum);
    i += 1;
    while (i < questions.length && items.length < perRow && !questionHasImage(section, questions[i].tmId)) {
      const nextW = widthOf(questions[i]);
      if (used + nextW > rowW) break;
      items.push(questions[i]);
      used += nextW;
      height = Math.max(height, fillQuestionHeight(section, questions[i].tmId, questions[i].spaceNum));
      i += 1;
    }
    rows.push({ items, height });
  }
  return rows;
}

export function syncBlankCount(blocks: RichBlock[], spaceNum: number): RichBlock[] {
  const target = Math.max(1, spaceNum || 1);
  const blankCount = blocks.filter((block) => block.type === "blank").length;
  if (blankCount === target) return blocks;
  if (blankCount < target) {
    return [...blocks, ...Array.from({ length: target - blankCount }, () => createBlankBlock())];
  }
  let remain = blankCount - target;
  const next: RichBlock[] = [];
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    const block = blocks[i];
    if (remain > 0 && block.type === "blank") {
      remain -= 1;
      continue;
    }
    next.push(block);
  }
  return next.reverse();
}

export function syncFillItemContents(
  contents: Record<number, RichBlock[]> | undefined,
  stages: FillStage[],
): Record<number, RichBlock[]> | undefined {
  if (!contents) return contents;
  const ids = new Set(stages.flatMap((stage) => expandStageIds(stage.tmStart, stage.tmEnd)));
  const next: Record<number, RichBlock[]> = {};
  Object.entries(contents).forEach(([key, blocks]) => {
    const tmId = Number(key);
    if (!ids.has(tmId)) return;
    const stage = stages.find((item) => tmId >= item.tmStart && tmId <= item.tmEnd);
    next[tmId] = stage ? syncBlankCount(blocks, stage.spaceNum) : blocks;
  });
  return next;
}

export async function compressImageFile(file: File): Promise<{ src: string; width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("图片读取失败"));
      image.src = url;
    });
    const max = 800;
    let width = img.width;
    let height = img.height;
    if (width > max || height > max) {
      const scale = max / Math.max(width, height);
      width = Math.round(width * scale);
      height = Math.round(height * scale);
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d")?.drawImage(img, 0, 0, width, height);
    return { src: canvas.toDataURL("image/jpeg", 0.75), width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function appendImageBlock(blocks: RichBlock[], file: File): Promise<RichBlock[]> {
  const image = await compressImageFile(file);
  return [...blocks, createImageBlock(image.src, image.width, image.height)];
}
