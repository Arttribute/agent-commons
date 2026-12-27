# Canvas media studio

Canvas is Agent Commons' provider-neutral workspace for generating, analysing,
annotating, transforming, and composing media. The Library at `/library`
holds uploads and generated artifacts. Opening `/library/[itemId]` brings
that artifact into Canvas. Chat artifacts, uploads, agent
outputs, and future custom apps therefore share one access and provenance
boundary.

## Product shell

- The collapsible left panel is capability-driven: one searchable provider and
  model selector, prompt, source artifacts, provider settings, quote, and
  generation action. Model modality is metadata, not a separate navigation
  hierarchy.
- The centre renders the active immutable artifact revision. Images support
  point/region notes; time-based media supports millisecond ranges and a
  timeline. Panels collapse for inspection-focused work.
- The collapsible right panel groups annotations, Copilot hand-off, revision
  history, provenance, and export. Annotation coordinates are normalized to
  the artifact rather than screen pixels, which keeps them stable across
  responsive layouts and usable by agents.
- Every generated output becomes a private Library item and a new Canvas
  revision. The original and all prior revisions remain addressable.
- Video and audio projects keep a non-destructive timeline in project settings.
  Clips can be added, split at the playhead, deleted, and inspected as a linear
  timeline or storyboard without mutating their immutable Library sources.
- Sending an annotation to Commons Copilot creates a visible attachment chip
  and server-verified Canvas context. Internal project and annotation IDs are
  not pasted into the user-facing prompt.

## Provider plugin contract

`MediaModelDescriptor` is the public catalog schema. A descriptor owns a stable
Commons `modelKey`, the provider's exact `modelId`, modality, accepted inputs,
settings schema, capabilities, and pricing evidence. The stable key is required
because upstream identifiers can collide across modalities (for example Kling
3.0 Omni image and video).

`MediaProviderAdapter` is deliberately small:

```ts
interface MediaProviderAdapter {
  id: string;
  supports(modelId: string): boolean;
  generate(request: MediaGenerateRequest): Promise<MediaProviderOutput>;
}
```

Adding a provider therefore requires one adapter, catalog descriptors, DI
registration in `MediaModule`, and contract tests. Canvas, Commons Copilot,
workflow tools, Library persistence, credit settlement, and provenance consume
the same catalog automatically. Provider-specific settings stay declarative;
the UI does not contain a form per vendor.

Agents use the same boundary through `listMediaModels`, `getCanvasProject`,
`annotateCanvas`, and `generateMedia`. These are ordinary Commons tools, so they
are discoverable in the Tools surface and callable from workflow tool nodes as
well as Commons Copilot.

The catalog covers OpenAI GPT Image 2.5 and 2.6 and GPT Realtime speech; Google
Gemini image, speech and video (Omni) and Lyria music; all currently integrated
Kling image/video families; and BytePlus ModelArk Seedream and Seedance
families. When a provider stops a model, `REPLACED` in
`media-model.registry.ts` names the one that answers for it, from the same
provider wherever it has one, so saved projects and agents keep working.
OpenAI has no video or music API any more, so the Sora names go to Omni.

A provider can be present but unconfigured. Models without a verified tariff
are also present but unavailable until a positive operator override is
supplied. This makes catalog expansion safe: an adapter can expose capability
metadata before it is allowed to create billable usage.

## Seedance video

In the cloud Library, **Generate video** opens Seedance. Seedance 2.5 Flash
is the default at 720p. Seedance 2.5 offers up to 4K. Both accept a prompt and
optional image, video, or audio references from the Library. Select two
images in order with **First and last frames** to set the clip boundaries.

The Library shows the credit authorization before submitting a job and
continues checking its progress after the dialog closes. A finished video
opens in Canvas. Agents can also select Seedance from `listMediaModels` and
use it with `generateMedia`.

