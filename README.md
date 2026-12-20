# Multimodal Recipe Engine

Turns a cooking video into a structured, beginner-friendly recipe by combining **what is said** with **what is shown**.

- Listens in the cook's language (Hindi, Tamil, Telugu, Malayalam, English) and keeps the original words next to the English recipe.
- Looks at frames from the video to identify ingredients, utensils and actions.
- Lines the two up on one clock, so each step carries the time range it was spoken in and the frames that were on screen.
- Never presents a guess as a fact. Amounts that were not said are labelled as estimates or left blank, and anything uncertain is flagged for review.

Live site: https://main.d1p37w06omsm8o.amplifyapp.com (region `us-east-1`, CloudFormation stack `recipe-engine`).

---

## 1. Architecture

```mermaid
flowchart TD
    B["Browser: React app<br/>hosted on AWS Amplify"]
    APIGW["Amazon API Gateway<br/>HTTP API"]
    API["Lambda: api"]
    S3[("Amazon S3<br/>private media bucket")]
    DDB[("Amazon DynamoDB<br/>single table")]
    SFN["AWS Step Functions<br/>pipeline state machine"]
    PRE["Lambda: preprocess<br/>container image + FFmpeg"]
    TS["Lambda: transcribe start / collect"]
    TR["Amazon Transcribe<br/>batch job"]
    VIS["Lambda: vision"]
    REC["Lambda: recipe"]
    BR["Amazon Bedrock<br/>Amazon Nova 2 Lite"]
    FAIL["Lambda: failure"]

    B -->|"1. create video, poll status, read recipe"| APIGW --> API
    API --> DDB
    API -->|"presigned PUT URL"| B
    B -->|"2. upload video directly"| S3
    API -->|"3. StartExecution"| SFN
    SFN --> PRE --> S3
    PRE --> DDB
    SFN --> TS --> TR
    TR -->|"transcript JSON"| S3
    TS --> DDB
    SFN --> VIS --> BR
    VIS --> S3
    VIS --> DDB
    SFN --> REC --> BR
    REC --> DDB
    SFN -.->|"any failure"| FAIL --> DDB
```

The browser never talks to Bedrock, Transcribe or Step Functions. It only calls the API and uploads the video to S3 with a short-lived presigned URL. Everything after the upload runs asynchronously in a state machine, so no request waits for the whole pipeline.

---

### Architecture simulator (for presentations)

The app includes a separate full-screen page that animates this architecture, built for explaining the system live: **`/simulator`** (also linked as "How it works" in the header). Packets travel along the real paths between the services, the services involved in each step light up, and a live panel shows the S3 objects and DynamoDB items appearing as they would in the real system.

| Mode | What it shows |
|---|---|
| **Video to recipe** | Ten steps, from opening the app to the finished recipe |
| **When something fails** | The Transcribe timeout, the failure handler, how the user sees it, and crash handling |
| **Why trust the recipe** | The guardrails: quote checks, sanity checks, labelled estimates, step timing |
| **Live** | Follows a real video's actual status from the deployed API, looping the animation for the current stage |

Controls: `Space` or `→` next step, `←` back, `P` play or pause, `R` replay the step, `N` talking points, `F` fullscreen, `1` to `4` switch mode, `Esc` close panels. Click any service for its configuration and permissions. Speed (0.5x to 2x) and auto-advance are in the top bar. Users who prefer reduced motion get each step's finished state instead of animation.

Deep links (all parts optional): `/simulator?scenario=failure&step=2&t=3000&paused=1&node=ddb&notes=1`, or `/simulator?video=<videoId>` to follow one video live.

The diagram and the scenarios are data (`frontend/src/simulator/architecture.ts` and `scenarios.ts`). Tests check that every connector starts and ends on the right service, that all lines are horizontal or vertical, and that every scenario only refers to real services and connectors, so the picture cannot silently drift from the layout.

---

## 2. AWS services at a glance

