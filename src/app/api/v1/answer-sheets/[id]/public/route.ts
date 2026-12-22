import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiResponse";
import { getRequestUser } from "@/lib/requestUser";
import { getStore, mutateStore, ownerIdOf, toSummaryVO, updateRecordTime, type RawSheetRecord } from "@/lib/sheetStore";
import { isRecord } from "@/lib/sheetValidation";

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = getRequestUser(request);
  const initial = getStore().get(id);
  if (!initial || initial.deleted === 1 || !initial.contentJson) {
    return apiError(404, "答题卡不存在");
  }
  if (ownerIdOf(initial) !== user.userId) {
    return apiError(403, "无权修改他人答题卡的公开状态");
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "请求体不是合法的 JSON");
  }
  if (!isRecord(body)) {
    return apiError(400, "请求体格式不正确");
  }
  // await 之后重读最新记录，避免用旧快照覆盖并发 PUT 的结果
  const record = getStore().get(id);
  if (!record || record.deleted === 1 || !record.contentJson) {
    return apiError(404, "答题卡不存在");
  }
  if (ownerIdOf(record) !== user.userId) {
    return apiError(403, "无权修改他人答题卡的公开状态");
  }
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
    data: toSummaryVO(nextRecord, user.userId),
  });
}
