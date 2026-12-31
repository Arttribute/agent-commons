// app/api/oauth/[...path]/route.ts
import { NextResponse } from 'next/server';
import { backendAuthHeaders } from '@/lib/api-headers';
import { getCurrentCommonsUser, requireCurrentCommonsUser } from '@/lib/current-user';

const baseUrl =
  process.env.NEST_API_BASE_URL ||
  process.env.NEXT_PUBLIC_NEST_API_BASE_URL ||
  process.env.AGENT_COMMONS_API_URL ||
  process.env.NEXT_PUBLIC_AGENT_COMMONS_API_URL;

function requireBaseUrl() {
  if (!baseUrl) {
    throw new Error('Agent Commons API base URL is not configured');
  }
  return baseUrl.replace(/\/$/, '');
}

function logOAuthProxyError(method: string, _error: unknown) {
  console.error(`OAuth ${method} request failed`);
}

function validPath(method: string, segments: string[]) {
  if (segments.some((segment) => !/^[a-z0-9_-]+$/i.test(segment))) return false;
  const path = segments.join('/');
  if (path === 'workspace-permissions') return method === 'GET' || method === 'PUT';
  if (method === 'GET') return /^(providers(\/[^/]+)?|callback\/[^/]+|connections(\/[^/]+(\/test)?)?)$/.test(path);
  if (method === 'POST') return path === 'connect' || /^connections\/[^/]+\/refresh$/.test(path);
  return /^connections\/[^/]+$/.test(path);
}

/**
 * Catch-all OAuth API proxy
 * Forwards all requests to /api/oauth/* to the NestJS backend at /v1/oauth/*
 */

