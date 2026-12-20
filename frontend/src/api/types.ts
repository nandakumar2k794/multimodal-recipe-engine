export type Status =
  | "UPLOADING"
  | "QUEUED"
  | "PREPROCESSING"
  | "TRANSCRIBING"
  | "ANALYZING_FRAMES"
  | "GENERATING_RECIPE"
  | "COMPLETED"
  | "FAILED";

export interface LanguageOption {
  code: string;
  name: string;
}

export interface LanguagesResponse {
  sourceLanguages: LanguageOption[];
  outputLanguages: LanguageOption[];
}

export interface CreateVideoRequest {
  filename: string;
  contentType: string;
  sizeBytes: number;
  sourceLanguage: string;
  outputLanguage: string;
}

export interface CreateVideoResponse {
  videoId: string;
  uploadUrl: string;
  uploadHeaders: Record<string, string>;
  expiresIn: number;
}

export interface VideoStatus {
  videoId: string;
  status: Status;
  currentStage: Status;
  sourceLanguage: string;
  outputLanguage: string;
  filename: string;
  createdAt: number;
  updatedAt: number;
  durationSec?: number;
  error?: { stage: string; code: string; message: string };
}

export type QuantityStatus = "stated" | "visual_estimate" | "suggested" | "missing";
export type Alignment = "confirmed" | "speech_only" | "visual_only" | "conflict";

export interface Ingredient {
  name: string;
  original_text: string | null;
  quantity: string | null;
  unit: string | null;
  quantity_status: QuantityStatus;
  quantity_evidence: string | null;
  estimate_basis: string | null;
  estimate_frame_refs: number[];
  needs_review: boolean;
}

export interface Step {
  order: number;
  instruction: string;
  original_text: string | null;
  original_language: string | null;
  start_sec: number | null;
  end_sec: number | null;
  visual_cue: string | null;
  frame_refs: number[];
  alignment: Alignment;
  uncertain: boolean;
  uncertainty_note: string | null;
}

export interface Recipe {
  schema_version: number;
  title: string;
  source_language: string;
  output_language: string;
  ingredients: Ingredient[];
  steps: Step[];
  warnings: string[];
}

export interface FrameObservation {
  frame_index: number;
  timestamp_sec: number;
  ingredients: string[];
  utensils: string[];
  action: string | null;
  description: string;
  confidence: "low" | "medium" | "high";
  uncertain: boolean;
  uncertainty_note: string | null;
}

export interface Frame {
  index: number;
  timestamp: number;
  url?: string;
  observation?: FrameObservation | null;
}

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
  confidence?: number | null;
}

export interface RecipeResponse {
  videoId: string;
  sourceLanguage: string;
  outputLanguage: string;
  recipe: Recipe;
  transcript: {
    languageCode: string | null;
    segments: TranscriptSegment[];
  };
  frames: Frame[];
}
