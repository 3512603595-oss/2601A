import { NextRequest, NextResponse } from "next/server";
import { createNewRecord } from "@/lib/sheetStore";
import type { AnswerSheet } from "@/types/api/answerSheet";

export async function POST(request: NextRequest) {
  const body = (await request.json()) as { sheets?: AnswerSheet[] };
  const sheets = Array.isArray(body.sheets) ? body.sheets : [];
  const ids = sheets.map((sheet) => createNewRecord(sheet.title, sheet).sheetId);
  return NextResponse.json({
    code: 200,
    message: "ok",
    data: {
      imported: ids.length,
      ids,
    },
  });
}
