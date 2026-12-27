import { markdownUrl, outline } from '@/lib/markdown';
import { API, CONSOLE, SITE } from '@/lib/site';

export const revalidate = 600;

/** The map an assistant reads first: how to start, then every page. */
export function GET() {
  const pages = outline()
    .map(({ title, pages }) => `## ${title}\n\n${pages.map((page) => `- [${page.data.title}](${SITE}${markdownUrl(page.url)}): ${page.data.description ?? ''}`).join('\n')}`)
    .join('\n\n');
  const text = `# Agent Commons

> One API key for language models, images, video, voice, live calls, agents, agent computers and private file storage.

## Set up in one step

Run this in the project folder. A person approves once in their browser. The key is saved to an env file as AGENT_COMMONS_API_KEY and is never printed. It is safe to run again.

\`\`\`bash
npx -y @agent-commons/cli init --yes
\`\`\`

Things to know:

- Base URL: ${API}/v1. Send the key as \`Authorization: Bearer $AGENT_COMMONS_API_KEY\`.
- Chat uses the OpenAI format at \`/v1/chat/completions\`, so any OpenAI client works with a new base URL.
- For everything else in TypeScript, use \`npm install @agent-commons/sdk\`.
- Take model IDs and prices from ${API}/v1/catalog. It needs no key.
- Keep keys on a server. Never print a key, commit it or ask a person to paste it.
- To see why a call failed, run \`npx -y @agent-commons/cli requests --status error\`.

${pages}

## For programs

- [OpenAPI description](${SITE}/openapi.json): the endpoints a project key can call
- [Docs over MCP](${SITE}/mcp): search_docs, read_doc and list_models, with no sign-in
- [Search](${SITE}/api/docs/search?q=stream+a+reply): the same search as JSON
- [Everything in one file](${SITE}/llms-full.txt)
- [Developer console](${CONSOLE}): projects, keys, playgrounds, logs, usage and billing
`;
  return new Response(text, { headers: { 'content-type': 'text/plain; charset=utf-8', 'access-control-allow-origin': '*' } });
}
