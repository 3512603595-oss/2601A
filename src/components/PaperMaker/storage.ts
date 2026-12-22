// 答题卡读写：统一走 axon /api/v1/answer-sheets，本地只保留旧 localStorage 数据的一次性导入
import {
  deleteAnswerSheet,
  getAnswerSheetDetail,
  getAnswerSheetGeneration,
  getAnswerSheetPage,
  patchAnswerSheetPublic,
  postAnswerSheetClone,
  postAnswerSheetCreate,
  postAnswerSheetGenerate,
  postAnswerSheetGenerationRetry,
  postAnswerSheetImport,
  putAnswerSheet,
} from "@/services/answerSheet";
import type {
  AnswerSheetDetailVO,
  AnswerSheetGenerateDTO,
  AnswerSheetLayout,
  AnswerSheetPageQueryDTO,
} from "@/types/api/answerSheet";
import { STORAGE_KEY } from "./constants";
import { parseSheetsFromJson } from "./importJson";
import type { AnswerSheet } from "./types";
import { DEFAULT_SETTINGS } from "./types";

function nowDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** 后端返回的 content 可能来自 AI 生成或旧数据，统一过一遍导入时的规整逻辑；规整失败则原样使用 */
export function normalizeContent(detail: AnswerSheetDetailVO): AnswerSheet | null {
  const raw = detail.content;
  if (!raw) return null;
  let sheet: AnswerSheet = raw;
  try {
    const [parsed] = parseSheetsFromJson(JSON.stringify(raw), {
      creator: detail.creatorName,
      creatorId: detail.creatorId,
      createdAt: detail.createTime?.slice(0, 10),
    });
    if (parsed) sheet = parsed;
  } catch {
    /* 结构不完整时退回原始 content */
  }
  return {
    ...sheet,
    id: detail.id,
    title: sheet.title || detail.title,
    isPublic: detail.isPublic,
    settings: { ...DEFAULT_SETTINGS, ...sheet.settings },
    sections: Array.isArray(sheet.sections) ? sheet.sections : [],
  };
}

export function listSheets(query: AnswerSheetPageQueryDTO) {
  return getAnswerSheetPage(query);
}

export function getSheet(id: string) {
  return getAnswerSheetDetail(id);
}

export function createSheet(partial: { title?: string; creator: string; creatorId?: number }) {
  const title = partial.title || "未命名答题卡";
  const content: AnswerSheet = {
    id: "",
    title,
    creator: partial.creator,
    creatorId: partial.creatorId,
    createdAt: nowDate(),
    isPublic: false,
    settings: { ...DEFAULT_SETTINGS },
    sections: [],
  };
  return postAnswerSheetCreate({ title, content });
}

export function saveSheet(
  id: string,
  payload: { baseVersion: number; content: AnswerSheet; layout: AnswerSheetLayout; pages: Blob[] },
) {
  return putAnswerSheet(id, payload);
}

export function deleteSheet(id: string) {
  return deleteAnswerSheet(id);
}

export function cloneSheet(id: string) {
  return postAnswerSheetClone(id);
}

export function togglePublic(id: string, isPublic: boolean) {
  return patchAnswerSheetPublic(id, isPublic);
}

export function generateSheet(params: AnswerSheetGenerateDTO) {
  return postAnswerSheetGenerate(params);
}

export function getGeneration(id: string) {
  return getAnswerSheetGeneration(id, { skipErrorMessage: true });
}

export function retryGeneration(id: string) {
  return postAnswerSheetGenerationRetry(id);
}

/** 把答题卡 JSON 导入到服务端；id 由后端重新分配 */
export async function importSheetsFromJson(text: string, meta?: { creator?: string; creatorId?: number }) {
  const parsed = parseSheetsFromJson(text, { ...meta, createdAt: nowDate() });
  return postAnswerSheetImport(parsed.map((sheet) => ({ ...sheet, id: "" })));
}

// ==================== 旧版本地数据（fd_paper_maker_sheets）====================

export const INITIAL_LEGACY_COUNT = (() => {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return 0;
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed.length : 0;
})();

export function readLegacySheets(): AnswerSheet[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function clearLegacySheets() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(STORAGE_KEY);
}

/** 旧数据逐份规整后一次性提交到 /import；规整不了的保持原样交给后端 */
export async function importLegacySheets(meta?: { creator?: string; creatorId?: number }) {
  const legacy = readLegacySheets();
  const sheets = legacy.map((sheet) => {
    try {
      return parseSheetsFromJson(JSON.stringify(sheet), { ...meta, createdAt: sheet.createdAt })[0] ?? sheet;
    } catch {
      return sheet;
    }
  });
  return postAnswerSheetImport(sheets);
}
