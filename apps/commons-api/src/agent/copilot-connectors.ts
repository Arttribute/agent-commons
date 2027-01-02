import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type { DatabaseService } from '~/modules/database';
import { agentApproval, hasToolScopes, isPlatformConnector, pendingWorkspaceScopes } from '~/oauth/connector-policy';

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

// A linked Google identity may only have profile access. Describe each
// action using the same checks as the private review path, without reading
// a message, returning account details or attempting to authorize anything.
async function gmailAccess(db: DatabaseService, owner: string, agentId: string | undefined, grants: string[] | null) {
  const provider = 'google_workspace';
  const read = 'https://www.googleapis.com/auth/gmail.readonly';
  const send = 'https://www.googleapis.com/auth/gmail.send';
  const pending = pendingWorkspaceScopes(provider, [read, send]);
  const blocked = grants && pending.length < 2
    ? await db.execute<{ scope: string }>(sql`select scope from workspace_permission
        where owner_id = ${owner} and enabled = false and scope in (${read}, ${send})`)
    : [];
  const disabled = blocked.map(row => row.scope);
  const assigned = agentId && grants && pending.length < 2
    ? await db.query.agentTool.findMany({
        where: t => and(eq(t.agentId, agentId), eq(t.isEnabled, true)),
        columns: { isEnabled: true, approvalMode: true },
        with: { tool: { columns: { name: true, ownerType: true, visibility: true, apiSpec: true } } },
      })
    : [];
  function permission(scope: string, name: string) {
    if (pending.includes(scope)) return 'awaiting Google verification';
    if (!grants) return 'connect Google first';
    if (disabled.includes(scope)) return 'turned off in Account access';
    if (!hasToolScopes(grants, [scope], disabled)) return 'Google permission required';
    if (!agentId) return 'account permission granted, agent approval unknown';
    const available = assigned.some(row => {
      const tool = row.tool;
      const spec = tool?.apiSpec;
      return tool?.name === name && isPlatformConnector(tool) && spec?.oauthProviderKey === provider &&
        spec.oauthScopes?.includes(scope) && hasToolScopes(grants, spec.oauthScopes, disabled) &&
        !pendingWorkspaceScopes(provider, spec.oauthScopes).length && agentApproval(row, spec) === 'request';
    });
    return available ? 'requires private approval for each request' : 'not enabled for this agent';
  }
  return {
    search: permission(read, 'google_gmail_search_messages'),
    read: permission(read, 'google_gmail_get_message'),
    send: permission(send, 'google_gmail_send_message'),
  };
}

type SetupResult = {
  connectorSetup: { catalogId: string; agentId?: string };
  studioUrl: string;
  message: string;
  setupAvailable: boolean;
  accountLinked?: boolean;
  pendingPermissions?: string[];
  gmailAccess?: Awaited<ReturnType<typeof gmailAccess>>;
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
  const connection: { status: string | null; scopes?: string[] | null } | undefined =
    !account ? undefined : await db.query.oauthConnection.findFirst({
      where: c => and(eq(c.providerId, provider.providerId), eq(c.ownerId, account),
        eq(c.ownerType, agentProfile ? 'agent' : 'user'), eq(c.status, 'active')),
      columns: { status: true, ...(connector === 'gmail' && { scopes: true }) },
    });
  const groups = (provider.scopes ?? {}) as Record<string, string[]>;
  return {
    ...setup, setupAvailable: true, accountLinked: account ? !!connection : undefined,
    ...(connector === 'gmail' && {
      gmailAccess: await gmailAccess(db, ownerId, targetAgentId, connection ? connection.scopes ?? [] : null),
      message: 'Report only the requested Gmail actions from gmailAccess. Inbox summaries need search and read. Each use requires private review. Never promise automatic summaries or treat a linked account as consent. No changes made.',
    }),
    ...(key === 'google_workspace' && {
      pendingPermissions: pendingWorkspaceScopes(key, Object.values(groups).flat()),
    }),
  };
}