/**
 * GET /api/oauth/[...path]
 * Handles:
 * - GET /api/oauth/providers - List providers
 * - GET /api/oauth/providers/:providerKey - Get provider details
 * - GET /api/oauth/connections - List user's connections
 * - GET /api/oauth/connections/:connectionId - Get connection details
 * - GET /api/oauth/connections/:connectionId/test - Test connection
 * - GET /api/oauth/callback/:providerKey - OAuth callback
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ path: string[] }> }
) {
  try {
    const { path: pathArray } = await params;
    if (!validPath(request.method, pathArray)) return NextResponse.json({ error: 'Unknown route' }, { status: 404 });
    const path = pathArray.join('/');
    const { searchParams } = new URL(request.url);
    const serviceAllowed = path.startsWith('providers') || path.startsWith('callback/');
    const user = await getCurrentCommonsUser();
    if (!serviceAllowed && !user) return NextResponse.json({ error: 'Sign in required' }, { status: 401 });

    // Build query string
    const forwardedParams = new URLSearchParams(searchParams);
    if (path === 'connections' && user?.userId) {
      forwardedParams.set('ownerId', user.userId);
      forwardedParams.set('ownerType', 'user');
    }
    const queryString = forwardedParams.toString();
    const apiBaseUrl = requireBaseUrl();
    const url = queryString
      ? `${apiBaseUrl}/v1/oauth/${path}?${queryString}`
      : `${apiBaseUrl}/v1/oauth/${path}`;

    // Forward headers from the original request
    const headers: Record<string, string> = {
      ...(await backendAuthHeaders({ allowServiceKey: serviceAllowed })),
      'Content-Type': 'application/json',
    };

    // Copy important headers
    if (user?.userId) {
      headers['x-initiator'] = user.userId;
    }

    const res = await fetch(url, {
      method: 'GET',
      headers,
      cache: 'no-store',
      redirect: 'manual',
    });

    // Handle redirect responses (from OAuth callback)
    if (res.status === 302 || res.status === 301) {
      const location = res.headers.get('location');
      if (location) {
        const target = new URL(location, request.url);
        if (target.origin !== new URL(request.url).origin || !['/oauth/error', '/oauth/success'].includes(target.pathname)) {
          throw new Error('Unexpected OAuth redirect');
        }
        const result = NextResponse.redirect(target);
        result.headers.set('Referrer-Policy', 'no-referrer');
        result.headers.set('Cache-Control', 'no-store');
        return result;
      }
    }

    const data = await res.json();
    return NextResponse.json(data, { status: res.status, headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error: unknown) {
    logOAuthProxyError('GET', error);
    return NextResponse.json({ error: 'OAuth request failed.' }, { status: 500 });
  }
}

/**
 * POST /api/oauth/[...path]
 * Handles:
 * - POST /api/oauth/connect - Initiate OAuth flow
 * - POST /api/oauth/connections/:connectionId/refresh - Refresh token
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ path: string[] }> }
) {
  try {
    const { path: pathArray } = await params;
    if (!validPath(request.method, pathArray)) return NextResponse.json({ error: 'Unknown route' }, { status: 404 });
    const path = pathArray.join('/');
    const body = await request.json();
    const { user, response } = await requireCurrentCommonsUser();
    if (!user) return response;

    const apiBaseUrl = requireBaseUrl();
    const url = `${apiBaseUrl}/v1/oauth/${path}`;

    // Forward headers from the original request
    const headers: Record<string, string> = {
      ...(await backendAuthHeaders()),
      'Content-Type': 'application/json',
    };

    headers['x-initiator'] = user.userId;

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...body, ownerId: user.userId, ownerType: 'user' }),
    });

    if (!res.ok) {
      const errData = await res.json();
      return NextResponse.json(errData, { status: res.status });
    }

    const data = await res.json();
    return NextResponse.json(data, { status: res.status, headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error: unknown) {
    logOAuthProxyError('POST', error);
    return NextResponse.json({ error: 'OAuth request failed.' }, { status: 500 });
  }
}

/**
 * PUT /api/oauth/[...path]
 * Handles:
 * - PUT /api/oauth/connections/:connectionId - Update connection metadata
 */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ path: string[] }> }
) {
  try {
    const { path: pathArray } = await params;
    if (!validPath(request.method, pathArray)) return NextResponse.json({ error: 'Unknown route' }, { status: 404 });
    const path = pathArray.join('/');
    if (path === 'workspace-permissions' && (!request.headers.get('content-type')?.startsWith('application/json') ||
        request.headers.get('sec-fetch-site') === 'cross-site')) {
      return NextResponse.json({ error: 'Open Tools to update access.' }, { status: 403 });
    }
    const body = await request.json();
    const { user, response } = await requireCurrentCommonsUser();
    if (!user) return response;

    const apiBaseUrl = requireBaseUrl();
    const url = `${apiBaseUrl}/v1/oauth/${path}`;

    // Forward headers from the original request
    const headers: Record<string, string> = {
      ...(await backendAuthHeaders()),
      'Content-Type': 'application/json',
    };

    // Copy important headers
    headers['x-initiator'] = user.userId;

    const res = await fetch(url, {
      method: 'PUT',
      headers,
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errData = await res.json();
      return NextResponse.json(errData, { status: res.status });
    }

    const data = await res.json();
    return NextResponse.json(data, { status: res.status, headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error: unknown) {
    logOAuthProxyError('PUT', error);
    return NextResponse.json({ error: 'OAuth request failed.' }, { status: 500 });
  }
}

/**
 * DELETE /api/oauth/[...path]
 * Handles:
 * - DELETE /api/oauth/connections/:connectionId - Revoke connection
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ path: string[] }> }
) {
  try {
    const { path: pathArray } = await params;
    if (!validPath(request.method, pathArray)) return NextResponse.json({ error: 'Unknown route' }, { status: 404 });
    const path = pathArray.join('/');
    const { user, response } = await requireCurrentCommonsUser();
    if (!user) return response;

    const apiBaseUrl = requireBaseUrl();
    const url = `${apiBaseUrl}/v1/oauth/${path}`;

    // Forward headers from the original request
    const headers: Record<string, string> = {
      ...(await backendAuthHeaders()),
      'Content-Type': 'application/json',
    };

    // Copy important headers
    headers['x-initiator'] = user.userId;

    const res = await fetch(url, {
      method: 'DELETE',
      headers,
    });

    if (!res.ok) {
      const errData = await res.json();
      return NextResponse.json(errData, { status: res.status });
    }

    const data = await res.json();
    return NextResponse.json(data, { status: res.status, headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error: unknown) {
    logOAuthProxyError('DELETE', error);
    return NextResponse.json({ error: 'OAuth request failed.' }, { status: 500 });
  }
}
