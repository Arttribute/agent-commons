# Partner runtime

Use one project per channel and environment in /developers. Store the key in the partner server. Turn on only the grants required for that server. The project owner funds requests. A project key still represents the owner for existing agent endpoints. Use a dedicated workspace and owner with no unrelated agents. Do not distribute this key to clients.

## Runtime

POST /v1/runtime/decisions with runtime:decisions and a text input plus one to eight named predicate questions. The response maps each name to a probability. Choose thresholds on a representative evaluation set and handle missing responses as unavailable. This version uses [OpenAI Decisions](https://developers.openai.com/api/docs/guides/decisions). Set OPENAI_API_KEY. The standard short-text input rate defaults to $0.10 per million tokens. Override OpenAiDecisionsUsdPerMillion if needed. The response includes input, cache-read and cache-write counts. Commons reserves an upper bound and settles reported input with the [model cache multipliers](https://developers.openai.com/api/docs/models/gpt-6-luna) before its usual margin. The provider does not charge output tokens for this endpoint.

POST /v1/runtime/speech with runtime:speech accepts text already cleared by the caller and a voice alias. The streaming MP3 response uses [ElevenLabs](https://elevenlabs.io/docs/api-reference/text-to-speech/stream). The API uses the configured ElevenLabs rate per thousand characters. Configure ELEVENLABS_API_KEY and RuntimeVoicesJson (RUNTIME_VOICES_JSON) as a map from project ID to an alias-to-voice-ID object. Confirm voice rights and zero retention availability first. The tariff applies at provider acceptance even on downstream interruption.

The gateway records request counts, failures and upstream response time per endpoint. Resource duration and token costs require separate reconciliation against compute and credit records. The API returns model and unit headers on successful runtime calls. Never log prompts, speech or a partner subject.

## Distribution

CommonLab and Common Arcade publishers submit reviewed snapshots with a content ID, revision, minimum age, availability window and signed terms reference. Operations provisions one distribution_offer per project and immutable revision. Revoke instead of changing existing economics. A direct sale and a channel sale use different offers. Neither grants the other by default. Do not upload third-party content or approve an offer without rights.

GET /v1/distribution/offers lists active contracts with distribution:read. For free access POST /v1/distribution/offers/{id}/claim with distribution:claim. POST /v1/distribution/offers/{id}/open requires distribution:read, a valid grant and a still-active offer. Both bodies use a random channel-specific subject UUID. Age, consent and family ownership stay in the partner application.

A trusted billing operator calls distribution_settle after verifying the merchant, order, signature, currency, captured amount and the agreement. It is not a public payment endpoint. Use a namespaced receipt. The publisher gets the agreed basis points of the listed amount rounded down in integer minor units. The channel gets the remainder. Enable only where signed terms specify this exact basis and rounding. Record a full reversal by setting refunded_at on that receipt, exclude it from payable balances and reconcile previous payouts. Partial refunds, tax allocation, expiry after purchase and payment collection require explicit agreements before paid rollout. There is no automatic checkout or payout.

## Request isolation

Keys carrying a runtime or distribution scope use a closed list of endpoints. Use a separate key for dashboards, compute administration and key rotation. Add runtime:transcribe to use the existing audio transcription endpoint, agents:run for agent turns and the corresponding distribution and runtime scopes for other operations. Do not mix these keys with older integrations. The agent grant covers eligible agents belonging to the key owner in this workspace. Use a dedicated partner account.

## Restricted agent turns

For keys with a runtime or distribution scope and agents:run, call SDK `run.once` with the native agent ID and exactly one user text message of up to 4,096 characters. Omit all other options or specify `provenance: { mode: "off" }` and `computerRequest: { enabled: false }`. Use an agent owned by the key owner in the same workspace. Give it short instructions (up to 8,192 characters) and a platform catalogue model. The API uses those saved instructions and the input, with an output budget of up to 512 tokens. It rejects personal provider keys, custom endpoints, default agents, tool configuration, model overrides, sessions and streaming.

Read the completed text in content and verify metadata.execution is isolated-text before delivery. Apply the application's output policy. The API records aggregate model usage and a trace ID. This path skips the workspace prompt, tools, memory, session creation, chat titles and provenance storage. Provider processing, gateway metadata and billing still apply. Separate general-purpose keys retain their existing workspace runtime.

Concurrent gateway calls with the same project credential share in-flight verification only. The next request after completion contacts Identity again. A missing active owner membership, expired key or revoked key rejects the request. The last-used display has one-minute resolution.

## Optional account linking

A partner that already authenticates its users can request a separate OpenID Connect client for an adult-initiated link. The client gets only openid and one fixed HTTPS callback at /api/common-id/callback. It uses the code flow with PKCE S256, client_secret_basic and visible user consent. This grant conveys no course, API, service or refresh rights. Never accept an email address as proof of linkage.

Confirm the partner controls the canonical HTTPS origin and request a client ID made of cc_ plus 24 random bytes encoded as base64url. The partner generates a high-entropy client secret locally, keeps it in its server secret store and supplies only the unpadded base64url SHA-256 digest of the entire secret. Use the Identity release image as a one-off operator task. Run node dist/register-link-client.js with LINK_CLIENT_NAME, LINK_CLIENT_ORIGIN (without trailing slash), LINK_CLIENT_ID and LINK_CLIENT_HASH. The command only inserts. A duplicate fails without changing an existing registration. Register a new client for a cutover and retire the old registration after checking the new one.

## Publishing a reviewed activity

The operator command in `scripts/distribution.mjs` accepts one reviewed CommonLab or Common Arcade revision per channel. Publishers supply a plain JSON file. It must match the exact public project ID for the intended channel. Send the file and agreement reference to Commons operations. Keep credentials out of the file. The example below is fictional and is only for preview.

```json
{
  "format": "commons-activities-v1",
  "project_id": "prj_example",
  "publisher": "commonlab",
  "content_id": "robot-light",
  "revision": "v1",
  "title": "Robot eyes",
  "description": "Find out how a robot detects light.",
  "min_age": 7,
  "currency": "KES",
  "price_minor": 0,
  "publisher_bps": 0,
  "terms_ref": "preview-only",
  "approved_at": "2026-01-01T00:00:00Z",
  "expires_at": "2026-12-31T00:00:00Z",
  "content": {
    "steps": [{
      "prompt": "Which part can measure brightness?",
      "choices": ["Wheel", "Light sensor"],
      "correct": 1,
      "explanation": "A light sensor reacts when the light changes."
    }]
  }
}
```

For a puzzle use `common-arcade` and a step with `prompt`, `explanation` and `"grid": {"start": 12, "goal": 6, "rocks": [9], "limit": 4}`. The grid runs from 0 to 15 in row order. The validator checks reachability without crossing edges or rocks. A lesson can contain up to 100 steps. For multiple choice, the first answer has index 0. No HTML or external scripts run in the player.

1. From a workspace with dependencies installed run `node scripts/distribution.mjs preview offer.json`. This uses no database. Confirm the minor-unit price, share on one sale, currency, age, project, revision and availability. Validation cannot establish rights or verify a signature.
2. After both parties approve the exact snapshot, use a restricted operator connection for `DISTRIBUTION_DATABASE_URL` and set `DISTRIBUTION_PROJECT_ID` to the destination. Remote connections require verified TLS. Run `node scripts/distribution.mjs publish offer.json --apply`. An exact retry returns the prior ID. Changes require a new revision. Distribute each approved revision through the existing partner API. Keep paid checkout disabled until the payment agreement is operational.
3. To reconcile by offer and currency, use `node scripts/distribution.mjs report PROJECT_ID` with read-only credentials. Counts include free grants. Totals exclude reversed sales and retain expired revisions. The aggregate report excludes identities, receipts and learner activity. It does not initiate payouts.
4. If rights end, resolve subscriber access and refunds first. To withdraw one revision from the configured channel use `node scripts/distribution.mjs retire OFFER_UUID --apply`. This stops access, including existing grants. Other channel and direct offers remain unchanged.
