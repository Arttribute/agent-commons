# @agent-commons/sdk

## 0.39.0

### Minor Changes

- 6b4fd7e: Save Google Workspace permission choices before sign-in and block individual actions without disconnecting the whole account.

## 0.38.0

### Minor Changes

- bdf0fd7: Open account setup in Studio, request private reviews of connected actions, and approve the selected agent’s meeting without collecting a bot ID.

## 0.37.0

### Minor Changes

- f80950c: Add typed Zoom and Microsoft Teams owner controls for scheduling, meeting details and private transcript retrieval on enabled accounts.

## 0.36.0

### Minor Changes

- 81fc4df: Manage Google Meet rooms and read authorized call records privately. Reuse a connected Recall workspace across owned agents and prepare a meeting invitation by agent ID.

## 0.35.0

### Minor Changes

- 069d0cf: Manage individual Library presentation grants and let a verified meeting host request permitted assets during a call.

## 0.34.0

### Minor Changes

- 22378a3: Support optional animation of built-in meeting avatars in saved preferences and individual Recall invitations.

## 0.33.0

### Minor Changes

- fde3107: Authorize a timed or voice-controlled presentation for one immediate or scheduled Recall invitation. Use fixed frames or authorize a live folder on the assigned agent computer. Live voice can answer direct follow-ups.

## 0.32.0

### Minor Changes

- 0ba22dd: Approve one presentation frame for a Recall meeting and pass optional, owner-approved presentation notes to a live voice invitation.

## 0.31.0

### Minor Changes

- 99a38b3: Save and reset per-agent meeting preferences, show the free meeting limit, and schedule an approved invitation on its own or with Calendar event creation.

## 0.30.0

### Minor Changes

- c5e5030: Configure the agent’s avatar, chat permissions and optional live voice for each Recall.ai invitation. Request a separate owner review before sending a message to the meeting.

## 0.29.0

### Minor Changes

- 9da96e6: Add owner-scoped Higgsfield setup, private reviews, cost estimates and explicit generation approval.

## 0.28.0

### Minor Changes

- a7e6b62: Add private meeting connections for Fireflies, Recall.ai, Granola, Otter and tl;dv. Prepare a single owner review and submit the meeting link only when approving an invitation.

## 0.27.0

### Minor Changes

- 82785f8: Add per-action permissions, private MCP and channel presets, social account drafts and owner reviews.

## 0.26.1

### Patch Changes

- a3bf2ef: Describe how a premium voice plays as it speaks when a format is named.

## 0.26.0

### Minor Changes

- 5e2f4ed: `billing.usage()` and `developer` limits now say how far an app may go in a rush (`burst`) and what its next step is (`grows`). Projects can move between any two workspaces where you are an owner or admin.

## 0.25.0

### Minor Changes

- 523192f: Give the people in your app their own credits. `developer.setCredits` names them, sets what people start with, how they refill and what each thing costs. `people.get`, `people.give` and `people.list` read and change balances from your server with a key that has `people:credits`. A call for someone with nothing left gets a 402 with the code `person_out_of_credits`.

## 0.24.0

### Minor Changes

- ee6f122: Hand a live project to someone else. `developer.moveProject` and `agc keys projects move` move a project to a team workspace while its keys keep working, `developer.handOver` and `agc workspaces handover` make someone else the owner, and an owner can invite another owner. `agc keys create` now gives a key the same permissions as the console, chosen with `--access`.

## 0.23.0

### Minor Changes

- ad823fc: Library calls now return their result under `data`, as their types always said. `list`, `get`, `update`, `grant`, `createShareLink` and `resolveShare` work with the current API. Agents can carry a `description`, and `a2aEnabled` and `a2aSkills` set what their agent card shows.

## 0.22.0

### Minor Changes

- 78df2ef: Manage workspaces, teammates, projects and API keys, read request logs and usage, list the model catalogue, and call models directly with `chat.complete`.

## 0.21.0

### Minor Changes

- 0c8f545: Support busy apps. `client.forUser(id)` gives each person a fair share of an app's limits. Calls that are turned away because Agent Commons is busy wait and try again on their own, and errors carry `code`, `retryAfter` and `busy`. `billing.usage()` returns calls, spending, people and limits for a project key, and `developer` covers usage, spending controls, statements and the prepaid balance for a signed-in owner. Large private storage is listed in pages.

