import type { Action, Scenario, Step } from "./types";

interface Stage {
  focus: string[];
  edges: string[];
  actions: Action[];
  title: string;
  narration: string;
}

const LOOP_MS = 4200;

const STAGES: Record<string, Stage> = {
  UPLOADING: {
    title: "Uploading",
    narration: "The browser is sending the video straight to S3. The pipeline has not started yet.",
    focus: ["browser", "s3"],
    edges: ["upload_s3"],
    actions: [{ at: 200, dur: 3200, edge: "upload_s3", label: "video file" }],
  },
  QUEUED: {
    title: "Queued",
    narration: "The API has started the Step Functions execution. The first step is about to run.",
    focus: ["api", "sfn"],
    edges: ["api_sfn"],
    actions: [{ at: 200, dur: 2400, edge: "api_sfn", label: "StartExecution" }],
  },
  PREPROCESSING: {
    title: "Preprocessing",
    narration: "FFmpeg is extracting the audio and the frames and storing them in S3.",
    focus: ["sfn", "pre", "s3"],
    edges: ["sfn_pre", "pre_s3"],
    actions: [
      { at: 0, dur: 900, edge: "sfn_pre", label: "run" },
      { at: 1200, dur: 1600, edge: "pre_s3", label: "audio and frames", count: 3, gap: 400 },
    ],
  },
  TRANSCRIBING: {
    title: "Transcribing",
    narration: "Amazon Transcribe is turning the speech into text in the chosen language. Step Functions checks every 15 seconds.",
    focus: ["sfn", "tr", "trsvc", "s3"],
    edges: ["sfn_tr", "tr_trsvc", "trsvc_s3"],
    actions: [
      { at: 0, dur: 900, edge: "sfn_tr", label: "poll" },
      { at: 900, dur: 1200, edge: "tr_trsvc", label: "job" },
      { at: 2200, dur: 1000, edge: "trsvc_s3", reverse: true, label: "audio" },
    ],
  },
  ANALYZING_FRAMES: {
    title: "Analyzing frames",
    narration: "Nova 2 Lite is describing what each frame shows: ingredients, utensils, actions and amounts.",
    focus: ["sfn", "vis", "bed", "s3"],
    edges: ["sfn_vis", "vis_bed"],
    actions: [
      { at: 0, dur: 900, edge: "sfn_vis", label: "run" },
      { at: 1000, dur: 1300, edge: "vis_bed", label: "6 frames", count: 2, gap: 500 },
      { at: 2600, dur: 1200, edge: "vis_bed", reverse: true, label: "observations" },
    ],
  },
  GENERATING_RECIPE: {
    title: "Writing the recipe",
    narration: "The model is aligning speech with frames and writing the recipe. Guardrails check it before it is saved.",
    focus: ["sfn", "rec", "bed", "ddb"],
    edges: ["sfn_rec", "rec_bed", "rec_ddb"],
    actions: [
      { at: 0, dur: 900, edge: "sfn_rec", label: "run" },
      { at: 1000, dur: 1300, edge: "rec_bed", label: "transcript + frames" },
      { at: 2400, dur: 1200, edge: "rec_bed", reverse: true, label: "recipe JSON" },
    ],
  },
  COMPLETED: {
    title: "Completed",
    narration: "The recipe is stored. The browser fetches it through the API.",
    focus: ["browser", "apigw", "api", "ddb"],
    edges: ["browser_apigw", "apigw_api", "api_ddb"],
    actions: [
      { at: 0, dur: 800, edge: "browser_apigw", label: "GET /recipe" },
      { at: 800, dur: 600, edge: "apigw_api" },
      { at: 1400, dur: 1300, edge: "api_ddb", reverse: true, label: "read RECIPE" },
    ],
  },
  FAILED: {
    title: "Failed",
    narration: "Something went wrong. The failure handler recorded the stage and a readable message for the user.",
    focus: ["sfn", "fail", "ddb"],
    edges: ["sfn_fail", "fail_ddb"],
    actions: [
      { at: 0, dur: 1100, edge: "sfn_fail", label: "MarkFailed", tone: "error" },
      { at: 1400, dur: 1400, edge: "fail_ddb", label: "FAILED + reason", tone: "error" },
    ],
  },
};

export const LIVE_STATUSES = Object.keys(STAGES);

/** A looping step that mirrors the real status of a video, so the diagram shows what is happening right now. */
export function liveStep(status: string | null): Step {
  const stage = status ? STAGES[status] : undefined;
  if (!stage) {
    return {
      id: "live-waiting",
      title: "Waiting for a video",
      narration: "Enter the ID of a video to follow it through the real system.",
      notes: [],
      focus: [],
      edges: [],
      duration: LOOP_MS,
      actions: [],
      loop: true,
    };
  }
  return {
    id: `live-${status}`,
    title: stage.title,
    narration: stage.narration,
    notes: [],
    focus: stage.focus,
    edges: stage.edges,
    duration: LOOP_MS,
    actions: stage.actions,
    loop: true,
  };
}

export function liveScenario(status: string | null): Scenario {
  return {
    id: "live",
    label: "Live",
    blurb: "Follow a real video through the deployed system.",
    steps: [liveStep(status)],
  };
}