| Service | Role in this project | Created by |
|---|---|---|
| **Amazon S3** | Stores the uploaded video, the extracted audio, the extracted frames and the Transcribe output. Private bucket. | `MediaBucket` |
| **Amazon DynamoDB** | Stores processing status, the transcript, the frame observations and the final recipe. | `RecipeTable` |
| **AWS Lambda** | Runs the API and every pipeline step (7 functions). | `ApiFunction`, `PreprocessFunction`, `TranscribeStartFunction`, `TranscribeCollectFunction`, `VisionFunction`, `RecipeFunction`, `FailureFunction` |
| **Amazon API Gateway (HTTP API)** | The public REST-style API the frontend calls. CORS and throttling live here. | `HttpApi` |
| **AWS Step Functions (Standard)** | Orchestrates the pipeline, including the Transcribe wait loop, retries and failure handling. | `PipelineStateMachine` |
| **Amazon Transcribe** | Speech to text, in the language the user selected. | Called by the Transcribe Lambdas |
| **Amazon Bedrock** | Multimodal understanding and recipe generation with Amazon Nova 2 Lite. | Called by the Vision and Recipe Lambdas |
| **AWS Amplify Hosting** | Hosts the React frontend. | Created with the AWS CLI (not in the template) |
| **AWS CloudFormation / SAM** | Defines and deploys all of the above as one stack. | `template.yaml` |
| **Amazon ECR** | Holds the container image of the preprocess function (SAM manages the repository). | `sam deploy --resolve-image-repos` |
| **Amazon CloudWatch Logs** | Receives every Lambda's logs. | Automatic |
| **AWS IAM** | One least-privilege role per function, plus one for the state machine. | Generated by SAM policy templates |

Deliberately not used: SageMaker, RDS, Cognito, Amazon Translate, Kubernetes. Translation is done by the Bedrock model in the same call that writes the recipe. No custom model is trained.

---

## 3. Service by service

### 3.1 Amazon S3: media storage

One bucket (`MediaBucket`) with four key prefixes:

| Prefix | Content | Written by |
|---|---|---|
| `uploads/{videoId}/video.{mp4,mov,webm}` | The original upload | The browser, through a presigned URL |
| `audio/{videoId}/audio.wav` | Mono 16 kHz PCM audio | Preprocess function |
| `frames/{videoId}/frame_NNN.jpg` | Representative frames, scaled to at most 768 px wide | Preprocess function |
| `transcripts/{videoId}/transcript.json` | Raw Amazon Transcribe output | Transcribe service |

Configuration and security:
- All public access is blocked. Objects are encrypted at rest (SSE-S3, AES-256).
- **Presigned upload URLs**: valid 15 minutes, signed (SigV4) for the exact content type **and exact file size** the client declared, so S3 rejects any other upload. Allowed types: MP4, MOV, WebM. Maximum size: 500 MB.
- **Presigned download URLs** for frames are generated per request (15 minutes), so frames are never public.
- **Lifecycle rule**: every object expires after **7 days**, which keeps storage cost near zero.
- **CORS**: only the origins in the `AllowedOrigins` parameter may `PUT` and `GET`.
- Amazon Transcribe reads the audio and writes its output using the calling Lambda's permissions, so those Lambdas hold S3 read/write on this bucket.

### 3.2 Amazon DynamoDB: state and results

One on-demand table (`RecipeTable`), keys `PK` (string) and `SK` (string). No secondary indexes.

| `PK` | `SK` | Contents |
|---|---|---|
| `VIDEO#{id}` | `META` | `status`, `currentStage`, `sourceLanguage`, `outputLanguage`, `filename`, `s3Key`, `durationSec`, `executionArn`, `modelId`, `error {stage, code, message}`, timestamps |
| `VIDEO#{id}` | `TRANSCRIPT` | Transcribe language code, job name, `segments[]` with `start`, `end`, `text` (original language, never altered), `confidence` and word-level timings |
| `VIDEO#{id}` | `FRAMES` | `frames[]` with `index`, `timestamp`, `s3Key` and the model's `observation` for each frame |
| `VIDEO#{id}` | `RECIPE` | Title, ingredients, steps, warnings (see the data model below) |

