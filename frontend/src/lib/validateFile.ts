import { ACCEPTED_VIDEO_TYPES, MAX_UPLOAD_BYTES } from "../config";

/** Returns an error message, or null if the file can be uploaded. The API re-checks everything. */
export function validateFile(
  file: { type: string; size: number },
  maxBytes: number = MAX_UPLOAD_BYTES,
  accepted: string[] = ACCEPTED_VIDEO_TYPES,
): string | null {
  if (!accepted.includes(file.type)) return "Please choose an MP4, MOV or WebM video.";
  if (file.size <= 0) return "The selected file is empty.";
  if (file.size > maxBytes) return `The file is larger than ${Math.round(maxBytes / (1024 * 1024))} MB.`;
  return null;
}
