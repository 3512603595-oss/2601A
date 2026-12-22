import { NextResponse } from "next/server";

/** 统一错误响应：HTTP 状态码与业务 code 一致 */
export function apiError(status: number, message: string) {
  return NextResponse.json({ code: status, message, data: null }, { status });
}