- All items expire through a TTL attribute (`ttl`) **30 days** after creation.
- Status values: `UPLOADING`, `QUEUED`, `PREPROCESSING`, `TRANSCRIBING`, `ANALYZING_FRAMES`, `GENERATING_RECIPE`, `COMPLETED`, `FAILED`.
- The start of processing is an **atomic conditional update** (`UPLOADING` to `QUEUED`), so pressing "start" twice can never run the pipeline twice.
- Floats are stored as `Decimal` and converted back on read. `null` values are not stored, so the API restores them when it returns a recipe.

### 3.3 AWS Lambda: the functions

All functions are Python 3.12. They share the code in `backend/common` and `backend/schemas`.

| Function | Handler | Memory / timeout | What it does | Extra permissions |
|---|---|---|---|---|
| **api** | `functions.api.app.handler` | 256 MB / 30 s | Serves the 5 API routes (create video, start, status, recipe, languages) | `states:StartExecution`, S3, DynamoDB |
| **preprocess** | container image | 2 GB / 600 s, 2 GB `/tmp` | Re-checks size and length, extracts audio and frames with FFmpeg | S3, DynamoDB |
| **transcribe start** | `functions.transcribe.app.start_handler` | 256 MB / 30 s | Starts a Transcribe job in the chosen language | `transcribe:StartTranscriptionJob` on `recipe-*` jobs |
| **transcribe collect** | `functions.transcribe.app.collect_handler` | 256 MB / 60 s | Checks the job, parses the result into timestamped segments | `transcribe:GetTranscriptionJob` on `recipe-*` jobs |
| **vision** | `functions.vision.app.handler` | 512 MB / 600 s | Sends frames to the model in batches of 6 and stores observations | `bedrock:InvokeModel` (scoped, see 3.7) |
| **recipe** | `functions.recipe.app.handler` | 512 MB / 600 s | Aligns speech with observations and writes the recipe | `bedrock:InvokeModel` (scoped) |
| **failure** | `functions.failure.app.handler` | 256 MB / 30 s | Marks a video `FAILED` if a step crashed without recording it | DynamoDB |

The preprocess function is a **container image** (Lambda Python 3.12 base plus a static FFmpeg build), because FFmpeg is not available in the standard runtime. Its Dockerfile is `backend/functions/preprocess/Dockerfile`.

Every step records its own failure (stage, code and a readable message) on the video before it raises, so the UI can show what went wrong.

### 3.4 Amazon API Gateway: the HTTP API

A single HTTP API (`HttpApi`) in front of the `api` function.

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/videos` | Validate the request, create the record, return a presigned upload URL |
| `POST` | `/videos/{videoId}/start` | Confirm the upload exists and start processing (returns 202) |
| `GET` | `/videos/{videoId}` | Status, current stage, error if any |
| `GET` | `/videos/{videoId}/recipe` | Recipe, transcript and frames with presigned image URLs (409 until `COMPLETED`) |
| `GET` | `/languages` | Supported source and output languages |

- **CORS**: allowed origins come from `AllowedOrigins` (the Amplify site and local dev). Other origins receive no CORS headers.
- **Throttling**: default route settings of 10 requests per second with a burst of 20.
- The API is **not authenticated** (no Cognito, by design for this project). Limits on size, length and request rate are the only protection against misuse.
- Video IDs are validated as 32 hex characters, and unexpected errors return a generic 500 while the details go to the logs only.

### 3.5 AWS Step Functions: the pipeline

A **Standard** state machine (`backend/statemachine.asl.json`) with a 30-minute overall timeout. The execution name is the video ID, so a video can never be processed twice by accident.

```
Preprocess -> StartTranscribe -> WaitForTranscribe (15 s) -> CollectTranscribe -> IsTranscribeDone?
                                       ^                                              |
                                       |------- not done, fewer than 40 checks -------|
                                                                    done |
                                                                          v
                                                  AnalyzeFrames -> GenerateRecipe -> (end)

Any task error, or 40 checks (10 minutes) without a finished transcription:
    -> MarkFailed (failure Lambda) -> PipelineFailed (Fail state)
