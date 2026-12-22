"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { PictureOutlined } from "@ant-design/icons";
import type { RichAlign, RichBlock } from "../types";
import { BLANK_SPACE_STEP, DEFAULT_BLANK_WIDTH, MIN_BLANK_WIDTH, appendImageBlock, createFormulaBlock, createId } from "../utils";
import RichToolbar from "./RichToolbar";
import {
  applyAlign,
  applyFontSize,
  applyImageSize,
  applyLineHeight,
  createBlankEl,
  createFormulaEl,
  createImageEl,
  execRich,
  insertNode,
  normalizeBlocks,
  paintBlocks,
  sameBlocks,
  serializeRich,
  type RichEditorHandle,
} from "./richDom";

export type { RichEditorHandle };

type ContentProps = {
  blocks: RichBlock[];
  readonly?: boolean;
  placeholder?: string;
  /** 不设对齐时的默认对齐（由外层 CSS 决定），如标题默认居中 */
  defaultAlign?: RichAlign;
  onChange?: (blocks: RichBlock[]) => void;
  onReady?: (handle: RichEditorHandle) => void;
};

type ToolsProps = {
  onInsertImage: (file: File) => void;
};

let activeEditor: RichEditorHandle | null = null;
let focusedRichId: symbol | null = null;
const richFocusListeners = new Set<(id: symbol | null) => void>();
const editorHandles = new WeakMap<HTMLElement, RichEditorHandle>();

function claimRichFocus(id: symbol) {
  if (focusedRichId === id) return;
  focusedRichId = id;
  richFocusListeners.forEach((fn) => fn(id));
}

export function getActiveRichEditor() {
  return activeEditor;
}

export function activateRichEditor(host?: HTMLElement | null) {
  const current =
    host?.querySelector<HTMLElement>(".pm-rich.is-edit:focus") ||
    (document.activeElement instanceof HTMLElement && document.activeElement.classList.contains("pm-rich")
      ? document.activeElement
      : null);
  const fromFocus = current ? editorHandles.get(current) : undefined;
  if (fromFocus) {
    activeEditor = fromFocus;
    return fromFocus;
  }
  if (activeEditor && host && document.activeElement instanceof HTMLElement && host.contains(document.activeElement)) {
    return activeEditor;
  }
  const el = host?.querySelector<HTMLElement>(".pm-rich.is-edit");
  if (el) {
    if (document.activeElement !== el) el.focus();
    const handle = editorHandles.get(el);
    if (handle) {
      activeEditor = handle;
      return handle;
    }
  }
  return activeEditor;
}

export function RichInsertTools({ onInsertImage }: ToolsProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <div
        className="pm-tool"
        title="插入图片"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => inputRef.current?.click()}
      >
        <PictureOutlined />
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onInsertImage(file);
        }}
      />
    </>
  );
}

function paperMaxWidth(root: HTMLElement) {
  const paper = root.closest(".pm-paper-body");
  return Math.max(80, (paper?.clientWidth || 400) - 24);
}

function setBlankWidth(el: HTMLElement, width: number, maxW: number) {
  const next = Math.max(MIN_BLANK_WIDTH, Math.min(maxW, Math.round(width)));
  el.style.width = `${next}px`;
  el.dataset.width = String(next);
  return next;
}

function blankAtCaret(root: HTMLElement, selectedId?: string | null) {
  if (selectedId) {
    const selected = root.querySelector(`[data-id="${selectedId}"]`);
    if (selected?.classList.contains("pm-rich-blank")) return selected as HTMLElement;
  }
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  const node = range.startContainer;
  if (node instanceof HTMLElement && node.classList.contains("pm-rich-blank")) return node;
  if (node.parentElement?.classList.contains("pm-rich-blank")) return node.parentElement;
  if (node === root && range.startOffset > 0) {
    const prev = root.childNodes[range.startOffset - 1];
    if (prev instanceof HTMLElement && prev.classList.contains("pm-rich-blank")) return prev;
  }
  if (range.startOffset === 0) {
    const prev = (node === root ? null : node.previousSibling) ?? node.parentElement?.previousSibling;
    if (prev instanceof HTMLElement && prev.classList.contains("pm-rich-blank")) return prev;
  }
  return null;
}

