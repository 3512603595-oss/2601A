import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiResponse";
import { getRequestUser } from "@/lib/requestUser";
import { createNewRecord, getStore, ownerIdOf, toDetailVO } from "@/lib/sheetStore";
import type { AnswerSheet } from "@/types/api/answerSheet";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = getRequestUser(request);
  const record = getStore().get(id);
  if (!record || record.deleted === 1 || !record.contentJson) {
    return apiError(404, "答题卡不存在");
  }
  const mine = ownerIdOf(record) === user.userId;
  if (!mine && !record.contentJson.isPublic) {
    return apiError(403, "无权复用未公开的答题卡");
  }
  const copy = JSON.parse(JSON.stringify(record.contentJson)) as AnswerSheet;
  const title = `${record.contentJson.title || "未命名答题卡"}（副本）`;
  const clonedContent: AnswerSheet = {
    ...copy,
    title,
    isPublic: false,
    creator: user.nickName,
    creatorId: user.userId,
  };
  try {
    const cloned = createNewRecord(title, clonedContent);
    return NextResponse.json({
      code: 200,
      message: "ok",
      data: toDetailVO(cloned, user.userId),
    });
  } catch {
    return apiError(500, "保存失败，请稍后重试");
  }
}