```

- Each task retries up to 3 times (2 s, doubling) on Lambda service errors such as throttling.
- The Transcribe wait loop keeps a counter in the state. After 40 checks it fails with `TRANSCRIBE_TIMEOUT` instead of waiting forever.
- Why Step Functions: Transcribe is asynchronous, and the pipeline needs waiting, retries and a visible record of which step failed. This replaces a long-running request or a hand-written polling worker.

### 3.6 Amazon Transcribe: speech to text

Batch transcription jobs, one per video, named `recipe-{videoId}`.

- **Language is chosen by the user, not detected.** The source language maps to a Transcribe code in one registry (`backend/common/languages.py`): `en-US`, `hi-IN`, `ta-IN`, `te-IN`, `ml-IN`. Automatic or mixed-language identification is deliberately not used, because it does not cover every language or combination. Adding a language means adding one entry.
- Input is the mono 16 kHz WAV from the preprocess step. Output goes to `transcripts/{id}/transcript.json` in the same bucket.
- The result is grouped into segments (ending at sentence punctuation including the Hindi `।`, a pause over 1 second, or 15 seconds) and **word-level timings are kept**, so later steps can place each recipe step on the exact words it covers.
- The original text is stored exactly as Transcribe returned it. No translation or script conversion is applied to it.
- A job that fails returns `TRANSCRIBE_FAILED` with Transcribe's reason. An empty transcript returns `NO_SPEECH` with a hint to check the selected language.

### 3.7 Amazon Bedrock: Amazon Nova 2 Lite

One model, **Amazon Nova 2 Lite**, does all the understanding. It is called through the Bedrock **Converse API**, in `us-east-1`.

| Task | Where | Input |
|---|---|---|
| Frame analysis (ingredients, utensils, actions, relative amounts) | vision function | Extracted frames, up to 6 per call, each labelled with its timestamp |
| Speech and visual alignment, translation, structured recipe | recipe function | Timestamped transcript with word timings, plus the frame observations |
| Estimates for unstated amounts (optional) | recipe function | Dish title, stated amounts, frame descriptions |

Key points:
- **The model never receives the video.** It sees only still frames and timestamped text. Timestamps come from the pipeline, not from the model.
- **Inference profile.** In `us-east-1`, Nova 2 Lite can only be called through a cross-region inference profile. The code builds `us.amazon.nova-2-lite-v1:0` from `BEDROCK_MODEL_ID` plus `BEDROCK_INFERENCE_GEO`, so another Bedrock model can be substituted by changing configuration.
- **IAM is scoped** to `bedrock:InvokeModel` on that one inference profile and its underlying foundation-model ARN.
- Temperature is 0. Output is JSON, validated against Pydantic schemas, with one repair retry. If the output is cut off by the token limit, it retries once with more room (the limit is 16,384 tokens, raised to at most 32,768).
- **Guardrails run after the model** and do not trust it to police itself. They are described in 4 below and in `docs/model-integration.md`.

### 3.8 AWS Amplify Hosting: the frontend

The React app is built with the API URL baked in and published to the Amplify app **`d1p37w06omsm8o`**, branch `main`, through the Amplify deployment API (a zip upload, no Git connection).

- The app has a rewrite rule that serves `index.html` for page routes, so refreshing `/videos/<id>` works.
- HTTP is redirected to HTTPS by Amplify.
- Fonts (Google Sans) are bundled with the app, so there are no third-party font requests.
- Amplify is created with the CLI, so it is **not** part of `template.yaml`.

### 3.9 CloudFormation, SAM, ECR, CloudWatch and IAM

- **CloudFormation and SAM**: `template.yaml` defines the bucket, table, API, functions and state machine. `sam build --use-container` builds Linux-compatible packages and the container image. `sam deploy` creates the stack.
- **ECR**: SAM creates and manages the repository for the preprocess image.
- **CloudWatch Logs**: every Lambda writes logs automatically (model token counts, stage failures). No custom alarms or dashboards exist yet.
- **IAM**: SAM policy templates give each function only what it needs. Examples: the vision function can read S3 but not write it, the recipe function has no S3 access at all, and the Transcribe functions can only act on jobs named `recipe-*`. No credentials are stored in code or in the repository.

---

## 4. How a request flows through the services

1. **Create.** The browser calls `POST /videos` with the file name, type, size and spoken language. The API Lambda validates it, writes the `META` item (`UPLOADING`) to DynamoDB and returns a presigned S3 URL.
2. **Upload.** The browser `PUT`s the video straight to S3. It never passes through Lambda.
3. **Start.** The browser calls `POST /videos/{id}/start`. The API checks the object really exists and is within the size limit, atomically moves the video to `QUEUED`, and starts the Step Functions execution.
4. **Preprocess.** The container Lambda downloads the video to disk, rejects it if it has no audio or video track, or is longer than 12 minutes, then extracts the audio and the frames (about one per 15 seconds, between 12 and 40) and stores both in S3 plus the frame list in DynamoDB.
5. **Transcribe.** A job starts in the chosen language. The state machine waits and polls every 15 seconds. When it completes, the transcript is parsed and stored with its word timings.
6. **Analyze frames.** The vision Lambda downloads the frames and asks Nova 2 Lite to describe the ingredients, utensils, action and relative amounts in each. Observations are stored on the `FRAMES` item.
7. **Generate recipe.** The recipe Lambda sends the timestamped transcript and the observations to Nova 2 Lite, which aligns speech with visuals, translates, and returns a structured recipe. Guardrails check the result. If enabled, a second small call proposes labelled estimates for amounts nobody stated.
8. **Done.** The recipe is stored and the video becomes `COMPLETED`. The frontend, which has been polling `GET /videos/{id}` every 4 seconds, fetches `GET /videos/{id}/recipe` and renders it.

If any step fails, the video becomes `FAILED` with the stage, an error code and a readable message, and the UI shows it.

### How uncertainty is handled

Every ingredient amount has exactly one status, and the UI shows each differently:

| Status | Meaning |
|---|---|
| `stated` | Said in the speech. Must carry an exact quote that is verified against the transcript with a Unicode-aware match. |
| `visual_estimate` | Judged from frames that cite an amount. Must reference real frames and a basis. Always flagged. |
| `suggested` | A typical amount anchored to stated amounts, with the reasoning. Not shown or said. Always flagged. |
| `missing` | No amount. Shown as "Quantity not stated". |

Prices (rupees, dollars) and implausible amounts (over 25 kg or 25 l, usually a recognition error) are rejected, and a warning keeps what was said. A step marked as confirmed by the video must reference real frames, quoted original speech must appear in the transcript, and step times must fall inside the speech. See `docs/model-integration.md` for the full list.

---

## 5. Configuration

### Stack parameters (`template.yaml`)

| Parameter | Default | Meaning |
|---|---|---|
| `BedrockModelId` | `amazon.nova-2-lite-v1:0` | Model to call |
| `BedrockInferenceGeo` | `us` | Inference-profile prefix (`us`, `eu`, `global`) |
| `AllowedOrigins` | `http://localhost:5173` | Comma-separated browser origins for API and S3 CORS |
| `MaxVideoSeconds` | 720 | Longest accepted video (12 minutes) |
| `MaxUploadBytes` | 524288000 | Largest accepted upload (500 MB) |
| `FrameCount` / `MaxFrames` / `FrameIntervalSec` | 12 / 40 / 15 | Frames per video: about one per interval, within the min and max |
| `EstimateMissingQuantities` | `true` | `false` leaves unstated amounts blank instead of estimating |

