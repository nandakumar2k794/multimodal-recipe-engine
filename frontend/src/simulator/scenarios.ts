import { NODES } from "./architecture";
import type { Scenario } from "./types";

const ALL_NODES = NODES.map((n) => n.id);

/** 1. A video becomes a recipe. Every action here follows a real edge in template.yaml. */
const journey: Scenario = {
  id: "journey",
  label: "Video to recipe",
  blurb: "Follow one cooking video from upload to a finished recipe.",
  steps: [
    {
      id: "overview",
      title: "The whole system",
      narration:
        "Two halves. A thin API that the browser talks to, and an asynchronous pipeline that does the heavy lifting. Nothing ever waits for the video to be processed.",
      notes: [
        "Frontend: a React app hosted on Amplify.",
        "API: one HTTP API in front of one Lambda.",
        "Pipeline: Step Functions orchestrating five Lambdas.",
        "Data: S3 for files, DynamoDB for status and results.",
        "AI: Transcribe for speech, Nova 2 Lite on Bedrock for understanding.",
      ],
      focus: ALL_NODES,
      edges: [],
      duration: 7000,
      actions: [],
      overview: true,
    },
    {
      id: "open",
      title: "Open the app",
      narration:
        "The web app is just static files on Amplify. After it loads, the browser talks only to the API, and to S3 for the upload.",
      notes: ["No server renders pages.", "The browser holds no AWS credentials.", "The API address is the only configuration baked into the build."],
      focus: ["amplify", "browser"],
      edges: ["amplify_browser"],
      duration: 5600,
      actions: [{ at: 300, dur: 1600, edge: "amplify_browser", label: "app files" }],
      overlays: [{ at: 1900, dur: 3200, node: "browser", text: "no AWS credentials", tone: "info" }],
    },
    {
      id: "create",
      title: "Create the video record",
      narration:
        "The browser asks the API for an upload slot. The API checks the request, writes a record to DynamoDB, and returns a presigned URL.",
      notes: [
        "Type, size and language are checked before anything is stored.",
        "The URL is signed for the exact file size and type, and expires in 15 minutes.",
        "The status starts as UPLOADING.",
      ],
      focus: ["browser", "apigw", "api", "ddb"],
      edges: ["browser_apigw", "apigw_api", "api_ddb"],
      duration: 5600,
      actions: [
        { at: 0, dur: 900, edge: "browser_apigw", label: "POST /videos" },
        { at: 900, dur: 700, edge: "apigw_api" },
        { at: 1600, dur: 1500, edge: "api_ddb", label: "new record" },
        { at: 3300, dur: 700, edge: "apigw_api", reverse: true, label: "upload URL" },
        { at: 4000, dur: 900, edge: "browser_apigw", reverse: true },
      ],
      overlays: [{ at: 1000, dur: 2200, node: "api", text: "validates the request", tone: "info" }],
      checksTitle: "What the API checks",
      checks: [
        { at: 1100, tone: "pass", text: "Type is MP4, MOV or WebM" },
        { at: 1500, tone: "pass", text: "Size is within 500 MB" },
        { at: 1900, tone: "pass", text: "Language is one we support" },
      ],
      state: [
        { at: 3000, store: "ddb", id: "META", text: "META · status UPLOADING" },
        { at: 3000, store: "status", id: "status", text: "UPLOADING" },
      ],
    },
    {
      id: "upload",
      title: "Upload straight to S3",
      narration:
        "The video goes directly from the browser to S3. It never passes through a Lambda, so there is no size or timeout problem on our side.",
      notes: ["S3 rejects any file that does not match the signed size and type.", "The bucket is private and encrypted.", "Everything in it expires after 7 days."],
      focus: ["browser", "s3"],
      edges: ["upload_s3"],
      duration: 6600,
      actions: [{ at: 300, dur: 3800, edge: "upload_s3", label: "video file" }],
      overlays: [
        { at: 300, dur: 3000, node: "browser", text: "presigned: exact size and type", tone: "info" },
        { at: 4100, dur: 2200, node: "s3", text: "stored, expires in 7 days", tone: "ok" },
      ],
      state: [{ at: 4100, store: "s3", id: "video", text: "uploads/{id}/video.mp4" }],
    },
    {
      id: "start",
      title: "Start the pipeline",
      narration:
        "The browser says it is done. The API confirms the file really exists, marks the video as queued, and starts a Step Functions execution.",
      notes: [
        "The move from UPLOADING to QUEUED is one atomic update, so pressing Start twice cannot run it twice.",
        "The execution name is the video ID, a second safeguard.",
        "From here on, nothing waits on the browser.",
      ],
      focus: ["browser", "apigw", "api", "ddb", "sfn"],
      edges: ["browser_apigw", "apigw_api", "api_ddb", "api_sfn"],
      duration: 6400,
      actions: [
        { at: 0, dur: 800, edge: "browser_apigw", label: "POST /start" },
        { at: 800, dur: 600, edge: "apigw_api" },
        { at: 1500, dur: 1500, edge: "api_ddb", label: "QUEUED" },
        { at: 1500, dur: 2000, edge: "api_sfn", label: "StartExecution" },
      ],
      overlays: [
        { at: 1400, dur: 1800, node: "api", text: "file exists? start only once", tone: "info" },
        { at: 3500, dur: 2400, node: "sfn", text: "execution name = video ID", tone: "info" },
      ],
      state: [
        { at: 3000, store: "ddb", id: "META", text: "META · status QUEUED" },
        { at: 3000, store: "status", id: "status", text: "QUEUED" },
      ],
    },
    {
      id: "preprocess",
      title: "Preprocess with FFmpeg",
      narration:
        "A container Lambda downloads the video, rejects bad files, then pulls out the audio and a spread of frames, about one every fifteen seconds.",
      notes: [
        "FFmpeg is not in the standard Lambda runtime, so this function is a container image.",
        "Videos over 12 minutes, or without audio or video, are rejected with a clear message.",
        "Frames are scaled down to keep the model's input small.",
      ],
      focus: ["sfn", "pre", "s3", "ddb"],
      edges: ["sfn_pre", "pre_s3", "pre_ddb"],
      duration: 9000,
      actions: [
        { at: 0, dur: 1000, edge: "sfn_pre", label: "run" },
        { at: 2200, dur: 1400, edge: "pre_s3", label: "audio" },
        { at: 3800, dur: 1200, edge: "pre_s3", label: "frames", count: 5, gap: 380 },
        { at: 6700, dur: 1500, edge: "pre_ddb", label: "frame list" },
      ],
      overlays: [{ at: 1000, dur: 5400, node: "pre", text: "FFmpeg: audio and frames", tone: "info" }],
      state: [
        { at: 1000, store: "status", id: "status", text: "PREPROCESSING" },
        { at: 3400, store: "s3", id: "audio", text: "audio/{id}/audio.wav" },
        { at: 6400, store: "s3", id: "frames", text: "frames/{id}/frame_000.jpg …" },
        { at: 8200, store: "ddb", id: "FRAMES", text: "FRAMES · times and file keys" },
      ],
    },
    {
      id: "transcribe",
      title: "Transcribe the speech",
      narration:
        "Transcribe runs in the language the user picked. The state machine waits and checks every fifteen seconds, without any Lambda sitting idle.",
      notes: [
        "The language is chosen by the user, not detected, because auto-detection does not cover every language or mixed speech.",
        "Word-level timings are kept so steps can be placed precisely later.",
        "The original text is stored exactly as Transcribe returned it.",
      ],
      focus: ["sfn", "tr", "trsvc", "s3", "ddb"],
      edges: ["sfn_tr", "tr_trsvc", "trsvc_s3", "tr_ddb"],
      duration: 10200,
      actions: [
        { at: 0, dur: 900, edge: "sfn_tr", label: "start job" },
        { at: 900, dur: 1200, edge: "tr_trsvc", label: "language job" },
        { at: 2100, dur: 1000, edge: "trsvc_s3", reverse: true, label: "reads audio" },
        { at: 5600, dur: 1000, edge: "trsvc_s3", label: "transcript.json" },
        { at: 6800, dur: 900, edge: "sfn_tr", label: "done?" },
        { at: 7700, dur: 1500, edge: "tr_ddb", label: "segments" },
      ],
      overlays: [
        { at: 3100, dur: 2500, node: "trsvc", text: "transcribing…", tone: "info" },
        { at: 3200, dur: 3500, node: "sfn", text: "wait 15 s, then poll", tone: "info" },
      ],
      state: [
        { at: 900, store: "status", id: "status", text: "TRANSCRIBING" },
        { at: 6600, store: "s3", id: "transcript", text: "transcripts/{id}/transcript.json" },
        { at: 9200, store: "ddb", id: "TRANSCRIPT", text: "TRANSCRIPT · segments and word timings" },
      ],
    },
    {
      id: "vision",
      title: "Look at the frames",
      narration:
        "The frames go to Nova 2 Lite in small batches. For each one it reports the ingredients, the utensils, the action, and how much is being used.",
      notes: [
        "Six frames per call keeps each request small.",
        "The model only describes what is clearly visible, and says when it is unsure.",
        "Frame timestamps come from our pipeline, not from the model.",
      ],
      focus: ["sfn", "vis", "s3", "bed", "ddb"],
      edges: ["sfn_vis", "vis_bed", "vis_ddb"],
      duration: 8400,
      actions: [
        { at: 0, dur: 900, edge: "sfn_vis", label: "run" },
        { at: 1500, dur: 1300, edge: "vis_bed", label: "6 frames", count: 3, gap: 450 },
        { at: 4000, dur: 1200, edge: "vis_bed", reverse: true, label: "what each frame shows" },
        { at: 5400, dur: 1500, edge: "vis_ddb", label: "observations" },
      ],
      overlays: [
        { at: 900, dur: 2400, node: "s3", text: "frames read", tone: "info" },
        { at: 1600, dur: 3400, node: "bed", text: "ingredients, tools, action", tone: "info" },
      ],
      state: [
        { at: 900, store: "status", id: "status", text: "ANALYZING_FRAMES" },
        { at: 6900, store: "ddb", id: "FRAMES", text: "FRAMES · plus what each frame shows" },
      ],
    },
    {
      id: "recipe",
      title: "Write the recipe",
      narration:
        "Now the model gets the timestamped transcript and what the frames showed. It aligns the two, translates, and writes the recipe. Then our guardrails check it.",
      notes: [
        "Alignment, translation and writing happen in one call.",
        "The guardrails are plain code. We do not ask the model to police itself.",
        "An optional second call proposes labelled estimates for amounts nobody said.",
      ],
      focus: ["sfn", "rec", "bed", "ddb"],
      edges: ["sfn_rec", "rec_bed", "rec_ddb"],
      duration: 11000,
      actions: [
        { at: 0, dur: 900, edge: "sfn_rec", label: "run" },
        { at: 900, dur: 1400, edge: "rec_bed", label: "transcript + frames" },
        { at: 3000, dur: 1400, edge: "rec_bed", reverse: true, label: "recipe JSON" },
        { at: 6200, dur: 1000, edge: "rec_bed", label: "estimate pass" },
        { at: 7300, dur: 1000, edge: "rec_bed", reverse: true, label: "≈ amounts" },
        { at: 8600, dur: 1500, edge: "rec_ddb", label: "RECIPE" },
      ],
      overlays: [
        { at: 1000, dur: 3000, node: "bed", text: "aligns speech and frames", tone: "info" },
        { at: 4500, dur: 3000, node: "rec", text: "guardrails", tone: "warn" },
      ],
      checksTitle: "Guardrails",
      checks: [
        { at: 4600, tone: "pass", text: "Said amounts verified against the transcript" },
        { at: 5300, tone: "fail", text: "“₹10” rejected: a price, not an amount" },
        { at: 6000, tone: "info", text: "Unstated amounts get a labelled ≈ estimate" },
        { at: 6700, tone: "pass", text: "Step times placed inside the speech" },
      ],
      state: [
        { at: 900, store: "status", id: "status", text: "GENERATING_RECIPE" },
        { at: 10100, store: "ddb", id: "RECIPE", text: "RECIPE · ingredients, steps, warnings" },
        { at: 10100, store: "status", id: "status", text: "COMPLETED" },
      ],
    },
    {
      id: "show",
      title: "Show the recipe",
      narration:
        "The browser has been polling for status. Once it sees COMPLETED it fetches the recipe, the original transcript and short-lived links to the frames.",
      notes: [
        "Frames are served through presigned links, so the bucket stays private.",
        "The page shows the alignment timeline: frames on top, steps below, on one clock.",
        "Original-language speech is shown next to every English step.",
      ],
      focus: ["browser", "apigw", "api", "ddb"],
      edges: ["browser_apigw", "apigw_api", "api_ddb"],
      duration: 7400,
      actions: [
        { at: 0, dur: 900, edge: "browser_apigw", label: "GET /recipe" },
        { at: 900, dur: 600, edge: "apigw_api" },
        { at: 1500, dur: 1400, edge: "api_ddb", reverse: true, label: "read RECIPE" },
        { at: 2900, dur: 600, edge: "apigw_api", reverse: true, label: "recipe" },
        { at: 3500, dur: 900, edge: "browser_apigw", reverse: true, label: "recipe + frame links" },
      ],
      overlays: [
        { at: 300, dur: 1800, node: "browser", text: "polls every 4 s", tone: "info" },
        { at: 4500, dur: 2600, node: "browser", text: "recipe and timeline", tone: "ok" },
      ],
    },
  ],
};

