import { apiBaseUrl } from "../config";
import type {
  CreateVideoRequest,
  CreateVideoResponse,
  LanguagesResponse,
  RecipeResponse,
  VideoStatus,
} from "./types";

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function request<T>(path: string, init?: RequestInit, baseUrl: string = apiBaseUrl()): Promise<T> {
  let resp: Response;
  try {
    resp = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError("NETWORK_ERROR", "Could not reach the server. Check your connection and try again.", 0);
  }
  const text = await resp.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!resp.ok) {
    const err = (data as { error?: { code?: string; message?: string } } | null)?.error;
    throw new ApiError(err?.code ?? "HTTP_ERROR", err?.message ?? `Request failed (${resp.status})`, resp.status);
  }
  return data as T;
}

export const api = {
  listLanguages: () => request<LanguagesResponse>("/languages"),
  createVideo: (body: CreateVideoRequest) =>
    request<CreateVideoResponse>("/videos", { method: "POST", body: JSON.stringify(body) }),
  startVideo: (videoId: string) =>
    request<{ videoId: string; status: string }>(`/videos/${videoId}/start`, { method: "POST" }),
  getVideo: (videoId: string) => request<VideoStatus>(`/videos/${videoId}`),
  getRecipe: (videoId: string) => request<RecipeResponse>(`/videos/${videoId}/recipe`),
};

/** PUT the file to the presigned URL with progress reporting (fetch cannot report upload progress). */
export function uploadFile(
  url: string,
  file: File,
  headers: Record<string, string>,
  onProgress: (fraction: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new ApiError("UPLOAD_FAILED", `Upload failed (${xhr.status}).`, xhr.status));
    xhr.onerror = () => reject(new ApiError("UPLOAD_FAILED", "Upload failed. Check your connection.", 0));
    xhr.send(file);
  });
}
