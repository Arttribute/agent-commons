# @agent-commons/cli

## 0.9.17

### Patch Changes

- Updated dependencies [6b4fd7e]
  - @agent-commons/sdk@0.39.0

## 0.9.16

### Patch Changes

- Updated dependencies [bdf0fd7]
  - @agent-commons/sdk@0.38.0

## 0.9.15

### Patch Changes

- Updated dependencies [f80950c]
  - @agent-commons/sdk@0.37.0

## 0.9.14

### Patch Changes

- Updated dependencies [81fc4df]
  - @agent-commons/sdk@0.36.0

## 0.9.13

### Patch Changes

- Updated dependencies [069d0cf]
  - @agent-commons/sdk@0.35.0

## 0.9.12

### Patch Changes

- Updated dependencies [22378a3]
  - @agent-commons/sdk@0.34.0

## 0.9.11

### Patch Changes

- Updated dependencies [fde3107]
  - @agent-commons/sdk@0.33.0

## 0.9.10

### Patch Changes

- Updated dependencies [0ba22dd]
  - @agent-commons/sdk@0.32.0

## 0.9.9

### Patch Changes

- Updated dependencies [99a38b3]
  - @agent-commons/sdk@0.31.0

## 0.9.8

### Patch Changes

- Updated dependencies [c5e5030]
  - @agent-commons/sdk@0.30.0

## 0.9.7

### Patch Changes

- Updated dependencies [9da96e6]
  - @agent-commons/sdk@0.29.0

## 0.9.6

### Patch Changes

- Updated dependencies [a7e6b62]
  - @agent-commons/sdk@0.28.0

## 0.9.5

### Patch Changes

- Updated dependencies [82785f8]
  - @agent-commons/sdk@0.27.0

## 0.9.4

### Patch Changes

- 4a426e8: Use the Agent Commons default model, now GPT-6.2 Sol, when creating an agent without `--model`. Explicit model choices still take precedence.

## 0.9.3

### Patch Changes

- Updated dependencies [a3bf2ef]
  - @agent-commons/sdk@0.26.1

## 0.9.2

### Patch Changes

- 5e2f4ed: `billing.usage()` and `developer` limits now say how far an app may go in a rush (`burst`) and what its next step is (`grows`). Projects can move between any two workspaces where you are an owner or admin.
- Updated dependencies [5e2f4ed]
  - @agent-commons/sdk@0.26.0

## 0.9.1

### Patch Changes

- Updated dependencies [523192f]
  - @agent-commons/sdk@0.25.0

## 0.9.0

### Minor Changes

- ee6f122: Hand a live project to someone else. `developer.moveProject` and `agc keys projects move` move a project to a team workspace while its keys keep working, `developer.handOver` and `agc workspaces handover` make someone else the owner, and an owner can invite another owner. `agc keys create` now gives a key the same permissions as the console, chosen with `--access`.

### Patch Changes

- Updated dependencies [ee6f122]
  - @agent-commons/sdk@0.24.0

## 0.8.1

### Patch Changes

- ad823fc: `agc library` lists your files again. Lists print whole IDs, so you can paste them into the next command.
- Updated dependencies [ad823fc]
  - @agent-commons/sdk@0.23.0

## 0.8.0

### Minor Changes

- 78df2ef: Set up a project in one step with `agc init`, let coding assistants do it with `agc mcp serve`, and add `agc models`, `agc requests`, `agc workspaces` and `agc keys rotate`.

### Patch Changes

- Updated dependencies [78df2ef]
  - @agent-commons/sdk@0.22.0

## 0.7.12

### Patch Changes

- 0c8f545: Support busy apps. `client.forUser(id)` gives each person a fair share of an app's limits. Calls that are turned away because Agent Commons is busy wait and try again on their own, and errors carry `code`, `retryAfter` and `busy`. `billing.usage()` returns calls, spending, people and limits for a project key, and `developer` covers usage, spending controls, statements and the prepaid balance for a signed-in owner. Large private storage is listed in pages.
- Updated dependencies [0c8f545]
  - @agent-commons/sdk@0.21.0

## 0.7.11

### Patch Changes

- Updated dependencies [ddd8861]
  - @agent-commons/sdk@0.20.0

## 0.7.10

### Patch Changes

- Updated dependencies [431b017]
  - @agent-commons/sdk@0.19.0

## 0.7.9

### Patch Changes

- Updated dependencies [22d9323]
  - @agent-commons/sdk@0.18.0

## 0.7.8

### Patch Changes

- Updated dependencies [3766e06]
  - @agent-commons/sdk@0.17.2

## 0.7.7

### Patch Changes

- Updated dependencies [10387bb]
  - @agent-commons/sdk@0.17.1

## 0.7.6

### Patch Changes

- Updated dependencies [08fef50]
  - @agent-commons/sdk@0.17.0

## 0.7.5

### Patch Changes

- Updated dependencies [27f3a31]
  - @agent-commons/sdk@0.16.0

## 0.7.4

### Patch Changes

- Updated dependencies [dc8a7de]
  - @agent-commons/sdk@0.15.0

## 0.7.3

### Patch Changes

- Updated dependencies [a93e69f]
  - @agent-commons/sdk@0.14.0

## 0.7.2

### Patch Changes

- Updated dependencies [0b02504]
  - @agent-commons/sdk@0.13.0

## 0.7.1

### Patch Changes

- Updated dependencies [660c543]
  - @agent-commons/sdk@0.12.0

## 0.7.0

### Minor Changes

- dc31ce0: Add private project storage with independent read, write and deletion scopes. Export original files and their metadata and verify checksums when restoring them with the CLI.

