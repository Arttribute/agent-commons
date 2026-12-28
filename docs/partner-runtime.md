# Partner runtime

See [Build a conversation](partner-chat.md) for a checked multi-turn SDK example, history, billing and voice guidance.

Use one project per channel and environment in /developers. Store the key in the partner server. Turn on only the grants required for that server. The project owner funds requests. A project key still represents the owner for existing agent endpoints. Use a dedicated workspace and owner with no unrelated agents. Do not distribute this key to clients.

## Voice quality

Use `client.runtime.speech({text, voice: "premium-marin"})` for GPT-Realtime-2.1 or `studio-marin` for GPT-Realtime-2.1 mini. Both also accept `cedar` and `coral` in place of `marin`. Without a `format`, the API verifies each full readback against the supplied text before sending WAV data. This is metered narration, with a maximum reservation of $0.108 or $0.04 respectively, and up to 600 characters. Stop playback on interruption and ignore late results.

Add `format: "mp3"` (or `wav`, `pcm`) to a premium voice to hear it as it speaks. The first sound comes about a second after the request instead of after the whole reading. Every word is followed against the text and the response breaks off with an error if the reading leaves it, so treat a broken response as a failed reading. It takes up to 1,200 characters. The charge is what the reading really used, and is settled when it ends or is cut short.

## Live calls