const processingState = [
  { at: 0, store: "status" as const, id: "status", text: "TRANSCRIBING" },
  { at: 0, store: "s3" as const, id: "video", text: "uploads/{id}/video.mp4" },
  { at: 0, store: "s3" as const, id: "audio", text: "audio/{id}/audio.wav" },
  { at: 0, store: "ddb" as const, id: "META", text: "META · status TRANSCRIBING" },
];

/** 2. Failures are recorded, explained and never left hanging. */
const failure: Scenario = {
  id: "failure",
  label: "When something fails",
  blurb: "Timeouts and crashes always end in a clear message, never a spinner.",
  initial: processingState,
  steps: [
    {
      id: "stuck",
      title: "Transcribe never finishes",
      narration:
        "Suppose the transcription job simply never completes. The state machine keeps polling every fifteen seconds, but it counts.",
      notes: ["Polling costs almost nothing: no Lambda stays running between checks.", "The counter lives in the state machine itself."],
      focus: ["sfn", "tr", "trsvc"],
      edges: ["sfn_tr", "tr_trsvc"],
      duration: 7500,
      actions: [{ at: 300, dur: 900, edge: "sfn_tr", label: "poll", count: 6, gap: 600 }],
      overlays: [
        { at: 300, dur: 4500, node: "trsvc", text: "still running…", tone: "info" },
        { at: 4300, dur: 2800, node: "sfn", text: "poll 40 of 40 (10 minutes)", tone: "warn" },
      ],
    },
    {
      id: "failfast",
      title: "Fail fast, not forever",
      narration:
        "After forty polls it gives up with a specific error, and hands the video to the failure handler, which records what went wrong and where.",
      notes: ["The error is TRANSCRIBE_TIMEOUT, not a generic failure.", "The handler reads the current stage so the message says where it stopped."],
      focus: ["sfn", "fail", "ddb"],
      edges: ["sfn_fail", "fail_ddb"],
      duration: 6400,
      actions: [
        { at: 900, dur: 1100, edge: "sfn_fail", label: "MarkFailed", tone: "error" },
        { at: 3000, dur: 1500, edge: "fail_ddb", label: "FAILED + reason", tone: "error" },
      ],
      overlays: [
        { at: 200, dur: 2400, node: "sfn", text: "TRANSCRIBE_TIMEOUT", tone: "error" },
        { at: 2100, dur: 2200, node: "fail", text: "reads the current stage", tone: "info" },
      ],
      state: [
        { at: 4500, store: "status", id: "status", text: "FAILED" },
        { at: 4500, store: "ddb", id: "META", text: "META · FAILED · TRANSCRIBING · TRANSCRIBE_TIMEOUT" },
      ],
    },
    {
      id: "explain",
      title: "The user sees why",
      narration:
        "The browser is polling, so it finds out within seconds. It shows the stage that failed and a readable message, not a spinner that never ends.",
      notes: ["Every step stores a code and a message that is safe to show.", "Unexpected errors show a generic message; the details stay in the logs."],
      focus: ["browser", "apigw", "api", "ddb"],
      edges: ["browser_apigw", "apigw_api", "api_ddb"],
      duration: 7300,
      actions: [
        { at: 0, dur: 900, edge: "browser_apigw", label: "GET status" },
        { at: 900, dur: 600, edge: "apigw_api" },
        { at: 1500, dur: 1400, edge: "api_ddb", reverse: true, label: "read META" },
        { at: 2900, dur: 600, edge: "apigw_api", reverse: true },
        { at: 3500, dur: 900, edge: "browser_apigw", reverse: true, label: "FAILED + message", tone: "error" },
      ],
      overlays: [{ at: 4400, dur: 2400, node: "browser", text: "stage and readable message", tone: "ok" }],
    },
    {
      id: "crash",
      title: "Crashes are caught too",
      narration:
        "A Lambda that times out or runs out of memory cannot report its own failure. So every step has a catch that routes to the same handler.",
      notes: [
        "The handler never overwrites a more specific error that a step already recorded.",
        "This is why no video can stay stuck in a processing state.",
      ],
      focus: ["sfn", "vis", "fail", "ddb"],
      edges: ["sfn_vis", "sfn_fail", "fail_ddb"],
      duration: 7800,
      actions: [
        { at: 0, dur: 900, edge: "sfn_vis", label: "run" },
        { at: 2900, dur: 1100, edge: "sfn_fail", label: "Catch → MarkFailed", tone: "error" },
        { at: 4600, dur: 1500, edge: "fail_ddb", label: "FAILED", tone: "error" },
      ],
      overlays: [
        { at: 900, dur: 1800, node: "vis", text: "timeout or out of memory", tone: "error" },
        { at: 2000, dur: 1500, node: "sfn", text: "Catch: any error", tone: "warn" },
        { at: 3900, dur: 2600, node: "fail", text: "keeps an earlier specific error", tone: "info" },
      ],
      state: [
        { at: 6100, store: "ddb", id: "META", text: "META · FAILED · ANALYZING_FRAMES" },
        { at: 6100, store: "status", id: "status", text: "FAILED" },
      ],
    },
  ],
};

