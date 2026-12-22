import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiResponse";
import { getStore, mutateStore, toDetailVO, updateRecordTime, type RawSheetRecord } from "@/lib/sheetStore";
import type { AnswerSheet, AnswerSheetLayout } from "@/types/api/answerSheet";

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const record = getStore().get(id);
  if (!record || record.deleted === 1) {
    return NextResponse.json({ code: 404, message: "答题卡不存在", data: null }, { status: 404 });
  }
  return NextResponse.json({
    code: 200,
    message: "ok",
    data: toDetailVO(record),
  });
}

export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const record = getStore().get(id);
  if (!record || record.deleted === 1) {
    return apiError(404, "答题卡不存在");
  }
  const formData = await request.formData();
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

  const contentRaw = String(formData.get("content") ?? "");
  const layoutRaw = String(formData.get("layout") ?? "");

  const content = JSON.parse(contentRaw) as AnswerSheet;
  const layout = layoutRaw ? (JSON.parse(layoutRaw) as AnswerSheetLayout) : null;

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
    data: toDetailVO(nextRecord),
  });
}

export async function DELETE(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const record = getStore().get(id);
  if (record) {
    try {
      mutateStore((store) => store.set(id, { ...record, deleted: 1 }));
    } catch {
      return apiError(500, "保存失败，请稍后重试");
    }
  }
  return NextResponse.json({
    code: 200,
    message: "ok",
    data: true,
  });
}
