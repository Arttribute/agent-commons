import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { isIP } from 'node:net';

export const networks = {
  instagram: { label: 'Instagram', action: 'instagram_publish_photo', scopes: ['instagram_business_basic', 'instagram_business_content_publish'] },
  x: { label: 'X', action: 'x_publish_update', scopes: ['tweet.read', 'tweet.write', 'users.read', 'offline.access'] },
} as const;
export type Network = keyof typeof networks;
export function network(value: string): Network {
  if (value === 'instagram' || value === 'x') return value;
  throw new BadRequestException('Choose Instagram or X.');
}

export const aiDisclosure = 'AI agent · ';
export function socialDraft(provider: Network, input: Record<string, unknown>) {
  if (!input || typeof input.text !== 'string' || !input.text.trim() ||
      Object.keys(input).some(k => k !== 'text' && !(provider === 'instagram' && k === 'imageUrl')) ||
      /[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(input.text)) {
    throw new BadRequestException('Provide plain post text.');
  }
  const text = aiDisclosure + input.text.trim();
  if (Array.from(text).length > (provider === 'x' ? 280 : 2200)) {
    throw new BadRequestException('Shorten the post to include the AI label.');
  }
  if (provider === 'x') return { text };
  // Only pass a public JPEG to Meta after review. Never fetch or preview an
  // untrusted URL in the owner’s browser or on the application server.
  const value = input.imageUrl;
  const url = typeof value === 'string' && value.length < 2048 && URL.canParse(value) ? new URL(value) : null;
  if (!url || url.protocol !== 'https:' || url.port || url.href !== value ||
      url.username || url.password || url.hash || url.search || /[?#]/.test(url.href) ||
      !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) || isIP(url.hostname) ||
      /\.(local|internal|localhost|lan|home)$/i.test(url.hostname) || !/\.jpe?g$/i.test(url.pathname)) {
    throw new BadRequestException('Use the public HTTPS address of a JPEG without credentials, query parameters or a fragment.');
  }
  return { text, imageUrl: url.href };
}

const graph = 'https://graph.instagram.com/v27.0';
async function call(url: string, token: string, body?: Record<string, string>) {
  try {
    const response = await fetch(url, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(12_000),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body && { body: JSON.stringify(body) }),
    });
    if (response.ok) return await response.json() as Record<string, any>;
  } catch { /* never expose provider payloads or connection details */ }
  throw new BadRequestException('The provider did not confirm the operation. Check the account before trying again.');
}

export async function verifySocialProfile(provider: Network, token: string, id: string, username: string) {
  const instagram = provider === 'instagram';
  const body = await call(instagram ? graph + '/me?fields=user_id,username,biography'
    : 'https://api.x.com/2/users/me?user.fields=description', token);
  const profile = instagram ? body : body?.data;
  if (!/^\d+$/.test(id) || String(instagram ? profile?.user_id : profile?.id) !== id ||
      !/^[\w.]{1,30}$/.test(username) || profile?.username !== username) {
    throw new ForbiddenException('Social profile changed. Reconnect this agent.');
  }
  const bio = instagram ? profile.biography : profile.description;
  if (typeof bio !== 'string' || !/^AI agent\b/i.test(bio.trim())) {
    throw new ForbiddenException('Start the public profile bio with “AI agent” and try again.');
  }
}

function postId(id: unknown) {
  if (typeof id !== 'string' || !/^\d+$/.test(id)) {
    throw new BadRequestException('No post ID was returned. Check the account before retrying.');
  }
  return id;
}

export async function sendSocialPost(provider: Network, token: string, id: string, username: string, args: Record<string, unknown>) {
  const draft = socialDraft(provider, args);
  await verifySocialProfile(provider, token, id, username);
  if (provider === 'x') {
    const response = await call('https://api.x.com/2/tweets', token, { text: draft.text });
    return { postId: postId(response.data?.id) };
  }
  const container = await call(`${graph}/${id}/media`, token, { image_url: draft.imageUrl!, caption: draft.text });
  const result = await call(`${graph}/${id}/media_publish`, token, { creation_id: postId(container.id) });
  return { postId: postId(result.id) };
}
