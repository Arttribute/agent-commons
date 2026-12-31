import { safeFetch } from '~/utils/safe-fetch';

// Bound decoded bytes, including chunked responses. Do not follow redirects with credentials.
export async function providerJson(url: string, headers: Record<string, string>, body?: object, maxBytes = 8_000_000) {
  const response = await safeFetch(url, {
    method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(20_000),
    headers: { ...headers, Accept: 'application/json', ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  const bytes = await providerBytes(response, maxBytes);
  return bytes.length ? JSON.parse(bytes.toString('utf8')) : {};
}

export async function providerBytes(response: Response, maxBytes: number) {
  if (!response.ok || Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel();
    throw new Error('Provider unavailable');
  }
  if (!response.body || response.status === 204) return Buffer.alloc(0);
  const reader = response.body.getReader();
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new Error('Response too large');
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  return Buffer.concat(chunks, size);
}
