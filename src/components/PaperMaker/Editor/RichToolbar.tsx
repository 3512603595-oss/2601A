"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlignCenterOutlined,
  AlignLeftOutlined,
  AlignRightOutlined,
  BoldOutlined,
  ItalicOutlined,
  MinusOutlined,
  PictureOutlined,
  RedoOutlined,
  StrikethroughOutlined,
  UnderlineOutlined,
  UndoOutlined,
} from "@ant-design/icons";
import { Input, Modal, Popover } from "antd";
import type { RichEditorHandle } from "./richDom";
import { readToolbarState } from "./richDom";

// 22/28/32 主要给标题用
const FONT_SIZES = ["10px", "12px", "14px", "16px", "18px", "20px", "22px", "24px", "28px", "32px", "36px"];
const LINE_HEIGHTS = ["1", "1.5", "1.75", "2", "2.5", "3"];

const SPECHARS: { title: string; chars: string[] }[] = [
  {
    title: "数学",
    chars: ["±", "×", "÷", "≠", "≈", "≤", "≥", "∞", "√", "∑", "∫", "π", "α", "β", "θ", "Δ", "°", "′", "″", "‰"],
  },
  {
    title: "标点",
    chars: ["、", "。", "；", "：", "？", "！", "（", "）", "【", "】", "《", "》", "‘", "’", "“", "”", "…", "—", "·"],
  },
  {
    title: "拼音",
    chars: ["ā", "á", "ǎ", "à", "ē", "é", "ě", "è", "ī", "í", "ǐ", "ì", "ō", "ó", "ǒ", "ò", "ū", "ú", "ǔ", "ù", "ü", "ǖ", "ǘ", "ǚ", "ǜ"],
  },
];

const FORMULA_TPL = [
  { name: "分数", latex: "\\dfrac{a}{b}" },
  { name: "根号", latex: "\\sqrt{x}" },
  { name: "上标", latex: "x^{2}" },
  { name: "下标", latex: "x_{n}" },
  { name: "求和", latex: "\\sum_{i=1}^{n}" },
];

type Props = {
  host: HTMLElement;
  editor: RichEditorHandle;
  visible?: boolean;
  onHoldChange?: (hold: boolean) => void;
  onInsertImage: (file: File) => void;
};

function IconBtn({
  title,
  active,
  onClick,
  children,
}: {
  title: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button type="button" className={`pm-fmt-btn${active ? " is-on" : ""}`} title={title} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      {children}
    </button>
  );
}

