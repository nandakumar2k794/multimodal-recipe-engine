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

## Quantities: stated, estimated, suggested, missing
Every ingredient quantity has one of four statuses, and the UI shows each differently.
- `stated`: said in the speech. Must carry a verbatim transcript quote, matched with a Unicode-aware comparison (Indic vowel signs are kept, only punctuation and spacing are ignored). If the quote is not found, the quantity is removed, the ingredient is flagged and a warning is added.
- `visual_estimate`: judged from frames. Must cite existing frame indexes and a basis, which is always an approximation and always flagged for review.
- `suggested`: a typical amount anchored to stated quantities, with the anchor explained. Not shown or said in the video. Always flagged.
- `missing`: no amount. Shown as "Quantity not stated".

Estimates come from a second, small model call that only covers ingredients with no stated amount (`RecipeAI.estimate_missing_quantities`). It can never change a stated amount, and a failure there never fails the recipe. Set `ESTIMATE_MISSING_QUANTITIES=false` (stack parameter `EstimateMissingQuantities`) to turn it off and leave those amounts blank.

Every quantity, stated or estimated, also passes sanity checks: money (rupees, dollars) is rejected as a price, and amounts above 25 kg or 25 l are rejected as probable recognition errors. Whatever was removed is reported in the warnings together with what the transcript said. A stated amount that is not a number (for example "pav bhar") is kept but flagged. Quantity warnings shown to users are written by the system from the final data, not by the model.

## Other uncertainty handling
- Model output that uses `null` for a list or flag is read as "not provided" instead of failing the recipe.
- A step marked `confirmed` without a valid frame reference is downgraded to `speech_only` and flagged.
- A frame the model skips is stored as uncertain, not dropped.
- Invalid JSON gets one repair retry, then raises `ModelOutputError`.

## IAM for Lambdas calling Nova 2 Lite via a `us.` profile
`bedrock:InvokeModel` is needed on both the inference profile ARN
(`arn:aws:bedrock:us-east-1:<account>:inference-profile/us.amazon.nova-2-lite-v1:0`)
and the underlying foundation-model ARN in each region the profile can route to
(`arn:aws:bedrock:*::foundation-model/amazon.nova-2-lite-v1:0`). Add this when the Lambdas are defined.
