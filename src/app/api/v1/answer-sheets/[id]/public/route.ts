import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiResponse";
import { getStore, mutateStore, toSummaryVO, updateRecordTime, type RawSheetRecord } from "@/lib/sheetStore";

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const record = getStore().get(id);
  if (!record || !record.contentJson) {
    return apiError(404, "答题卡不存在");
  }
  const body = (await request.json()) as { isPublic?: boolean };
  const nextRecord: RawSheetRecord = {
    ...record,
    contentJson: { ...record.contentJson, isPublic: Boolean(body.isPublic) },
    updateTime: updateRecordTime(),
  };
  try {
    mutateStore((store) => store.set(id, nextRecord));
  } catch {
    return apiError(500, "保存失败，请稍后重试");
  }
  return NextResponse.json({
    code: 200,
    message: "ok",
    data: toSummaryVO(nextRecord),
  });
}
