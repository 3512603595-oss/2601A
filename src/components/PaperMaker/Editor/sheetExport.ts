// 保存/导出共用：把隐藏的合并画布（.pm-print-sheet）逐张纸渲染成 PNG，并量出各作答区的坐标
import type {
  AnswerSheetBbox,
  AnswerSheetLayout,
  AnswerSheetLayoutQuestion,
  AnswerSheetQuestionKind,
} from "@/types/api/answerSheet";
import type { AnswerSheet } from "../types";
import { sectionQuestionIds } from "../utils";

/** html2canvas 渲染倍率，layout.scale 固定为 2 */
export const RENDER_SCALE = 2;

export const PRINT_ROW_SELECTOR = ".pm-print-sheet .pm-sheet-row";

export type RenderedPage = {
  canvas: HTMLCanvasElement;
  blob: Blob;
  width: number;
  height: number;
};

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** 等合并画布真正渲染出来，并且分页重排稳定（连续两帧行数不变）后再截图，否则会导出空白或排版未定稿 */
export async function waitForPrintRows(maxFrames = 60): Promise<HTMLElement[]> {
  let rows: HTMLElement[] = [];
  let stable = 0;
  let lastSignature = "";
  for (let attempt = 0; attempt < maxFrames; attempt += 1) {
    await nextFrame();
    rows = Array.from(document.querySelectorAll<HTMLElement>(PRINT_ROW_SELECTOR));
    if (!rows.length) continue;
    const signature = rows
      .map((row) => `${row.querySelectorAll("[data-region]").length}:${row.getBoundingClientRect().height}`)
      .join("|");
    stable = signature === lastSignature ? stable + 1 : 0;
    lastSignature = signature;
    if (stable >= 2) break;
  }
  if (!rows.length) throw new Error("没有可导出的内容");
  await waitForImages(rows);
  return rows;
}

/** 等纸面里的图片（二维码、题干插图）都加载完 */
export async function waitForImages(rows: HTMLElement[], timeoutMs = 10000): Promise<void> {
  const images = rows.flatMap((row) => Array.from(row.querySelectorAll<HTMLImageElement>("img")));
  const pending = images.filter((img) => !img.complete || img.naturalWidth === 0);
  if (!pending.length) return;
  await Promise.race([
    Promise.all(
      pending.map(
        (img) =>
          new Promise<void>((resolve) => {
            img.addEventListener("load", () => resolve(), { once: true });
            img.addEventListener("error", () => resolve(), { once: true });
          }),
      ),
    ),
    new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs)),
  ]);
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("页图生成失败"))), "image/png");
  });
}

/** 每个 .pm-sheet-row（一张物理纸）渲染成一张 PNG */
export async function renderPages(rows: HTMLElement[]): Promise<RenderedPage[]> {
  const html2canvas = (await import("html2canvas")).default;
  const pages: RenderedPage[] = [];
  for (const row of rows) {
    const canvas = await html2canvas(row, { scale: RENDER_SCALE, backgroundColor: "#ffffff", useCORS: true });
    const blob = await canvasToBlob(canvas);
    pages.push({ canvas, blob, width: canvas.width, height: canvas.height });
  }
  return pages;
}

/** 填空题的每个空：按题内出现顺序从 "1" 编号 */
export function tagFillBlanks(root: ParentNode) {
  root.querySelectorAll<HTMLElement>('[data-region="question"][data-kind="fill"]').forEach((question) => {
    question.querySelectorAll<HTMLElement>(".pm-rich-blank").forEach((blank, index) => {
      blank.dataset.region = "blank";
      blank.dataset.blank = String(index + 1);
      blank.dataset.tm = question.dataset.tm || "";
      blank.dataset.section = question.dataset.section || "";
      blank.dataset.kind = "fill";
    });
  });
}

const ANCHOR_ORDER = ["tl", "tr", "bl", "br"];
/** 客观题选项外包的外扩量（CSS px）：盖住选项两侧「[ ]」括号（括号向外伸出约 2px） */
const OBJECTIVE_PAD_X = 4;
const OBJECTIVE_PAD_Y = 2;

/** 作答区所在题块（圆角框）：key 区分不同题块，x1/x2 为框的左右边界（同页像素） */
type QuestionFrame = { key: HTMLElement; x1: number; x2: number };

/**
 * 整题作答区左右扩到所在题块的圆角框上（上下不变），划区框完整覆盖题目所在的整行。
 * 同一题块里与它纵向重叠的其他作答区（同一行并排的客观题组、填空题）在左/右时，只扩到两者空隙的中线，互不重叠。
 * 只看同一题块：导出时同一面的几栏并排，别的栏里同一高度的题不是邻居。
 * 原地修改 boxes；填空每空、考号区等其他区域不受影响。
 */