## 0.20.0

### Minor Changes

- ddd8861: Add createRealtimeBuffer to @agent-commons/sdk/realtime for short-lived, bounded in-memory or IndexedDB state while speech turns or other events await acknowledgement.

## 0.19.0

### Minor Changes

- 431b017: Add `@agent-commons/sdk/presence`: one state for what an agent is doing, for characters, avatars and progress displays. It follows runs, live calls and media jobs. Text turns and live calls accept `expressions`, live `levels` include `tone`, and media jobs report `progress`.

## 0.18.0

### Minor Changes

- 22d9323: Add voice input with local speech detection, optional live captions, bounded WAV turns, speaker-separated transcription and spoken target selection for interactive applications.

## 0.17.2

### Patch Changes

- 3766e06: A one-word reply such as "Okay." now ends the person's turn in a live call, so the next sentence is a turn of its own

## 0.17.1

### Patch Changes

- 10387bb: Live calls stop on a very short "stop", and an answer that fails a check before its sound starts stays unheard.

## 0.17.0

### Minor Changes

- 08fef50: Add live voice calls. `realtime.start`, `get`, `tell` and `end` run calls from your server, and `startLiveCall` in `@agent-commons/sdk/realtime` holds the conversation in the browser with captions, interruptions, live checks and agent handoffs.

## 0.16.0

### Minor Changes

- 27f3a31: Add chat.stream for isolated turns that arrive as they are written, with longer prompts and image input. runtime.createMedia now accepts several reference images, a mask, GPT image models and settings for shape, size, clip length and sound. runtime.speech accepts streaming fast voices with a delivery style.

## 0.15.0

### Minor Changes

- dc8a7de: Allow applications to select gpt-transcribe for metered, completed voice turns.

## 0.14.0

### Minor Changes

- a93e69f: Generate a private Seedream image directly from a checked text prompt with runtime.createMedia. Omit input for a new image. Supply a private image ID to edit or animate an existing picture.

## 0.13.0

### Minor Changes

- 0b02504: Add checked chat turns, private tool shortcuts and request recovery for partner apps.

## 0.12.0

### Minor Changes

- 660c543: Start and check scoped image and silent video jobs with an explicit cost ceiling. Reuse the private storage client to upload references and retrieve results.

## 0.11.0

### Minor Changes

- dc31ce0: Add private project storage with independent read, write and deletion scopes. Export original files and their metadata and verify checksums when restoring them with the CLI.

## 0.10.1

### Patch Changes

- 93f75f6: Expose decision input and cache usage and let callers select a supported transcription model.

## 0.10.0

### Minor Changes

- 8b8b6c4: Add server-side project clients for predicate decisions, streaming speech and licensed course and game access.

## 0.9.0

### Minor Changes

- ecbf291: Add BytePlus ModelArk to the supported chat model providers.

## 0.8.0

### Minor Changes

- 5534481: Add Commons app grants, icons, external connections, storage settings and pinned layouts to `uiPlugins`, and expand the app capability and manifest types.

## 0.7.0

### Minor Changes

- 10586e7: Add Common Arcade support. `client.arcade` lists, creates, reads, writes, tests,
  and publishes Arcade game projects through an agent, and `agc arcade` exposes the
  same actions, including `push` to upload a local game directory. Projects belong
  to the agent's owner and open in their Arcade Studio.
- bec3bf6: Add per-agent skill assignments, agent-scoped library items, configurable capability providers, portable skill imports, and sandboxed UI plugin management.
- 01a4cf3: Add typed `/v1/knowledge` APIs for portable Markdown, durable folder management,
  OKF v0.2 analysis, graph retrieval, provider connectors, revisions, and subject
  grants.

## 0.6.0

### Minor Changes

- cea5317: Bring the SDK and CLI up to date with the current Agent Commons platform:

  - add typed files, library, spaces, projects, activity, logs, goals, audio,
    liaison, billing, OAuth, session, workflow, tool-key, and tool-permission
    capabilities;
  - add Commons Identity developer projects and project-scoped API-key lifecycle
    support;
  - enforce create-only agent credentials independently from general agent-write
    access;
  - make browser-approved Commons account sign-in the standard CLI auth flow;
  - add CLI commands for developer keys, library files, code projects, connection
    maintenance, and session lifecycle;
  - refresh terminal presentation, package metadata, security behavior, and npm
    documentation.

