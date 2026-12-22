// 答题卡（制卷）相关接口，约定见 axon/docs/answer-sheet-api.md
import request from "@/utils/request";
import type {
  AnswerSheet,
  AnswerSheetBindingDTO,
  AnswerSheetBindingVO,
  AnswerSheetCreateDTO,
  AnswerSheetDetailVO,
  AnswerSheetGenerateDTO,
  AnswerSheetGenerationVO,
  AnswerSheetImportVO,
  AnswerSheetPageQueryDTO,
  AnswerSheetQrResolveVO,
  AnswerSheetSaveDTO,
  AnswerSheetSummaryVO,
  PageResultVOAnswerSheetSummaryVO,
} from "@/types";

// 注：响应拦截器返回 ApiResult{code,message,data}，这里统一取 res.data 即业务 VO；
// 业务失败时 reject 的 error.response.status 为后端 code（版本冲突 409）

const BASE = "/api/v1/answer-sheets";

/** 取 ApiResult.data */
const unwrap = <T>(res: unknown): T => (res as { data?: T } | undefined)?.data as T;

const MULTIPART = { headers: { "Content-Type": "multipart/form-data" } };

// ==================== 答题卡 ====================

// 答题卡分页列表（scope=mine 我的 / public 本校公开）
export const getAnswerSheetPage = async (
  params: AnswerSheetPageQueryDTO = {},
): Promise<PageResultVOAnswerSheetSummaryVO> => {
  const res = await request.get(`${BASE}`, { params });
  return unwrap<PageResultVOAnswerSheetSummaryVO>(res);
};

// 新建答题卡（手建）
export const postAnswerSheetCreate = async (params: AnswerSheetCreateDTO): Promise<AnswerSheetDetailVO> => {
  const res = await request.post(`${BASE}`, params);
  return unwrap<AnswerSheetDetailVO>(res);
};

// 导入旧 localStorage 答题卡
export const postAnswerSheetImport = async (sheets: AnswerSheet[]): Promise<AnswerSheetImportVO> => {
  const res = await request.post(`${BASE}/import`, { sheets });
  return unwrap<AnswerSheetImportVO>(res);
};

// AI 生成答题卡：单个 PDF/DOCX/DOC，或 page_001.png 起连续编号的图片
export const postAnswerSheetGenerate = async (params: AnswerSheetGenerateDTO): Promise<AnswerSheetGenerationVO> => {
  const formData = new FormData();
  params.files.forEach((file) => formData.append("files", file, file.name));
  formData.append("title", params.title);
  if (params.columns) formData.append("columns", String(params.columns));
  if (params.mode) formData.append("mode", params.mode);
  const res = await request.post(`${BASE}/generate`, formData, { ...MULTIPART, timeout: 180000 });
  return unwrap<AnswerSheetGenerationVO>(res);
};

// 生成进度（前端每 3 秒轮询一次，直到 genStatus 不为 1）
export const getAnswerSheetGeneration = async (
  id: string,
  config?: { skipErrorMessage?: boolean },
): Promise<AnswerSheetGenerationVO> => {
  const res = await request.get(`${BASE}/${id}/generation`, config);
  return unwrap<AnswerSheetGenerationVO>(res);
};

// 生成失败后重试
export const postAnswerSheetGenerationRetry = async (id: string): Promise<AnswerSheetGenerationVO> => {
  const res = await request.post(`${BASE}/${id}/generation/retry`);
  return unwrap<AnswerSheetGenerationVO>(res);
};

// 答题卡详情
export const getAnswerSheetDetail = async (id: string): Promise<AnswerSheetDetailVO> => {
  const res = await request.get(`${BASE}/${id}`);
  return unwrap<AnswerSheetDetailVO>(res);
};

// 保存答题卡（content + layout + 页图），版本不一致返回 code 409
export const putAnswerSheet = async (id: string, params: AnswerSheetSaveDTO): Promise<AnswerSheetDetailVO> => {
  const formData = new FormData();
  formData.append("baseVersion", String(params.baseVersion));
  formData.append("content", JSON.stringify(params.content));
  formData.append("layout", JSON.stringify(params.layout));
  params.pages.forEach((page, index) =>
    formData.append("pages", page, `page_${String(index + 1).padStart(3, "0")}.png`),
  );
  // 409 由调用方提示「已在别处修改」，不弹通用错误
  const res = await request.put(`${BASE}/${id}`, formData, {
    ...MULTIPART,
    timeout: 180000,
    skipErrorMessage: true,
  });
  return unwrap<AnswerSheetDetailVO>(res);
};

// 复用（复制一份到我的答题卡，version=0，需要重新保存）
export const postAnswerSheetClone = async (id: string): Promise<AnswerSheetDetailVO> => {
  const res = await request.post(`${BASE}/${id}/clone`);
  return unwrap<AnswerSheetDetailVO>(res);
};

// 设置公开 / 取消公开
export const patchAnswerSheetPublic = async (id: string, isPublic: boolean): Promise<AnswerSheetSummaryVO> => {
  const res = await request.patch(`${BASE}/${id}/public`, { isPublic });
  return unwrap<AnswerSheetSummaryVO>(res);
};

// 删除答题卡
export const deleteAnswerSheet = async (id: string): Promise<boolean> => {
  const res = await request.delete(`${BASE}/${id}`);
  return Boolean(unwrap<boolean>(res));
};

// 按二维码内容解析答题卡
export const getAnswerSheetQrResolve = async (code: string): Promise<AnswerSheetQrResolveVO> => {
  const res = await request.get(`${BASE}/qr/resolve`, { params: { code } });
  return unwrap<AnswerSheetQrResolveVO>(res);
};

// 上传图片识别二维码并解析答题卡
export const postAnswerSheetQrDecode = async (image: File | Blob): Promise<AnswerSheetQrResolveVO> => {
  const formData = new FormData();
  formData.append("image", image);
  const res = await request.post(`${BASE}/qr/decode`, formData, MULTIPART);
  return unwrap<AnswerSheetQrResolveVO>(res);
};

// ==================== 关联考试 ====================

const bindingUrl = (examId: string | number) =>
  `/api/v1/exam-manual-grading/exams/${examId}/answer-sheet-binding`;

// 关联答题卡：写入「答题卡（无答案）」样张并按 layout 生成划区
export const postExamAnswerSheetBinding = async (
  examId: string | number,
  params: AnswerSheetBindingDTO,
): Promise<AnswerSheetBindingVO> => {
  const res = await request.post(bindingUrl(examId), params, { timeout: 120000 });
  return unwrap<AnswerSheetBindingVO>(res);
};

// 查询试卷当前关联的答题卡（未关联返回 null）
export const getExamAnswerSheetBinding = async (
  examId: string | number,
  paperId: number,
): Promise<AnswerSheetBindingVO | null> => {
  const res = await request.get(bindingUrl(examId), { params: { paperId } });
  return unwrap<AnswerSheetBindingVO | null>(res) ?? null;
};

// 解除关联（只解除绑定，不清除已有划区）
export const deleteExamAnswerSheetBinding = async (examId: string | number, paperId: number): Promise<boolean> => {
  const res = await request.delete(bindingUrl(examId), { params: { paperId } });
  return Boolean(unwrap<boolean>(res));
};
