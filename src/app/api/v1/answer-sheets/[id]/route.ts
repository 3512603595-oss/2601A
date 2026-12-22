import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiResponse";
import { getRequestUser } from "@/lib/requestUser";
import { getStore, mutateStore, ownerIdOf, toDetailVO, updateRecordTime, type RawSheetRecord } from "@/lib/sheetStore";
import { validateSheetContent } from "@/lib/sheetValidation";
import type { AnswerSheet, AnswerSheetLayout } from "@/types/api/answerSheet";

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = getRequestUser(request);
  const record = getStore().get(id);
  if (!record || record.deleted === 1) {
    return apiError(404, "答题卡不存在");
  }
  const mine = ownerIdOf(record) === user.userId;
  if (!mine && !record.contentJson?.isPublic) {
    return apiError(403, "无权查看该答题卡");
  }
  return NextResponse.json({
    code: 200,
    message: "ok",
    data: toDetailVO(record, user.userId),
  });
}

export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = getRequestUser(request);
  const initial = getStore().get(id);
  if (!initial || initial.deleted === 1 || !initial.contentJson) {
    return apiError(404, "答题卡不存在");
  }
  if (ownerIdOf(initial) !== user.userId) {
    return apiError(403, "无权修改他人的答题卡");
  }
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return apiError(400, "请求体格式不正确");
  }
  // 所有 await 结束后重新读取最新记录，后续校验与写入在同一个同步段内完成，避免并发竞态
  const record = getStore().get(id);
  if (!record || record.deleted === 1 || !record.contentJson) {
    return apiError(404, "答题卡不存在");
  }
  if (ownerIdOf(record) !== user.userId) {
    return apiError(403, "无权修改他人的答题卡");
  }
  const baseVersionRaw = formData.get("baseVersion");
  if (typeof baseVersionRaw !== "string" || baseVersionRaw.trim() === "") {
    return apiError(400, "缺少 baseVersion");
  }
  const baseVersion = Number(baseVersionRaw);
  if (!Number.isInteger(baseVersion) || baseVersion < 0) {
    return apiError(400, "baseVersion 不合法");
  }
  if (baseVersion !== record.version) {
    return NextResponse.json(
      { code: 409, message: "答题卡已在别处修改，请重新加载后再试", data: null },
      { status: 409 },
    );
  }

  const contentRaw = formData.get("content");
  if (typeof contentRaw !== "string" || contentRaw === "") {
    return apiError(400, "缺少 content");
  }
  let content: AnswerSheet;
  try {
    content = JSON.parse(contentRaw) as AnswerSheet;
  } catch {
    return apiError(400, "content 不是合法的 JSON");
  }
  const layoutRaw = formData.get("layout");
  let layout: AnswerSheetLayout | null = null;
  if (typeof layoutRaw === "string" && layoutRaw !== "") {
    try {
      layout = JSON.parse(layoutRaw) as AnswerSheetLayout;
    } catch {
      return apiError(400, "layout 不是合法的 JSON");
    }
  }
  const invalid = validateSheetContent(content);
  if (invalid) {
    return apiError(400, invalid);
  }
  // 归属与公开状态以服务端记录为准，防止通过保存请求篡改
  content = {
    ...content,
    id,
    creator: record.contentJson.creator,
    creatorId: ownerIdOf(record),
    isPublic: record.contentJson.isPublic,
  };

  const nextRecord: RawSheetRecord = {
    ...record,
    version: record.version + 1,
    contentJson: content,
    layoutJson: layout,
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
    data: toDetailVO(nextRecord, user.userId),
  });
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = getRequestUser(request);
  const record = getStore().get(id);
  if (!record || record.deleted === 1) {
    return apiError(404, "答题卡不存在");
  }
  if (ownerIdOf(record) !== user.userId) {
    return apiError(403, "无权删除他人的答题卡");
  }
  try {
    mutateStore((store) => store.set(id, { ...record, deleted: 1 }));
  } catch {
    return apiError(500, "保存失败，请稍后重试");
  }
  return NextResponse.json({
    code: 200,
    message: "ok",
    data: true,
  });
}