function ToolbarSelect({
  value,
  placeholder,
  options,
  className,
  onOpenChange,
  onChange,
}: {
  value?: string;
  placeholder?: string;
  options: string[];
  className?: string;
  onOpenChange?: (open: boolean) => void;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  const setOpened = (next: boolean) => {
    setOpen(next);
    onOpenChangeRef.current?.(next);
  };

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) {
        setOpen(false);
        onOpenChangeRef.current?.(false);
      }
    };
    const timer = window.setTimeout(() => document.addEventListener("mousedown", close, true), 0);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("mousedown", close, true);
    };
  }, [open]);

  return (
    <div ref={boxRef} className={`pm-fmt-menu${className ? ` ${className}` : ""}${open ? " is-open" : ""}`}>
      <button type="button" className="pm-fmt-menu-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => setOpened(!open)}>
        <span>{value || placeholder}</span>
        <i className="pm-fmt-menu-caret" />
      </button>
      {open && (
        <div className="pm-fmt-menu-list" onMouseDown={(e) => e.preventDefault()}>
          {options.map((opt) => (
            <button
              key={opt}
              type="button"
              className={`pm-fmt-menu-item${opt === value ? " is-on" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(opt);
                setOpened(false);
              }}
            >
              {opt}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const RichToolbar: React.FC<Props> = ({ host, editor, visible = true, onHoldChange, onInsertImage }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const holdRef = useRef(onHoldChange);
  holdRef.current = onHoldChange;
  const [state, setState] = useState(readToolbarState);
  const [formulaOpen, setFormulaOpen] = useState(false);
  const [fontOpen, setFontOpen] = useState(false);
  const [lhOpen, setLhOpen] = useState(false);
  const [fontSize, setFontSize] = useState("12px");
  const [lineHeight, setLineHeight] = useState<string>();
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [latex, setLatex] = useState("\\dfrac{a}{b}");
  const [box, setBox] = useState(() => host.getBoundingClientRect());
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [toolbarH, setToolbarH] = useState(34);
  // 编辑区可视范围的上沿：工具栏放到它上面就被页面顶栏挡住/超出窗口，点不到
  const [boundTop, setBoundTop] = useState(0);
  const lockLineHeight = host.classList.contains("pm-en-box");
  const overlayOpen = formulaOpen || fontOpen || (!lockLineHeight && lhOpen) || popoverOpen;
  const overlayOpenRef = useRef(overlayOpen);
  overlayOpenRef.current = overlayOpen;

  useEffect(() => {
    holdRef.current?.(overlayOpen);
  }, [overlayOpen]);

  useEffect(() => {
    return () => holdRef.current?.(false);
  }, []);

  useEffect(() => {
    const sync = () => {
      if (overlayOpenRef.current) return;
      setState(readToolbarState());
    };
    document.addEventListener("selectionchange", sync);
    return () => document.removeEventListener("selectionchange", sync);
  }, []);

  useEffect(() => {
    const wrap = host.closest(".pm-canvas-wrap");
    const sync = () => {
      setBox(host.getBoundingClientRect());
      setBoundTop(Math.max(0, wrap?.getBoundingClientRect().top ?? 0));
      if (toolbarRef.current) setToolbarH(toolbarRef.current.offsetHeight);
    };
    sync();
    wrap?.addEventListener("scroll", sync, { passive: true });
    window.addEventListener("resize", sync);
    // 编辑区内容变高（如标题回车加行）时跟着移动，放在下方时不会盖住文字
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(sync);
    observer?.observe(host);
    return () => {
      wrap?.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
      observer?.disconnect();
    };
  }, [host, visible]);

  const run = (fn: () => void) => {
    fn();
    setState(readToolbarState());
  };

  if (!visible) return null;

  // 默认在编辑区上方；上方放不下（如最顶上的标题）就放到编辑区下方
  const placeBelow = box.top - toolbarH - 4 < boundTop;

  return createPortal(
    <div
      ref={toolbarRef}
      className="pm-rich-toolbar"
      style={{
        left: box.left,
        top: placeBelow ? box.bottom + 4 : box.top,
        width: Math.max(280, box.width),
        transform: placeBelow ? undefined : "translateY(calc(-100% - 4px))",
      }}
      onMouseDown={(e) => {
        e.stopPropagation();
        if ((e.target as HTMLElement).closest("input, textarea")) return;
        e.preventDefault();
      }}
    >
      <IconBtn title="撤销" onClick={() => run(() => editor.exec("undo"))}>
        <UndoOutlined />
      </IconBtn>
      <IconBtn title="重做" onClick={() => run(() => editor.exec("redo"))}>
        <RedoOutlined />
      </IconBtn>
      <ToolbarSelect
        className="is-font"
        value={fontSize}
        options={FONT_SIZES}
        onOpenChange={setFontOpen}
        onChange={(v) => {
          setFontSize(v);
          run(() => editor.fontSize(v));
        }}
      />
      <IconBtn title="加粗" active={state.bold} onClick={() => run(() => editor.exec("bold"))}>
        <BoldOutlined />
      </IconBtn>
      <IconBtn title="斜体" active={state.italic} onClick={() => run(() => editor.exec("italic"))}>
        <ItalicOutlined />
      </IconBtn>
      <IconBtn title="下划线" active={state.underline} onClick={() => run(() => editor.exec("underline"))}>
        <UnderlineOutlined />
      </IconBtn>
      <IconBtn title="删除线" active={state.strike} onClick={() => run(() => editor.exec("strikeThrough"))}>
        <StrikethroughOutlined />
      </IconBtn>
      <IconBtn title="居左对齐" onClick={() => run(() => editor.align("left"))}>
        <AlignLeftOutlined />
      </IconBtn>
      <IconBtn title="居中对齐" onClick={() => run(() => editor.align("center"))}>
        <AlignCenterOutlined />
      </IconBtn>
      <IconBtn title="居右对齐" onClick={() => run(() => editor.align("right"))}>
        <AlignRightOutlined />
      </IconBtn>
      {!lockLineHeight && (
        <ToolbarSelect
          className="is-lh"
          value={lineHeight}
          placeholder="行距"
          options={LINE_HEIGHTS}
          onOpenChange={setLhOpen}
          onChange={(v) => {
            setLineHeight(v);
            run(() => editor.lineHeight(v));
          }}
        />
      )}
      <IconBtn title="上标" active={state.superscript} onClick={() => run(() => editor.exec("superscript"))}>
        <span className="pm-fmt-xy">x²</span>
      </IconBtn>
      <IconBtn title="下标" active={state.subscript} onClick={() => run(() => editor.exec("subscript"))}>
        <span className="pm-fmt-xy">x₂</span>
      </IconBtn>
      <IconBtn title="单图上传" onClick={() => fileRef.current?.click()}>
        <PictureOutlined />
      </IconBtn>
      <Popover
        trigger="click"
        placement="bottomLeft"
        open={popoverOpen}
        onOpenChange={setPopoverOpen}
        getPopupContainer={() => document.body}
        content={
          <div className="pm-spechars">
            {SPECHARS.map((group) => (
              <div key={group.title}>
                <div className="pm-spechars-title">{group.title}</div>
                <div className="pm-spechars-grid">
                  {group.chars.map((ch) => (
                    <button
                      key={ch}
                      type="button"
                      className="pm-spechars-item"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        editor.insertText(ch);
                        setPopoverOpen(false);
                        editor.focus();
                      }}
                    >
                      {ch}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        }
      >
        <button type="button" className="pm-fmt-btn" title="特殊字符">
          Ω
        </button>
      </Popover>
      <IconBtn title="自动输入下划线" onClick={() => editor.insertBlank()}>
        <MinusOutlined />
      </IconBtn>
      <IconBtn title="插入公式" onClick={() => setFormulaOpen(true)}>
        <span className="pm-fmt-xy">∑</span>
      </IconBtn>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onInsertImage(file);
        }}
      />
      <Modal
        title="插入公式"
        open={formulaOpen}
        okText="插入"
        cancelText="取消"
        zIndex={2100}
        getContainer={() => document.body}
        onCancel={() => setFormulaOpen(false)}
        onOk={() => {
          if (latex.trim()) editor.insertFormula(latex.trim());
          setFormulaOpen(false);
        }}
      >
        <div className="pm-formula-tpl">
          {FORMULA_TPL.map((item) => (
            <button key={item.name} type="button" className="pm-formula-chip" onClick={() => setLatex(item.latex)}>
              {item.name}
            </button>
          ))}
        </div>
        <Input.TextArea rows={3} value={latex} onChange={(e) => setLatex(e.target.value)} placeholder="输入 LaTeX，例如 \\dfrac{a}{b}" />
        <div className="pm-formula-tip">用 LaTeX 写公式，插入后可双击再改。</div>
      </Modal>
    </div>,
    document.body,
  );
};

export default RichToolbar;
