export const STATUS_STYLE_MAP: Record<string, { bg: string; text: string; label: string }> = {
  queued: { bg: "#FFF7E6", text: "#FAAD14", label: "排队中" },
  running: { bg: "#E6F7FF", text: "#1890FF", label: "批改中" },
  completed: { bg: "#F6FFED", text: "#52C41A", label: "已完成" },
  failed: { bg: "#FFF2F0", text: "#FF4D4F", label: "失败" },
  pending: { bg: "#FFF7E6", text: "#FAAD14", label: "等待中" },
};