For a spoken conversation, use a live call with `runtime:realtime` instead of joining transcription, chat and speech yourself. See the [live voice guide](https://docs.agentcommons.io/docs/guides/realtime). Operators can set `REALTIME_USD_PER_MINUTE` (default 0.05) and `REALTIME_MAX_CALLS_PER_PROJECT` (default 25).

## Fast voices

For live conversation use a voice that starts speaking before the whole line is ready. Send `voice: "fast-marin"`, or `fast-` with alloy, ash, ballad, cedar, coral, echo, fable, nova, onyx, sage, shimmer or verse. The response streams as it is generated. `format` is `mp3` (default), `wav` or `pcm` at 24 kHz mono 16 bit. `style` is an optional delivery note of up to 400 characters, such as "a tiny cheerful elf". Use it for film and story characters. Fast voices take up to 1,200 characters. Only their opening words are checked, so clear the text first. The charge follows the text length and applies once the provider accepts the request.

## Runtime

POST /v1/runtime/decisions with runtime:decisions and a text input plus one to eight named predicate questions. The response maps each name to a probability. Choose thresholds on a representative evaluation set and handle missing responses as unavailable. This version uses [OpenAI Decisions](https://developers.openai.com/api/docs/guides/decisions). Set OPENAI_API_KEY. The standard short-text input rate defaults to $0.10 per million tokens. Override OpenAiDecisionsUsdPerMillion if needed. The response includes input, cache-read and cache-write counts. Commons reserves an upper bound and settles reported input with the [model cache multipliers](https://developers.openai.com/api/docs/models/gpt-6-luna) before its usual margin. The provider does not charge output tokens for this endpoint.

POST /v1/runtime/speech with runtime:speech accepts text already cleared by the caller and a voice alias. Built-in aliases `studio-marin`, `studio-cedar` and `studio-coral` use [Realtime mini](https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini) in an isolated session and return WAV. Show an AI voice disclosure. Audio is withheld on transcript mismatch or incomplete usage. Return to text on failure. Existing project aliases stream MP3 using [ElevenLabs](https://elevenlabs.io/docs/api-reference/text-to-speech/stream). The API uses the configured ElevenLabs rate per thousand characters. Configure ELEVENLABS_API_KEY and RuntimeVoicesJson (RUNTIME_VOICES_JSON) as a map from project ID to an alias-to-voice-ID object. Confirm voice rights and zero retention availability first. The tariff applies at provider acceptance even on downstream interruption.

The gateway records request counts, failures and upstream response time per endpoint. Resource duration and token costs require separate reconciliation against compute and credit records. The API returns model and unit headers on successful runtime calls. Never log prompts, speech or a partner subject.

## Distribution

CommonLab and Common Arcade publishers submit reviewed snapshots with a content ID, revision, minimum age, availability window and signed terms reference. Operations provisions one distribution_offer per project and immutable revision. Revoke instead of changing existing economics. A direct sale and a channel sale use different offers. Neither grants the other by default. Do not upload third-party content or approve an offer without rights.

GET /v1/distribution/offers lists active contracts with distribution:read. For free access POST /v1/distribution/offers/{id}/claim with distribution:claim. POST /v1/distribution/offers/{id}/open requires distribution:read, a valid grant and a still-active offer. Both bodies use a random channel-specific subject UUID. Age, consent and family ownership stay in the partner application.

A trusted billing operator calls distribution_settle after verifying the merchant, order, signature, currency, captured amount and the agreement. It is not a public payment endpoint. Use a namespaced receipt. The publisher gets the agreed basis points of the listed amount rounded down in integer minor units. The channel gets the remainder. Enable only where signed terms specify this exact basis and rounding. Record a full reversal by setting refunded_at on that receipt, exclude it from payable balances and reconcile previous payouts. Partial refunds, tax allocation, expiry after purchase and payment collection require explicit agreements before paid rollout. There is no automatic checkout or payout.

## Request isolation

Keys carrying a runtime, storage, billing or distribution scope use a closed list of endpoints. Use a separate key for dashboards, compute administration and key rotation. Add runtime:transcribe to use the existing audio transcription endpoint, agents:run for agent turns and the corresponding distribution and runtime scopes for other operations. Do not mix these keys with older integrations. The agent grant covers eligible agents belonging to the key owner in this workspace. Use a dedicated partner account.

## Restricted agent turns

For keys with a runtime, storage, billing or distribution scope and agents:run, call SDK `run.once` with the native agent ID and exactly one user text message of up to 4,096 characters. Omit all other options or specify `provenance: { mode: "off" }` and `computerRequest: { enabled: false }`. Use an agent owned by the key owner in the same workspace. Give it short instructions (up to 8,192 characters) and a platform catalogue model. The API uses those saved instructions and the input, with an output budget of up to 512 tokens. It rejects personal provider keys, custom endpoints, default agents, tool configuration, model overrides and sessions.

Read the completed text in content and verify metadata.execution is isolated-text before delivery. Apply the application's output policy. The API records aggregate model usage and a trace ID. This path skips the workspace prompt, tools, memory, session creation, chat titles and provenance storage. Provider processing, gateway metadata and billing still apply. Separate general-purpose keys retain their existing workspace runtime.

### Streamed turns

POST `/v1/agents/run/stream` with the same key, or call SDK `chat.stream`, for the same isolated turn as it is written. This version also accepts:

- one user message of up to 120,000 characters
- `images`, up to four PNG, JPEG or WebP data URLs, for an agent whose model reads images
- `maxOutputTokens` from 16 to 32,000 (default 1,024)
- `reasoningEffort` of `none`, `low`, `medium` or `high`, limited to what the model supports

The events are `delta` with text, `keepalive`, and one final `done` or `error`. `done` repeats the full text with usage, the trace ID, the model and `complete`, which is false when the output limit cut the answer. A stream that ends without `done` failed. Closing the connection stops the model and settles the tokens used so far. A turn can run for up to 280 seconds.

Nothing in a stream has been checked. Hold each sentence on your server until your output policy accepts it.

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

## Optional private storage

From **Developers → Services & export**, choose only the scopes required by a server. A project creator, workspace owner or admin can create storage and statement keys. The gateway authenticates every request. Storage uses an isolated prefix in the private regional agent files bucket, separate from workspace attachments and independent of agent runs. No AWS credentials, third-party customer IDs or public URLs are required.

| Operation | Scope | SDK |
| --- | --- | --- |
| GET /v1/storage/objects | storage:read | `client.storage.list()` returns inventory, current bytes and limits |
| POST /v1/storage/objects/{id} | storage:write | `client.storage.upload(id, blob)` uploads one multipart file |
| GET /v1/storage/objects/{id} | storage:read | `client.storage.download(id)` streams a Response with content type and SHA-256 |
| DELETE /v1/storage/objects/{id} | storage:delete | `client.storage.remove(id)` permanently erases the exact object version |
| GET /v1/project-billing?month=YYYY-MM | billing:read | `client.billing.project(month)` returns UTC monthly debits |

Use a fresh lowercase UUID v4 per object. Store the mapping from your own account and project records to that UUID in your application. Never embed a project credential in a browser. A scoped key can read all objects in its project if granted read. Enforce family or tenant membership on every request. Choose separate projects for customers requiring distinct access boundaries. Keep destructive access out of export keys.

The default allowance is 5,000 objects and 4 GiB per project, and 20 MiB per object. A project whose owner has a developer balance pays $0.05 for a GB each month after the first GB and can store far more. The list endpoint returns up to 1,000 objects at a time with `next`, which goes into `after` for the following page. Operators can change the allowances with the settings in [app-capacity.md](billing/app-capacity.md). PNG, JPEG, WebP, WebM, MP4, MP3 and WAV container signatures are checked. Run your own content review before publication. The API always serves attachments privately. Writes are immutable. A retry with the same bytes and ID returns the same checksum. A conflicting ID or full project returns 409. Uploads for one project can run side by side. Do not reuse IDs after erasure.

### Export and switch providers

Set `AGC_API_KEY` to a temporary read key on a trusted machine. Run `agc storage export ./media` into a new directory. Only a complete, checksum-verified download with a matching final inventory produces `manifest.json`. Files are unmodified, named by ID and extension. The manifest records IDs, original timestamps, MIME types, byte counts and SHA-256 digests. Keep writes paused during cutover. Use the manifest for a different provider or use `agc storage import ./media` to validate offline. Set a destination project write key and run `agc storage import ./media --apply` to restore with the same IDs. An interrupted restore can be retried. Compare the destination checksums before switching traffic. Source files remain available until explicitly deleted.

Use an authenticated owner session for `agc keys export PROJECT_ID records.jsonl` or **Download project records**. The first line contains project settings and key metadata. Subsequent rows contain retained API usage through the initial high-water mark and an end marker identifies completion. Credentials and key hashes are excluded. This export covers the developer project. Application databases, agent code projects, private media, external computer disks and publisher contracts have different ownership and export paths. Export agent code independently with `agc projects export`. No licence to transfer third-party material is implied.

### Attribution and charging

Use `agc billing project --month YYYY-MM` with a scoped billing key. The statement groups actual captured credit debits by UTC day, service, agent and model. The verified project and workspace travel with a reservation through later capture. For live usage by service, model and person, and for limits, call `client.billing.usage()`. Statements start at deployment. Historical debits without trusted attribution remain at account level. These debits already affect the funding account. Do not charge a second time from the statement. Gateway events record requests, HTTP status, latency and response bytes. Model tokens, voice duration and provider units come from the metered service. A managed agent computer records the verified owner project and matching workspace when a new runtime starts. Its existing minute meter reports `computer_use` with billed minutes in `units` and equivalent milliseconds in `durationMs`. A later attachment cannot take over this attribution. A personal wake starts a fresh account-level window. Separate Common OS fleets accessed directly through `/v1/compute` retain their own compute records. Request latency is unsuitable for invoicing. `GET /v1/billing/catalog` returns the prices.

### Private storage deployment

After merging into staging, apply the scoped IAM attachment from `infra/aws/project-media.yml` to the staging account in eu-west-1 using stack `agent-commons-media-staging`, parameter `Environment=staging` and CAPABILITY_NAMED_IAM. Check the changeset only creates the new policy. Repeat after promotion using `agent-commons-media-production` and `Environment=production`. Buckets must be private, encrypted and versioned. The permission covers only deletion by version under project-media/v1. Verify an original download, exact-version deletion and empty inventory with a disposable project. If the grant fails, disable write grants until deletion is operational.

## Create a private image or clip

Give the integration a dedicated project key with `runtime:media`, `storage:read` and `storage:write`. Send only permitted references and moderated instructions. Still models can start from text alone or work from private PNG, JPEG or WebP files up to 12 MiB each. Video always needs a private source image. This service does not fetch user URLs. Keep the UUID mapping, permissions, credits and moderation decisions in your own backend.

For a new still with SDK 0.14 or later, omit `input`. A text request does not need an upload or a placeholder image. Save the job ID before you submit.

```ts
const id = crypto.randomUUID()
await client.runtime.createMedia({
  id, model: "seedream-flash", maxCostUsd: 0.10,
  prompt: "A lion in tall golden grass, children's book watercolour.",
})
```

For an edit, include `input`. The same receipt and storage rules apply to both.

```ts
const {data: job} = await client.runtime.createMedia({
  id: crypto.randomUUID(), input: sketchId, model: "seedream-flash",
  prompt: "Keep the green rocket and its three fins. Draw a paper cutout.",
  maxCostUsd: 0.10,
})
// Persist job.id. Check periodically with backoff from a worker or route.
const {data} = await client.runtime.mediaStatus(job.id)
if (data.status === "ready") {
  const response = await client.storage.download(data.outputId)
  // Verify bytes and SHA-256 before review. Ask for approval before reuse.
}
```

POST `/v1/runtime/media` returns 202. GET `/v1/runtime/media/{id}` returns `working`, `ready` or `failed`. A working job includes `progress`, an estimate from the usual time for that kind of job. Set `maxCostUsd` from your server budget. It caps the provider cost accepted for settlement in USD. Account credits include platform pricing. Check your statement separately.

| Model | Use it for |
| --- | --- |
| `seedream-flash` | Quick, low-cost stills and drafts |
| `seedream-5.5` | Finished stills with several references |
| `gpt-image-flare` | Drawings to finished art, and edits that must follow instructions closely |
| `gpt-image-sunburst` | The most detailed stills and masked edits |
| `seedance-flash` | Clips from one or more pictures, with optional sound |
| `seedance-fast` | Quick clips |

Send `inputs` instead of `input` to use up to eight private images. The prompt can call them image 1, image 2 and so on. Both image and video models accept `settings`:

- stills: `aspectRatio`, `size` (`1K` or `2K`, Seedream), `quality` (GPT image) and `background`
- clips: `aspectRatio`, `seconds` from 4 to 12, `resolution` (`480p` or `720p`), `audio`, and `frames`. `first` animates one picture, `first_last` moves from the first picture to the second and `reference` keeps characters and places without fixing the opening frame.

The defaults match earlier releases: a square 1K still, or a silent four-second 480p clip.

To change part of a picture, use a GPT image model with `mask`, a private PNG the same size as the first input. The model repaints its transparent pixels. Models can still shift details elsewhere, so composite the result over the original through the same mask if the rest must not change.

```ts
await client.runtime.createMedia({
  id: crypto.randomUUID(), model: "seedance-flash", maxCostUsd: 1,
  inputs: [sceneId, characterId],
  prompt: "Image 2 walks into the kitchen in image 1 and waves.",
  settings: {seconds: 5, resolution: "480p", audio: true, frames: "reference"},
})
```

Generate a new UUID v4 before submission. It also names the output object. Retry the same body with the same ID if delivery is uncertain. A changed payload with that ID is rejected. The worker polls inside the API process. Jobs interrupted during a deployment expire as failed after 30 minutes. Never start a paid replacement without the user's approval. Check outputs for cleanup even after a failed request. Private receipts retain the timestamps, IDs, request fingerprint, status and quote separately from the media bytes. Delete input and output objects separately when no longer needed.

## Short voice turns

For hands-free UIs send one completed utterance using `client.audio.transcribe({ name: 'turn.webm', data: blob }, { model: 'gpt-transcribe', durationMs, idempotencyKey: requestId })` on your server. Use an application project key with `runtime:transcribe`. The existing endpoint accepts files, so measure from the end of speech to the first audible response. Keep listening for interruptions locally with echo cancellation, a short buffer before speech and a sustained onset. Stop playback immediately when a new turn begins. Discard late responses by generation number. Stop all tracks at pause, visibility loss or consent withdrawal. Send only committed utterances. Keep text checks before narration and never log audio, transcript or provider errors containing them.
