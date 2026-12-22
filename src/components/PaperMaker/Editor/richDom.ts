import katex from "katex";
import DOMPurify from "isomorphic-dompurify";
import type { RichAlign, RichBlock } from "../types";

export type RichEditorHandle = {
  insertBlank: () => void;
  insertImage: (file: File) => Promise<void>;
  insertFormula: (latex: string) => void;
  insertText: (text: string) => void;
  exec: (command: string, value?: string) => void;
  fontSize: (px: string) => void;
  lineHeight: (value: string) => void;
  align: (align: RichAlign) => void;
  focus: () => void;
  placeCaretOnLine: (lineIndex: number) => void;
};
import { DEFAULT_BLANK_WIDTH, createId } from "../utils";

const INLINE_TAGS = new Set(["B", "STRONG", "I", "EM", "U", "S", "STRIKE", "DEL", "SUP", "SUB", "SPAN", "FONT"]);

const ALLOWED_TAGS = ["b", "strong", "i", "em", "u", "s", "strike", "del", "sup", "sub", "span", "font", "br"];
const ALLOWED_ATTR = ["style", "size"];

export function sanitizeRichHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOWED_URI_REGEXP: /^$/,
  });
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function serializeOpenTag(el: HTMLElement): string {
  const tag = el.tagName.toLowerCase();
  const styles: string[] = [];
  const size = el.style.fontSize || (el.tagName === "FONT" ? fontSizeToPx(el.getAttribute("size")) : "");
  if (size) styles.push(`font-size:${size}`);
  if (el.style.fontWeight === "bold" || el.style.fontWeight === "700") styles.push("font-weight:bold");
  if (el.style.fontStyle === "italic") styles.push("font-style:italic");
  if (el.style.textDecoration.includes("underline")) styles.push("text-decoration:underline");
  if (el.style.textDecoration.includes("line-through")) styles.push("text-decoration:line-through");
  if (el.style.verticalAlign) styles.push(`vertical-align:${el.style.verticalAlign}`);
  const style = styles.length ? ` style="${styles.join(";")}"` : "";
  if (tag === "font") return `<span${style}>`;
  return `<${tag}${style}>`;
}

function fontSizeToPx(size: string | null): string {
  const map: Record<string, string> = { "1": "10px", "2": "12px", "3": "14px", "4": "16px", "5": "18px", "6": "24px", "7": "36px" };
  return size ? map[size] || "" : "";
}

function closeTag(el: HTMLElement): string {
  return el.tagName === "FONT" ? "</span>" : `</${el.tagName.toLowerCase()}>`;
}

export function createBlankEl(block: Extract<RichBlock, { type: "blank" }>, readonly?: boolean) {
  const span = document.createElement("span");
  span.className = "pm-rich-blank";
  span.contentEditable = "false";
  span.dataset.id = block.id;
  span.dataset.width = String(block.width || DEFAULT_BLANK_WIDTH);
  span.style.width = `${block.width || DEFAULT_BLANK_WIDTH}px`;
  span.title = readonly ? "" : "点击横线，按空格加长，退格缩短";
  if (!readonly) {
    const handle = document.createElement("i");
    handle.className = "pm-rich-blank-handle";
    span.appendChild(handle);
  }
  return span;
}

export function applyImageSize(wrap: HTMLElement, width: number, height: number) {
  wrap.dataset.width = String(width);
  wrap.dataset.height = String(height);
  wrap.style.width = `${width}px`;
  wrap.style.height = `${height}px`;
  const img = wrap.querySelector("img");
  if (img) {
    img.style.width = `${width}px`;
    img.style.height = `${height}px`;
  }
}

export function createImageEl(block: Extract<RichBlock, { type: "image" }>, readonly?: boolean) {
  const wrap = document.createElement("span");
  wrap.className = "pm-rich-image";
  wrap.contentEditable = "false";
  wrap.dataset.id = block.id;
  applyImageSize(wrap, block.width, block.height);
  const img = document.createElement("img");
  img.src = block.src;
  img.alt = "";
  img.draggable = false;
  wrap.appendChild(img);
  if (!readonly) {
    (["nw", "ne", "sw", "se"] as const).forEach((dir) => {
      const handle = document.createElement("i");
      handle.className = `pm-rich-image-handle is-${dir}`;
      handle.dataset.dir = dir;
      wrap.appendChild(handle);
    });
  }
  return wrap;
}

