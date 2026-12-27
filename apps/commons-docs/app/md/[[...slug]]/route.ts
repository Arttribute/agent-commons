import { markdownOf } from '@/lib/markdown';
import { source } from '@/lib/source';

export const revalidate = 600;

/** Any page as Markdown. /docs/quickstart.md is served from here. */
export async function GET(_: Request, { params }: { params: Promise<{ slug?: string[] }> }) {
  const { slug = [] } = await params;
  const page = source.getPage(slug.length === 1 && slug[0] === 'index' ? [] : slug);
  if (!page) return new Response('There is no such page. See https://docs.agentcommons.io/llms.txt\n', { status: 404, headers });
  return new Response(await markdownOf(page), { headers });
}
const headers = { 'content-type': 'text/markdown; charset=utf-8', 'access-control-allow-origin': '*' };

export const generateStaticParams = () => source.getPages().map((page) => ({ slug: page.slugs.length ? page.slugs : ['index'] }));
