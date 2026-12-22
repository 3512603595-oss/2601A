import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiResponse";
import { createNewRecords } from "@/lib/sheetStore";
import type { AnswerSheet } from "@/types/api/answerSheet";

export async function POST(request: NextRequest) {
  const body = (await request.json()) as { sheets?: AnswerSheet[] };
  const sheets = Array.isArray(body.sheets) ? body.sheets : [];
  try {
    const created = createNewRecords(sheets.map((sheet) => ({ title: sheet.title, content: sheet })));
    const ids = created.map((sheet) => sheet.sheetId);
    return NextResponse.json({
      code: 200,
      message: "ok",
      data: {
        imported: ids.length,
        ids,
      },
    });
  } catch {
    return apiError(500, "保存失败，请稍后重试");
  }
}
