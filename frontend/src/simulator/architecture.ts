import type { Point, SimEdge, SimNode, Zone } from "./types";

/** The architecture, laid out on a 1600 x 900 canvas. Everything here mirrors template.yaml. */
export const VIEW_W = 1600;
export const VIEW_H = 900;

const W = 190;
const H = 76;

export const NODES: SimNode[] = [
  {
    id: "amplify", x: 120, y: 150, w: W, h: H, kind: "client", service: "AWS AMPLIFY", title: "Hosting", sub: "Static web app", icon: "hosting",
    detail: {
      summary: "Serves the React app as static files over HTTPS. Published as a zip, with a rewrite so refreshing a recipe page works.",
      config: ["Amplify app d1p37w06omsm8o, branch main", "HTTP is redirected to HTTPS", "Google Sans is bundled, so no external font requests"],
      access: ["Public static site", "Holds no secrets: the API URL is the only configuration"],
    },
  },
  {
    id: "browser", x: 120, y: 430, w: W, h: H, kind: "client", service: "CLIENT", title: "Browser", sub: "React + TypeScript", icon: "browser",
    detail: {
      summary: "Creates the video record, uploads the file straight to S3, then polls the API every 4 seconds and renders the recipe.",
      config: ["Vite, React, TypeScript, Tailwind", "The spoken language is chosen by the user, never auto-detected", "Shows the original speech beside the English recipe"],
      access: ["No AWS credentials", "Only the API URL and short-lived presigned URLs"],
    },
  },
  {
    id: "apigw", x: 390, y: 430, w: W, h: H, kind: "edge", service: "API GATEWAY", title: "HTTP API", sub: "Public front door", icon: "gateway",
    detail: {
      summary: "The public front door. Five routes, CORS for the Amplify site and local development, and request throttling.",
      config: ["POST /videos, POST /videos/{id}/start", "GET /videos/{id}, GET /videos/{id}/recipe, GET /languages", "10 requests per second, burst 20", "CORS only for the allowed origins"],
      access: ["Not authenticated by design (no Cognito)", "Size, length and rate limits are the protection"],
    },
  },
  {
    id: "api", x: 650, y: 430, w: W, h: H, kind: "compute", service: "AWS LAMBDA", title: "api", sub: "Routes and rules", icon: "lambda",
    detail: {
      summary: "Validates requests, creates records, hands out presigned upload URLs and starts the pipeline.",
      config: ["Python 3.12, 256 MB, 30 s", "Atomic UPLOADING to QUEUED, so Start can never run twice", "Checks the uploaded object exists and is within the size limit"],
      access: ["DynamoDB read and write", "S3 read and write", "states:StartExecution on the pipeline only"],
    },
  },
  {
    id: "sfn", x: 960, y: 110, w: 260, h: H, kind: "orchestrator", service: "STEP FUNCTIONS", title: "Pipeline", sub: "State machine", icon: "workflow",
    detail: {
      summary: "Runs the steps in order, waits for Transcribe, retries transient errors and routes every failure to one handler.",
      config: ["Standard workflow, 30 minute limit", "Execution name is the video ID, so one video can never run twice", "Transcribe polled every 15 s, at most 40 times", "3 retries (2 s, doubling) on Lambda service errors"],
      access: ["May invoke the six pipeline Lambdas and nothing else"],
    },
  },
  {
    id: "pre", x: 960, y: 260, w: W, h: H, kind: "compute", service: "AWS LAMBDA", title: "preprocess", sub: "Container + FFmpeg", icon: "lambda",
    detail: {
      summary: "Re-checks size and length, then extracts the audio and representative frames with FFmpeg.",
      config: ["Container image: Lambda Python 3.12 plus FFmpeg 7", "2 GB memory, 2 GB /tmp, 600 s", "Rejects: no audio, no video, longer than 12 minutes", "Frames: about one per 15 s (12 to 40), at most 768 px wide", "Audio: mono 16 kHz WAV"],
      access: ["S3 read and write on the media bucket", "DynamoDB read and write"],
    },
  },
  {
    id: "tr", x: 960, y: 380, w: W, h: H, kind: "compute", service: "AWS LAMBDA", title: "transcribe", sub: "Start and collect", icon: "lambda",
    detail: {
      summary: "Starts a Transcribe job in the language the user chose, then collects the result as timestamped segments.",
      config: ["Job name recipe-{videoId}", "No automatic language identification", "Word-level timings are kept", "No speech and failed jobs become readable errors"],
      access: ["Transcribe start and get, only for jobs named recipe-*", "S3 and DynamoDB"],
    },
  },
  {
    id: "vis", x: 960, y: 500, w: W, h: H, kind: "compute", service: "AWS LAMBDA", title: "vision", sub: "Frame analysis", icon: "lambda",
    detail: {
      summary: "Sends the frames to the model in batches and stores what each frame shows.",
      config: ["512 MB, 600 s", "6 frames per model call", "Describes ingredients, utensils, the action and relative amounts", "Timestamps come from the pipeline, never from the model"],
      access: ["S3 read only", "bedrock:InvokeModel on one inference profile", "DynamoDB"],
    },
  },
  {
    id: "rec", x: 960, y: 620, w: W, h: H, kind: "compute", service: "AWS LAMBDA", title: "recipe", sub: "Align and write", icon: "lambda",
    detail: {
      summary: "Aligns speech with the frames, translates, and writes the structured recipe. Guardrails check it before it is saved.",
      config: ["512 MB, 600 s", "An optional second call proposes labelled estimates", "Quantity warnings are written by code from the final data, not by the model"],
      access: ["bedrock:InvokeModel on one inference profile", "DynamoDB only: no S3 access at all"],
    },
  },
  {
    id: "fail", x: 960, y: 760, w: W, h: H, kind: "compute", service: "AWS LAMBDA", title: "failure", sub: "Catch-all handler", icon: "alert",
    detail: {
      summary: "Catches crashes, timeouts and the Transcribe timeout, and marks the video FAILED with the stage and a readable message.",
      config: ["Never overwrites a more specific failure already recorded", "The UI shows the stage and the message"],
      access: ["DynamoDB only"],
    },
  },
  {
    id: "s3", x: 1400, y: 200, w: W, h: H, kind: "storage", service: "AMAZON S3", title: "Media bucket", sub: "Private, encrypted", icon: "bucket",
    detail: {
      summary: "Private storage for the video, the audio, the frames and the Transcribe output.",
      config: ["Public access blocked, encrypted at rest", "Presigned upload signed for the exact size and type, valid 15 minutes", "Prefixes: uploads/, audio/, frames/, transcripts/", "Every object expires after 7 days"],
      access: ["Browser: presigned URLs only", "Lambdas and Transcribe: role-based access"],
    },
  },
  {
    id: "trsvc", x: 1400, y: 380, w: W, h: H, kind: "ai", service: "AMAZON TRANSCRIBE", title: "Batch job", sub: "Speech to text", icon: "wave",
    detail: {
      summary: "Batch speech recognition in exactly the language the user selected.",
      config: ["hi-IN, ta-IN, te-IN, ml-IN, en-US", "Reads audio.wav, writes transcript.json to the same bucket", "Mixed-language detection is deliberately not used", "Tested so far: Hindi and English"],
      access: ["Runs with the calling Lambda's S3 permissions"],
    },
  },
  {
    id: "bed", x: 1400, y: 560, w: W, h: 96, kind: "ai", service: "AMAZON BEDROCK", title: "Nova 2 Lite", sub: "Multimodal model", icon: "brain",
    detail: {
      summary: "One multimodal model describes the frames and writes the recipe. It sees still frames and timestamped text, never the video.",
      config: ["Converse API in us-east-1", "Called through the us. inference profile", "Temperature 0, JSON validated, one repair retry", "Also translates: no separate translation service"],
      access: ["IAM allows one inference profile and its model, nothing else"],
    },
  },
  {
    id: "ddb", x: 1400, y: 720, w: W, h: H, kind: "storage", service: "AMAZON DYNAMODB", title: "Single table", sub: "Status and results", icon: "database",
    detail: {
      summary: "One on-demand table holds the processing status, transcript, frame observations and the recipe.",
      config: ["PK VIDEO#{id}; SK META, TRANSCRIPT, FRAMES, RECIPE", "Items expire after 30 days (TTL)", "UPLOADING, QUEUED, PREPROCESSING, TRANSCRIBING, ANALYZING_FRAMES, GENERATING_RECIPE, then COMPLETED or FAILED"],
      access: ["Each Lambda has its own table policy"],
    },
  },
];

