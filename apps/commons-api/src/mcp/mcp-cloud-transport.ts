import { BadRequestException } from '@nestjs/common';

/** User-configured programs belong in account-owned runtimes, never the API. */
export function requireCloudMcpTransport(type: string) {
  if (!['sse', 'http', 'streamable-http'].includes(type)) {
    throw new BadRequestException(
      'Cloud MCP connections need a remote HTTP or SSE endpoint. Run command-based servers on your own computer or an account-owned agent computer, and connect their HTTP endpoint.',
    );
  }
}

export function cloudMcpUrl(input: unknown) {
  const url = typeof input === 'string' && URL.canParse(input) ? new URL(input) : null;
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new BadRequestException('Use an HTTPS endpoint without credentials, query parameters or fragments. Enter a token separately.');
  }
  return url;
}
