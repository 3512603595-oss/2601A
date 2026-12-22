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

/** 答题卡归属教师 ID；旧数据缺少 creatorId 时按张老师（1001）处理，与展示字段一致 */
export function ownerIdOf(record: RawSheetRecord): number {
  const id = record.contentJson?.creatorId;
  return typeof id === "number" ? id : 1001;
}

export function toSummaryVO(record: RawSheetRecord, userId: number): AnswerSheetSummaryVO {
  const content = record.contentJson;
  const createdAt = content?.createdAt || "2026-11-17";
  return {
    id: record.sheetId,
    title: typeof content?.title === "string" && content.title ? content.title : "未命名答题卡",
    creatorId: content?.creatorId ?? 1001,
    creatorName: content?.creator || "张老师",
    isPublic: Boolean(content?.isPublic),
    mine: ownerIdOf(record) === userId,
    version: record.version ?? 0,
    genStatus: 0,
    genStage: null,
    genError: null,
    bindingCount: 0,
    createTime: `${createdAt} 10:00:00`,
    updateTime: record.updateTime || `${createdAt} 14:00:00`,
  };
}

export function toDetailVO(record: RawSheetRecord, userId: number): AnswerSheetDetailVO {
  return {
    ...toSummaryVO(record, userId),
    content: record.contentJson,
    layout: record.layoutJson ?? null,
    pages: [],
    genWarnings: [],
    bindings: [],
  };
}

function persistStore(): void {
  const content = Array.from(getStore().values())
    .map((record) => JSON.stringify(record))
    .join("\n") + "\n";
  const tmp = `${DATA_FILE}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  let fd: number | null = null;
  try {
    fd = fs.openSync(tmp, "w");
    fs.writeFileSync(fd, content, "utf-8");
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmp, DATA_FILE);
  } catch (error) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        /* ignore */
      }
    }
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* ignore */
    }
    throw error;
  }
}

/**
 * 所有写操作的唯一入口：变更 → 原子写盘；写盘失败回滚内存，保证内存与磁盘一致。
 * 约定：已在 Map 中的 record 对象不可原地修改，必须构造新对象再 store.set(id, next)。
 */
export function mutateStore(mutator: (store: Map<string, RawSheetRecord>) => void): void {
  const store = getStore();
  const backup = new Map(store);
  mutator(store);
  try {
    persistStore();
  } catch (error) {
    store.clear();
    backup.forEach((value, key) => store.set(key, value));
    throw error;
  }
}

export function createNewRecords(items: Array<{ title: string; content: AnswerSheet }>): RawSheetRecord[] {
  const created: RawSheetRecord[] = [];
  mutateStore((store) => {
    items.forEach(({ title, content }) => {
      const sheetId = randomSheetId();
      const safeTitle =
        (typeof title === "string" && title) ||
        (typeof content.title === "string" && content.title) ||
        "未命名答题卡";
      const nextContent: AnswerSheet = { ...content, id: sheetId, title: safeTitle };
      const record: RawSheetRecord = {
        sheetId,
        version: 0,
        deleted: 0,
        contentJson: nextContent,
        updateTime: nowTimeStr(),
      };
      store.set(sheetId, record);
      created.push(record);
    });
  });
  return created;
}

export function createNewRecord(title: string, content: AnswerSheet): RawSheetRecord {
  return createNewRecords([{ title, content }])[0];
}

export function updateRecordTime(): string {
  return nowTimeStr();
}