function widenQuestionBoxes(boxes: AnswerSheetBbox[], frameOf: Map<AnswerSheetBbox, QuestionFrame>) {
  const original = boxes.map((box) => ({ ...box }));
  boxes.forEach((box, i) => {
    const frame = frameOf.get(box);
    if (!frame) return;
    const self = original[i];
    let x1 = Math.min(frame.x1, self.x1);
    let x2 = Math.max(frame.x2, self.x2);
    original.forEach((other, j) => {
      if (j === i || other.page_index !== self.page_index) return;
      if (frameOf.get(boxes[j])?.key !== frame.key) return;
      if (other.y1 >= self.y2 || other.y2 <= self.y1) return;
      if (other.x2 <= self.x1) x1 = Math.max(x1, Math.round((other.x2 + self.x1) / 2));
      else if (other.x1 >= self.x2) x2 = Math.min(x2, Math.round((self.x2 + other.x1) / 2));
    });
    box.x1 = Math.min(x1, self.x1);
    box.x2 = Math.max(x2, self.x2);
  });
}

/**
 * 量出每张纸上带 data-region 的元素坐标。
 * (元素矩形 - 纸面矩形) × (页图宽 / 纸面 CSS 宽) —— 比例换算同时抵消了任何 CSS zoom/缩放。
 */
export function measureLayout(
  rows: HTMLElement[],
  pages: Pick<RenderedPage, "width" | "height">[],
  version: number,
): AnswerSheetLayout {
  const layout: AnswerSheetLayout = {
    schema: "axon.answer_sheet.layout/v1",
    version,
    scale: RENDER_SCALE,
    pages: [],
    anchors: [],
    rowMarks: [],
    qrcodes: [],
    questions: [],
  };
  const questionMap = new Map<number, AnswerSheetLayoutQuestion>();
  /** 每个作答区所在题块圆角框的左右边界（同页像素），用于把作答区左右扩到框上 */
  const frameOf = new Map<AnswerSheetBbox, QuestionFrame>();
  const blankMap = new Map<string, AnswerSheetBbox[]>();

  rows.forEach((row, pageIndex) => {
    tagFillBlanks(row);
    const { width, height } = pages[pageIndex];
    layout.pages.push({ page_index: pageIndex, width, height });
    const rowRect = row.getBoundingClientRect();
    const ratio = width / rowRect.width;

    /** 屏幕矩形 → 页图像素框；padX/padY 为外扩的 CSS 像素（按页图比例换算） */
    const bboxOfRect = (
      rect: { left: number; top: number; right: number; bottom: number },
      padX = 0,
      padY = 0,
    ): AnswerSheetBbox | null => {
      const clampX = (v: number) => Math.min(width, Math.max(0, Math.round(v)));
      const clampY = (v: number) => Math.min(height, Math.max(0, Math.round(v)));
      // CSS 像素 → 页图像素（offsetWidth 是未缩放的布局宽度）
      const cssToImage = row.offsetWidth ? width / row.offsetWidth : ratio;
      const px = padX * cssToImage;
      const py = padY * cssToImage;
      const box = {
        page_index: pageIndex,
        x1: clampX((rect.left - rowRect.left) * ratio - px),
        y1: clampY((rect.top - rowRect.top) * ratio - py),
        x2: clampX((rect.right - rowRect.left) * ratio + px),
        y2: clampY((rect.bottom - rowRect.top) * ratio + py),
      };
      return box.x2 > box.x1 && box.y2 > box.y1 ? box : null;
    };
    const bboxOf = (el: HTMLElement): AnswerSheetBbox | null => bboxOfRect(el.getBoundingClientRect());
    /**
     * 客观题只框选项填涂格的最小外包（不含题号、分值，题号会干扰填涂识别）。
     * 外扩少许盖住选项两侧的「[ ]」括号；没有选项时退回整题元素。
     */
    const objectiveBboxOf = (el: HTMLElement): AnswerSheetBbox | null => {
      const options = Array.from(el.querySelectorAll<HTMLElement>(".pm-option"));
      if (!options.length) return bboxOf(el);
      const rects = options.map((option) => option.getBoundingClientRect());
      return bboxOfRect(
        {
          left: Math.min(...rects.map((r) => r.left)),
          top: Math.min(...rects.map((r) => r.top)),
          right: Math.max(...rects.map((r) => r.right)),
          bottom: Math.max(...rects.map((r) => r.bottom)),
        },
        OBJECTIVE_PAD_X,
        OBJECTIVE_PAD_Y,
      );
    };

    const anchors: { pos: string; box: AnswerSheetBbox }[] = [];
    const rowMarks: AnswerSheetBbox[] = [];
    row.querySelectorAll<HTMLElement>("[data-region]").forEach((el) => {
      const box = bboxOf(el);
      if (!box) return;
      const { region } = el.dataset;
      if (region === "anchor") {
        anchors.push({ pos: el.dataset.pos || "", box });
      } else if (region === "rowMark") {
        rowMarks.push(box);
      } else if (region === "qr") {
        layout.qrcodes.push({ page_index: pageIndex, bbox: box, code: el.dataset.code || "" });
      } else if (region === "examNo") {
        if (!layout.examNo) layout.examNo = { type: el.dataset.type === "ticket" ? "ticket" : "barcode", bbox: box };
      } else if (region === "absent") {
        if (!layout.absentMark) layout.absentMark = box;
      } else if (region === "cheat") {
        if (!layout.cheatMark) layout.cheatMark = box;
      } else if (region === "question") {
        const tm = Number(el.dataset.tm);
        if (!Number.isFinite(tm) || tm <= 0) return;
        let question = questionMap.get(tm);
        if (!question) {
          question = {
            tm,
            sectionId: el.dataset.section || "",
            kind: (el.dataset.kind || "solve") as AnswerSheetQuestionKind,
            bbox: [],
          };
          questionMap.set(tm, question);
        }
        if (el.dataset.kind === "objective") {
          // 客观题：选项最小外包，不参与左右扩展
          const optionsBox = objectiveBboxOf(el);
          if (optionsBox) question.bbox.push(optionsBox);
          return;
        }
        question.bbox.push(box);
        const frameEl = el.closest<HTMLElement>(".pm-section");
        const frame = frameEl ? bboxOf(frameEl) : null;
        if (frameEl && frame) frameOf.set(box, { key: frameEl, x1: frame.x1, x2: frame.x2 });
      } else if (region === "blank") {
        const key = `${el.dataset.tm}|${el.dataset.blank}`;
        const list = blankMap.get(key) ?? [];
        list.push(box);
        blankMap.set(key, list);
      }
    });
    anchors
      .sort((a, b) => ANCHOR_ORDER.indexOf(a.pos) - ANCHOR_ORDER.indexOf(b.pos))
      .forEach((item) => layout.anchors.push(item.box));
    rowMarks.sort((a, b) => a.y1 - b.y1 || a.x1 - b.x1).forEach((box) => layout.rowMarks?.push(box));
  });

  widenQuestionBoxes(Array.from(questionMap.values()).flatMap((q) => q.bbox), frameOf);

  blankMap.forEach((boxes, key) => {
    const [tm, blankId] = key.split("|");
    const question = questionMap.get(Number(tm));
    if (!question) return;
    question.blanks = [...(question.blanks ?? []), { blank_id: blankId, bbox: boxes }];
  });
  layout.questions = Array.from(questionMap.values())
    .map((q) =>
      q.blanks ? { ...q, blanks: q.blanks.sort((a, b) => Number(a.blank_id) - Number(b.blank_id)) } : q,
    )
    .sort((a, b) => a.tm - b.tm);
  return layout;
}

