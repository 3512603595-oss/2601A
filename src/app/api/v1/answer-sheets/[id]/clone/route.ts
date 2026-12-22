import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiResponse";
import { createNewRecord, getStore, toDetailVO } from "@/lib/sheetStore";

export async function POST(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const record = getStore().get(id);
  if (!record || !record.contentJson) {
    return NextResponse.json({ code: 404, message: "答题卡不存在", data: null }, { status: 404 });
  }
  const title = `${record.contentJson.title || "未命名答题卡"}（副本）`;
  try {
    const cloned = createNewRecord(title, {
      ...record.contentJson,
      title,
      isPublic: false,
    });
    return NextResponse.json({
      code: 200,
      message: "ok",
      data: toDetailVO(cloned),
    });
  } catch {
    return apiError(500, "保存失败，请稍后重试");
  }
}
