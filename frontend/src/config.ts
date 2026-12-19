const rawBase = import.meta.env.VITE_API_BASE_URL as string | undefined;

export function apiBaseUrl(): string {
  if (!rawBase) {
    throw new Error("VITE_API_BASE_URL is not set. Copy frontend/.env.example to .env.local and fill it in.");
  }
  return rawBase.replace(/\/+$/, "");
}

export const MAX_UPLOAD_BYTES = Number(import.meta.env.VITE_MAX_UPLOAD_BYTES) || 200 * 1024 * 1024;
export const ACCEPTED_VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];