### Patch Changes

- Updated dependencies [dc31ce0]
  - @agent-commons/sdk@0.11.0

## 0.6.6

### Patch Changes

- Updated dependencies [93f75f6]
  - @agent-commons/sdk@0.10.1

## 0.6.5

### Patch Changes

- Updated dependencies [8b8b6c4]
  - @agent-commons/sdk@0.10.0

## 0.6.4

### Patch Changes

- Updated dependencies [ecbf291]
  - @agent-commons/sdk@0.9.0

## 0.6.3

### Patch Changes

- 4189382: Use GPT-5.5 by default when creating an agent.

## 0.6.2

### Patch Changes

- bab8de8: Include the resolved directory and session root in local directory listings so agents can distinguish a selected folder from a subfolder.

## 0.6.1

### Patch Changes

- 7d1500d: Read Word, PowerPoint, and Excel files with `cli_read_file` on every platform, not only on macOS.
- Updated dependencies [5534481]
  - @agent-commons/sdk@0.8.0

## 0.6.0

### Minor Changes

- 10586e7: Add Common Arcade support. `client.arcade` lists, creates, reads, writes, tests,
  and publishes Arcade game projects through an agent, and `agc arcade` exposes the
  same actions, including `push` to upload a local game directory. Projects belong
  to the agent's owner and open in their Arcade Studio.
- a4d7d05: Add `agc code`, initial task and prompt-file support, project instructions, and local read-only mode for the VS Code coding workspace. Harden local path boundaries and approval defaults, preserve the original agent when resuming, and stop changing Git hooks at chat startup.

### Patch Changes

- Updated dependencies [10586e7]
- Updated dependencies [bec3bf6]
- Updated dependencies [01a4cf3]
  - @agent-commons/sdk@0.7.0

## 0.5.0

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

### Patch Changes

- Updated dependencies [cf61455]
- Updated dependencies [cea5317]
- Updated dependencies [abb33df]
  - @agent-commons/sdk@0.6.0

## 0.4.0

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

### Patch Changes

- Updated dependencies [a22e9dc]
- Updated dependencies [94c1e85]
- Updated dependencies [4f02f4c]
- Updated dependencies [8c43cb9]
- Updated dependencies [4506380]
  - @agent-commons/sdk@0.5.0

## 0.3.0

### Minor Changes

- 23bc28a: Add OAuth connection management: `client.oauth` namespace in the SDK
  (listProviders, listConnections, connect, refresh, test, revoke) and a new
  `agc connections` command (list, providers, connect, test, revoke) so users
  can connect and inspect the accounts (Google Workspace, GitHub, Slack, …)
  their agents act with.

### Patch Changes

- Updated dependencies [23bc28a]
  - @agent-commons/sdk@0.4.0

## 0.2.4

### Patch Changes

- Updated dependencies [4f65bc0]
  - @agent-commons/sdk@0.3.0

## 0.2.3

### Patch Changes

- Updated dependencies
  - @agent-commons/sdk@0.2.3

## 0.2.2

### Patch Changes

- Updated dependencies
  - @agent-commons/sdk@0.2.2

## 0.2.1

### Patch Changes

- Auto patch release
- Updated dependencies
  - @agent-commons/sdk@0.2.1

## 0.2.0

### Minor Changes

- fb271d2: Make autonomous execution the default for local agent work, add caller-defined CLI tool catalogs to the SDK, fix local `--no-stream` runs so tool results can complete, and expand provider configuration for OpenRouter, xAI, Ollama, and custom OpenAI-compatible endpoints.

### Patch Changes

- Updated dependencies [fb271d2]
  - @agent-commons/sdk@0.2.0

## 0.1.18

### Patch Changes

- Auto patch release

## 0.1.17

### Patch Changes

- Auto patch release
- Updated dependencies
  - @agent-commons/sdk@0.1.13

## 0.1.16

### Patch Changes

- Auto patch release

## 0.1.14

### Patch Changes

- Auto patch release

## 0.1.13

### Patch Changes

- Auto patch release

## 0.1.12

### Patch Changes

- Auto patch release
- Updated dependencies
  - @agent-commons/sdk@0.1.12

## 0.1.11

### Patch Changes

- Auto patch release
- Updated dependencies
  - @agent-commons/sdk@0.1.11

## 0.1.10

### Patch Changes

- Auto patch release
- Updated dependencies
  - @agent-commons/sdk@0.1.10

## 0.1.9

### Patch Changes

- Auto patch release
- Updated dependencies
  - @agent-commons/sdk@0.1.9

## 0.1.7

### Patch Changes

- Auto patch release
- Updated dependencies
  - @agent-commons/sdk@0.1.7

## 0.1.6

### Patch Changes

- Auto patch release
- Updated dependencies
  - @agent-commons/sdk@0.1.6

## 0.1.5

### Patch Changes

- Auto patch release
- Updated dependencies
  - @agent-commons/sdk@0.1.5

## 0.1.4

### Patch Changes

- Auto patch release
- Updated dependencies
  - @agent-commons/sdk@0.1.4

## 0.1.3

### Patch Changes

- c65aa7e: Auto patch release
- Updated dependencies [c65aa7e]
  - @agent-commons/sdk@0.1.3

## 0.1.2

### Patch Changes

- 8840459: Automated patch release.
- Updated dependencies [8840459]
  - @agent-commons/sdk@0.1.2

## 0.1.2

### Patch Changes

- Automated patch release.
- Updated dependencies
  - @agent-commons/sdk@0.1.2

## 0.1.1

### Patch Changes

- Automated patch release.
- Updated dependencies
  - @agent-commons/sdk@0.1.1
