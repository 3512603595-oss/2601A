const MAX_QUESTION_RANGE = 10000;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * 校验答题卡 content 的题号：起止合法、全卷唯一（含作文题号）。
 * 合法返回 null；否则返回带大题名 / 题号的错误信息。
 */
export function validateSheetContent(content: unknown): string | null {
  if (!isRecord(content)) return "content 格式不正确";
  if (content.title !== undefined && typeof content.title !== "string") return "content.title 必须是字符串";
  const sections = content.sections;
  if (!Array.isArray(sections)) return "content.sections 必须是数组";

  const seen = new Map<number, string>();

  for (let i = 0; i < sections.length; i += 1) {
    const section = sections[i];
    if (!isRecord(section)) return `第 ${i + 1} 个大题格式不正确`;
    if (section.title !== undefined && typeof section.title !== "string") {
      return `第 ${i + 1} 个大题的标题必须是字符串`;
    }
    const rawTitle = typeof section.title === "string" ? section.title.trim() : "";
    const title = rawTitle || `第 ${i + 1} 个大题`;

    const numbers: number[] = [];
    if (isRecord(section.essay) && Object.keys(section.essay).length > 0) {
      const tmId = section.essay.tmId;
      if (typeof tmId !== "number" || !Number.isSafeInteger(tmId) || tmId < 1) {
        return `大题「${title}」作文题号不合法`;
      }
      numbers.push(tmId);
    } else {
      const stages = section.stages;
      if (!Array.isArray(stages) || stages.length === 0) {
        if (section.type === "cnEssay" || section.type === "enEssay") {
          return `大题「${title}」缺少作文配置（essay）`;
        }
        return `大题「${title}」缺少题号区段（stages）`;
      }
      for (let j = 0; j < stages.length; j += 1) {
        const stage = stages[j];
        if (!isRecord(stage)) {
          return `大题「${title}」第 ${j + 1} 段题号范围不合法：${String(stage)}`;
        }
        const tmStart = stage.tmStart;
        const tmEnd = stage.tmEnd;
        if (
          typeof tmStart !== "number" ||
          typeof tmEnd !== "number" ||
          !Number.isSafeInteger(tmStart) ||
          !Number.isSafeInteger(tmEnd) ||
          tmStart < 1 ||
          tmStart > tmEnd
        ) {
          return `大题「${title}」第 ${j + 1} 段题号范围不合法：${String(tmStart)}~${String(tmEnd)}`;
        }
        const count = tmEnd - tmStart + 1;
        if (count > MAX_QUESTION_RANGE) {
          return `大题「${title}」题号范围过大`;
        }
        for (let k = 0; k < count; k += 1) numbers.push(tmStart + k);
      }
    }

    for (const tm of numbers) {
      const prev = seen.get(tm);
      if (prev !== undefined) {
        return prev === title
          ? `题号 ${tm} 在「${title}」中重复`
          : `题号 ${tm} 重复（「${prev}」与「${title}」）`;
      }
      seen.set(tm, title);
    }
  }
  return null;
}