- abb33df: Add per-agent skill assignments, agent-scoped library items, configurable capability providers, portable skill imports, and sandboxed UI plugin management.

### Patch Changes

- cf61455: Align file-content image and download URL types with the API's structured response while retaining convenience URL aliases.

## 0.5.0

### Minor Changes

- a22e9dc: Bring the SDK and CLI up to date with the current Agent Commons platform:

  - add typed files, library, spaces, projects, activity, logs, goals, audio,
    liaison, billing, OAuth, session, workflow, tool-key, and tool-permission
    capabilities;
  - add Commons Identity developer projects and project-scoped API-key lifecycle
    support;
  - enforce create-only agent credentials independently from general agent-write
    access;
  - make browser-approved Commons account sign-in the standard CLI auth flow;
  - add CLI commands for developer keys, library files, code projects, connection
    maintenance, and session lifecycle;
  - refresh terminal presentation, package metadata, security behavior, and npm
    documentation.

- 94c1e85: Add the native Commons Copilot API surface and make `agc chat` discover the user's platform-provisioned default agent when no explicit agent is configured.
- 4f02f4c: Add billing and feature-flag surfaces.

  SDK: `client.billing` (subscription, entitlements, subscribe, topup, portal) and
  `client.flags` (all, evaluate), plus `SubscriptionInfo`, `PlanEntitlements`,
  `PlanKey`, and `FlagEvaluation` types.

  CLI: `agc credits` (balance, ledger) and `agc billing` (status, upgrade, topup).

- 8c43cb9: Add typed workflow field mappings, multi-agent coordination metadata, and the complete authenticated workflow execution lifecycle to the public TypeScript SDK surface.
- 4506380: Add the string-first `WorkflowValue` envelope (`WorkflowValueKind`, `WorkflowValue`, `OutputPresentation`) to the public SDK surface. This is the presentation-aware contract every workflow node output is normalized to, powering the context-aware results interpreter in the studio.

## 0.4.0

### Minor Changes

- 23bc28a: Add OAuth connection management: `client.oauth` namespace in the SDK
  (listProviders, listConnections, connect, refresh, test, revoke) and a new
  `agc connections` command (list, providers, connect, test, revoke) so users
  can connect and inspect the accounts (Google Workspace, GitHub, Slack, …)
  their agents act with.

## 0.3.0

### Minor Changes

- 4f65bc0: Add `run_started` stream event type plus `runId`/`seq` fields on `StreamEvent`. Streaming runs are now resumable: every SSE event carries the run's `runId` and a monotonic `seq`, and a dropped stream can be re-attached via `POST /v1/agents/runs/:runId/stream` with `{ after: <last seen seq> }`.

## 0.2.3

### Patch Changes

- Auto patch release

## 0.2.2

### Patch Changes

- Auto patch release

## 0.2.1

### Patch Changes

- Auto patch release

## 0.2.0

### Minor Changes

- fb271d2: Make autonomous execution the default for local agent work, add caller-defined CLI tool catalogs to the SDK, fix local `--no-stream` runs so tool results can complete, and expand provider configuration for OpenRouter, xAI, Ollama, and custom OpenAI-compatible endpoints.

## 0.1.13

### Patch Changes

- Auto patch release

## 0.1.12

### Patch Changes

- Auto patch release

## 0.1.11

### Patch Changes

- Auto patch release

## 0.1.10

### Patch Changes

- Auto patch release

## 0.1.9

### Patch Changes

- Auto patch release

## 0.1.7

### Patch Changes

- Auto patch release

## 0.1.6

### Patch Changes

- Auto patch release

## 0.1.5

### Patch Changes

- Auto patch release

## 0.1.4

### Patch Changes

- Auto patch release

## 0.1.3

### Patch Changes

- c65aa7e: Auto patch release

## 0.1.2

### Patch Changes

- 8840459: Automated patch release.

## 0.1.2

### Patch Changes

- Automated patch release.

## 0.1.1

### Patch Changes

- Automated patch release.
