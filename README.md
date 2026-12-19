# Multimodal Recipe Engine

Converts multilingual cooking videos into structured recipes by aligning speech with visual evidence.

Stack: React + TypeScript + Vite + Tailwind (frontend); Python on AWS Lambda, API Gateway, S3, Transcribe, Bedrock (Amazon Nova 2 Lite), DynamoDB, Step Functions (backend); Strands Agents; FFmpeg.

## Status

Built and unit-tested locally; nothing is deployed yet.

- Done: model integration, DynamoDB/S3 helpers, API Lambda, frontend scaffold with upload and status pages.
- Not done: video preprocessing, Transcribe, the Step Functions pipeline, the full recipe UI, deployment.

## Layout

- `template.yaml`: AWS SAM infrastructure
- `backend/`: Lambda code, shared modules, schemas, tests
- `frontend/`: Vite app
- `docs/model-integration.md`: model configuration and uncertainty handling
- `.env.example`, `frontend/.env.example`: configuration variables

## Deploying

Docker must be running (the preprocess function is a container image, and `--use-container` builds Linux-compatible packages).

```
sam build --use-container --region us-east-1
sam deploy --stack-name recipe-engine --region us-east-1 --resolve-s3 --resolve-image-repos ^
  --capabilities CAPABILITY_IAM --parameter-overrides MaxVideoSeconds=720 MaxUploadBytes=524288000
```

Pass changed limits explicitly: when a parameter is not given, CloudFormation keeps the stack's previous value, not the template default.

Limits: videos up to 12 minutes and 500 MB. Frames scale with length (about one per 15 s, between 12 and 40).

## Local development

Backend (Python 3.12):

```
python -m venv .venv
.venv\Scripts\pip install -r backend/requirements-dev.txt
.venv\Scripts\python -m pytest backend
```

Frontend (Node 20+):

```
cd frontend
npm install
copy .env.example .env.local   # set VITE_API_BASE_URL to the deployed ApiUrl
npm run dev
npm test
```
