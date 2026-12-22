"use client";

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CloseOutlined,
  ColumnHeightOutlined,
  DeleteOutlined,
  EditOutlined,
  ExpandAltOutlined,
  VerticalAlignBottomOutlined,
} from "@ant-design/icons";
import { TICKET_DIGITS } from "../constants";
import {
  DEFAULT_NOTICE,
  type AnswerSheet,
  type BarcodeSize,
  type OptionalStage,
  type RichBlock,
  type SheetSection,
  type SheetSettings,
} from "../types";
import {
  estimateBlocksHeight,
  expandStageIds,
  formatSectionHeading,
  isFillStage,
  isObjectiveStage,
  isOptionalStage,
  optionLabels,
  packFillRows,
  pageLabel,
  blocksHaveLineBreak,
  questionHasImage,
  resolveQuestionBlocks,
  sectionQuestionIds,
  sectionScore,
  sheetTotalScore,
  trimScore,
} from "../utils";
import QuestionRichContent, { RichInsertTools, activateRichEditor } from "./QuestionRichContent";
import { buildSheetQrCode, qrDataUrl } from "./qr";
import { tagFillBlanks } from "./sheetExport";

type Props = {
  sheet: AnswerSheet;
  readonly?: boolean;
  merged?: boolean;
  /** 每张纸右上角二维码的内容来源：AXS1|sheetId|version|page */
  qr?: { sheetId: string; version: number };
  /** 卡面标题富文本变化 */
  onTitleChange?: (blocks: RichBlock[]) => void;
  /** 拖动贴条形码区后的尺寸 / 位置；字段为 undefined 表示恢复默认 */
  onBarcodeChange?: (patch: Partial<Pick<SheetSettings, "barcodeSize" | "barcodeTop">>) => void;
  onSectionTitleChange?: (sectionId: string, title: string) => void;
  onEditSection?: (sectionId: string) => void;
  onDeleteSection?: (sectionId: string) => void;
  onEditQuestion?: (sectionId: string, tmId: number) => void;
  onDeleteQuestion?: (sectionId: string, tmId: number) => void;
  onResizeQuestion?: (sectionId: string, tmId: number, height: number) => void;
  onChangeItemContent?: (sectionId: string, tmId: number, blocks: RichBlock[]) => void;
};

type QuestionActions = Pick<Props, "onEditQuestion" | "onDeleteQuestion" | "onResizeQuestion" | "onChangeItemContent">;

/** 答题框在某一页上渲染的那一截：clipTop 是前面几页已经占掉的高度 */
type SolvePart = { qIndex: number; clipTop: number; clipHeight: number };

type SectionSlice = {
  section: SheetSection;
  showTitle: boolean;
  qStart?: number;
  qEnd?: number;
  rowStart?: number;
  rowEnd?: number;
  parts?: SolvePart[];
  /** 填空题当前切片包含的完整行数，避免切片后重新分组改变行高 */
  fillRows?: number;
};

/** 纸面可写高度：1188 - 上内边距 28（与顶部定位块上沿对齐，标题和定位块同一行） - 下内边距 100 */
const PAPER_INNER = 1060;
/** 非首栏开头的留白：内容从顶部定位块下方开始，与 sheet.css 的 .pm-top-clear 一致 */
const BODY_TOP_CLEAR = 32;
const TITLE_H = 28;
const SECTION_GAP = 14;
/** 题块外侧圆角框的纵向占用：上下边框 2 + 上内边距 6 + 下内边距 8，与 sheet.css 的 .pm-section 一致 */
const SECTION_FRAME = 16;
const MIN_SOLVE_HEIGHT = 60;
/** 答题框跨页时，切开后每一页至少要留这么高，太窄的缝隙不如整题挪到下一页 */
const MIN_SPLIT_PART = 48;
/** 一键到底/估高会有 1～2px 误差，小于这个就当本页放得下，避免下一页冒出一条细缝 */
const SPLIT_SNAP = 3;
/** .pm-section 的 margin-top */
const SECTION_MARGIN = 16;
/** .pm-section-title 的实际高度：14px × 1.5 行高 + 上下 padding + 上下透明边框 */
const SOLVE_TITLE_H = 25;
/** .pm-solve-list 的上下边框 */
const LIST_BORDER = 2;
/** 语文作文一行的高度：32 格高 + 上下边框 + 行间空档 */
const CN_ROW_H = 40;
/** 英语作文横线行高，和 .pm-en-line 保持一致，不受工具栏行距影响 */
const EN_LINE_H = 28;
/** 鼠标离开后工具栏再停留多久 */
const TOOLS_HIDE_MS = 2200;

/** 服务端渲染时退回 useEffect，免得 React 报 useLayoutEffect 的警告 */
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** 行定位块（同步头）高度（CSS px），与 sheet.css 的 .pm-row-mark 一致 */
const ROW_MARK_H = 8;
/**
 * 相邻两个定位块之间至少留的白边（CSS px，约 1.5mm）。不同栏的选项行纵向交错，
 * 靠得太近的两块扫描二值化后会粘成一块，数量对不上，识别端就做不了纵向校正。
 */
const ROW_MARK_MIN_GAP = 6;
/** 参与生成定位块的填涂行：客观题选项与准考证号涂卡格 */
const ROW_MARK_BUBBLES = ".pm-obj-box .pm-option, .pm-ticket-grid .pm-option";

/**
 * 把一组填涂行的纵向中心线聚成定位块，返回每块的 top。
 * 中心距不足「块高 + 最小白边」的行合并成一块（取首尾中点），保证任意两块互不粘连；
 * 定位块只是纵向参照点，识别端按坐标插值校正，不要求与气泡行一一对应。
 */
function rowMarkTops(centers: number[]): number[] {
  const sorted = [...centers].sort((a, b) => a - b);
  const rows: number[][] = [];
  sorted.forEach((center) => {
    const row = rows[rows.length - 1];
    if (row && center - (row[0] + row[row.length - 1]) / 2 < ROW_MARK_H + ROW_MARK_MIN_GAP) row.push(center);
    else rows.push([center]);
  });
  return rows.map((row) => Math.round((row[0] + row[row.length - 1]) / 2 - ROW_MARK_H / 2));
}

/**
 * 分页只能按常量估高度，而选项会不会换行、标题会不会折行、页眉到底多高，
 * 都得排完版才知道。渲染一遍后实测真实排版，把欠的高度回灌给 paginate 重排。
 */
type ReflowLayout = {
  /** 实测的页眉高度 */
  header: number | null;
  /** 每页要额外让出的高度 */
  reserve: number[];
};

const EMPTY_REFLOW: ReflowLayout = { header: null, reserve: [] };
/** 重排最多迭代几轮，兜底防抖 */
const MAX_REFLOW_PASS = 6;

/** 解答题/选做题单个答题框的高度：优先用手动调整过的值 */
function solveItemHeight(section: SheetSection, tmId: number): number {
  const custom = section.itemHeights?.[tmId];
  if (custom) return Math.max(MIN_SOLVE_HEIGHT, custom);
  return section.needUnderline ? 28 * (section.underlineRows || 6) + 40 : 168;
}

function headerHeight(sheet: AnswerSheet): number {
  // 标题 40 + 考生信息栏（首行约 44，之后每行约 32）；只是首轮估算，之后按实测页眉高度重排
  const infoLines = sheet.settings.infoFields.length;
  let height = 48 + (infoLines ? 44 + (infoLines - 1) * 32 : 0);
  if (sheet.settings.showNotice && sheet.settings.examNoType === "ticket") height += 270;
  else if (sheet.settings.showNotice) height += 230;
  else if (sheet.settings.examNoType === "ticket") height += 240;
  else height += 170;
  return height;
}

