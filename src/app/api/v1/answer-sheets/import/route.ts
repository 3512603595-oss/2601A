import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiResponse";
import { getRequestUser } from "@/lib/requestUser";
import { createNewRecords } from "@/lib/sheetStore";
import { isRecord, validateSheetContent } from "@/lib/sheetValidation";
import type { AnswerSheet } from "@/types/api/answerSheet";

export async function POST(request: NextRequest) {
  const user = getRequestUser(request);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "请求体不是合法的 JSON");
  }
  if (!isRecord(body) || !Array.isArray(body.sheets)) {
    return apiError(400, "sheets 必须是数组");
  }
  const sheets: AnswerSheet[] = [];
  for (let i = 0; i < body.sheets.length; i += 1) {
    const sheet = body.sheets[i];
    const invalid = validateSheetContent(sheet);
    if (invalid) {
      return apiError(400, `第 ${i + 1} 份：${invalid}`);
    }
    sheets.push({ ...(sheet as AnswerSheet), creator: user.nickName, creatorId: user.userId });
  }
  try {
    const created = createNewRecords(sheets.map((sheet) => ({ title: sheet.title, content: sheet })));
    const ids = created.map((record) => record.sheetId);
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