/** 校验：content 里的每个题号至少量到一个作答区，每页 4 个定位点、1 个二维码，有客观题时要有行定位块 */
export function validateLayout(sheet: AnswerSheet, layout: AnswerSheetLayout): string[] {
  const errors: string[] = [];
  const measured = new Set(layout.questions.filter((q) => q.bbox.length > 0).map((q) => q.tm));
  const missing = sheet.sections.flatMap((section) => sectionQuestionIds(section)).filter((tm) => !measured.has(tm));
  if (missing.length) errors.push(`第 ${Array.from(new Set(missing)).join("、")} 题没有量到作答区`);
  if (layout.anchors.length !== layout.pages.length * 4) errors.push("定位点数量不正确");
  if (layout.qrcodes.length !== layout.pages.length) errors.push("二维码数量不正确");
  if (sheet.sections.some((section) => section.type === "objective") && !layout.rowMarks?.length) {
    errors.push("客观题缺少行定位块");
  }
  return errors;
}

/** 用渲染好的页图拼 PDF：一栏是 A4 纵向，两栏/三栏拼起来是 A3 横向 */
export async function buildPdf(pages: RenderedPage[], columns: number, title: string) {
  const JsPDF = (await import("jspdf")).default;
  const landscape = columns > 1;
  const format = landscape ? "a3" : "a4";
  const orientation = landscape ? "landscape" : "portrait";
  const pageWidth = landscape ? 420 : 210;
  const pageHeight = 297;
  const pdf = new JsPDF({ unit: "mm", format, orientation });
  pages.forEach((page, index) => {
    if (index > 0) pdf.addPage(format, orientation);
    // 线条稿用无损 PNG 会把抗锯齿灰阶全存下来，文件能到几十兆，改用高质量 JPEG
    pdf.addImage(page.canvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, pageWidth, pageHeight);
  });
  pdf.save(`${title || "答题卡"}.pdf`);
}
