import fs from "fs";
import path from "path";
import type {
  AnswerSheet,
  AnswerSheetDetailVO,
  AnswerSheetLayout,
  AnswerSheetSummaryVO,
} from "@/types/api/answerSheet";

export interface RawSheetRecord {
  sheetId: string;
  version: number;
  deleted: number;
  contentJson: AnswerSheet | null;
  layoutJson?: AnswerSheetLayout | null;
  genResultJson?: unknown;
  updateTime?: string;
}

const DATA_FILE = path.join(process.cwd(), "data", "answer_sheet_export.jsonl");

const globalForStore = globalThis as unknown as {
  __sheetStore?: Map<string, RawSheetRecord>;
};

function randomSheetId(): string {
  const chars = "0123456789abcdefghijklmnopqrstuvwxyz";
  let result = "";
  for (let i = 0; i < 24; i += 1) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
  return result;
}

function nowTimeStr(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function getStore(): Map<string, RawSheetRecord> {
  if (!globalForStore.__sheetStore) {
    const map = new Map<string, RawSheetRecord>();
    if (fs.existsSync(DATA_FILE)) {
      const content = fs.readFileSync(DATA_FILE, "utf-8");
      content
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .forEach((line) => {
          try {
            const parsed = JSON.parse(line) as RawSheetRecord;
            if (parsed.sheetId) {
              map.set(parsed.sheetId, {
                ...parsed,
                updateTime: parsed.updateTime || `${parsed.contentJson?.createdAt || "2026-11-17"} 14:00:00`,
              });
            }
          } catch {
            // ignore malformed line
          }
        });
    }
    globalForStore.__sheetStore = map;
  }
  return globalForStore.__sheetStore;
}

export function toSummaryVO(record: RawSheetRecord): AnswerSheetSummaryVO {
  const content = record.contentJson;
  const createdAt = content?.createdAt || "2026-11-17";
  return {
    id: record.sheetId,
    title: content?.title || "未命名答题卡",
    creatorId: content?.creatorId ?? 1001,
    creatorName: content?.creator || "张老师",
    isPublic: Boolean(content?.isPublic),
    mine: true,
    version: record.version ?? 0,
    genStatus: 0,
    genStage: null,
    genError: null,
    bindingCount: 0,
    createTime: `${createdAt} 10:00:00`,
    updateTime: record.updateTime || `${createdAt} 14:00:00`,
  };
}

export function toDetailVO(record: RawSheetRecord): AnswerSheetDetailVO {
  return {
    ...toSummaryVO(record),
    contentJson: record.contentJson,
    layout: record.layoutJson ?? null,
    pages: [],
    genWarnings: [],
    bindings: [],
  } as unknown as AnswerSheetDetailVO;
}

export function createNewRecord(title: string, content: AnswerSheet): RawSheetRecord {
  const store = getStore();
  const sheetId = randomSheetId();
  const nextContent: AnswerSheet = { ...content, id: sheetId, title: title || content.title || "未命名答题卡" };
  const record: RawSheetRecord = {
    sheetId,
    version: 0,
    deleted: 0,
    contentJson: nextContent,
    updateTime: nowTimeStr(),
  };
  store.set(sheetId, record);
  return record;
}

export function updateRecordTime(): string {
  return nowTimeStr();
}
