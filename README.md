# Multimodal Recipe Engine

Converts multilingual cooking videos into structured recipes by aligning speech with visual evidence.

Stack: React + TypeScript + Vite + Tailwind (frontend); Python on AWS Lambda, API Gateway, S3, Transcribe, Bedrock, DynamoDB, Step Functions (backend); Strands Agents; FFmpeg.

## Status

Day 1, Task 1: repository scaffold only. Nothing is deployed or tested yet.

## Layout

- `template.yaml`: AWS SAM infrastructure (skeleton: S3 bucket and DynamoDB table)
- `backend/`: Lambda code, shared modules, schemas, tests
- `frontend/`: Vite app
- `.env.example`: all configuration variables. Copy to `.env`.
