import { NextRequest, NextResponse } from "next/server";
import { getStore, toDetailVO, updateRecordTime } from "@/lib/sheetStore";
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
  const store = getStore();
  const record = store.get(id);
  if (!record || record.deleted === 1) {
    return NextResponse.json({ code: 404, message: "答题卡不存在", data: null }, { status: 404 });
  }
  const formData = await request.formData();
  const baseVersion = Number(formData.get("baseVersion") ?? record.version);
  const contentRaw = String(formData.get("content") ?? "");
  const layoutRaw = String(formData.get("layout") ?? "");

  const content = JSON.parse(contentRaw) as AnswerSheet;
  const layout = layoutRaw ? (JSON.parse(layoutRaw) as AnswerSheetLayout) : null;

  record.version = baseVersion + 1;
  record.contentJson = content;
  record.layoutJson = layout;
  record.updateTime = updateRecordTime();

  return NextResponse.json({
    code: 200,
    message: "ok",
    data: toDetailVO(record),
  });
}

export async function DELETE(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const record = getStore().get(id);
  if (record) {
    record.deleted = 1;
  }
  return NextResponse.json({
    code: 200,
    message: "ok",
    data: true,
  });
}
