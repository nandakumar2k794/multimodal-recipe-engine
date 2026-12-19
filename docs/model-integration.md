# Model integration (Amazon Nova 2 Lite)

## Configuration
| Variable | Value | Notes |
|---|---|---|
| `AWS_REGION` | `us-east-1` | Set automatically in Lambda. |
| `BEDROCK_MODEL_ID` | `amazon.nova-2-lite-v1:0` | Swap this to change model. |
| `BEDROCK_INFERENCE_GEO` | `us` | Builds `us.amazon.nova-2-lite-v1:0`. Verified: in us-east-1 the model supports only `INFERENCE_PROFILE`, not on-demand with the bare ID. |
| `BEDROCK_INFERENCE_PROFILE_ID` | empty | Optional full override, e.g. `global.amazon.nova-2-lite-v1:0`. |

## Layers
- `common/model_client.py`: `ModelClient` interface plus `BedrockConverseClient` (Converse API; text and image parts). Depends on nothing else in the app.
- `common/recipe_ai.py`: `RecipeAI` tasks (frame analysis; alignment, translation and recipe generation) written against `ModelClient`.
- `common/guardrails.py`: deterministic checks after every recipe generation.
- `common/prompts.py`: prompt text.

To use another Bedrock model: change `BEDROCK_MODEL_ID` (and geo prefix). Converse is model-agnostic for text and images. To use a non-Bedrock backend, implement `ModelClient`.

## What the model sees
Only extracted frames (with timestamps we supply) and the Transcribe transcript. It never receives the video. Frame timestamps in results come from our pipeline, not from the model.

## Uncertainty handling
- Quantity marked `stated` must include a verbatim transcript quote. If that quote is not found in the transcript, the quantity is removed, the ingredient is flagged `needs_review` and a warning is added.
- `visual_estimate` quantities are always flagged for review.
- A step marked `confirmed` without a valid frame reference is downgraded to `speech_only` and flagged.
- A frame the model skips is stored as uncertain, not dropped.
- Invalid JSON gets one repair retry, then raises `ModelOutputError`.

## IAM for Lambdas calling Nova 2 Lite via a `us.` profile
`bedrock:InvokeModel` is needed on both the inference profile ARN
(`arn:aws:bedrock:us-east-1:<account>:inference-profile/us.amazon.nova-2-lite-v1:0`)
and the underlying foundation-model ARN in each region the profile can route to
(`arn:aws:bedrock:*::foundation-model/amazon.nova-2-lite-v1:0`). Add this when the Lambdas are defined.