The region, model IDs and limits are never hard-coded; Lambdas read them from environment variables (see `.env.example`). The frontend reads `VITE_API_BASE_URL` (see `frontend/.env.example`).

### What you need in the AWS account

- Credentials with permission to deploy CloudFormation, IAM roles, Lambda, API Gateway, S3, DynamoDB, Step Functions, ECR and Amplify.
- **Amazon Nova 2 Lite available in `us-east-1`** (it is called through the `us.` inference profile).
- Docker running during `sam build --use-container`.

### Cost drivers

There is no fixed cost. The main variable costs are Bedrock tokens (frames plus transcript), Transcribe audio minutes, Lambda compute (the preprocess step is the heaviest), and Step Functions state transitions (the 15-second polling adds some). DynamoDB is on-demand and S3 objects expire after 7 days. A budget alert is recommended.

---

## 6. Deploying

Docker must be running (the preprocess function is a container image, and `--use-container` builds Linux-compatible packages).

PowerShell (this is the exact form used for the current deployment):

```
sam build --use-container --region us-east-1
sam deploy --stack-name recipe-engine --region us-east-1 --resolve-s3 --resolve-image-repos --capabilities CAPABILITY_IAM --parameter-overrides MaxVideoSeconds=720 MaxUploadBytes=524288000 EstimateMissingQuantities=true 'AllowedOrigins="http://localhost:5173,https://main.d1p37w06omsm8o.amplifyapp.com"'
```

