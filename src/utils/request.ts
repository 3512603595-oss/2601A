import axios, { type AxiosRequestConfig } from "axios";
import { MOCK_USER_HEADER, getCurrentMockUserId } from "@/lib/mockAuth";

export type RequestConfig = AxiosRequestConfig & {
  skipErrorMessage?: boolean;
};

const instance = axios.create({
  baseURL: "",
  timeout: 60000,
});

instance.interceptors.request.use((config) => {
  if (config.headers && !config.headers.has(MOCK_USER_HEADER)) {
    config.headers.set(MOCK_USER_HEADER, String(getCurrentMockUserId()));
  }
  return config;
});

instance.interceptors.response.use(
  (response) => {
    const body = response.data;
    if (body && typeof body === "object" && "code" in body && body.code !== 200 && body.code !== 0) {
      const err = new Error(body.message || "请求失败") as Error & { response?: { status?: number } };
      err.response = { status: Number(body.code) || 500 };
      return Promise.reject(err);
    }
    return body;
  },
  (error) => Promise.reject(error),
);

const request = {
  get: <T = unknown>(url: string, config?: RequestConfig) => instance.get<unknown, T>(url, config),
  post: <T = unknown>(url: string, data?: unknown, config?: RequestConfig) =>
    instance.post<unknown, T>(url, data, config),
  put: <T = unknown>(url: string, data?: unknown, config?: RequestConfig) =>
    instance.put<unknown, T>(url, data, config),
  patch: <T = unknown>(url: string, data?: unknown, config?: RequestConfig) =>
    instance.patch<unknown, T>(url, data, config),
  delete: <T = unknown>(url: string, config?: RequestConfig) => instance.delete<unknown, T>(url, config),
};

export default request;