function essayPerRow(columns: number) {
  return columns === 3 ? 13 : 22;
}

function essayRowCount(section: SheetSection, columns: number) {
  const wordCount = section.essay?.wordCount || 800;
  return Math.ceil(wordCount / essayPerRow(columns));
}

function expandedQuestions(section: SheetSection) {
  if (section.essay) return [{ tmId: section.essay.tmId, score: section.essay.score, spaceNum: 1, topicId: 0, optionsNum: 0 }];
  return (section.stages ?? []).flatMap((stage) =>
    expandStageIds(stage.tmStart, stage.tmEnd).map((tmId) => ({
      tmId,
      score: stage.score,
      spaceNum: isFillStage(stage) ? stage.spaceNum || 1 : 1,
      topicId: isObjectiveStage(stage) ? stage.topicId : 0,
      optionsNum: isObjectiveStage(stage) ? (stage.topicId === 10 ? 2 : stage.optionsNum) : 0,
    })),
  );
}

function estimateChunkHeight(section: SheetSection, sheet: AnswerSheet, qStart: number, qEnd: number, withTitle: boolean) {
  const count = Math.max(0, qEnd - qStart);
  let height = SECTION_FRAME + (withTitle ? SOLVE_TITLE_H + SECTION_MARGIN : 0);
  if (section.type === "objective") {
    const groupNum = section.groupNum || 5;
    const rows = Math.ceil(count / groupNum) || 1;
    height += rows * (sheet.settings.objArrange === "vertical" ? 110 : 22) + 16;
    return height;
  }
  if (section.type === "fill") {
    const questions = expandedQuestions(section).slice(qStart, qEnd);
    height += packFillRows(section, questions, sheet.settings.columns).reduce((sum, row) => sum + row.height, 0);
    return height;
  }
  if (section.type === "enEssay") {
    const tmId = section.essay?.tmId ?? 0;
    const contentH = qStart === 0 ? estimateBlocksHeight(section.itemContents?.[tmId] ?? []) : 0;
    height += Math.max(count * EN_LINE_H, contentH) + 16;
    return height;
  }
  height += count * CN_ROW_H + 16 + (withTitle ? 0 : 16);
  return height;
}

function paginate(sheet: AnswerSheet, layout: ReflowLayout = EMPTY_REFLOW): SectionSlice[][] {
  const pages: SectionSlice[][] = [[]];
  let used = layout.header ?? headerHeight(sheet);

  /** 本页的可用高度：扣掉实测出来的估算欠账 */
  const limit = () => PAPER_INNER - (layout.reserve[pages.length - 1] || 0);

  const newPage = () => {
    pages.push([]);
    used = BODY_TOP_CLEAR;
  };

  sheet.sections.forEach((section) => {
    if (section.type === "cnEssay") {
      const totalRows = essayRowCount(section, sheet.settings.columns);
      let row = 0;
      let first = true;
      while (row < totalRows) {
        const remain = limit() - used - SECTION_FRAME - (first ? SOLVE_TITLE_H + SECTION_MARGIN : 16);
        // 中文作文格子行框高 34px、行距 6px；整块外框上下内边距和边框共 16px
        const fit = Math.max(0, Math.floor((remain - 16) / CN_ROW_H));
        if (fit === 0 && pages[pages.length - 1].length > 0) {
          newPage();
          continue;
        }
        const end = Math.min(totalRows, row + Math.max(1, fit));
        const height = estimateChunkHeight(section, sheet, row, end, first);
        if (used + height > limit() && pages[pages.length - 1].length > 0) {
          newPage();
          continue;
        }
        pages[pages.length - 1].push({ section, showTitle: first, rowStart: row, rowEnd: end });
        used += height;
        first = false;
        row = end;
      }
      return;
    }

    if (section.type === "enEssay") {
      const total = section.essay?.rowCount || 12;
      // 整块作文尽量放在同一页。本页只剩一两行就切开的话，编辑器被裁在第一页，后面没法继续输入
      const whole = estimateChunkHeight(section, sheet, 0, total, true);
      if (used + whole > limit() && pages[pages.length - 1].length > 0) {
        newPage();
      }
      let row = 0;
      let first = true;
      while (row < total) {
        const remain = limit() - used - SECTION_FRAME - (first ? TITLE_H + SECTION_GAP : 8);
        const fit = Math.max(1, Math.floor((remain - 16) / EN_LINE_H));
        const end = Math.min(total, row + fit);
        const height = estimateChunkHeight(section, sheet, row, end, first);
        if (used + height > limit() && pages[pages.length - 1].length > 0) {
          newPage();
          continue;
        }
        pages[pages.length - 1].push({ section, showTitle: first, rowStart: row, rowEnd: end });
        used += height;
        first = false;
        row = end;
      }
      return;
    }

    // 解答题/选做题：每题高度可单独调整，逐题累加，放不下的那一题从中间切开接到下一页
    if (section.type === "solve" || section.type === "optional") {
      const questions = expandedQuestions(section);
      let index = 0;
      // 当前这题已经排在前面几页上的高度
      let offset = 0;
      let first = true;

      while (index < questions.length) {
        // 答题框之外的固定开销要算准，否则内容会往下溢出、封底线被页脚白块盖掉
        const head = SECTION_MARGIN + SECTION_FRAME + LIST_BORDER + (first ? SOLVE_TITLE_H : 0);
        let remain = limit() - used - head;
        const parts: SolvePart[] = [];

        while (index < questions.length) {
          const rest = solveItemHeight(section, questions[index].tmId) - offset;
          if (rest <= remain + SPLIT_SNAP) {
            parts.push({ qIndex: index, clipTop: offset, clipHeight: rest });
            remain -= rest;
            index += 1;
            offset = 0;
            continue;
          }
          // 剩下的空档太窄就不切了，整题留到下一页，免得出现一条没法写字的细缝
          if (remain >= MIN_SPLIT_PART) {
            parts.push({ qIndex: index, clipTop: offset, clipHeight: remain });
            offset += remain;
            remain = 0;
          }
          break;
        }

        if (!parts.length) {
          newPage();
          continue;
        }
        pages[pages.length - 1].push({
          section,
          showTitle: first,
          qStart: parts[0].qIndex,
          qEnd: parts[parts.length - 1].qIndex + 1,
          parts,
        });
        used += head + parts.reduce((sum, p) => sum + p.clipHeight, 0);
        first = false;
      }
      return;
    }

    if (section.type === "fill") {
      const rows = packFillRows(section, expandedQuestions(section), sheet.settings.columns);
      let qOffset = 0;
      rows.forEach((row) => {
        const first = qOffset === 0;
        const current = pages[pages.length - 1];
        const previous = current[current.length - 1];
        const continuation = previous?.section.id === section.id;
        const height = row.height + (first ? SECTION_FRAME + SOLVE_TITLE_H + SECTION_MARGIN : continuation ? 0 : SECTION_MARGIN + 6);
        if (used + height > limit() + SPLIT_SNAP && current.length > 0) {
          newPage();
          used += row.height + SECTION_MARGIN + 6;
        } else {
          used += height;
        }
        const target = pages[pages.length - 1];
        const tail = target[target.length - 1];
        // 同一页的续行属于同一个大题，合并切片，避免重复标题、外框和间距。
        if (tail?.section.id === section.id && tail.qEnd === qOffset) {
          tail.qEnd = qOffset + row.items.length;
          tail.fillRows = (tail.fillRows ?? 0) + 1;
        } else {
          target.push({ section, showTitle: first, qStart: qOffset, qEnd: qOffset + row.items.length, fillRows: 1 });
        }
        qOffset += row.items.length;
      });
      return;
    }

    const questions = expandedQuestions(section);
    let index = 0;
    let first = true;
    const step = section.groupNum || 5;

    while (index < questions.length) {
      const remain = limit() - used - SECTION_FRAME - (first ? TITLE_H + SECTION_GAP : 6);
      const rowH = sheet.settings.objArrange === "vertical" ? 110 : 22;
      let take = Math.max(step, Math.floor(remain / rowH) * step);
      take = Math.min(questions.length - index, Math.max(step, take));
      const end = index + take;
      const height = estimateChunkHeight(section, sheet, index, end, first);
      if (used + height > limit() && pages[pages.length - 1].length > 0) {
        newPage();
        continue;
      }
      pages[pages.length - 1].push({ section, showTitle: first, qStart: index, qEnd: end });
      used += height;
      first = false;
      index = end;
    }
  });

  return pages;
}

