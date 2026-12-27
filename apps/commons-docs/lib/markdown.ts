import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { models, table, type Kind } from './catalog';
import { SITE } from './site';
import { source } from './source';

type Page = NonNullable<ReturnType<typeof source.getPage>>;

/** The address of a page as plain Markdown. */
export const markdownUrl = (url: string) => `${url === '/docs' ? '/docs/index' : url}.md`;

function dedent(text: string) {
  const lines = text.replace(/^\s*\n/, '').replace(/\s+$/, '').split('\n');
  const by = Math.min(...lines.filter((line) => line.trim()).map((line) => line.search(/\S/)));
  return lines.map((line) => line.slice(Number.isFinite(by) ? by : 0)).join('\n');
}
const attributes = (text: string) =>
  Object.fromEntries([...text.matchAll(/(\w+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));

/** Finds a component wherever it is, and swaps it for what it means. */
function swap(text: string, name: string, write: (props: Record<string, string>, body: string, index: number) => string) {
  let index = 0;
  return text.replace(
    new RegExp(`^[ \\t]*<${name}(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</${name}>)`, 'gm'),
    (_, props = '', body = '') => write(attributes(props), dedent(body), (index += 1)),
  );
}

/** A docs page as Markdown that reads well without our components. */
export async function markdownOf(page: Page): Promise<string> {
  const raw = await readFile(path.join(process.cwd(), 'content/docs', page.file.path), 'utf-8');
  let text = raw.replace(/^---\n[\s\S]*?\n---\n/, '');

  text = swap(text, 'Steps', (_, body) =>
    swap(body, 'Step', (__, step, index) => `${step.replace(/^(\*\*|#+ )?/, (mark) => `${mark}${index}. `)}\n`));
  text = swap(text, 'Tab', ({ value }, body) => `### ${value}\n\n${body}\n`);
  text = swap(text, 'Accordion', ({ title }, body) => `### ${title}\n\n${body}\n`);
  text = text.replace(/^[ \t]*<\/?(?:Tabs|Accordions|Cards)\b[^>]*>[ \t]*\n?/gm, '');
  text = swap(text, 'Card', ({ title, href, description }) => `- [${title}](${href}): ${description}`);
  text = swap(text, 'Callout', (_, body) => body.split('\n').map((line) => `> ${line}`.trimEnd()).join('\n'));
  text = swap(text, 'Endpoint', ({ method, path: route }, body) => `\`${method === 'SSE' ? 'POST' : method} ${route}\` ${body}`);

  if (text.includes('<ModelTable')) {
    const list = await models();
    text = swap(text, 'ModelTable', ({ kind }) => {
      const { head, rows } = table(list, kind as Kind);
      if (!rows.length) return 'See https://www.agentcommons.io/models for the current list.';
      return [head, head.map(() => '---'), ...rows.map(([name, id, ...rest]) => [name, `\`${id}\``, ...rest])]
        .map((row) => `| ${row.join(' | ')} |`).join('\n');
    });
  }
  // Links lead to the Markdown version of a page, so a reader can keep going.
  text = text.replace(/\]\((\/docs[^)#\s]*)(#[^)\s]*)?\)/g, (_, url, hash = '') => `](${SITE}${markdownUrl(url)}${hash})`);
  return `# ${page.data.title}\n\n${page.data.description ?? ''}\n\n${text.replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

/** Every page in the order of the sidebar, grouped under its headings. */
export function outline(): { title: string; pages: Page[] }[] {
  const groups: { title: string; pages: Page[] }[] = [{ title: 'Start here', pages: [] }];
  const byUrl = new Map(source.getPages().map((page) => [page.url, page]));
  const walk = (nodes: typeof source.pageTree.children) => {
    for (const node of nodes) {
      if (node.type === 'separator') groups.push({ title: String(node.name), pages: [] });
      else if (node.type === 'page') {
        const page = byUrl.get(node.url);
        if (page) {
          groups.at(-1)!.pages.push(page);
          byUrl.delete(node.url);
        }
      } else {
        if (node.index) walk([node.index]);
        walk(node.children);
      }
    }
  };
  walk(source.pageTree.children);
  if (byUrl.size) groups.push({ title: 'More', pages: [...byUrl.values()] });
  return groups.filter((group) => group.pages.length);
}