Pass changed parameters explicitly: when a parameter is not given, CloudFormation keeps the stack's previous value, not the template default.

### Publishing the frontend to Amplify

```
cd frontend
set VITE_API_BASE_URL=<ApiUrl output of the stack>
npm run build
python scripts/make_zip.py dist site.zip
aws amplify create-deployment --app-id d1p37w06omsm8o --branch-name main      (returns jobId and zipUploadUrl)
curl -X PUT -H "Content-Type: application/zip" --upload-file site.zip "<zipUploadUrl>"
aws amplify start-deployment --app-id d1p37w06omsm8o --branch-name main --job-id <jobId>
```

To switch to Git-based deploys, connect the repository in the Amplify console.

### Removing everything

```
sam delete --stack-name recipe-engine --region us-east-1
aws amplify delete-app --app-id d1p37w06omsm8o --region us-east-1
```

---

## 7. Local development

Backend (Python 3.12):

```
python -m venv .venv
.venv\Scripts\pip install -r backend/requirements-dev.txt
.venv\Scripts\python -m pytest backend
```

AWS services are mocked with moto in the tests, and the model client is replaced by scripted fakes. FFmpeg tests use real FFmpeg and are skipped if it is not installed.

Frontend (Node 20+):

```
cd frontend
npm install
copy .env.example .env.local   # set VITE_API_BASE_URL to the deployed ApiUrl
npm run dev
npm test
```

---

## 8. Repository layout

```
template.yaml                 SAM template: every AWS resource except Amplify
backend/
  common/                     config, model client, recipe AI, guardrails, S3 and DynamoDB helpers, media, transcribe
  schemas/                    Pydantic schemas for the recipe
  functions/
    api/ preprocess/ transcribe/ vision/ recipe/ failure/    one folder per Lambda
  statemachine.asl.json       Step Functions definition
  scripts/                    live checks against Bedrock, Transcribe and the deployed API
  tests/                      pytest suite
frontend/                     Vite + React + TypeScript + Tailwind app
docs/model-integration.md     model configuration and uncertainty rules
```

---

## 9. Status and what has been verified

Deployed to `us-east-1` and used end to end.

**Verified on real AWS:**
- The full pipeline on a real 9-minute-25-second **Hindi** cooking video, and on synthetic English videos up to about 5 minutes.
- Transcription in Hindi (`hi-IN`) and English (`en-US`).
- Frame analysis and recipe generation with Nova 2 Lite, including the guardrails on real transcript data.
- The deployed frontend in a real browser, loading data from the API across origins (CORS for API and S3).

**Not yet verified:**
- Tamil, Telugu and Malayalam audio. The language codes are supported by Transcribe in the documentation, but no video in those languages has been run.
- A full upload from the live site in a browser, and phone-sized screens.
- Videos close to the 12-minute limit.
- Behaviour under load, and cost per video at scale.

**Known limits and design choices:**
- The API and site are public and unauthenticated.
- Weight estimates from a camera view are rough. They are labelled as estimates and are never presented as stated.
- Strands Agents were considered at the start but are **not used**. Orchestration is Step Functions plus a plain Python service (`RecipeAI`).
- Frontend publishing to Amplify is a manual step.