function ScoreBar({ score, half }: { score: number; half: boolean }) {
  const max = Math.ceil(score);
  const cells: string[] = [];
  for (let i = 0; i <= max; i += 1) cells.push(String(i));
  if (half) cells.push("0.5");
  return (
    <div className="pm-score-bar">
      {cells.map((c) => (
        <div className="pm-score-cell" key={c}>
          {c}
        </div>
      ))}
    </div>
  );
}

function TicketBlock() {
  const digits = Array.from({ length: TICKET_DIGITS });
  return (
    <div className="pm-ticket">
      <div style={{ textAlign: "center", fontWeight: 600, marginBottom: 2 }}>准考证号</div>
      {/* 手写考号：一行表格格子，列宽与下方涂卡区对齐；不计入考号识别区（data-region 只在涂卡表上） */}
      <table className="pm-ticket-write">
        <tbody>
          <tr>
            {digits.map((_, i) => (
              <td key={i} />
            ))}
          </tr>
        </tbody>
      </table>
      <table className="pm-ticket-grid" data-region="examNo" data-type="ticket">
        <tbody>
          {Array.from({ length: 10 }).map((_, row) => (
            <tr key={row}>
              {digits.map((__, col) => (
                <td key={col}>
                  <span className="pm-option">{row}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const BARCODE_MIN_W = 120;
const BARCODE_MIN_H = 60;
const BARCODE_MAX_H = 400;
/** .pm-barcode 四周的 margin，与 sheet.css 一致 */
const BARCODE_MARGIN = 8;

type BarcodePatch = Partial<Pick<SheetSettings, "barcodeSize" | "barcodeTop">>;

/** 条形码区向下最多能移多少：不超出注意事项那一栏的高度，免得把页眉撑高；没有注意事项时不能移 */
function barcodeMaxTop(el: HTMLElement): number {
  const row = el.closest("tr");
  const notice = row?.querySelector<HTMLElement>(".pm-notice");
  if (!notice) return 0;
  return Math.max(0, Math.floor(notice.offsetHeight - el.offsetHeight - BARCODE_MARGIN * 2));
}

/**
 * 贴条形码区（编辑态）：
 * - 按住本体上下拖动调整位置（只在注意事项显示时可移）
 * - 右下角手柄拖动调宽高（宽度不超过所在单元格），双击手柄恢复默认大小和位置
 */
function BarcodeBlock({
  size,
  top,
  movable,
  readonly,
  onChange,
}: {
  size?: BarcodeSize;
  top: number;
  movable: boolean;
  readonly?: boolean;
  onChange?: (patch: BarcodePatch) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<"resize" | "move" | null>(null);

  /** 拖动通用流程：没真正移动（单击、双击的前两下）不提交，免得把默认值固化成数值、平白标脏 */
  const track = (
    e: React.MouseEvent,
    kind: "resize" | "move",
    onMove: (dx: number, dy: number) => void,
    onCommit: () => void,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    // 布局像素 / 屏幕像素：抵消画布缩放
    const ratio = rect.width ? el.offsetWidth / rect.width : 1;
    const startX = e.clientX;
    const startY = e.clientY;
    let moved = false;
    setDragging(kind);
    const handleMove = (ev: MouseEvent) => {
      moved = true;
      onMove((ev.clientX - startX) * ratio, (ev.clientY - startY) * ratio);
    };
    const handleUp = () => {
      document.removeEventListener("mousemove", handleMove);
      document.removeEventListener("mouseup", handleUp);
      setDragging(null);
      if (moved) onCommit();
    };
    document.addEventListener("mousemove", handleMove);
    document.addEventListener("mouseup", handleUp);
  };

  const startResize = (e: React.MouseEvent) => {
    const el = ref.current;
    const cell = el?.parentElement;
    if (!el || !cell) return;
    const cellStyle = getComputedStyle(cell);
    const maxW = Math.floor(
      cell.clientWidth - parseFloat(cellStyle.paddingLeft) - parseFloat(cellStyle.paddingRight) - BARCODE_MARGIN * 2,
    );
    const startW = el.offsetWidth;
    const startH = el.offsetHeight;
    let latest: BarcodeSize = { width: startW, height: startH };
    track(
      e,
      "resize",
      (dx, dy) => {
        latest = {
          // 条形码区水平居中，右下角往右拖 dx 时左右各长 dx，宽度按两倍算才跟手
          width: Math.max(BARCODE_MIN_W, Math.min(maxW, Math.round(startW + dx * 2))),
          height: Math.max(BARCODE_MIN_H, Math.min(BARCODE_MAX_H, Math.round(startH + dy))),
        };
        el.style.boxSizing = "border-box";
        el.style.width = `${latest.width}px`;
        el.style.height = `${latest.height}px`;
        el.style.marginLeft = "auto";
        el.style.marginRight = "auto";
      },
      () => {
        // 变高后原来的位置可能放不下了，顺带往上收，保证不撑高页眉
        const maxTop = barcodeMaxTop(el);
        onChange?.(top > maxTop ? { barcodeSize: latest, barcodeTop: maxTop } : { barcodeSize: latest });
      },
    );
  };

  const startMove = (e: React.MouseEvent) => {
    const el = ref.current;
    if (!el || !movable || e.button !== 0) return;
    const maxTop = barcodeMaxTop(el);
    let latest = top;
    track(
      e,
      "move",
      (_dx, dy) => {
        latest = Math.max(0, Math.min(maxTop, Math.round(top + dy)));
        el.style.marginTop = `${BARCODE_MARGIN + latest}px`;
      },
      () => onChange?.({ barcodeTop: latest }),
    );
  };

  const offset = movable ? top : 0;
  return (
    <div
      ref={ref}
      className={[
        "pm-barcode",
        readonly ? "" : "is-editable",
        !readonly && movable ? "is-movable" : "",
        dragging ? `is-${dragging === "resize" ? "resizing" : "moving"}` : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-region="examNo"
      data-type="barcode"
      title={!readonly && movable ? "按住上下拖动调整位置" : undefined}
      onMouseDown={readonly ? undefined : startMove}
      style={{
        ...(size
          ? {
              boxSizing: "border-box",
              width: size.width,
              maxWidth: `calc(100% - ${BARCODE_MARGIN * 2}px)`,
              height: size.height,
              marginLeft: "auto",
              marginRight: "auto",
            }
          : {}),
        ...(offset ? { marginTop: BARCODE_MARGIN + offset } : {}),
      }}
    >
      贴条形码区
      {!readonly && (
        <div
          className="pm-barcode-resize"
          title="拖动调整条形码区大小，双击恢复默认大小和位置"
          onMouseDown={startResize}
          onDoubleClick={(e) => {
            e.stopPropagation();
            ref.current?.removeAttribute("style");
            onChange?.({ barcodeSize: undefined, barcodeTop: undefined });
          }}
        >
          <ExpandAltOutlined rotate={90} />
        </div>
      )}
    </div>
  );
}

function HeaderBlock({
  sheet,
  readonly,
  onTitleChange,
  onBarcodeChange,
}: {
  sheet: AnswerSheet;
  readonly?: boolean;
  onTitleChange?: (blocks: RichBlock[]) => void;
  onBarcodeChange?: (patch: BarcodePatch) => void;
}) {
  const { settings } = sheet;
  const titleRef = useRef<HTMLDivElement>(null);
  // 旧数据只有纯文本标题：包成一个文本块，id 固定，免得每次渲染都被当成内容变了
  const titleBlocks = useMemo<RichBlock[]>(
    () => sheet.titleBlocks ?? (sheet.title ? [{ id: "sheet-title", type: "text", text: sheet.title }] : []),
    [sheet.titleBlocks, sheet.title],
  );
  return (
    <div>
      {/* 标题富文本：回车分行，选中一行后可单独设字号；默认居中 */}
      <div
        ref={titleRef}
        className={`pm-title-box${readonly ? "" : " is-edit"}`}
        onClick={() => {
          if (!readonly) activateRichEditor(titleRef.current);
        }}
      >
        <QuestionRichContent
          blocks={titleBlocks}
          readonly={readonly}
          placeholder="请输入答题卡标题"
          defaultAlign="center"
          onChange={onTitleChange}
        />
      </div>
      {settings.infoFields.length > 0 && (
        <div className="pm-info-fields">
          {settings.infoFields.map((line, li) => (
            <div className="pm-info-line" key={li}>
              {line.map((label, fi) => (
                <span className="pm-info-field" key={`${li}-${fi}`}>
                  {label}：<i className="pm-info-blank" />
                </span>
              ))}
            </div>
          ))}
        </div>
      )}
      {(settings.showNotice || settings.examNoType) && (
        <table className="pm-header-table">
          <tbody>
            <tr>
              {settings.showNotice && (
                <td style={{ width: settings.examNoType === "barcode" ? "55%" : "48%" }}>
                  <div className="pm-notice">
                    <div className="pm-notice-title">注意事项</div>
                    {DEFAULT_NOTICE.map((line) => (
                      <p className="pm-notice-item" key={line}>
                        {line}
                      </p>
                    ))}
                    <div className="pm-fill-example">
                      <span>
                        正确填涂： <i className="pm-fill-box filled" />
                      </span>
                      <span>
                        缺考标记： <i className="pm-fill-box" data-region="absent" />
                      </span>
                      {settings.showCheatMark && (
                        <span>
                          作弊标记： <i className="pm-fill-box" data-region="cheat" />
                        </span>
                      )}
                    </div>
                  </div>
                </td>
              )}
              <td>
                {settings.examNoType === "barcode" ? (
                  <BarcodeBlock
                    size={settings.barcodeSize}
                    top={settings.barcodeTop || 0}
                    movable={settings.showNotice}
                    readonly={readonly}
                    onChange={onBarcodeChange}
                  />
                ) : (
                  <TicketBlock />
                )}
              </td>
            </tr>
          </tbody>
        </table>
      )}
    </div>
  );
}

function ObjectiveBody({
  sheet,
  section,
  qStart = 0,
  qEnd,
}: {
  sheet: AnswerSheet;
  section: SheetSection;
  qStart?: number;
  qEnd?: number;
}) {
  const questions = expandedQuestions(section).slice(qStart, qEnd);
  const groupNum = section.groupNum || 5;
  const groups: typeof questions[] = [];
  for (let i = 0; i < questions.length; i += groupNum) groups.push(questions.slice(i, i + groupNum));
  const vertical = sheet.settings.objArrange === "vertical";

  return (
    <div className="pm-obj-box">
      {groups.map((group, gi) => (
        <div className="pm-obj-group" key={gi}>
          {group.map((q) => (
            <div
              className={`pm-obj-item${vertical ? " vertical" : ""}`}
              key={q.tmId}
              data-region="question"
              data-tm={q.tmId}
              data-section={section.id}
              data-kind="objective"
            >
              <span className="pm-obj-id">{q.tmId}</span>
              <span>
                {optionLabels(q.topicId, q.optionsNum, sheet.settings.tfType).map((opt) => (
                  <span className="pm-option" key={opt}>
                    {opt}
                  </span>
                ))}
              </span>
              {section.showDetailScore && <span style={{ marginLeft: 4 }}>({trimScore(q.score)}分)</span>}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function useHoverTools(readonly?: boolean) {
  const [toolsOn, setToolsOn] = useState(false);
  const hideTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    return () => {
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
    };
  }, []);
  if (readonly) return { toolsOn: false, onEnter: undefined, onLeave: undefined };
  const showTools = () => {
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    setToolsOn(true);
  };
  const hideToolsLater = () => {
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setToolsOn(false), TOOLS_HIDE_MS);
  };
  return { toolsOn, onEnter: showTools, onLeave: hideToolsLater };
}

function useRichActions(
  section: SheetSection,
  tmId: number,
  spaceNum: number,
  onChangeItemContent?: (sectionId: string, tmId: number, blocks: RichBlock[]) => void,
  hostRef?: React.RefObject<HTMLElement | null>,
) {
  const blocks = resolveQuestionBlocks(section, tmId, spaceNum);
  const commit = (next: RichBlock[]) => onChangeItemContent?.(section.id, tmId, next);
  const editor = () => activateRichEditor(hostRef?.current);
  return {
    blocks,
    commit,
    onInsertImage: async (file: File) => {
      try {
        await editor()?.insertImage(file);
      } catch {
        /* 压缩失败时保持原内容 */
      }
    },
  };
}

function FillQuestion({
  section,
  question,
  readonly,
  onChangeItemContent,
}: {
  section: SheetSection;
  question: ReturnType<typeof expandedQuestions>[number];
  readonly?: boolean;
} & Pick<QuestionActions, "onChangeItemContent">) {
  const hostRef = useRef<HTMLDivElement>(null);
  const { toolsOn, onEnter, onLeave } = useHoverTools(readonly);
  const rich = useRichActions(section, question.tmId, question.spaceNum, onChangeItemContent, hostRef);
  const wide = questionHasImage(section, question.tmId);
  // 正文有人工换行时放大行高，换行后的空才有书写高度（单行题保持紧凑）
  const multiline = blocksHaveLineBreak(rich.blocks);
  // 只读/导出画布上给每个空打 data-region="blank"（编辑态不改富文本 DOM，保存时测量前会再补一次）
  useEffect(() => {
    if (readonly && hostRef.current?.parentElement) tagFillBlanks(hostRef.current.parentElement);
  });
  return (
    <div
      ref={hostRef}
      className={`pm-fill-q${toolsOn ? " is-tools-on" : ""}${wide ? " is-wide" : ""}${multiline ? " is-multiline" : ""}`}
      data-region="question"
      data-tm={question.tmId}
      data-section={section.id}
      data-kind="fill"
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      onClick={() => {
        if (!readonly) activateRichEditor(hostRef.current);
      }}
    >
      <span>{question.tmId}.</span>
      <QuestionRichContent blocks={rich.blocks} readonly={readonly} onChange={rich.commit} />
      {section.showDetailScore && <span>（{trimScore(question.score)}分）</span>}
    </div>
  );
}

function FillBody({
  section,
  qStart = 0,
  qEnd,
  fillRows,
  columns = 1,
  readonly,
  onChangeItemContent,
}: {
  section: SheetSection;
  qStart?: number;
  qEnd?: number;
  fillRows?: number;
  columns?: number;
  readonly?: boolean;
} & Pick<QuestionActions, "onChangeItemContent">) {
  const questions = expandedQuestions(section);
  const rows = packFillRows(section, questions, columns);
  let startRow = 0;
  let count = 0;
  while (count < qStart && startRow < rows.length) {
    count += rows[startRow].items.length;
    startRow += 1;
  }
  const visibleRows = fillRows === undefined ? packFillRows(section, questions.slice(qStart, qEnd), columns) : rows.slice(startRow, startRow + fillRows);

  return (
    <div className="pm-fill-list">
      {visibleRows.map((row, ri) => (
        <div className="pm-fill-row" key={ri} style={{ minHeight: row.height }} data-cols={row.items.length}>
          {row.items.map((q) => (
            <FillQuestion
              key={q.tmId}
              section={section}
              question={q}
              readonly={readonly}
              onChangeItemContent={onChangeItemContent}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

/** 纸张内容区（视口坐标）。.pm-paper-body 的高度 100% 即 .pm-paper 的内容盒，直接用它的矩形，不能再扣一次 padding */
function contentBoxOf(paper: HTMLElement) {
  const body = paper.querySelector<HTMLElement>(".pm-paper-body");
  if (body) {
    const rect = body.getBoundingClientRect();
    return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
  }
  const style = window.getComputedStyle(paper);
  const rect = paper.getBoundingClientRect();
  return {
    left: rect.left + (parseFloat(style.paddingLeft) || 0),
    right: rect.right - (parseFloat(style.paddingRight) || 0),
    top: rect.top + (parseFloat(style.paddingTop) || 0),
    bottom: rect.bottom - (parseFloat(style.paddingBottom) || 0),
  };
}

/**
 * 答题框底边以下、仍属于本题块的高度：答题列表的下边框 + 题块圆角框的下内边距与下边框。
 * 拉到底、跨页预判都要把这一截算进去，否则会多拉出这几像素而被挤到下一页。
 */
function trailingBelow(el: HTMLElement): number {
  const list = el.closest(".pm-solve-list");
  const listBorder = list ? parseFloat(getComputedStyle(list).borderBottomWidth) || 0 : 0;
  const section = el.closest(".pm-section");
  if (!section) return listBorder;
  const style = getComputedStyle(section);
  return listBorder + (parseFloat(style.paddingBottom) || 0) + (parseFloat(style.borderBottomWidth) || 0);
}

/** 把答题框撑到本栏可写区域的底部，返回新的高度；已经到底则返回 null */
function heightToPaperBottom(el: HTMLElement): number | null {
  const paper = el.closest(".pm-paper") as HTMLElement | null;
  if (!paper) return null;
  const rect = el.getBoundingClientRect();
  const delta = contentBoxOf(paper).bottom - rect.bottom - trailingBelow(el);
  if (delta <= 1) return null;
  return Math.floor(rect.height + delta);
}

type CrossHint = { kind: "cross" | "back"; left: number; top: number; width: number; height: number };

/** 上一页可写区还剩多少高度 */
function remainOfPage(paper: HTMLElement): number {
  const blocks = paper.querySelectorAll<HTMLElement>(".pm-paper-body > *");
  const last = blocks[blocks.length - 1];
  if (!last) return 0;
  return contentBoxOf(paper).bottom - last.getBoundingClientRect().bottom;
}

/**
 * 拖动高度时预测重新分页的结果（拖的一定是本题的最后一截）：
 * - cross：超出本页可写区，松手后超出来的那一截会接到下一页顶上
 * - back：本题原本就是跨页接过来的，缩小到上一页放得下，松手后整题回到上一页
 */
function measureCrossHint(el: HTMLElement, fullHeight: number, clipTop: number): CrossHint | null {
  const paper = el.closest(".pm-paper") as HTMLElement | null;
  const sheet = el.closest(".pm-sheet") as HTMLElement | null;
  const section = el.closest(".pm-section") as HTMLElement | null;
  if (!paper || !sheet || !section) return null;

  const papers = Array.from(sheet.querySelectorAll<HTMLElement>(".pm-paper"));
  const pageIndex = papers.indexOf(paper);
  const box = contentBoxOf(paper);
  const rect = el.getBoundingClientRect();
  const backBox = { kind: "back" as const, left: box.left, top: box.top, width: box.right - box.left };

  // 接过来的这一截被缩没了，说明整题退回了上一页
  if (clipTop > 0 && fullHeight <= clipTop) {
    return { ...backBox, height: Math.max(24, rect.height) };
  }

  const overflow = rect.bottom + trailingBelow(el) - box.bottom;
  if (overflow > 1) {
    const next = papers[pageIndex + 1];
    if (next) {
      // 高亮下一页顶上那块：超出来的部分会落在那里
      const nb = contentBoxOf(next);
      return {
        kind: "cross",
        left: nb.left,
        top: nb.top,
        width: nb.right - nb.left,
        height: Math.min(overflow, nb.bottom - nb.top),
      };
    }
    return {
      kind: "cross",
      left: box.left,
      top: box.bottom,
      width: box.right - box.left,
      height: paper.getBoundingClientRect().bottom - box.bottom,
    };
  }

  // 整题独占一页的页首时，缩小到上一页塞得下也算回页
  const atPageTop =
    clipTop === 0 &&
    pageIndex > 0 &&
    paper.querySelector<HTMLElement>(".pm-solve-item") === el &&
    paper.querySelector<HTMLElement>(".pm-section") === section;
  if (!atPageTop) return null;
  // 题目跟着大题标题一起回流，上面那截（标题等）的高度也要算进去
  const need = rect.bottom + trailingBelow(el) - section.getBoundingClientRect().top;
  if (need > remainOfPage(papers[pageIndex - 1])) return null;
  return { ...backBox, height: rect.height };
}

function CrossHintLayer({ hint }: { hint: CrossHint }) {
  return createPortal(
    <div
      className={`pm-cross-mask${hint.kind === "back" ? " is-back" : ""}`}
      style={{ left: hint.left, top: hint.top, width: hint.width, height: hint.height }}
    >
      <span className="pm-cross-tip">{hint.kind === "cross" ? "松开鼠标后，题目会跨页" : "松开鼠标后，题目会回页"}</span>
    </div>,
    document.body,
  );
}

function SolveItem({
  section,
  question,
  order,
  optional,
  filling,
  readonly,
  clipTop,
  clipHeight,
  onEditQuestion,
  onDeleteQuestion,
  onResizeQuestion,
  onChangeItemContent,
}: {
  section: SheetSection;
  question: ReturnType<typeof expandedQuestions>[number];
  order: number;
  optional: boolean;
  filling: OptionalStage | null;
  readonly?: boolean;
  /** 前面几页已经渲染掉的高度 */
  clipTop: number;
  /** 本页渲染的高度 */
  clipHeight: number;
} & QuestionActions) {
  const itemRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [toolsOn, setToolsOn] = useState(false);
  const [resizing, setResizing] = useState(false);
  const [crossHint, setCrossHint] = useState<CrossHint | null>(null);
  const hideTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
    };
  }, []);

  const showTools = () => {
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    setToolsOn(true);
  };

  const hideToolsLater = () => {
    if (resizing) return;
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setToolsOn(false), TOOLS_HIDE_MS);
  };

  const fullHeight = solveItemHeight(section, question.tmId);
  // 被切开的题只在第一截显示题号和工具栏，在最后一截显示拖拽手柄
  const isHead = clipTop === 0;
  const isTail = clipTop + clipHeight >= fullHeight - 1;

  const applyHeight = (full: number) => {
    if (itemRef.current) itemRef.current.style.height = `${Math.max(0, full - clipTop)}px`;
    if (innerRef.current) innerRef.current.style.height = `${full}px`;
  };

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const el = itemRef.current;
    if (!el) return;
    const startY = e.clientY;
    let latest = fullHeight;
    setResizing(true);
    const onMove = (ev: MouseEvent) => {
      latest = Math.max(MIN_SOLVE_HEIGHT, Math.round(fullHeight + ev.clientY - startY));
      applyHeight(latest);
      setCrossHint(measureCrossHint(el, latest, clipTop));
    };
    const onUp = () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      setResizing(false);
      setCrossHint(null);
      onResizeQuestion?.(section.id, question.tmId, latest);
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  };

  const fillToBottom = () => {
    const el = itemRef.current;
    if (!el) return;
    const height = heightToPaperBottom(el);
    // 量到的是本页这一截的高度，要补回前面几页已经占掉的部分
    if (height) onResizeQuestion?.(section.id, question.tmId, clipTop + height);
  };

  const rich = useRichActions(section, question.tmId, 1, onChangeItemContent, itemRef);

  return (
    <div
      ref={itemRef}
      className={`pm-solve-item${toolsOn ? " is-tools-on" : ""}${resizing ? " is-resizing" : ""}${isTail ? "" : " is-cut"}`}
      data-tmid={question.tmId}
      data-cliptop={clipTop}
      data-region="question"
      data-tm={question.tmId}
      data-section={section.id}
      data-kind={section.type}
      style={{ height: clipHeight }}
      onMouseEnter={readonly ? undefined : showTools}
      onMouseLeave={readonly ? undefined : hideToolsLater}
      onClick={() => {
        if (!readonly) activateRichEditor(itemRef.current);
      }}
    >
      {crossHint && <CrossHintLayer hint={crossHint} />}
      {!readonly && (
        <>
          {isHead && (
            <div className="pm-item-tools">
              <div
                className="pm-tool"
                title="修改本小题"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onEditQuestion?.(section.id, question.tmId)}
              >
                <EditOutlined />
              </div>
              <div className="pm-tool" title="一键到底" onMouseDown={(e) => e.preventDefault()} onClick={fillToBottom}>
                <VerticalAlignBottomOutlined />
              </div>
              <RichInsertTools onInsertImage={rich.onInsertImage} />
              <div
                className="pm-tool danger"
                title="删除本小题"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onDeleteQuestion?.(section.id, question.tmId)}
              >
                <CloseOutlined />
              </div>
            </div>
          )}
          {isTail && (
            <div className="pm-item-resize" title="拖动调整高度" onMouseDown={startResize}>
              <ColumnHeightOutlined />
            </div>
          )}
        </>
      )}
      <div className="pm-solve-clip">
        <div
          className={`pm-solve-inner${section.needUnderline ? " has-lines" : ""}`}
          ref={innerRef}
          style={{ height: fullHeight, marginTop: -clipTop }}
        >
          {section.halfScore && <ScoreBar score={question.score} half />}
          {optional && filling && filling.fillingType !== 1 && (
            <div className="pm-filling">
              <span>{question.tmId}</span>
            </div>
          )}
          <div className="pm-solve-title">
            {optional ? `选做第${order}小题，请将选做框涂黑` : `${question.tmId}.`}
            {section.showDetailScore && <span>（{trimScore(question.score)}分）</span>}
          </div>
          <div className="pm-rich-lead">
            <QuestionRichContent blocks={rich.blocks} readonly={readonly} onChange={rich.commit} />
          </div>
          {section.needUnderline && (
            <div className="pm-solve-lines">
              {Array.from({ length: section.underlineRows || 6 }).map((_, i) => (
                <div className="pm-line" key={i} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function SolveBody({
  section,
  parts = [],
  readonly,
  ...actions
}: { section: SheetSection; parts?: SolvePart[]; readonly?: boolean } & QuestionActions) {
  const questions = expandedQuestions(section);
  const optional = section.type === "optional";
  const filling = optional && isOptionalStage(section.stages?.[0]) ? section.stages[0] : null;
  const allIds = sectionQuestionIds(section);
  const first = parts[0];

  return (
    <div className="pm-solve-list">
      {optional && filling?.fillingType === 1 && first?.qIndex === 0 && first.clipTop === 0 && (
        <div className="pm-filling" style={{ position: "static", justifyContent: "flex-end", padding: "6px 10px 0" }}>
          {allIds.map((id) => (
            <span key={id}>{id}</span>
          ))}
        </div>
      )}
      {parts.map((part) => (
        <SolveItem
          key={`${part.qIndex}-${part.clipTop}`}
          section={section}
          question={questions[part.qIndex]}
          order={part.qIndex + 1}
          optional={optional}
          filling={filling}
          readonly={readonly}
          clipTop={part.clipTop}
          clipHeight={part.clipHeight}
          {...actions}
        />
      ))}
    </div>
  );
}

function ChineseEssayBody({
  sheet,
  section,
  rowStart = 0,
  rowEnd,
}: {
  sheet: AnswerSheet;
  section: SheetSection;
  rowStart?: number;
  rowEnd?: number;
}) {
  const essay = section.essay;
  if (!essay) return null;
  const wordCount = essay.wordCount || 800;
  const perRow = essayPerRow(sheet.settings.columns);
  const allRows: number[][] = [];
  for (let i = 1; i <= wordCount; i += perRow) {
    const row: number[] = [];
    for (let j = i; j < i + perRow && j <= wordCount; j += 1) row.push(j);
    while (row.length < perRow) row.push(0);
    allRows.push(row);
  }
  const rows = allRows.slice(rowStart, rowEnd ?? allRows.length);
  const xzCount = essay.isOptional ? essay.xzNum || 2 : 0;

  return (
    <div
      className="pm-cn-box"
      style={{ position: "relative" }}
      data-region="question"
      data-tm={essay.tmId}
      data-section={section.id}
      data-kind="cnEssay"
    >
      {essay.isOptional && rowStart === 0 && (
        <div className="pm-filling">
          {Array.from({ length: xzCount }).map((_, i) => (
            <span key={i}>{i + 1}</span>
          ))}
        </div>
      )}
      {section.showDetailScore && rowStart === 0 && (
        <div style={{ textAlign: "left", padding: "4px 8px", fontSize: 12 }}>
          第{essay.tmId}题（{trimScore(essay.score)}分）
        </div>
      )}
      {rows.map((row, ri) => (
        <div className="pm-cell-row" key={ri}>
          {row.map((cell, ci) => (
            <div className="pm-cell" key={`${ri}-${ci}`}>
              {cell > 0 && essay.minCount && cell === essay.minCount && (
                <div className="pm-cell-mark" style={{ textAlign: "left" }}>
                  {cell}
                </div>
              )}
              {cell > 0 && essay.markCount && cell % essay.markCount === 0 && cell !== essay.minCount && (
                <div className="pm-cell-mark">{cell}</div>
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function EnglishEssayBody({
  section,
  rowStart = 0,
  rowEnd,
  readonly,
  onChangeItemContent,
}: {
  section: SheetSection;
  rowStart?: number;
  rowEnd?: number;
  readonly?: boolean;
} & Pick<QuestionActions, "onChangeItemContent">) {
  const essay = section.essay;
  const tmId = essay?.tmId ?? 0;
  const hostRef = useRef<HTMLDivElement>(null);
  const { toolsOn, onEnter, onLeave } = useHoverTools(readonly || !essay);
  const rich = useRichActions(section, tmId, 1, onChangeItemContent, hostRef);
  if (!essay) return null;
  const rows = essay.rowCount || 12;
  const start = rowStart;
  const end = rowEnd ?? rows;
  const showHead = start === 0;
  return (
    <div
      ref={hostRef}
      className={`pm-en-box${toolsOn ? " is-tools-on" : ""}`}
      data-region="question"
      data-tm={essay.tmId}
      data-section={section.id}
      data-kind="enEssay"
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      onClick={() => {
        if (!readonly) activateRichEditor(hostRef.current);
      }}
    >
      {essay.isOptional && showHead && (
        <div className="pm-filling">
          {Array.from({ length: essay.xzNum || 2 }).map((_, i) => (
            <span key={i}>{i + 1}</span>
          ))}
        </div>
      )}
      {section.showDetailScore && showHead && (
        <div style={{ textAlign: "left", paddingBottom: 6, fontSize: 12 }}>
          第{essay.tmId}题（{trimScore(essay.score)}分）
        </div>
      )}
      <div
        className="pm-en-write"
        style={{ ["--en-rows" as string]: end - start }}
        onClick={(e) => {
          if (readonly) return;
          const t = e.target as HTMLElement;
          if (t.closest(".pm-rich-blank, .pm-rich-image, .pm-rich-del")) return;
          const box = e.currentTarget.getBoundingClientRect();
          const line = Math.max(0, Math.min(end - start - 1, Math.floor((e.clientY - box.top) / EN_LINE_H)));
          const richEl = e.currentTarget.querySelector(".pm-rich") as HTMLElement | null;
          if (richEl && t.closest(".pm-rich") && (richEl.innerText || "").replace(/\n/g, "") && e.clientY <= richEl.getBoundingClientRect().bottom - 2) {
            return;
          }
          activateRichEditor(hostRef.current)?.placeCaretOnLine(line);
        }}
      >
        <div className="pm-en-lines">
          {Array.from({ length: end - start }).map((_, i) => (
            <div className="pm-en-line" key={i} />
          ))}
        </div>
        {showHead && (
          <QuestionRichContent
            blocks={rich.blocks}
            readonly={readonly}
            onChange={rich.commit}
            placeholder="点击横线输入"
          />
        )}
      </div>
    </div>
  );
}

function SectionView({
  sheet,
  slice,
  readonly,
  onSectionTitleChange,
  onEditSection,
  onDeleteSection,
  ...questionActions
}: {
  sheet: AnswerSheet;
  slice: SectionSlice;
  readonly?: boolean;
} & Pick<Props, "onSectionTitleChange" | "onEditSection" | "onDeleteSection"> &
  QuestionActions) {
  const { section } = slice;
  const sectionRef = useRef<HTMLDivElement>(null);
  const [toolsOn, setToolsOn] = useState(false);
  const hideTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
    };
  }, []);

  const showTools = () => {
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    setToolsOn(true);
  };

  const hideToolsLater = () => {
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setToolsOn(false), TOOLS_HIDE_MS);
  };

  // 大题级一键到底：把本栏里该大题的最后一个答题框撑到底部
  const boxTools =
    section.type === "objective" ||
    section.type === "fill" ||
    section.type === "cnEssay" ||
    section.type === "enEssay" ||
    section.type === "optional";
  const rich = useRichActions(
    section,
    section.essay?.tmId ?? sectionQuestionIds(section)[0] ?? 0,
    1,
    questionActions.onChangeItemContent,
    sectionRef,
  );

  const fillLastToBottom = () => {
    const items = sectionRef.current?.querySelectorAll<HTMLElement>(".pm-solve-item");
    const last = items?.[items.length - 1];
    if (!last) return;
    const height = heightToPaperBottom(last);
    const tmId = Number(last.dataset.tmid);
    if (height && tmId) questionActions.onResizeQuestion?.(section.id, tmId, Number(last.dataset.cliptop || 0) + height);
  };

  const sectionTools = !readonly && slice.showTitle && (
    <div className="pm-section-tools">
      <div
        className="pm-tool"
        title="修改"
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.stopPropagation();
          onEditSection?.(section.id);
        }}
      >
        <EditOutlined />
      </div>
      {(section.type === "solve" || section.type === "optional") && (
        <div
          className="pm-tool"
          title="一键到底"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.stopPropagation();
            fillLastToBottom();
          }}
        >
          <VerticalAlignBottomOutlined />
        </div>
      )}
      {(section.type === "fill" || section.type === "enEssay") && (
        <RichInsertTools onInsertImage={rich.onInsertImage} />
      )}
      <div
        className="pm-tool danger"
        title="删除"
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.stopPropagation();
          onDeleteSection?.(section.id);
        }}
      >
        <DeleteOutlined />
      </div>
    </div>
  );

  return (
    <div
      ref={sectionRef}
      className={`pm-section${toolsOn ? " is-tools-on" : ""}${boxTools ? " is-box-tools" : ""}${section.type === "optional" ? " is-optional" : ""}`}
      onMouseEnter={showTools}
      onMouseLeave={hideToolsLater}
    >
      {!boxTools && sectionTools}
      {slice.showTitle && (
        <div
          className="pm-section-title"
          contentEditable={!readonly}
          suppressContentEditableWarning
          onBlur={(e) => {
            const text = e.currentTarget.innerText.replace(/（[\d.]+分）$/, "").replace(/^[一二三四五六七八九十]+、/, "");
            if (text.trim()) onSectionTitleChange?.(section.id, text.trim());
          }}
        >
          {formatSectionHeading(section, sheet.settings.showSectionScore)}
        </div>
      )}
      <div className="pm-section-body">
        {boxTools && sectionTools}
        {section.type === "objective" && (
          <ObjectiveBody sheet={sheet} section={section} qStart={slice.qStart} qEnd={slice.qEnd} />
        )}
        {section.type === "fill" && (
          <FillBody
            section={section}
            qStart={slice.qStart}
            qEnd={slice.qEnd}
            fillRows={slice.fillRows}
            columns={sheet.settings.columns}
            readonly={readonly}
            onChangeItemContent={questionActions.onChangeItemContent}
          />
        )}
        {(section.type === "solve" || section.type === "optional") && (
          <SolveBody section={section} parts={slice.parts} readonly={readonly} {...questionActions} />
        )}
        {section.type === "cnEssay" && (
          <ChineseEssayBody sheet={sheet} section={section} rowStart={slice.rowStart} rowEnd={slice.rowEnd} />
        )}
        {section.type === "enEssay" && (
          <EnglishEssayBody
            section={section}
            rowStart={slice.rowStart}
            rowEnd={slice.rowEnd}
            readonly={readonly}
            onChangeItemContent={questionActions.onChangeItemContent}
          />
        )}
      </div>
    </div>
  );
}

/**
 * 一张物理纸的定位点和二维码。合并成整张纸时，左侧两个定位点落在第一栏、右侧两个和二维码落在最后一栏，
 * 编辑态逐栏显示时也按同样的位置画，所见即所得。
 */
function SheetMarks({ left, right, qrCode }: { left: boolean; right: boolean; qrCode?: string }) {
  const src = useMemo(() => (qrCode ? qrDataUrl(qrCode) : ""), [qrCode]);
  return (
    <>
      {left && (
        <>
          <i className="pm-anchor is-tl" data-region="anchor" data-pos="tl" />
          <i className="pm-anchor is-bl" data-region="anchor" data-pos="bl" />
        </>
      )}
      {right && (
        <>
          <i className="pm-anchor is-tr" data-region="anchor" data-pos="tr" />
          <i className="pm-anchor is-br" data-region="anchor" data-pos="br" />
        </>
      )}
      {right && qrCode && (
        <div className="pm-qr" data-region="qr" data-code={qrCode}>
          {/* eslint-disable-next-line @next/next/no-img-element -- data URL，html2canvas 需要原生 img */}
          {src && <img src={src} alt="" draggable={false} />}
        </div>
      )}
    </>
  );
}

const SheetCanvas: React.FC<Props> = ({
  sheet,
  readonly,
  merged,
  qr,
  onTitleChange,
  onBarcodeChange,
  onSectionTitleChange,
  onEditSection,
  onDeleteSection,
  ...questionActions
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<ReflowLayout>(EMPTY_REFLOW);
  const passRef = useRef(0);
  const sheetRef = useRef(sheet);
  const seenReserveRef = useRef<Set<string>>(new Set([""]));

  useIsoLayoutEffect(() => {
    if (sheetRef.current !== sheet) {
      sheetRef.current = sheet;
      passRef.current = 0;
      seenReserveRef.current = new Set([""]);
    }
    if (passRef.current >= MAX_REFLOW_PASS) return;
    const papers = Array.from(rootRef.current?.querySelectorAll<HTMLElement>(".pm-paper") ?? []);
    if (!papers.length) return;

    // 页眉高度与分页结果无关，量出来直接用，不会来回抖
    const headerEl = papers[0].querySelector<HTMLElement>(".pm-paper-body > *");
    const header = headerEl ? Math.round(headerEl.getBoundingClientRect().height) : null;
    if (header !== null && header !== layout.header) {
      passRef.current += 1;
      seenReserveRef.current = new Set([""]);
      setLayout({ header, reserve: [] });
      return;
    }

    // 实测溢出（>1px）缩小该页容量，实测有富余（<-1px）归还容量；约 1px 内视为已收敛
    const reserve = papers.map((paper, i) => {
      const blocks = paper.querySelectorAll<HTMLElement>(".pm-paper-body > *");
      const last = blocks[blocks.length - 1];
      const base = layout.reserve[i] || 0;
      if (!last) return 0;
      const over = last.getBoundingClientRect().bottom - contentBoxOf(paper).bottom;
      if (over > 1 || (over < -1 && base > 0)) return Math.max(0, Math.round(base + over));
      return base;
    });
    const currentSig = layout.reserve.join(",");
    const nextSig = reserve.join(",");
    if (nextSig === currentSig) return;
    // 估算随内容离散跳变时两种排版会来回震荡：停在当前已渲染的状态
    if (seenReserveRef.current.has(nextSig)) return;
    seenReserveRef.current.add(currentSig);
    seenReserveRef.current.add(nextSig);
    passRef.current += 1;
    setLayout({ header, reserve });
  });

  /**
   * 行定位块（同步头）：统一画在整张纸最左侧（该面第一栏的左边距），纵向对齐该面任意一栏里的每一行填涂（客观题、准考证号）。
   * 各栏纸面等高、顶部对齐，所以按「选项中心 - 所在栏纸面顶」即可换算到第一栏。排版后才知道行位置，每次渲染后测一次。
   */
  const [rowMarks, setRowMarks] = useState<number[][]>([]);
  const measureRowMarksRef = useRef<() => void>(() => {});
  measureRowMarksRef.current = () => {
    const root = rootRef.current;
    if (!root) return;
    const centersByPage: number[][] = [];
    root.querySelectorAll<HTMLElement>(".pm-paper[data-index]").forEach((paper) => {
      const page = Math.floor(Number(paper.dataset.index) / sheet.settings.columns);
      const paperRect = paper.getBoundingClientRect();
      if (!paperRect.height || !paper.offsetHeight) return;
      // 布局像素 / 屏幕像素：抵消编辑器缩放
      const ratio = paper.offsetHeight / paperRect.height;
      const centers = (centersByPage[page] ??= []);
      paper.querySelectorAll<HTMLElement>(ROW_MARK_BUBBLES).forEach((el) => {
        const rect = el.getBoundingClientRect();
        centers.push(((rect.top + rect.bottom) / 2 - paperRect.top) * ratio);
      });
    });
    const next = Array.from(centersByPage, (centers) => rowMarkTops(centers ?? []));
    setRowMarks((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  };
  useIsoLayoutEffect(() => {
    measureRowMarksRef.current();
  });
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measureRowMarksRef.current());
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  const pages = paginate(sheet, layout);
  const columns = sheet.settings.columns;
  const groupSize = merged ? columns : 1;
  const groups: SectionSlice[][][] = [];
  for (let i = 0; i < pages.length; i += groupSize) groups.push(pages.slice(i, i + groupSize));
  /**
   * 页码按「面」编号，每面只显示一次：合并成整张纸时画在整张纸底部正中（三栏落在中间栏、二栏落在两栏中缝）；
   * 编辑态每栏单独显示，画在居中的那一栏（三栏是中间栏，二栏是左栏）。
   */
  const pageNumCol = Math.floor((columns - 1) / 2);
  /** 第 index 栏在物理纸上的位置：是否第一栏/最后一栏，以及物理页码（从 1 起） */
  const marksOf = (index: number) => {
    const col = index % columns;
    const page = Math.floor(index / columns) + 1;
    return (
      <SheetMarks
        left={col === 0}
        right={col === columns - 1}
        qrCode={qr ? buildSheetQrCode(qr.sheetId, qr.version, page) : undefined}
      />
    );
  };

  return (
    <div
      ref={rootRef}
      className={`pm-sheet${readonly ? " is-readonly" : ""}${merged ? " is-merged" : ""}`}
      data-columns={columns}
    >
      {groups.map((group, gi) => (
        <div className="pm-sheet-row" key={gi}>
          {group.map((slices, ci) => {
            const index = gi * groupSize + ci;
            return (
              <div
                className={`pm-paper${index % columns === 0 ? " is-first-col" : ""}`}
                data-columns={columns}
                data-index={index}
                key={index}
              >
                {marksOf(index)}
                {index % columns === 0 &&
                  (rowMarks[Math.floor(index / columns)] ?? []).map((top) => (
                    <i className="pm-row-mark" data-region="rowMark" style={{ top }} key={top} />
                  ))}
                {sheet.settings.showSeal && <div className="pm-seal">密封线</div>}
                <div className="pm-paper-body">
                  {index === 0 ? (
                    <HeaderBlock
                      sheet={sheet}
                      readonly={readonly}
                      onTitleChange={onTitleChange}
                      onBarcodeChange={onBarcodeChange}
                    />
                  ) : (
                    <div className="pm-top-clear" />
                  )}
                  {slices.map((slice, si) => (
                    <SectionView
                      key={`${slice.section.id}-${si}`}
                      sheet={sheet}
                      slice={slice}
                      readonly={readonly}
                      onSectionTitleChange={onSectionTitleChange}
                      onEditSection={onEditSection}
                      onDeleteSection={onDeleteSection}
                      {...questionActions}
                    />
                  ))}
                </div>
                <div className="pm-paper-footer" />
                {sheet.settings.showPageNum && !merged && index % columns === pageNumCol && (
                  <div className="pm-page-num">{pageLabel(Math.floor(index / columns))}</div>
                )}
              </div>
            );
          })}
          {/* 合并成整张纸时补齐空栏，否则最后一张纸会缺栏，导出时被拉伸变形 */}
          {Array.from({ length: groupSize - group.length }).map((_, bi) => {
            const index = gi * groupSize + group.length + bi;
            return (
              <div className="pm-paper" data-columns={columns} data-index={index} key={`blank-${index}`}>
                {marksOf(index)}
                {sheet.settings.showSeal && <div className="pm-seal">密封线</div>}
                <div className="pm-paper-body" />
                <div className="pm-paper-footer" />
              </div>
            );
          })}
          {merged && sheet.settings.showPageNum && <div className="pm-page-num is-sheet">{pageLabel(gi)}</div>}
        </div>
      ))}
    </div>
  );
};

export const sheetMeta = (sheet: AnswerSheet) => ({
  totalScore: sheetTotalScore(sheet),
  questionCount: sheet.sections.reduce((s, sec) => s + sectionQuestionIds(sec).length, 0),
});

export default SheetCanvas;