export const NODE_BY_ID: Record<string, SimNode> = Object.fromEntries(NODES.map((n) => [n.id, n]));

const P = (x: number, y: number): Point => [x, y];

/** Right edge of the pipeline Lambdas and left edge of the data services. */
const LAMBDA_L = 865;
const LAMBDA_R = 1055;
const SVC_L = 1305;
const BUS_X = 815; // vertical bus from Step Functions down to each Lambda
const DATA_X = 1230; // vertical bus into DynamoDB

function fromSfn(y: number): Point[] {
  return [P(830, 110), P(BUS_X, 110), P(BUS_X, y), P(LAMBDA_L, y)];
}

function toDdb(y: number): Point[] {
  return [P(LAMBDA_R, y), P(DATA_X, y), P(DATA_X, 720), P(SVC_L, 720)];
}

export const EDGES: SimEdge[] = [
  { id: "amplify_browser", from: "amplify", to: "browser", points: [P(120, 188), P(120, 392)] },
  { id: "browser_apigw", from: "browser", to: "apigw", points: [P(215, 430), P(295, 430)] },
  { id: "apigw_api", from: "apigw", to: "api", points: [P(485, 430), P(555, 430)] },
  { id: "api_ddb", from: "api", to: "ddb", points: [P(650, 468), P(650, 815), P(1400, 815), P(1400, 758)] },
  { id: "upload_s3", from: "browser", to: "s3", points: [P(120, 468), P(120, 850), P(1520, 850), P(1520, 200), P(1495, 200)] },
  { id: "api_sfn", from: "api", to: "sfn", points: [P(650, 392), P(650, 50), P(960, 50), P(960, 72)] },
  { id: "sfn_pre", from: "sfn", to: "pre", points: fromSfn(260) },
  { id: "sfn_tr", from: "sfn", to: "tr", points: fromSfn(380) },
  { id: "sfn_vis", from: "sfn", to: "vis", points: fromSfn(500) },
  { id: "sfn_rec", from: "sfn", to: "rec", points: fromSfn(620) },
  { id: "sfn_fail", from: "sfn", to: "fail", points: fromSfn(760) },
  { id: "pre_s3", from: "pre", to: "s3", points: [P(LAMBDA_R, 260), P(1180, 260), P(1180, 200), P(SVC_L, 200)] },
  { id: "tr_trsvc", from: "tr", to: "trsvc", points: [P(LAMBDA_R, 380), P(SVC_L, 380)] },
  { id: "trsvc_s3", from: "trsvc", to: "s3", points: [P(1400, 342), P(1400, 238)] },
  { id: "vis_bed", from: "vis", to: "bed", points: [P(LAMBDA_R, 500), P(1200, 500), P(1200, 545), P(SVC_L, 545)] },
  { id: "rec_bed", from: "rec", to: "bed", points: [P(LAMBDA_R, 620), P(1200, 620), P(1200, 575), P(SVC_L, 575)] },
  { id: "pre_ddb", from: "pre", to: "ddb", points: toDdb(285) },
  { id: "tr_ddb", from: "tr", to: "ddb", points: toDdb(405) },
  { id: "vis_ddb", from: "vis", to: "ddb", points: toDdb(525) },
  { id: "rec_ddb", from: "rec", to: "ddb", points: toDdb(645) },
  { id: "fail_ddb", from: "fail", to: "ddb", points: toDdb(760) },
];

export const EDGE_BY_ID: Record<string, SimEdge> = Object.fromEntries(EDGES.map((e) => [e.id, e]));

export const ZONES: Zone[] = [
  { id: "frontend", label: "Frontend", x: 30, y: 64, w: 230, h: 426 },
  { id: "pipeline", label: "Asynchronous pipeline", x: 790, y: 10, w: 330, h: 800 },
  { id: "data", label: "Data and AI services", x: 1280, y: 130, w: 300, h: 665 },
];