function lineCount(root: HTMLElement) {
  let n = 1;
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      n += (node.textContent || "").split("\n").length - 1;
      return;
    }
    if (node.nodeType === Node.ELEMENT_NODE && (node as HTMLElement).tagName === "BR") {
      n += 1;
      return;
    }
    node.childNodes.forEach(walk);
  };
  root.childNodes.forEach(walk);
  return n;
}

function placeCaretOnLine(root: HTMLElement, index: number) {
  while (lineCount(root) <= index) root.appendChild(document.createElement("br"));
  let current = 0;
  let at: Node | null = null;
  let after = false;
  let offset = 0;
  const walk = (node: Node) => {
    if (at) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const parts = (node.textContent || "").split("\n");
      if (current + parts.length - 1 >= index) {
        const local = index - current;
        at = node;
        offset = parts.slice(0, local).join("\n").length + (local ? 1 : 0);
        return;
      }
      current += parts.length - 1;
      return;
    }
    if (node.nodeType === Node.ELEMENT_NODE && (node as HTMLElement).tagName === "BR") {
      current += 1;
      if (current === index) {
        at = node;
        after = true;
      }
    }
    node.childNodes.forEach(walk);
  };
  root.childNodes.forEach(walk);
  root.focus();
  const sel = window.getSelection();
  const range = document.createRange();
  if (at && after) range.setStartAfter(at);
  else if (at) range.setStart(at, Math.min(offset, (at as Node).textContent?.length || 0));
  else {
    range.selectNodeContents(root);
    range.collapse(true);
  }
  range.collapse(true);
  sel?.removeAllRanges();
  sel?.addRange(range);
}

function findToolbarHost(root?: HTMLElement | null) {
  return root?.closest(".pm-fill-q, .pm-solve-item, .pm-en-box, .pm-title-box") as HTMLElement | null;
}

