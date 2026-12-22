import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiResponse";
import { getRequestUser } from "@/lib/requestUser";
import { createNewRecord, getStore, ownerIdOf, toDetailVO, toSummaryVO } from "@/lib/sheetStore";
import { isRecord, validateSheetContent } from "@/lib/sheetValidation";
import type { AnswerSheet } from "@/types/api/answerSheet";

export async function GET(request: NextRequest) {
  const user = getRequestUser(request);
  const { searchParams } = new URL(request.url);
  const scope = searchParams.get("scope") || "mine";
  const keyword = (searchParams.get("keyword") || "").trim();
  const pageNum = Math.max(1, Number(searchParams.get("pageNum")) || 1);
  const pageSize = Math.max(1, Number(searchParams.get("pageSize")) || 10);

  const store = getStore();
  let records = Array.from(store.values()).filter((item) => item.deleted !== 1 && item.contentJson !== null);
  if (scope === "public") {
    records = records.filter((item) => Boolean(item.contentJson?.isPublic));
  } else {
    records = records.filter((item) => ownerIdOf(item) === user.userId);
  }
  let list = records.map((item) => toSummaryVO(item, user.userId));

  if (keyword) {
    list = list.filter((item) => typeof item.title === "string" && item.title.toLowerCase().includes(keyword.toLowerCase()));
  }

  const total = list.length;
  const start = (pageNum - 1) * pageSize;
  const pageRecords = list.slice(start, start + pageSize);

  return NextResponse.json({
    code: 200,
    message: "ok",
    data: {
      records: pageRecords,
      pageInfo: {
        pageNum,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    },
  });
}

export async function POST(request: NextRequest) {
  const user = getRequestUser(request);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "请求体不是合法的 JSON");
  }
  if (!isRecord(body)) {
    return apiError(400, "请求体格式不正确");
  }
  const invalid = validateSheetContent(body.content);
  if (invalid) {
    return apiError(400, invalid);
  }
  const contentInput = body.content as AnswerSheet;
  const content: AnswerSheet = {
    ...contentInput,
    creator: user.nickName,
    creatorId: user.userId,
  };
  const title = typeof body.title === "string" ? body.title : "";
  try {
    const record = createNewRecord(title || content.title || "未命名答题卡", content);
    return NextResponse.json({
      code: 200,
      message: "ok",
      data: toDetailVO(record, user.userId),
    });
  } catch {
    return apiError(500, "保存失败，请稍后重试");
  }
}