export function createFormulaEl(block: Extract<RichBlock, { type: "formula" }>, readonly?: boolean) {
  const wrap = document.createElement("span");
  wrap.className = "pm-rich-formula";
  wrap.contentEditable = "false";
  wrap.dataset.id = block.id;
  wrap.dataset.latex = block.latex;
  wrap.title = readonly ? "" : "双击编辑公式";
  try {
    wrap.innerHTML = katex.renderToString(block.latex || "\\;", { throwOnError: false, output: "html" });
  } catch {
    wrap.textContent = block.latex;
  }
  return wrap;
}

function appendHtml(root: HTMLElement, html: string) {
  const tmp = document.createElement("div");
  tmp.innerHTML = sanitizeRichHtml(html);
  while (tmp.firstChild) root.appendChild(tmp.firstChild);
}

function lockEnglishLineHeight(root: HTMLElement) {
  return Boolean(root.closest(".pm-en-write"));
}

export function applyEditorStyle(root: HTMLElement, blocks: RichBlock[]) {
  const style = blocks.find((b): b is Extract<RichBlock, { type: "style" }> => b.type === "style");
  root.style.textAlign = style?.align || "";
  root.style.lineHeight = lockEnglishLineHeight(root) ? "" : style?.lineHeight || "";
  if (style?.align) root.dataset.align = style.align;
  else delete root.dataset.align;
  if (style?.lineHeight && !lockEnglishLineHeight(root)) root.dataset.lineHeight = style.lineHeight;
  else delete root.dataset.lineHeight;
}

export function serializeRich(root: HTMLElement): RichBlock[] {
  const blocks: RichBlock[] = [];
  let htmlBuf = "";
  let textBuf = "";

  const flushText = () => {
    if (!htmlBuf && !textBuf) return;
    const html = sanitizeRichHtml(htmlBuf);
    const text = textBuf;
    // 只有在纯文本（换行 → <br>）之外还带格式（加粗、字号等标签）时才存 html；
    // 以前是把标签全剥掉再和 text 比，结果永远相等，格式在提交时全丢了
    const plainHtml = escapeHtml(text).replace(/\n/g, "<br>");
    const needHtml = Boolean(html) && html.replace(/&nbsp;/g, " ").replace(/<br\s*\/?>/gi, "<br>") !== plainHtml;
    blocks.push({
      id: createId(),
      type: "text",
      text,
      html: needHtml ? html : undefined,
    });
    htmlBuf = "";
    textBuf = "";
  };

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? "";
      if (!text) return;
      textBuf += text;
      htmlBuf += escapeHtml(text);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    if (el.classList.contains("pm-rich-blank")) {
      flushText();
      blocks.push({
        id: el.dataset.id || createId(),
        type: "blank",
        width: Number(el.dataset.width) || DEFAULT_BLANK_WIDTH,
      });
      return;
    }
    if (el.classList.contains("pm-rich-image")) {
      flushText();
      const img = el.querySelector("img");
      blocks.push({
        id: el.dataset.id || createId(),
        type: "image",
        src: img?.getAttribute("src") || "",
        width: Number(el.dataset.width) || el.offsetWidth,
        height: Number(el.dataset.height) || el.offsetHeight,
      });
      return;
    }
    if (el.classList.contains("pm-rich-formula")) {
      flushText();
      blocks.push({
        id: el.dataset.id || createId(),
        type: "formula",
        latex: el.dataset.latex || "",
      });
      return;
    }
    if (el.classList.contains("pm-rich-del") || el.classList.contains("pm-rich-toolbar")) return;
    if (el.tagName === "BR") {
      textBuf += "\n";
      htmlBuf += "<br>";
      return;
    }
    if (el.tagName === "DIV" || el.tagName === "P") {
      if (textBuf && !textBuf.endsWith("\n")) {
        textBuf += "\n";
        htmlBuf += "<br>";
      }
      el.childNodes.forEach(walk);
      return;
    }
    if (INLINE_TAGS.has(el.tagName)) {
      htmlBuf += serializeOpenTag(el);
      el.childNodes.forEach(walk);
      htmlBuf += closeTag(el);
      return;
    }
    el.childNodes.forEach(walk);
  };

  root.childNodes.forEach(walk);
  flushText();

  const align = (root.style.textAlign || root.dataset.align || "") as RichAlign | "";
  const lineHeight = lockEnglishLineHeight(root) ? "" : root.style.lineHeight || root.dataset.lineHeight || "";
  // 默认对齐（data-default-align，如标题默认居中）之外的对齐才需要记下来；标题选「左对齐」也要能存住
  const defaultAlign = root.dataset.defaultAlign || "left";
  if ((align && align !== defaultAlign) || lineHeight) {
    blocks.unshift({
      id: createId(),
      type: "style",
      align: align && align !== defaultAlign && (align === "left" || align === "center" || align === "right") ? align : undefined,
      lineHeight: lineHeight || undefined,
    });
  }

  const merged: RichBlock[] = [];
  blocks.forEach((block) => {
    const prev = merged[merged.length - 1];
    if (block.type === "text" && prev?.type === "text" && !prev.html && !block.html) {
      prev.text += block.text;
      return;
    }
    merged.push(block);
  });
  return merged;
}

