import QRCode from "qrcode";

/** 二维码内容：AXS1|{sheetId}|{version}|{page}，page 为物理页码，从 1 起 */
export function buildSheetQrCode(sheetId: string, version: number, page: number): string {
  return `AXS1|${sheetId}|${version}|${page}`;
}

const cache = new Map<string, string>();
/** 静区（模块数），纸面四周已是白底，留 2 个模块足够识别 */
const QUIET = 2;

/**
 * 同步生成二维码 PNG data URL：首帧就有图，保存/导出时不用再等异步生成。
 * 服务端渲染时返回空串。
 */
export function qrDataUrl(text: string, targetPx = 192): string {
  if (typeof document === "undefined") return "";
  const hit = cache.get(text);
  if (hit) return hit;
  const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
  const size = qr.modules.size;
  const total = size + QUIET * 2;
  const cell = Math.max(1, Math.ceil(targetPx / total));
  const canvas = document.createElement("canvas");
  canvas.width = total * cell;
  canvas.height = total * cell;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000000";
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (qr.modules.get(row, col)) ctx.fillRect((col + QUIET) * cell, (row + QUIET) * cell, cell, cell);
    }
  }
  const url = canvas.toDataURL("image/png");
  cache.set(text, url);
  return url;
}
