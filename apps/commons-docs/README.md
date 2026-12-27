# Agent Commons docs

The site at [docs.agentcommons.io](https://docs.agentcommons.io), built with Next.js and Fumadocs.

```bash
pnpm install          # from the repo root
pnpm dev --port 3200  # from this folder
```

Pages are in `content/docs`. The sidebar order is in `content/docs/meta.json`.

| Address | Made by |
|---|---|
| `/docs/…` | `app/docs` |
| `/docs/….md` | `app/md` and `lib/markdown.ts` |
| `/llms.txt`, `/llms-full.txt` | `app/llms.txt`, `app/llms-full.txt` |
| `/openapi.json` | `lib/openapi.ts` |
| `/api/docs/search`, `/mcp` | `lib/search.ts`, `app/mcp` |

Model tables (`<ModelTable kind="image" />`) read `GET /v1/catalog`. Set
`COMMONS_API_URL` to use another API. Run `node --test scripts/*.test.mjs` to
check links and code after you change a page.
