import { markdownOf, outline } from '@/lib/markdown';
import { SITE } from '@/lib/site';

export const revalidate = 600;

/** The whole documentation in one file. */
export async function GET() {
  const pages = outline().flatMap((group) => group.pages);
  const all = await Promise.all(pages.map(async (page) => `${await markdownOf(page)}\nSource: ${SITE}${page.url}\n`));
  return new Response(all.join('\n---\n\n'), { headers: { 'content-type': 'text/plain; charset=utf-8', 'access-control-allow-origin': '*' } });
}
