import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { DatabaseService } from '~/modules/database';
import { pendingWorkspaceScopes } from '~/oauth/connector-policy';

// Only catalog identifiers can cross the chat boundary. The client resolves the
// actual destination and credential form from its own authenticated catalog.
const connectors = {
  higgsfield: ['media:higgsfield', ''],
  otter: ['meeting:otter', ''],
  fireflies: ['meeting:fireflies', ''],
  granola: ['meeting:granola', ''],
  tldv: ['meeting:tldv', ''],
  recall: ['meeting:recall', ''],
  gmail: ['google:gmail', 'google_workspace'],
  drive: ['google:drive', 'google_workspace'],
  meet: ['google:meet', 'google_workspace'],
  zoom: ['oauth:zoom', 'zoom'],
  teams: ['oauth:teams', 'teams'],
  calendar: ['google:calendar', 'google_workspace'],
  sheets: ['google:sheets', 'google_workspace'],
  github: ['oauth:github', 'github'],
  slack: ['oauth:slack', 'slack'],
  slack_channel: ['channel:slack', ''],
  discord: ['channel:discord', ''],
  hubspot: ['oauth:hubspot-mcp', 'hubspot_mcp'],
  hubspot_crm: ['oauth:hubspot', 'hubspot'],
  canva: ['oauth:canva', 'canva'],
  instagram: ['oauth:instagram', 'instagram'],
  x: ['oauth:x', 'x'],
  linear: ['mcp:linear', ''],
  deepwiki: ['mcp:deepwiki', ''],
  aws_knowledge: ['mcp:aws-knowledge', ''],
  microsoft_learn: ['mcp:microsoft-learn', ''],
  cloudflare_docs: ['mcp:cloudflare-docs', ''],
} as const;

export type SetupConnector = keyof typeof connectors;

type SetupResult = {
  connectorSetup: { catalogId: string; agentId?: string };
  studioUrl: string;
  message: string;
  setupAvailable: boolean;
  accountLinked?: boolean;
  pendingPermissions?: string[];
};

export async function prepareConnectorSetup(db: DatabaseService, ownerId: string, connector: SetupConnector, targetAgentId?: string): Promise<SetupResult> {
  if (typeof connector !== 'string' || !Object.hasOwn(connectors, connector)) {
    throw new BadRequestException('Choose an Agent Commons connector.');
  }
  const [catalogId, key] = connectors[connector];
  if (targetAgentId !== undefined) {
    if (typeof targetAgentId !== 'string' || !/^[a-f0-9-]{36}$/i.test(targetAgentId)) throw new BadRequestException('Select an agent.');
    const target = await db.query.agent.findFirst({
      where: t => eq(t.agentId, targetAgentId), columns: { ownerUserId: true, owner: true },
    });
    if (!ownerId || (target?.ownerUserId || target?.owner) !== ownerId) {
      throw new ForbiddenException('Choose an agent you own.');
    }
  }
  const setup = {
    connectorSetup: { catalogId, agentId: targetAgentId },
    studioUrl: targetAgentId
      ? `/studio/agents/${targetAgentId}?section=tools&app=${encodeURIComponent(catalogId)}`
      : `/studio/tools?app=${encodeURIComponent(catalogId)}`,
    message: 'Use the setup card to review permissions and connect. No changes have been made. Never enter credentials in chat.',
  };
  if (!key) return { ...setup, setupAvailable: true };
  const provider = await db.query.oauthProvider.findFirst({
    where: p => and(eq(p.providerKey, key), eq(p.isPlatform, true)),
    columns: { providerId: true, isActive: true, scopes: true },
  });
  if (!provider?.isActive) {
    if (connector === 'slack' || connector === 'hubspot_crm') {
      const alternative = await prepareConnectorSetup(db, ownerId, connector === 'slack' ? 'slack_channel' : 'hubspot', targetAgentId);
      if (alternative.setupAvailable) return {
        ...alternative,
        message: connector === 'slack'
          ? 'Workspace OAuth is unavailable. Offer the Slack channel form for one webhook destination. No channel listing. Never request the webhook in chat.'
          : 'Native CRM is unavailable. Offer the official HubSpot MCP connector. Permissions follow the HubSpot grant.',
      };
    }
    return { ...setup, setupAvailable: false, message: 'Provider access is not enabled. No permission or secret is needed from the user yet.' };
  }
  const agentProfile = key === 'instagram' || key === 'x';
  const account = agentProfile ? targetAgentId : ownerId;
  const connection = account && await db.query.oauthConnection.findFirst({
    where: c => and(eq(c.providerId, provider.providerId), eq(c.ownerId, account),
      eq(c.ownerType, agentProfile ? 'agent' : 'user'), eq(c.status, 'active')),
    columns: { status: true },
  });
  const groups = (provider.scopes ?? {}) as Record<string, string[]>;
  return {
    ...setup, setupAvailable: true, accountLinked: account ? !!connection : undefined,
    ...(key === 'google_workspace' && {
      pendingPermissions: pendingWorkspaceScopes(key, Object.values(groups).flat()),
    }),
  };
}