/** 3. Why the recipe can be trusted: guardrails run as code after the model. */
const trust: Scenario = {
  id: "trust",
  label: "Why trust the recipe",
  blurb: "The guardrails that stop invented quantities and unchecked claims.",
  steps: [
    {
      id: "no-video",
      title: "The model never sees the video",
      narration:
        "Nova 2 Lite receives still frames and timestamped text, nothing else. Everything it claims has to be traceable to one of those two things.",
      notes: ["No raw video goes to the model.", "Timestamps are added by the pipeline, so the model cannot invent them."],
      focus: ["vis", "rec", "bed", "s3", "trsvc"],
      edges: ["vis_bed", "rec_bed"],
      duration: 6000,
      actions: [
        { at: 300, dur: 1400, edge: "vis_bed", label: "still frames" },
        { at: 1200, dur: 1400, edge: "rec_bed", label: "timestamped text" },
      ],
      overlays: [{ at: 1800, dur: 3400, node: "bed", text: "frames and text only", tone: "info" }],
    },
    {
      id: "quotes",
      title: "Every said amount needs a quote",
      narration:
        "If the recipe says an ingredient was stated, it must carry the exact words. We search for those words in the real transcript, and drop the amount if they are not there.",
      notes: [
        "The match ignores punctuation but keeps vowel signs, so it works for Hindi, Tamil, Telugu and Malayalam.",
        "A wrong vowel sign is a different word, so it fails the check.",
      ],
      focus: ["rec", "bed"],
      edges: ["rec_bed"],
      duration: 6500,
      actions: [{ at: 0, dur: 1200, edge: "rec_bed", reverse: true, label: "recipe JSON" }],
      overlays: [{ at: 1200, dur: 5000, node: "rec", text: "verifies each quote", tone: "warn" }],
      checksTitle: "Quote check",
      checks: [
        { at: 1400, tone: "pass", text: "“1 kg” → quote found in the transcript" },
        { at: 2300, tone: "fail", text: "“2 tbsp” → no matching quote, amount removed" },
        { at: 3200, tone: "pass", text: "“घा” is not accepted as evidence for “घी”" },
      ],
    },
    {
      id: "nonsense",
      title: "Nonsense is rejected",
      narration:
        "Even a real quote can be wrong. A price is not an amount, and a million grams is a recognition error. These are removed, and what was said is kept in the warnings.",
      notes: ["Prices such as rupees and dollars are never treated as quantities.", "Anything over 25 kg or 25 litres is treated as a probable recognition error."],
      focus: ["rec"],
      edges: [],
      duration: 5500,
      actions: [],
      overlays: [{ at: 200, dur: 4800, node: "rec", text: "sanity checks", tone: "warn" }],
      checksTitle: "Sanity checks",
      checks: [
        { at: 600, tone: "fail", text: "₹10 → a price, not an amount (kept in the warning)" },
        { at: 1600, tone: "fail", text: "1,000,000 g → implausible, probably a recognition error" },
        { at: 2600, tone: "info", text: "“pav bhar” → kept but flagged: it is not a number" },
      ],
    },
    {
      id: "estimates",
      title: "Estimates are labelled, never disguised",
      narration:
        "For amounts nobody said, a separate small call may propose an estimate. It is always shown with a symbol, a badge, and the reason, so no one mistakes it for a stated amount.",
      notes: [
        "A video estimate must point to a frame that actually describes the amount.",
        "A suggestion must be anchored to something stated, such as 1 kg of carrots.",
        "It can be switched off with one stack parameter.",
      ],
      focus: ["rec", "bed", "ddb"],
      edges: ["rec_bed", "rec_ddb"],
      duration: 6200,
      actions: [
        { at: 300, dur: 1000, edge: "rec_bed", label: "unstated amounts" },
        { at: 1400, dur: 1000, edge: "rec_bed", reverse: true, label: "≈ estimates" },
        { at: 3000, dur: 1400, edge: "rec_ddb", label: "RECIPE" },
      ],
      checksTitle: "Labels",
      checks: [
        { at: 1500, tone: "info", text: "Estimated from video: needs a frame showing the amount" },
        { at: 2300, tone: "info", text: "Suggested: anchored to a stated amount, with the reason" },
        { at: 3100, tone: "pass", text: "Always shown with ≈, a badge and the reason" },
      ],
      state: [{ at: 4400, store: "ddb", id: "RECIPE", text: "RECIPE · amounts: said, estimated or missing" }],
    },
    {
      id: "clock",
      title: "Steps sit on the video's clock",
      narration:
        "Each step carries the time range it was spoken in, taken from the word timings. That is what lets the page line the steps up with the frames.",
      notes: ["Step times are clamped inside the speech.", "A step marked as confirmed by the video must reference real frames.", "Quoted original speech must appear in the transcript."],
      focus: ["tr", "rec", "ddb"],
      edges: ["rec_ddb"],
      duration: 5500,
      actions: [{ at: 500, dur: 1400, edge: "rec_ddb", label: "timed steps" }],
      checksTitle: "Alignment",
      checks: [
        { at: 700, tone: "pass", text: "Step times come from word timings" },
        { at: 1500, tone: "pass", text: "Times are kept inside the speech" },
        { at: 2300, tone: "pass", text: "“Confirmed” needs real frame references" },
        { at: 3100, tone: "pass", text: "Quoted speech must appear in the transcript" },
      ],
    },
  ],
};

export const SCENARIOS: Scenario[] = [journey, failure, trust];
export const SCENARIO_BY_ID: Record<string, Scenario> = Object.fromEntries(SCENARIOS.map((s) => [s.id, s]));
