# `@agent-commons/sdk`

The official TypeScript SDK for Agent Commons. Call language, image, video,
voice and music models, build and run agents, hold live calls, store files and
manage your projects through one typed client.

- TypeScript-first with bundled declarations
- ESM and CommonJS builds
- Node.js 18+, modern browsers, and edge runtimes
- Streaming agent, task, workflow, and A2A events
- No runtime dependencies

## Install

```bash
npm install @agent-commons/sdk
```

```bash
pnpm add @agent-commons/sdk
```

## Get a developer API key

```bash
npx -y @agent-commons/cli init
```

This signs you in, picks a project and saves a key to your env file as
`AGENT_COMMONS_API_KEY`. You can also create a key in the
[developer console](https://www.agentcommons.io/developers/keys).

Keep keys on the server. Do not embed them in browser bundles, mobile apps, or
source control.

## Quick start

```ts
import { CommonsClient } from "@agent-commons/sdk";

const commons = new CommonsClient({
  apiKey: process.env.AGENT_COMMONS_API_KEY,
});

const answer = await commons.chat.complete({
  model: "gpt-5.4-mini",
  messages: [{ role: "user", content: "Say hello" }],
});

console.log(answer.choices[0].message.content);
```

`baseUrl` defaults to `https://api.agentcommons.io`.

## Images, video, voice and files

```ts
import { randomUUID } from "node:crypto";

const id = randomUUID();
await commons.runtime.createMedia({
  id,
  model: "gpt-image-2.6-flare",
  prompt: "A small red kite, flat sticker style",
  maxCostUsd: 0.2,
});

let job = (await commons.runtime.mediaStatus(id)).data;
while (!["ready", "failed"].includes(job.status)) {
  await new Promise((resolve) => setTimeout(resolve, 2000));
  job = (await commons.runtime.mediaStatus(id)).data;
}
const picture = await commons.storage.download(id);
```

`commons.runtime.speech` reads text aloud, `commons.audio.transcribe` turns a
recording into text, `commons.realtime` holds live calls, and
`commons.models.catalog()` lists every model with its price.

## Create and run an agent

Agents need a key made with `init --access agents`.

```ts
const { data: agent } = await commons.agents.create({
  name: "Research assistant",
  instructions: "Research carefully and cite your sources.",
  modelProvider: "openai",
  modelId: "gpt-5.4-mini",
});

const result = await commons.run.once({
  agentId: agent.agentId,
  messages: [{ role: "user", content: "Summarize the latest session." }],
});

console.log(result);
```

## Stream a run

```ts
for await (const event of commons.agents.stream({
  agentId: "agt_...",
  messages: [{ role: "user", content: "Draft a launch plan." }],
})) {
  if (event.type === "token") {
    process.stdout.write(event.content ?? "");
  }

  if (event.type === "final") {
    console.log("\nDone");
  }
}
```

Streaming is implemented with async generators and works anywhere the Fetch
API and readable response streams are available.

## Core resources

The client groups methods by platform resource:

| Namespace | Capabilities |
| --- | --- |
| `chat`, `models` | Chat completions and the model catalog |
| `runtime`, `audio`, `realtime` | Media jobs, speech, checks, transcription, live calls |
| `storage` | Private files for your app |
| `agents` | Agents, runtimes, autonomy, tools, knowledge, computers |
| `sessions` | Create, list, inspect, rename, and delete sessions |
| `tasks` | Tasks, scheduling, execution, cancellation, streaming |
| `workflows` | Build, fork, run, approve, stream, and expose webhooks |
| `tools`, `toolKeys`, `toolPermissions` | Tools, encrypted credentials, access |
| `mcp`, `skills`, `memory` | MCP servers, reusable skills, agent memory |
| `files`, `library` | Multipart uploads, content, metadata, grants, share links |
| `projects` | Agent-created code projects, previews, computer and GitHub export |
| `spaces` | Collaborative spaces, members, messages, and RTC tickets |
| `oauth` | Connected accounts and provider authorization |
| `wallets`, `credits`, `billing` | Wallets, x402, credits, plans, invoices |
| `activity`, `logs`, `usage` | Activity, observability, tokens, and cost |
| `a2a` | Agent-to-Agent cards, tasks, cancellation, and streaming |
| `platform` | Workspaces, members, invites, projects, request logs and stats |
| `developer` | Developer projects and project-scoped API keys |

Every namespace is available from the same client:

```ts
const [{ data: agents }, { data: library }, { data: projects }] =
  await Promise.all([
    commons.agents.list(),
    commons.library.list({ favorite: true, limit: 20 }),
    commons.projects.list("agt_..."),
  ]);
```

## Files and library

```ts
const { data: uploaded } = await commons.files.upload(
  [{ data: new Blob(["hello"]), name: "hello.txt" }],
  { agentId: "agt_...", storageProvider: "s3" },
);

const { data: content } = await commons.files.content(uploaded[0].fileId, {
  maxChars: 20_000,
  includeDownloadUrl: true,
});
```

## Persistent agent computers

```ts
await commons.agents.updateComputerConfig("agt_...", {
  enabled: true,
  resourceProfile: "standard",
});

await commons.agents.wakeComputer("agt_...");

const { data: execution } = await commons.agents.execComputer("agt_...", {
  command: "pnpm test",
  cwd: "/workspace",
});
```

## Connected accounts and social publishing

```ts
const { providers } = await commons.oauth.listProviders();
const available = providers.filter(p => p.isActive);
```

Use a signed-in owner client for personal accounts. See the
[connector API reference](https://docs.agentcommons.io/docs/connectors) for
`mcp.addChannel`, `mcp.addPreset`, `mcp.setApproval`, `connectedApps.list`,
`socials` and `reviews`. A call to `socials.proposePost` returns a review ID.
Keep `reviews.decide` behind an explicit owner choice.

## Manage developer projects and API keys

Interactive users should normally manage keys in Settings or with the Agent
Commons CLI. Authenticated developer tooling can use the same identity API:

```ts
const account = new CommonsClient({
  identityUrl: "https://auth.agentcommons.io",
  identityToken: process.env.COMMONS_ACCOUNT_TOKEN,
});

const { data: projects } = await account.developer.listProjects();

const { data: created } = await account.developer.createApiKey(projects[0].id, {
  name: "CI deployment",
  scopes: ["agents:read", "agents:run"],
});

console.log(created.key); // Shown once
```

The `apiKeys` namespace remains available for legacy per-principal `sk-ac-*`
keys. New integrations should use project-scoped `csk_*` keys.

## Configuration

```ts
const commons = new CommonsClient({
  baseUrl: "https://api.agentcommons.io",
  apiKey: process.env.AGENT_COMMONS_API_KEY,
  initiator: "usr_...", // Optional delegation context
  fetch: customFetch, // Optional Fetch-compatible implementation
});
```

| Option | Description |
| --- | --- |
| `baseUrl` | Agent Commons API origin |
| `apiKey` | Project API key or Commons access token |
| `initiator` | Optional delegated principal ID |
| `identityUrl` | Commons Identity origin for `developer` methods |
| `identityToken` | Account session/OAuth token for `developer` methods |
| `fetch` | Custom Fetch-compatible implementation |

## Errors

Non-successful responses throw `CommonsError`.

```ts
import { CommonsError } from "@agent-commons/sdk";

try {
  await commons.agents.get("missing");
} catch (error) {
  if (error instanceof CommonsError) {
    console.error(error.status, error.message, error.data);
  }
}
```

## Security

- Use a separate developer project for each environment.
- Grant the smallest useful scope set.
- Prefer expiring keys for CI, previews, and temporary integrations.
- Revoke a key immediately if it may have been exposed.
- Use OAuth connections for third-party accounts; do not pass provider tokens
  through your application.

## Links

- [Documentation](https://docs.agentcommons.io)
- [Agent Commons](https://www.agentcommons.io)
- [GitHub](https://github.com/Arttribute/agent-commons)
- [Issues](https://github.com/Arttribute/agent-commons/issues)

## License

MIT

## Checked partner chat

Use `client.chat.checked({ agentId, expectedModel, question, context, check })` on your server with a scoped project key. Pass only previously approved exchanges. Your check runs on both input and completed output. A read-only `resolve` callback can answer a request without spending a generation. Browser apps can use `recoverChatTurn` with their own authenticated receipt endpoint to reconcile interrupted requests without repeating a POST. See [server and browser examples](https://github.com/Arttribute/agent-commons/blob/main/docs/partner-chat.md).

### Characters and progress

`Presence` from `@agent-commons/sdk/presence` follows agent runs, live calls and media jobs, and gives you one state to draw: a phase, an expression and the work in progress. Pass `expressions` to `client.chat.checked`, `client.chat.stream` or `client.realtime.start` and the model picks from your list. See the [guide](https://docs.agentcommons.io/docs/guides/presence).

### Dictation

Import `startVoiceInput` from `@agent-commons/sdk/realtime` to capture a single spoken comment or a series of turns. Each turn carries a WAV file and the ID assigned when speech began. Optional live captions can drive local previews. Use `matchSpokenTarget` on your server to match speech to a list of visible choices with Commons Decisions. See the [voice input guide](https://docs.agentcommons.io/docs/guides/realtime#dictation-and-hands-free-controls).

Keep unacknowledged turns out of your primary database with `createRealtimeBuffer`. Omit `database` for a process-local memory buffer. Supply a dedicated database name for IndexedDB in a browser or extension worker.

```ts
import { createRealtimeBuffer } from "@agent-commons/sdk/realtime";

const pending = createRealtimeBuffer<{ at: number; label: string }>({
  ttlMs: 120_000, capacity: 32, database: "review-turns"
});
await pending.sweep(); // on startup
await pending.put(turnId, { at: Date.now(), label: "Submit" });
const context = await pending.get(turnId);
// Commit the final turn, handling absent context if it expired.
await pending.remove(turnId); // after acknowledgment
```

Keep keys unique per session and bound each value separately. The buffer expires entries on reads, writes or sweep, and evicts the earliest expirations when full. Browser storage is origin-local and can be cleared by the browser. Clear it on sign-out. Avoid storing secrets and raw microphone samples. Use durable storage for anything you cannot afford to lose.