const QuestionRichContent: React.FC<ContentProps> = ({
  blocks,
  readonly,
  placeholder = "点击输入",
  defaultAlign,
  onChange,
  onReady,
}) => {
  const rootRef = useRef<HTMLSpanElement>(null);
  const focusedRef = useRef(false);
  const blocksRef = useRef(blocks);
  const [focused, setFocused] = useState(false);
  const [overlayHold, setOverlayHold] = useState(false);
  const overlayHoldRef = useRef(false);
  const editorId = useRef(Symbol("pm-rich"));
  const holdOverlay = useCallback((hold: boolean) => {
    overlayHoldRef.current = hold;
    setOverlayHold(hold);
  }, []);
  const [toolbarHost, setToolbarHost] = useState<HTMLElement | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  blocksRef.current = blocks;
  const selectAtom = (id: string | null) => {
    selectedIdRef.current = id;
    setSelectedId(id);
  };

  const commit = () => {
    const root = rootRef.current;
    if (!root || readonly) return;
    const next = normalizeBlocks(serializeRich(root));
    if (!sameBlocks(next, blocksRef.current)) onChange?.(next);
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;

  const deactivate = useCallback(() => {
    if (!focusedRef.current && !overlayHoldRef.current) return;
    focusedRef.current = false;
    overlayHoldRef.current = false;
    setFocused(false);
    setOverlayHold(false);
    findToolbarHost(rootRef.current)?.classList.remove("is-rich-on");
    if (focusedRichId === editorId.current) focusedRichId = null;
    commitRef.current();
  }, []);

  const activate = () => {
    claimRichFocus(editorId.current);
    focusedRef.current = true;
    activeEditor = apiRef.current;
    setFocused(true);
    const host = findToolbarHost(rootRef.current);
    setToolbarHost(host);
    host?.classList.add("is-rich-on");
  };

  const apiRef = useRef<RichEditorHandle>({
    insertBlank: () => undefined,
    insertImage: async () => undefined,
    insertFormula: () => undefined,
    insertText: () => undefined,
    exec: () => undefined,
    fontSize: () => undefined,
    lineHeight: () => undefined,
    align: () => undefined,
    focus: () => undefined,
    placeCaretOnLine: () => undefined,
  });
  apiRef.current.insertBlank = () => {
    const root = rootRef.current;
    if (!root || readonly) return;
    root.focus();
    insertNode(root, createBlankEl({ id: createId(), type: "blank", width: DEFAULT_BLANK_WIDTH }, readonly));
    commit();
  };
  apiRef.current.insertImage = async (file: File) => {
    const root = rootRef.current;
    if (!root || readonly) return;
    const next = await appendImageBlock([], file);
    const image = next[0];
    if (!image || image.type !== "image") return;
    root.focus();
    const el = createImageEl(image, readonly);
    insertNode(root, el);
    selectAtom(image.id);
    commit();
  };
  apiRef.current.insertFormula = (latex: string) => {
    const root = rootRef.current;
    if (!root || readonly) return;
    const block = createFormulaBlock(latex);
    if (block.type !== "formula") return;
    root.focus();
    insertNode(root, createFormulaEl(block, readonly));
    selectAtom(block.id);
    commit();
  };
  apiRef.current.insertText = (text: string) => {
    const root = rootRef.current;
    if (!root || readonly) return;
    root.focus();
    document.execCommand("insertText", false, text);
    commit();
  };
  apiRef.current.exec = (command, value) => {
    const root = rootRef.current;
    if (!root || readonly) return;
    execRich(root, command, value);
    commit();
  };
  apiRef.current.fontSize = (px) => {
    const root = rootRef.current;
    if (!root || readonly) return;
    applyFontSize(root, px);
    commit();
  };
  apiRef.current.lineHeight = (value) => {
    const root = rootRef.current;
    if (!root || readonly) return;
    applyLineHeight(root, value);
    commit();
  };
  apiRef.current.align = (align) => {
    const root = rootRef.current;
    if (!root || readonly) return;
    applyAlign(root, align);
    commit();
  };
  apiRef.current.focus = () => rootRef.current?.focus();
  apiRef.current.placeCaretOnLine = (lineIndex: number) => {
    const root = rootRef.current;
    if (!root || readonly) return;
    placeCaretOnLine(root, lineIndex);
  };

  useEffect(() => {
    const root = rootRef.current;
    if (root) editorHandles.set(root, apiRef.current);
    setToolbarHost(findToolbarHost(root));
    onReady?.(apiRef.current);
    if (!activeEditor) activeEditor = apiRef.current;
    const onFocusIn = (e: FocusEvent) => {
      if (readonly || !root) return;
      if (e.target === root || root.contains(e.target as Node)) activate();
    };
    const onOtherFocus = (id: symbol | null) => {
      if (id !== editorId.current) deactivate();
    };
    document.addEventListener("focusin", onFocusIn);
    richFocusListeners.add(onOtherFocus);
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      richFocusListeners.delete(onOtherFocus);
      if (root) editorHandles.delete(root);
      if (activeEditor === apiRef.current) activeEditor = null;
      if (focusedRichId === editorId.current) focusedRichId = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readonly]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const current = serializeRich(root);
    if (sameBlocks(current, blocks)) return;
    // 获得焦点时：打字已经逐次提交，规范化后与 blocks 相同，不重绘（免得光标跳走）；
    // 不同说明内容被外部改了（如在题块弹窗里改了空数），必须重绘，否则失焦时会把旧 DOM 提交回去覆盖掉
    if (focusedRef.current && sameBlocks(normalizeBlocks(current), blocks)) return;
    paintBlocks(root, blocks, readonly);
  }, [blocks, readonly]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onDown = (e: MouseEvent) => {
      if (readonly) return;
      const target = e.target as HTMLElement;
      const blank = target.closest(".pm-rich-blank") as HTMLElement | null;
      const image = target.closest(".pm-rich-image") as HTMLElement | null;
      const formula = target.closest(".pm-rich-formula") as HTMLElement | null;
      const handleEl = target.closest(".pm-rich-blank-handle, .pm-rich-image-handle") as HTMLElement | null;
      const maxW = paperMaxWidth(root);

      if (formula && e.detail >= 2) {
        e.preventDefault();
        const current = formula.dataset.latex || "";
        const next = window.prompt("编辑公式（LaTeX）", current);
        if (next == null) return;
        formula.dataset.latex = next;
        formula.replaceWith(createFormulaEl({ id: formula.dataset.id || createId(), type: "formula", latex: next }, readonly));
        commit();
        return;
      }

      if (blank && !handleEl) {
        e.preventDefault();
        root.focus();
        selectAtom(blank.dataset.id || null);
        const sel = window.getSelection();
        const range = document.createRange();
        range.setStartAfter(blank);
        range.collapse(true);
        sel?.removeAllRanges();
        sel?.addRange(range);
        return;
      }

      if (!handleEl) {
        if (image) selectAtom(image.dataset.id || null);
        else if (formula) selectAtom(formula.dataset.id || null);
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const dragBlank = handleEl.closest(".pm-rich-blank") as HTMLElement | null;
      const dragImage = handleEl.closest(".pm-rich-image") as HTMLElement | null;
      if (dragBlank) {
        const startX = e.clientX;
        const startW = Number(dragBlank.dataset.width) || DEFAULT_BLANK_WIDTH;
        selectAtom(dragBlank.dataset.id || null);
        const onMove = (ev: MouseEvent) => setBlankWidth(dragBlank, startW + ev.clientX - startX, maxW);
        const onUp = () => {
          document.removeEventListener("mousemove", onMove);
          document.removeEventListener("mouseup", onUp);
          commit();
        };
        document.addEventListener("mousemove", onMove);
        document.addEventListener("mouseup", onUp);
        return;
      }
      if (dragImage) {
        const dir = handleEl.dataset.dir || "se";
        const startX = e.clientX;
        const startY = e.clientY;
        const startW = Number(dragImage.dataset.width) || dragImage.offsetWidth;
        const startH = Number(dragImage.dataset.height) || dragImage.offsetHeight;
        const ratio = startH / Math.max(1, startW);
        selectAtom(dragImage.dataset.id || null);
        const onMove = (ev: MouseEvent) => {
          const dw = dir.includes("w") ? startX - ev.clientX : ev.clientX - startX;
          const dh = dir.includes("n") ? startY - ev.clientY : ev.clientY - startY;
          const byWidth = Math.abs(dw) >= Math.abs(dh);
          let width = byWidth ? startW + dw : Math.round((startH + dh) / ratio);
          width = Math.max(40, Math.min(maxW, Math.round(width)));
          applyImageSize(dragImage, width, Math.max(24, Math.round(width * ratio)));
        };
        const onUp = () => {
          document.removeEventListener("mousemove", onMove);
          document.removeEventListener("mouseup", onUp);
          commit();
        };
        document.addEventListener("mousemove", onMove);
        document.addEventListener("mouseup", onUp);
      }
    };
    root.addEventListener("mousedown", onDown);
    return () => root.removeEventListener("mousedown", onDown);
  }, [readonly]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    root.querySelectorAll(".pm-rich-blank, .pm-rich-image, .pm-rich-formula").forEach((el) => {
      el.classList.toggle("is-selected", (el as HTMLElement).dataset.id === selectedId);
    });
  }, [selectedId, blocks]);

  return (
    <span className="pm-rich-shell">
      {toolbarHost && !readonly && (
        <RichToolbar
          host={toolbarHost}
          editor={apiRef.current}
          visible={focused || overlayHold}
          onHoldChange={holdOverlay}
          onInsertImage={(file) => {
            void apiRef.current.insertImage(file);
          }}
        />
      )}
      <span
        ref={rootRef}
        className={`pm-rich${readonly ? "" : " is-edit"}`}
        contentEditable={!readonly}
        suppressContentEditableWarning
        data-placeholder={placeholder}
        data-default-align={defaultAlign}
        onFocus={activate}
        onBlur={() => {
          window.setTimeout(() => {
            const root = rootRef.current;
            const active = document.activeElement;
            if (active instanceof HTMLElement) {
              if (root && (active === root || root.contains(active))) return;
              if (
                focusedRichId === editorId.current &&
                active.closest(".pm-rich-toolbar, .pm-fmt-menu, .pm-spechars, .ant-modal, .ant-popover")
              ) {
                return;
              }
            }
            if (
              focusedRichId === editorId.current &&
              (overlayHoldRef.current ||
                document.querySelector(".pm-fmt-menu.is-open, .ant-popover:not(.ant-popover-hidden), .ant-modal-wrap"))
            ) {
              return;
            }
            deactivate();
          }, 50);
        }}
        onInput={commit}
        onPaste={(e) => {
          e.preventDefault();
          const html = e.clipboardData.getData("text/html");
          const text = e.clipboardData.getData("text/plain");
          if (html) {
            document.execCommand("insertHTML", false, html);
          } else if (text) {
            document.execCommand("insertText", false, text);
          }
        }}
        onKeyDown={(e) => {
          if (readonly) return;
          const root = rootRef.current;
          if (!root) return;
          const blank = blankAtCaret(root, selectedIdRef.current);
          if (blank && (e.key === " " || e.code === "Space")) {
            e.preventDefault();
            setBlankWidth(blank, (Number(blank.dataset.width) || DEFAULT_BLANK_WIDTH) + BLANK_SPACE_STEP, paperMaxWidth(root));
            selectAtom(blank.dataset.id || null);
            commit();
            return;
          }
          if (blank && (e.key === "Backspace" || e.key === "Delete")) {
            e.preventDefault();
            const next = (Number(blank.dataset.width) || DEFAULT_BLANK_WIDTH) - BLANK_SPACE_STEP;
            if (next < MIN_BLANK_WIDTH) {
              blank.remove();
              selectAtom(null);
            } else {
              setBlankWidth(blank, next, paperMaxWidth(root));
              selectAtom(blank.dataset.id || null);
            }
            commit();
            return;
          }
          const selected = selectedIdRef.current
            ? (root.querySelector(`[data-id="${selectedIdRef.current}"]`) as HTMLElement | null)
            : null;
          if (selected && (selected.classList.contains("pm-rich-image") || selected.classList.contains("pm-rich-formula")) && (e.key === "Backspace" || e.key === "Delete")) {
            e.preventDefault();
            selected.remove();
            selectAtom(null);
            commit();
            return;
          }
          const write = root.closest(".pm-en-write") as HTMLElement | null;
          if (write && e.key === "Enter") {
            const maxRows = Number(write.style.getPropertyValue("--en-rows") || getComputedStyle(write).getPropertyValue("--en-rows")) || 0;
            if (maxRows > 0 && lineCount(root) >= maxRows) {
              e.preventDefault();
            }
          }
        }}
        onClick={(e) => {
          const atom = (e.target as HTMLElement).closest(".pm-rich-blank, .pm-rich-image, .pm-rich-formula") as HTMLElement | null;
          selectAtom(atom?.dataset.id || null);
        }}
      />
    </span>
  );
};

export default QuestionRichContent;
