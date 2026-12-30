import { BadRequestException } from '@nestjs/common';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

export const HUBSPOT_MCP_RESOURCE = 'https://mcp.hubspot.com';

// Read identity only from the confidential, PKCE-bound token exchange. Neither
// the browser nor an agent may supply a portal ID or a HubSpot user ID.
export function hubSpotMcpIdentity(payload: Record<string, unknown>) {
  const id = (value: unknown) => {
    if ((typeof value === 'number' && Number.isSafeInteger(value) && value > 0) ||
        (typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value))) return String(value);
    throw new BadRequestException('Could not verify the HubSpot account. Reconnect in Tools.');
  };
  const portal = id(payload.hub_id);
  return { id: `${portal}:${id(payload.user_id)}`, name: `HubSpot account ${portal}` };
}

export async function withHubSpotMcp<T>(token: string, execute: (client: Client) => Promise<T>) {
  const client = new Client({ name: 'agent-commons', version: '1.0.0' });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(HUBSPOT_MCP_RESOURCE), {
      requestInit: { redirect: 'error', headers: { Authorization: `Bearer ${token}` } },
    }), { timeout: 15_000 });
    return await execute(client);
  } finally {
    await client.close().catch(() => undefined);
  }
}

// HubSpot's resource server checks the grant. Require a successful protected
// request before saving credentials. No tools are executed or assigned here.
export async function verifyHubSpotMcpAccess(token: string) {
  try {
    return await withHubSpotMcp(token, async client => {
      const page = await client.listTools(undefined, { timeout: 15_000 });
      return Array.isArray(page.tools);
    });
  } catch {
    // SDK errors can include remote response bodies. Never log or forward them.
    return false;
  }
}
