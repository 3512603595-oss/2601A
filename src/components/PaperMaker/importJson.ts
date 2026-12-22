import { CN_INDEX } from "./constants";
import type {
  AnswerSheet,
  ColumnCount,
  EssayConfig,
  FillingType,
  ObjectiveTopicId,
  RichBlock,
  SectionType,
  SheetSection,
  SheetSettings,
} from "./types";
import { DEFAULT_SETTINGS } from "./types";
import { createId } from "./utils";

const SECTION_TYPES = new Set<SectionType>(["objective", "fill", "solve", "cnEssay", "enEssay", "optional"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asNumber(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** 答题卡 id：旧数据可能是数字（0、Date.now()），统一转成字符串；缺失为空串，由后端重新分配 */
function asSheetId(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

/** 考生信息栏：二维字符串数组，非法时用默认一行；允许显式空数组（不显示信息栏） */
function asInfoFields(value: unknown): string[][] {
  if (!Array.isArray(value)) return DEFAULT_SETTINGS.infoFields.map((line) => [...line]);
  return value
    .filter(Array.isArray)
    .map((line: unknown[]) =>
      line
        .filter((field): field is string => typeof field === "string")
        .map((field) => field.trim().slice(0, 20))
        .filter(Boolean),
    )
    .filter((line) => line.length > 0);
}

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/** 兼容裸 JSON、数组，以及从 markdown 代码块里复制出来的内容 */
export function extractJsonText(text: string): string {
  const trimmed = text.trim().replace(/^\uFEFF/, "");
  const fences = [...trimmed.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
  if (!fences.length) return trimmed;
  for (const fence of fences) {
    const body = fence[1].trim();
    try {
      const parsed = JSON.parse(body);
      if (looksLikeSheet(parsed) || (Array.isArray(parsed) && parsed.some(looksLikeSheet))) return body;
    } catch {
      /* 继续找下一块 */
    }
  }
  return fences[0][1].trim();
}

function looksLikeSheet(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && Array.isArray(value.sections);
}

function normalizeSettings(raw: unknown): SheetSettings {
  const source = isRecord(raw) ? raw : {};
  const columns = asNumber(source.columns, DEFAULT_SETTINGS.columns);
  return {
    mode: source.mode === "manual" ? "manual" : "online",
    columns: columns === 1 || columns === 2 || columns === 3 ? (columns as ColumnCount) : DEFAULT_SETTINGS.columns,
    examNoType: source.examNoType === "ticket" ? "ticket" : "barcode",
    showNotice: asBool(source.showNotice, DEFAULT_SETTINGS.showNotice),
    showPageNum: asBool(source.showPageNum, DEFAULT_SETTINGS.showPageNum),
    tfType: source.tfType === "ab" ? "ab" : "tf",
    objArrange: source.objArrange === "vertical" ? "vertical" : "horizontal",
    showSectionScore: asBool(source.showSectionScore, DEFAULT_SETTINGS.showSectionScore),
    showSeal: asBool(source.showSeal, DEFAULT_SETTINGS.showSeal),
    showCheatMark: asBool(source.showCheatMark, DEFAULT_SETTINGS.showCheatMark),
    infoFields: asInfoFields(source.infoFields),
    barcodeSize: asBarcodeSize(source.barcodeSize),
    barcodeTop: asBarcodeTop(source.barcodeTop),
    targetScore: asTargetScore(source.targetScore),
  };
}

function asTargetScore(raw: unknown): number | undefined {
  const score = Number(raw);
  return raw != null && Number.isFinite(score) && score > 0 ? score : undefined;
}

function asBarcodeTop(raw: unknown): number | undefined {
  const top = Number(raw);
  return Number.isFinite(top) && top > 0 ? Math.round(top) : undefined;
}

function asBarcodeSize(raw: unknown): SheetSettings["barcodeSize"] {
  if (!isRecord(raw)) return undefined;
  const width = Number(raw.width);
  const height = Number(raw.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return undefined;
  return { width: Math.round(width), height: Math.round(height) };
}

function normalizeRichBlocks(raw: unknown): RichBlock[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const blocks: RichBlock[] = [];
  raw.forEach((item) => {
    if (!isRecord(item) || typeof item.type !== "string") return;
    const id = typeof item.id === "string" && item.id ? item.id : createId();
    if (item.type === "text") {
      blocks.push({
        id,
        type: "text",
        text: String(item.text ?? ""),
        html: typeof item.html === "string" ? item.html : undefined,
      });
      return;
    }
    if (item.type === "image") {
      blocks.push({
        id,
        type: "image",
        src: String(item.src ?? ""),
        width: asNumber(item.width, 200),
        height: asNumber(item.height, 120),
      });
      return;
    }
    if (item.type === "blank") {
      blocks.push({ id, type: "blank", width: asNumber(item.width, 72) });
      return;
    }
    if (item.type === "formula") {
      blocks.push({ id, type: "formula", latex: String(item.latex ?? "") });
      return;
    }
    if (item.type === "style") {
      const align = item.align === "center" || item.align === "right" || item.align === "left" ? item.align : undefined;
      blocks.push({
        id,
        type: "style",
        align,
        lineHeight: typeof item.lineHeight === "string" ? item.lineHeight : undefined,
      });
    }
  });
  return blocks;
}

function normalizeNumberKeyed<T>(raw: unknown, mapValue: (value: unknown) => T | undefined): Record<number, T> | undefined {
  if (!isRecord(raw)) return undefined;
  const next: Record<number, T> = {};
  Object.entries(raw).forEach(([key, value]) => {
    const n = Number(key);
    if (!Number.isFinite(n)) return;
    const mapped = mapValue(value);
    if (mapped !== undefined) next[n] = mapped;
  });
  return Object.keys(next).length ? next : undefined;
}

function normalizeStages(type: SectionType, raw: unknown, title: string) {
  if (!Array.isArray(raw) || !raw.length) {
    throw new Error(`大题「${title || type}」缺少 stages`);
  }
  return raw.map((stage, index) => {
    if (!isRecord(stage)) throw new Error(`大题「${title || type}」第 ${index + 1} 段格式不正确`);
    const tmStart = asNumber(stage.tmStart, 0);
    const tmEnd = asNumber(stage.tmEnd, 0);
    const score = asNumber(stage.score, 0);
    if (tmStart < 1 || tmEnd < tmStart) {
      throw new Error(`大题「${title || type}」题号范围不合法：${tmStart}~${tmEnd}`);
    }
    if (type === "objective") {
      const topicId = asNumber(stage.topicId, 11) as ObjectiveTopicId;
      if (topicId !== 10 && topicId !== 11 && topicId !== 12) {
        throw new Error(`大题「${title || type}」topicId 不合法`);
      }
      return {
        topicId,
        tmStart,
        tmEnd,
        optionsNum: topicId === 10 ? 2 : Math.max(1, Math.min(26, asNumber(stage.optionsNum, 4))),
        score,
      };
    }
    if (type === "fill") {
      return { tmStart, tmEnd, score, spaceNum: Math.max(1, asNumber(stage.spaceNum, 1)) };
    }
    if (type === "optional") {
      const fillingType = asNumber(stage.fillingType, 1);
      if (fillingType !== 1 && fillingType !== 2 && fillingType !== 3) {
        throw new Error(`大题「${title || type}」fillingType 必须是 1/2/3`);
      }
      return {
        tmStart,
        tmEnd,
        score,
        selectRule: String(stage.selectRule || ""),
        fillingType: fillingType as FillingType,
      };
    }
    return { tmStart, tmEnd, score };
  });
}

function normalizeEssay(raw: unknown, title: string): EssayConfig {
  if (!isRecord(raw)) throw new Error(`大题「${title || "作文"}」缺少 essay`);
  const tmId = asNumber(raw.tmId, 0);
  if (tmId < 1) throw new Error(`大题「${title || "作文"}」题号不合法`);
  return {
    tmId,
    score: asNumber(raw.score, 0),
    wordCount: raw.wordCount == null ? undefined : asNumber(raw.wordCount, 800),
    markCount: raw.markCount == null ? undefined : asNumber(raw.markCount, 0),
    minCount: raw.minCount == null ? undefined : asNumber(raw.minCount, 0),
    rowCount: raw.rowCount == null ? undefined : asNumber(raw.rowCount, 15),
    isOptional: typeof raw.isOptional === "boolean" ? raw.isOptional : undefined,
    xzNum: raw.xzNum == null ? undefined : asNumber(raw.xzNum, 2),
  };
}

function normalizeSection(raw: unknown, index: number): SheetSection {
  if (!isRecord(raw)) throw new Error(`第 ${index + 1} 个大题格式不正确`);
  const type = raw.type;
  if (typeof type !== "string" || !SECTION_TYPES.has(type as SectionType)) {
    throw new Error(`第 ${index + 1} 个大题 type 不合法`);
  }
  const sectionType = type as SectionType;
  const title = String(raw.title || "");
  const isEssay = sectionType === "cnEssay" || sectionType === "enEssay";
  return {
    id: typeof raw.id === "string" && raw.id ? raw.id : createId(),
    type: sectionType,
    title,
    indexName: String(raw.indexName || CN_INDEX[index] || String(index + 1)),
    showDetailScore: asBool(raw.showDetailScore, false),
    halfScore: asBool(raw.halfScore, false),
    groupNum: raw.groupNum == null ? undefined : asNumber(raw.groupNum, 5),
    rowCount: raw.rowCount == null ? undefined : asNumber(raw.rowCount, 1),
    needUnderline: typeof raw.needUnderline === "boolean" ? raw.needUnderline : undefined,
    underlineRows: raw.underlineRows == null ? undefined : asNumber(raw.underlineRows, 6),
    stages: isEssay ? undefined : normalizeStages(sectionType, raw.stages, title),
    essay: isEssay ? normalizeEssay(raw.essay, title) : undefined,
    itemHeights: normalizeNumberKeyed(raw.itemHeights, (value) => {
      const n = Number(value);
      return Number.isFinite(n) ? n : undefined;
    }),
    itemContents: normalizeNumberKeyed(raw.itemContents, normalizeRichBlocks),
  };
}

function collectCandidates(parsed: unknown): Record<string, unknown>[] {
  if (Array.isArray(parsed)) {
    const sheets = parsed.filter(looksLikeSheet);
    if (!sheets.length) throw new Error("数组里没有包含 sections 的答题卡对象");
    return sheets;
  }
  if (looksLikeSheet(parsed)) return [parsed];
  throw new Error("JSON 不是合法的答题卡结构，顶层需要包含 sections 数组");
}

export function parseSheetsFromJson(
  text: string,
  meta?: { creator?: string; creatorId?: number; createdAt?: string },
): AnswerSheet[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonText(text));
  } catch {
    throw new Error("JSON 解析失败，请检查格式");
  }

  return collectCandidates(parsed).map((raw) => {
    const usedSectionIds = new Set<string>();
    const sections = (raw.sections as unknown[]).map((item, index) => {
      const section = normalizeSection(item, index);
      if (usedSectionIds.has(section.id)) return { ...section, id: createId() };
      usedSectionIds.add(section.id);
      return section;
    });
    return {
      id: asSheetId(raw.id),
      title: String(raw.title || "未命名答题卡"),
      titleBlocks: normalizeRichBlocks(raw.titleBlocks),
      creator: String(raw.creator || meta?.creator || "导入"),
      creatorId: typeof raw.creatorId === "number" ? raw.creatorId : meta?.creatorId,
      createdAt: typeof raw.createdAt === "string" && raw.createdAt ? raw.createdAt : meta?.createdAt || "",
      isPublic: asBool(raw.isPublic, false),
      settings: normalizeSettings(raw.settings),
      sections,
    };
  });
}