export function normalizeBlocks(blocks: RichBlock[]): RichBlock[] {
  if (blocks.length === 1 && blocks[0].type === "text" && blocks[0].text === "\n") return [];
  return blocks.filter((block) => block.type !== "text" || Boolean(block.text) || Boolean(block.html));
}

/**
 * 文本块、样式块的 id 每次序列化都重新生成，比较内容时不能算进去；
 * 否则每敲一个字都判成「内容变了」把编辑区整块重绘，光标被甩到最前面
 */
function blocksKey(blocks: RichBlock[]) {
  return JSON.stringify(
    normalizeBlocks(blocks).map((block) => {
      if (block.type !== "text" && block.type !== "style") return block;
      const rest: Partial<RichBlock> = { ...block };
      delete rest.id;
      return rest;
    }),
  );
}

export function sameBlocks(a: RichBlock[], b: RichBlock[]) {
  return blocksKey(a) === blocksKey(b);
}

export function paintBlocks(root: HTMLElement, blocks: RichBlock[], readonly?: boolean) {
  root.replaceChildren();
  applyEditorStyle(root, blocks);
  blocks.forEach((block) => {
    if (block.type === "style") return;
    if (block.type === "text") {
      if (block.html) {
        appendHtml(root, block.html);
        return;
      }
      const lines = block.text.split("\n");
      lines.forEach((line, i) => {
        if (i) root.appendChild(document.createElement("br"));
        if (line) root.appendChild(document.createTextNode(line));
      });
      return;
    }
    if (block.type === "blank") root.appendChild(createBlankEl(block, readonly));
    if (block.type === "image") root.appendChild(createImageEl(block, readonly));
    if (block.type === "formula") root.appendChild(createFormulaEl(block, readonly));
  });
}

export function insertNode(root: HTMLElement, node: Node) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || (!root.contains(sel.anchorNode) && sel.anchorNode !== root)) {
    root.appendChild(node);
    return;
  }
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) {
    root.appendChild(node);
    return;
  }
  range.deleteContents();
  range.insertNode(node);
  range.setStartAfter(node);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
}

export function execRich(root: HTMLElement, command: string, value?: string) {
  root.focus();
  document.execCommand(command, false, value);
}

export function applyFontSize(root: HTMLElement, px: string) {
  root.focus();
  document.execCommand("fontSize", false, "7");
  root.querySelectorAll("font[size]").forEach((font) => {
    const span = document.createElement("span");
    span.style.fontSize = px;
    while (font.firstChild) span.appendChild(font.firstChild);
    font.replaceWith(span);
  });
  // 浏览器开了 styleWithCSS 时生成的是 <span style="font-size: xxx-large">，同样换成选定字号
  root.querySelectorAll<HTMLElement>("span").forEach((span) => {
    if (span.style.fontSize === "xxx-large") span.style.fontSize = px;
  });
}

export function applyLineHeight(root: HTMLElement, value: string) {
  if (lockEnglishLineHeight(root)) return;
  root.style.lineHeight = value;
  root.dataset.lineHeight = value;
}

export function applyAlign(root: HTMLElement, align: RichAlign) {
  const cmd = align === "center" ? "justifyCenter" : align === "right" ? "justifyRight" : "justifyLeft";
  execRich(root, cmd);
  root.style.textAlign = align;
  root.dataset.align = align;
}

export function readToolbarState() {
  const query = (cmd: string) => {
    try {
      return document.queryCommandState(cmd);
    } catch {
      return false;
    }
  };
  return {
    bold: query("bold"),
    italic: query("italic"),
    underline: query("underline"),
    strike: query("strikeThrough"),
    superscript: query("superscript"),
    subscript: query("subscript"),
  };
}
