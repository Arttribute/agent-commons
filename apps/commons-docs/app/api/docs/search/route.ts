import { search } from '@/lib/search';

/** Search for programs and assistants: GET /api/docs/search?q=stream+a+reply */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get('q')?.slice(0, 200) ?? '';
  if (!query.trim())
    return Response.json({ error: 'Add a question, such as ?q=stream a reply' }, { status: 400, headers: open });
  return Response.json({ query, results: await search(query) }, { headers: open });
}
const open = { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=60, s-maxage=600' };
