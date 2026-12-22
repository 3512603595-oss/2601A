import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiResponse";
import { createNewRecord, getStore, toDetailVO, toSummaryVO } from "@/lib/sheetStore";
import type { AnswerSheet } from "@/types/api/answerSheet";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const scope = searchParams.get("scope") || "mine";
  const keyword = (searchParams.get("keyword") || "").trim();
  const pageNum = Math.max(1, Number(searchParams.get("pageNum")) || 1);
  const pageSize = Math.max(1, Number(searchParams.get("pageSize")) || 10);

  const store = getStore();
  let list = Array.from(store.values())
    .filter((item) => item.deleted !== 1 && item.contentJson !== null)
    .map(toSummaryVO);

  if (scope === "public") {
    list = list.filter((item) => item.isPublic);
  }
  if (keyword) {
    list = list.filter((item) => item.title.toLowerCase().includes(keyword.toLowerCase()));
  }

  const total = list.length;
  const start = (pageNum - 1) * pageSize;
  const records = list.slice(start, start + pageSize);

  return NextResponse.json({
    code: 200,
    message: "ok",
    data: {
      records,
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
  const body = (await request.json()) as { title?: string; content: AnswerSheet };
  try {
    const record = createNewRecord(body.title || "未命名答题卡", body.content);
    return NextResponse.json({
      code: 200,
      message: "ok",
      data: toDetailVO(record),
    });
  } catch {
    return apiError(500, "保存失败，请稍后重试");
  }
}