Video references affect the token rate and total token usage. Commons quotes
against the maximum total reference duration for the selected model and
settles against ModelArk's reported tokens when the job finishes.
[ModelArk pricing](https://docs.byteplus.com/en/docs/modelark/model-pricing)

## Seedream images

Seedream 5.5 generates and edits images with optional transparency and a
16:9 UHD preset. Seedream 5.0 Flash provides flat-rate image generation and
reference-based edits. Select a Seedream model in Canvas or use
`listMediaModels` and `generateMedia` from an agent. Seedream 5.5 and 5.0 Pro
settle using the returned image dimensions and the model's per-reference fees.
[ModelArk pricing](https://docs.byteplus.com/en/docs/modelark/model-pricing)

## ModelArk chat

In Agent Studio, select **BytePlus ModelArk** for a native agent to use
DeepSeek V4.1 Flash, DeepSeek V4.1 Flash Economy, DeepSeek V4 Pro, or Dola Seed
2.1 Turbo. Agent Commons manages the key and settles the model's token usage
in Commons credits. The models support tool calls and streaming.

The AWS API uses the environment's `BYTEPLUS_ARK_API_KEY` runtime secret for
both chat and media. The CodeBuild environment variable
`BYTEPLUS_MEDIA_ENABLED=true` injects that key on deploy. Activate the models
in ModelArk before enabling the key in an environment.
[Model activation](https://docs.byteplus.com/en/docs/modelark/activation-management)

## Private input handling

Canvas authorizes every selected Library item before processing. Google receives
inline bytes through its SDK. Remote asynchronous providers receive a short-lived
signed object URL where possible so large video/audio files are not embedded in
JSON. The URL is created only after the user or agent explicitly selects that
artifact for that generation. Prompts are hashed in revision metadata; full
capture is controlled by the existing provenance policy.

## Credit policy

The quote endpoint converts the smallest defensible provider estimate to
Commons credits using:

`ceil(provider USD cost * CREDIT_UNITS_PER_USD * MODEL_COST_MARKUP)`

Generation then follows a four-stage ledger protocol:

1. Reserve the quoted credits before contacting the provider.
2. Persist provider operation and billing evidence on the generation job.
3. Capture exactly once using `capability:media:{jobId}:capture` after provider
   success. Usage-priced models settle from returned usage (Seedance completion
   tokens); catalog-priced models settle from successful output quantity.
4. Release the reservation on provider failure. If a provider succeeds but
   local artifact persistence fails, retain the provider charge and mark that
   exceptional state on the job.

The model's pricing source, estimate, provider usage, unit price, USD cost, and
credit quote are stored on the job and generated Library metadata. The same USD
cost is written to the provenance trace. This is an auditable billing trail,
not a UI-only estimate.

Public tariff gaps are fail-closed. Configure overrides as JSON keyed by
`modelKey` (preferred) or `modelId`:

```bash
KLING_MEDIA_PRICE_USD_JSON='{"kling:image:kling-image-o1":0.08}'
```

## Runtime configuration

Provider credentials:

- OpenAI: `OPENAI_API_KEY`
- Google: `GOOGLE_API_KEY`
- Kling: `KLING_ACCESS_KEY`, `KLING_SECRET_KEY`
- BytePlus ModelArk: `BYTEPLUS_ARK_API_KEY`

Staging ECS injects non-core media credentials conditionally with `GOOGLE_MEDIA_ENABLED`,
`KLING_MEDIA_ENABLED`, and `BYTEPLUS_MEDIA_ENABLED`. A flag must stay false
until its corresponding runtime-secret keys exist; this prevents an ECS task
definition from referencing a missing Secrets Manager JSON member.

Use test/sandbox provider accounts and Stripe test mode on staging. Never copy
production provider credentials into a pull request, build log, Vercel variable,
or browser bundle.

For a staging Seedance smoke test, add a staging ModelArk key to the API
runtime secret, activate the models in ModelArk, and set
`BYTEPLUS_MEDIA_ENABLED=true` on the staging CodeBuild project. After the API
deploys, generate a four-second Flash clip from a text prompt in the Library
and check that it plays in Canvas and settles its credit authorization.

## Provenance and revisions

Canvas maps naturally to the existing provenance-first model:

- Library items are immutable artifact entities.
- Canvas revisions capture parent revision, all input artifact IDs, operation,
  provider/model, prompt hash, settings, actor, and trace ID.
- Annotations are first-class contextual records linked to one revision, with
  normalized geometry and optional millisecond ranges.
- Generation runs record authorization inputs, model action, output revision,
  duration, billing, and completion/failure.

This preserves a Git-like history for media without pretending that binary
assets have text diffs. A future C2PA/ProvenanceKit publisher can sign an export
from the same trace and input graph.
