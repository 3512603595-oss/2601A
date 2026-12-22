import { NextRequest, NextResponse } from "next/server";
import { getStore, toSummaryVO, updateRecordTime } from "@/lib/sheetStore";

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const record = getStore().get(id);
  if (!record || !record.contentJson) {
    return NextResponse.json({ code: 404, message: "答题卡不存在", data: null }, { status: 404 });
  }
  const body = (await request.json()) as { isPublic?: boolean };
  record.contentJson.isPublic = Boolean(body.isPublic);
  record.updateTime = updateRecordTime();
  return NextResponse.json({
    code: 200,
    message: "ok",
    data: toSummaryVO(record),
  });
}
