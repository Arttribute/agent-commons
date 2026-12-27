# `@agent-commons/cli`

The official command-line interface for Agent Commons. Build, run, inspect, and
operate agents without leaving the terminal.

```text
        ◇
    ╭───┴────────────────────────────────╮
    │  AGENT COMMONS  //  CLI            │
    ╰────────────────────────────────────╯
       Build · run · connect · collaborate
```

## Install

Install globally:

```bash
npm install --global @agent-commons/cli
```

Or run without installing:

```bash
npx @agent-commons/cli --help
```

The executable is `agc`. Node.js 18 or newer is required.

## Set up a project

```bash
agc init
```

It signs you in, picks or creates a project, saves a key to your env file as
`AGENT_COMMONS_API_KEY` and makes a test call. The key is never printed, and it
is safe to run again. Use `--access app|models|agents|read` to choose what the
key may do, and `--yes --json` in scripts.

## Work with an AI assistant

```bash
claude mcp add agent-commons -- npx -y @agent-commons/cli mcp serve
```

`agc mcp serve` is an MCP server on standard input and output. It works with any
MCP client. An assistant can read the docs, list models and prices, set up a
project and read its requests. You approve the sign-in in your browser, and the
assistant never sees the key.

## Sign in

```bash
agc login
```

The CLI opens Commons Identity in your browser and displays a one-time device
code. Approve it with your existing Commons account; your password never enters
the terminal.

Credentials are stored in `~/.agc/config.json` with user-only file permissions.
Short-lived API access tokens are refreshed from the Commons account session.

Verify the active account:

```bash
agc whoami
```

Sign out:

```bash
agc logout
```

For CI or other non-interactive automation, use a project-scoped developer key:

```bash
agc login --api-key "$AGENT_COMMONS_API_KEY"
```

Interactive CLI use should prefer account sign-in. API keys are designed for
SDKs, servers, CI, and automation.

## Command center

Run `agc` with no arguments to open the interactive command center:

```bash
agc
```

It guides first-time sign-in, lets you select an agent, and provides shortcuts
to the main platform areas.

## Coding workspace

Run `agc code "your task"` inside a project for a local coding session. The
`agc chat` command remains available. Use `--read-only` to deny local edits and
commands, or `--no-local` to disable local tools. A root `AGENTS.md` is included
as project instructions. Resume with `agc code --resume SESSION_ID`.

The [VS Code extension](../commons-vscode/README.md) bundles this runtime and adds
a sidebar, agent/session pickers, and editor context actions. Install its public
VSIX from the repository releases.

Local file tools reject paths outside the project, including symlink escapes.
Approved commands run with your OS permissions; they are not sandboxed. Blank
approval answers deny the operation. `y` / `n` apply once; `A` / `N` cache that
operation type's permission for the session.

## Everyday commands

```bash
# Agents
agc agents list
agc agents create --name "Researcher" --instructions "Research carefully"
agc agents runtime status agt_...

# Run and chat
agc run --agent agt_... "Summarize this week"
agc run --agent agt_... --file ./report.pdf "Summarize the attached report with page references"
agc run --agent agt_... --attach <library-file-id> "Compare this with our earlier report"
agc chat --agent agt_...

# Sessions and tasks
agc sessions list
agc sessions rename ses_... "Launch research"
agc task list

# Workflows
agc workflow list
agc workflow run wfl_... --input '{"topic":"agents"}'

# Persistent agent computer
agc computer status --agent agt_...
agc computer wake --agent agt_...
agc computer exec --agent agt_... pnpm test

# Platform resources
agc library list
agc library upload ./brief.pdf --agent agt_...
agc projects list --agent agt_...
agc connections list
agc mcp list
agc skills list
agc memory stats --agent agt_...
agc logs list --agent agt_...
```

Most list and detail commands support `--json` for scripts and pipelines.

## Models, requests and people

```bash
# Every model with its price
agc models
agc models --kind image

# What your app is doing
agc requests --status error --since 60
agc requests --follow
agc requests stats --range 7d

# Workspaces and the people in them
agc workspaces invite ana@example.com --role member --workspace wsp_...
agc workspaces members --workspace wsp_...
```

`agc requests` uses the project of the current folder unless you pass
`--project`.

## Developer projects and API keys

Developer keys are project-scoped `csk_*` credentials. Projects isolate
environments, scopes, usage, and revocation.

```bash
# List projects and supported scopes
agc keys projects list
agc keys scopes

# Create a development project
agc keys projects create \
  --name "Local development" \
  --environment development

# Create a least-privilege key
agc keys create \
  --name "Nightly agent run" \
  --project prj_... \
  --scopes agents:read,agents:run \
  --expires 2027-01-01T00:00:00Z

# Inspect, replace and revoke
agc keys list --project prj_...
agc keys rotate key_...
agc keys revoke key_...
```

The plaintext key is shown once. Store it in a secret manager or protected
environment variable.

## Connected accounts

Agents use Commons-managed OAuth connections instead of copied third-party
tokens:

```bash
agc connections providers
agc connections connect github
agc connections list
agc connections test conn_...
agc connections refresh conn_...
agc connections revoke conn_...
```

## Local tools

`agc run` and `agc chat` can expose approved local terminal, file, and Git
operations to an agent. Use the relevant local-tool flags shown by
`agc run --help` and review the requested scope before enabling write or
execution access.

`agc run --file` uploads and attaches up to ten files, each at most 25 MB.
Use `--attach` to reuse a Library file without uploading it again. Both flags
can be repeated; attached files remain available in the session.

## Configuration and environment variables

```bash
agc config get
agc config set defaultAgentId agt_...
```

| Variable | Purpose |
| --- | --- |
| `AGC_API_URL` | Override the Agent Commons API origin |
| `AGC_API_KEY` | Project API key for non-interactive use |
| `AGC_AGENT_ID` | Default agent ID |
| `AGC_INITIATOR` | Optional delegated principal |
| `COMMONS_IDENTITY_URL` | Override the Commons Identity origin |
| `COMMONS_ACCESS_TOKEN` | Supply an existing short-lived access token |

Environment variables override the local configuration file and are not copied
into it when preferences are updated.

## Security

- Prefer `agc login` on developer machines.
- Use project-scoped keys for CI and servers.
- Keep production and development keys in different projects.
- Grant only the required scopes and set an expiration where practical.
- Run `agc logout` before sharing or decommissioning a machine.

## Help and links

```bash
agc --help
agc <command> --help
```

- [Documentation](https://docs.agentcommons.io)
- [Agent Commons](https://www.agentcommons.io)
- [GitHub](https://github.com/Arttribute/agent-commons)
- [Issues](https://github.com/Arttribute/agent-commons/issues)

## License

MIT
