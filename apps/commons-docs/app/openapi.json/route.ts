import { openapi } from '@/lib/openapi';

export const dynamic = 'force-static';
export const GET = () => Response.json(openapi, { headers: { 'access-control-allow-origin': '*' } });
