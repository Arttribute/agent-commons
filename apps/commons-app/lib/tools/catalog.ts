import type { Tool } from "@/types/tool";
import type { McpServer } from "@/types/mcp";
import type { OAuthConnection, OAuthProvider } from "@/types/oauth";
import type { Workflow } from "@/types/workflow";

export interface CatalogAgent {
  agentId: string;
  name: string;
  persona?: string;
  description?: string;
  avatar?: string;
  [key: string]: any;
}

export type ToolCatalogCategory =
  | "google_workspace"
  | "oauth"
  | "mcp_api"
  | "system"
  | "custom"
  | "agents"
  | "workflows";

export type ToolConnectionMode =
  | "oauth"
  | "api_key"
  | "mcp"
  | "system"
  | "custom"
  | "agent"
  | "workflow";

export type ToolCatalogStatus =
  | "connected"
  | "available"
  | "needs_configuration"
  | "coming_soon";

export type WorkflowPaletteKind =
  | "tool"
  | "agent_processor"
  | "workflow"
  | "input"
  | "output"
  | "condition"
  | "transform"
  | "loop"
  | "human_approval";

export interface McpServerTemplate {
  meetingProvider?: "recall" | "fireflies" | "otter" | "granola" | "tldv";
  credential?: "linear" | "discord" | "slack";
  connectionType: "streamable-http" | "channel-webhook" | "meeting-api" | "higgsfield-api";
  url: string;
}

export interface ToolCatalogItem {
  id: string;
  name: string;
  displayName: string;
  description: string;
  category: ToolCatalogCategory;
  categoryLabel: string;
  connectionMode: ToolConnectionMode;
  status: ToolCatalogStatus;
  statusLabel: string;
  /** Existing deep links can open a working alternative without claiming an OAuth grant. */
  setupVia?: "channel:slack" | "oauth:hubspot-mcp";
  actionLabel: string;
  icon: string;
  tags: string[];
  verified?: boolean;
  sourceLabel?: string;
  documentationUrl?: string;
  authProviderKey?: string;
  oauthScopes?: string[];
  pendingScopes?: string[];
  supportsWorkspacePermissions?: boolean;
  /** Scopes actually granted on the live OAuth connection, when one exists */
  grantedScopes?: string[];
  disabledScopes?: string[];
  coveredScopes?: string[];
  oauthConnectionId?: string;
  connectUrl?: string;
  mcpTemplate?: McpServerTemplate;
  tool?: Tool;
  /**
   * Executable platform tools behind this catalog item (e.g. the google_gmail_*
   * tools behind the "Gmail" card). These are what get assigned per-agent.
   */
  tools?: Tool[];
  agent?: CatalogAgent;
  workflow?: Workflow;
  workflowNode?: {
    kind: WorkflowPaletteKind;
    nodeType: WorkflowPaletteKind;
    toolId?: string;
    toolName?: string;
    agentId?: string;
    workflowId?: string;
    schema?: any;
    config?: Record<string, any>;
  };
}

const GOOGLE_PROVIDER_ALIASES = ["google_workspace", "google", "google_oauth"];

function findProvider(
  providers: OAuthProvider[],
  keys: string[],
): OAuthProvider | undefined {
  return providers.find((provider) => keys.includes(provider.providerKey));
}

function hasConnection(
  connections: OAuthConnection[],
  keys: string[],
): boolean {
  // Only an *active* connection counts — a connection whose refresh failed
  // (status "error"/"expired") must not be presented as working.
  return connections.some(
    (connection) =>
      keys.includes(connection.providerKey) &&
      (connection.status ?? "active") === "active",
  );
}

function grantedScopesFor(
  connections: OAuthConnection[],
  keys: string[],
): string[] {
  // Never combine permissions across accounts.
  return oauthConnectionFor(connections, keys)?.scopes ?? [];
}

function oauthConnectionFor(
  connections: OAuthConnection[],
  keys: string[],
): OAuthConnection | undefined {
  return connections.find(
    (connection) =>
      keys.includes(connection.providerKey) &&
      (connection.status ?? "active") === "active",
  );
}

function oauthStatus(
  providers: OAuthProvider[],
  connections: OAuthConnection[],
  keys: string[],
) {
  const provider = findProvider(providers, keys);
  const connected = hasConnection(connections, keys);
  if (connected) return "connected" as const;
  if (provider?.isActive) {
    return "available" as const;
  }
  return "needs_configuration" as const;
}

function statusLabel(status: ToolCatalogStatus) {
  switch (status) {
    case "connected":
      return "Connected";
    case "available":
      return "Ready to connect";
    case "needs_configuration":
      return "Needs setup";
    case "coming_soon":
      return "Coming soon";
  }
}

function actionLabel(status: ToolCatalogStatus, mode: ToolConnectionMode) {
  if (status === "connected") return "Manage";
  if (status === "coming_soon") return "Preview";
  if (mode === "mcp" || mode === "api_key") return "Configure";
  if (mode === "system") return "View";
  return "Connect";
}

const googleWorkspaceSeed = [
  {
    id: "google:gmail",
    displayName: "Gmail",
    description:
      "Search and read messages or send email with your chosen approvals.",
    icon: "Mail",
    tags: ["email", "communication", "oauth"],
    scopes: [
      "https://www.googleapis.com/auth/gmail.readonly",
      "https://www.googleapis.com/auth/gmail.send",
    ],
    docs: "https://developers.google.com/workspace/gmail/api/auth/scopes",
  },
  {
    id: "google:drive",
    displayName: "Google Drive",
    description: "Search file names and metadata in Drive.",
    icon: "FolderOpen",
    tags: ["files", "storage", "oauth"],
    scopes: [
      "https://www.googleapis.com/auth/drive.metadata.readonly",
    ],
    docs: "https://developers.google.com/workspace/drive/api/guides/api-specific-auth",
  },
  {
    id: "google:meet",
    displayName: "Google Meet",
    description: "Manage automatic transcripts and smart notes in Studio → agent → Meetings.",
    icon: "Video",
    tags: ["meet", "meetings", "notes", "transcription", "oauth"],
    scopes: [
      "https://www.googleapis.com/auth/meetings.space.settings",
      "https://www.googleapis.com/auth/meetings.space.created",
      "https://www.googleapis.com/auth/meetings.space.readonly",
    ],
    docs: "https://developers.google.com/workspace/meet/api/guides/overview",
  },
  {
    id: "google:calendar",
    displayName: "Google Calendar",
    description: "List calendars, read events, and create events on your primary calendar.",
    icon: "CalendarDays",
    tags: ["calendar", "scheduling", "oauth"],
    scopes: [
      "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
      "https://www.googleapis.com/auth/calendar.events.owned.readonly",
      "https://www.googleapis.com/auth/calendar.events.owned",
    ],
    docs: "https://developers.google.com/workspace/calendar/api/auth",
  },
  {
    id: "google:sheets",
    displayName: "Google Sheets",
    description: "Read a range of cells in a Google spreadsheet.",
    icon: "Table2",
    tags: ["spreadsheets", "data", "oauth"],
    scopes: [
      "https://www.googleapis.com/auth/spreadsheets.readonly",
    ],
    docs: "https://developers.google.com/workspace/sheets/api/scopes",
  },
] as const;

const oauthAppSeed = [
  {
    id: "oauth:zoom", displayName: "Zoom", icon: "Video", providerKeys: ["zoom"],
    description: "Schedule your own meetings, view details or open a transcript privately.",
    scopes: ["meeting:write:meeting", "meeting:read:meeting", "cloud_recording:read:meeting_transcript"],
    docs: "https://docs.agentcommons.io/docs/guides/connections#zoom-and-microsoft-teams",
    tags: ["zoom", "meetings", "transcript", "scheduling", "oauth"],
  },
  {
    id: "oauth:teams", displayName: "Microsoft Teams", icon: "Video", providerKeys: ["teams"],
    description: "Schedule a Teams calendar event or open a transcript with your work or school account.",
    scopes: ["Calendars.ReadWrite", "OnlineMeetings.Read", "OnlineMeetingTranscript.Read.All"],
    docs: "https://docs.agentcommons.io/docs/guides/connections#zoom-and-microsoft-teams",
    tags: ["microsoft", "teams", "meetings", "transcript", "scheduling", "oauth"],
  },
  {
    id: "oauth:instagram",
    displayName: "Instagram",
    description: "Publish a labeled photo post from this agent’s Professional account after reviewing the caption and public JPEG URL.",
    icon: "MessageSquare",
    providerKeys: ["instagram"],
    scopes: ["instagram_business_basic", "instagram_business_content_publish"],
    docs: "https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/content-publishing/",
    tags: ["social", "instagram", "photos", "oauth"],
  },
  {
    id: "oauth:x",
    displayName: "X",
    description:
      "Connect a dedicated, labeled account to publish a reviewed text update.",
    icon: "MessageSquare",
    providerKeys: ["x", "twitter"],
    scopes: ["tweet.read", "tweet.write", "users.read", "offline.access"],
    docs: "https://help.x.com/en/using-x/automated-account-labels",
    tags: ["social", "x", "twitter", "oauth", "bots"],
  },
  {
    id: "oauth:canva",
    displayName: "Canva",
    description: "Search your Canva designs or create a blank document, presentation or whiteboard.",
    icon: "Palette",
    providerKeys: ["canva"],
    scopes: ["profile:read", "design:meta:read", "design:content:write"],
    docs: "https://www.canva.dev/docs/connect/authentication/",
    tags: ["design", "content", "oauth"],
  },
  {
    id: "oauth:hubspot-mcp",
    displayName: "HubSpot MCP",
    description: "Connect HubSpot’s official remote MCP server using browser approval. Available tools follow your HubSpot permissions.",
    icon: "Users", providerKeys: ["hubspot_mcp"], scopes: [],
    docs: "https://developers.hubspot.com/docs/apps/developer-platform/build-apps/integrate-with-the-remote-hubspot-mcp-server",
    tags: ["crm", "hubspot", "mcp", "oauth"],
  },
  {
    id: "oauth:hubspot",
    displayName: "HubSpot",
    description: "Find CRM contacts and create approved contacts and notes using your connected HubSpot account.",
    icon: "Users",
    providerKeys: ["hubspot"],
    scopes: ["oauth", "crm.objects.contacts.read", "crm.objects.contacts.write"],
    docs: "https://developers.hubspot.com/docs/api-reference/latest/authentication/manage-oauth-tokens",
    tags: ["crm", "contacts", "sales", "oauth"],
  },
  {
    id: "oauth:github",
    displayName: "GitHub",
    description:
      "Use repository, issue, pull request, and code context from GitHub.",
    icon: "Github",
    providerKeys: ["github"],
    scopes: ["read:user", "repo"],
    docs: "https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps",
    tags: ["code", "devtools", "oauth"],
  },
  {
    id: "oauth:slack",
    displayName: "Slack",
    description:
      "List public channels and post plain text to channels the bot has joined.",
    icon: "MessageSquare",
    providerKeys: ["slack"],
    scopes: ["channels:read", "chat:write"],
    docs: "https://docs.slack.dev/authentication/installing-with-oauth/",
    tags: ["communication", "team", "oauth"],
  },
] as const;

const meetingTemplates = [
  ["recall", "Recall.ai", "Sign in once to bring your agent to Google Meet, Zoom or Teams. Recall charges for usage.", "https://docs.recall.ai/docs/bot-overview"],
  ["fireflies", "Fireflies", "Find meetings and read transcripts. Advanced setup also supports notetaker invitations.", "https://docs.fireflies.ai/getting-started/introduction"],
  ["otter", "Otter", "Find Otter conversations and open transcripts privately.", "https://help.otter.ai/hc/en-us/articles/36130822688279-Otter-ai-Public-API"],
  ["granola", "Granola", "Search your Granola notes and open available transcripts.", "https://docs.granola.ai/introduction"],
  ["tldv", "tl;dv", "Find recent meetings you participated in and read individual transcripts.", "https://doc.tldv.io/"],
] as const;

const mcpSeed = [
  {
    id: "media:higgsfield",
    displayName: "Higgsfield",
    description: "Check available media and models. Advanced setup supports image and video generation with cost approval.",
    docs: "https://docs.higgsfield.ai/docs/quickstart",
    tags: ["media", "video", "image", "higgsfield", "muse"],
    icon: "Image",
    template: { connectionType: "higgsfield-api", url: "https://console.higgsfield.ai" },
  },
  ...meetingTemplates.map(([provider, displayName, description, docs]) => ({
    id: `meeting:${provider}`,
    displayName, description, docs,
    tags: ["meeting", "transcript", "notes", provider, ...(["fireflies", "recall"].includes(provider) ? ["google meet", "zoom", "microsoft teams", "recording"] : [])],
    icon: "Mic",
    template: { connectionType: "meeting-api" as const, url: docs, meetingProvider: provider },
  })),
  {
    id: "channel:discord",
    displayName: "Discord",
    description: "Post updates and reply in threads in one Discord channel. Incoming webhooks cannot read channel history.",
    icon: "MessagesSquare",
    tags: ["channel", "team", "messages", "discord"],
    docs: "https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks",
    template: { connectionType: "channel-webhook", url: "https://discord.com", credential: "discord" },
  },
  {
    id: "channel:slack",
    displayName: "Slack channel",
    description: "Post updates and thread replies through an incoming webhook fixed to one Slack channel.",
    icon: "MessageSquare",
    tags: ["channel", "team", "messages", "slack"],
    docs: "https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/",
    template: { connectionType: "channel-webhook", url: "https://hooks.slack.com", credential: "slack" },
  },
  {
    id: "mcp:deepwiki",
    displayName: "DeepWiki",
    description: "Ask questions about public GitHub repositories. DeepWiki receives the repository name and your query.",
    icon: "Github",
    tags: ["code", "documentation", "mcp"],
    docs: "https://docs.devin.ai/work-with-devin/deepwiki-mcp",
    template: { connectionType: "streamable-http", url: "https://mcp.deepwiki.com/mcp" },
  },
  {
    id: "mcp:microsoft-learn",
    displayName: "Microsoft Learn",
    description: "Search Microsoft documentation and code samples. Microsoft receives your search query.",
    icon: "BookOpenText",
    tags: ["azure", "documentation", "mcp"],
    docs: "https://learn.microsoft.com/training/support/mcp",
    template: { connectionType: "streamable-http", url: "https://learn.microsoft.com/api/mcp" },
  },
  {
    id: "mcp:linear",
    displayName: "Linear",
    description: "Connect your Linear account to look up issues, projects and teams.",
    icon: "ListChecks",
    tags: ["issues", "projects", "teams", "mcp"],
    docs: "https://linear.app/docs/mcp",
    template: { connectionType: "streamable-http", url: "https://mcp.linear.app/mcp", credential: "linear" },
  },
  {
    id: "mcp:aws-knowledge",
    displayName: "AWS Knowledge",
    description: "Search public AWS guides and check regional availability. AWS receives your request. No AWS account access is needed.",
    icon: "Cloud",
    tags: ["aws", "documentation", "mcp"],
    docs: "https://awslabs.github.io/mcp/servers/aws-knowledge-mcp-server",
    template: { connectionType: "streamable-http", url: "https://knowledge-mcp.global.api.aws" },
  },
  {
    id: "mcp:cloudflare-docs",
    displayName: "Cloudflare Docs",
    description: "Search public Cloudflare documentation. Cloudflare receives your request. No Cloudflare account access is needed.",
    icon: "Globe2",
    tags: ["cloudflare", "documentation", "mcp"],
    docs: "https://developers.cloudflare.com/agents/model-context-protocol/cloudflare/servers-for-cloudflare/",
    template: { connectionType: "streamable-http", url: "https://docs.mcp.cloudflare.com/mcp" },
  },
] as const;

export function buildToolCatalog(params: {
  providers: OAuthProvider[];
  connections: OAuthConnection[];
  staticTools: Tool[];
  userTools: Tool[];
  /** Platform-owned executable tools from the tool table (e.g. google_*) */
  platformTools?: Tool[];
  mcpServers: McpServer[];
  agents: CatalogAgent[];
  workflows: Workflow[];
}): ToolCatalogItem[] {
  const {
    providers,
    connections,
    staticTools,
    userTools,
    platformTools = [],
    mcpServers,
    agents,
    workflows,
  } = params;

  const googleProvider = findProvider(providers, GOOGLE_PROVIDER_ALIASES);
  const googleProviderKey = googleProvider?.providerKey ?? "google_workspace";

  const googleItems = googleWorkspaceSeed.map((item) => {
    const accountStatus = oauthStatus(providers, connections, GOOGLE_PROVIDER_ALIASES);
    const grants = grantedScopesFor(connections, GOOGLE_PROVIDER_ALIASES);
    const account = oauthConnectionFor(connections, GOOGLE_PROVIDER_ALIASES);
    const legacyScopes: Record<string, string[]> = {
      "google:drive": ["drive.readonly", "drive"],
      "google:calendar": ["calendar.events", "calendar.events.readonly", "calendar.readonly", "calendar"],
      "google:sheets": ["spreadsheets", "drive.readonly", "drive"],
      "google:gmail": ["gmail.modify", "gmail.compose"],
    };
    const legacy = (item.id === "google:gmail" && grants.includes("https://mail.google.com/")) || legacyScopes[item.id]?.some((key) => grants.includes("https://www.googleapis.com/auth/" + key));
    const status = accountStatus === "connected" && !legacy && !item.scopes.some((scope) => grants.includes(scope))
      ? "available" as const : accountStatus;
    const pendingScopes = item.scopes.filter((scope) => googleProvider?.pendingScopes?.includes(scope));
    const available = item.scopes.filter((scope) => !googleProvider?.pendingScopes?.includes(scope));
    const waiting = pendingScopes.length > 0 && !available.length;
    const connectUrl = accountStatus === "needs_configuration" ? undefined : `/oauth/connect?provider=${encodeURIComponent(
      googleProviderKey,
    )}&scopes=${encodeURIComponent(available.length ? available.join(" ") : "openid email")}&label=${encodeURIComponent(
      item.displayName,
    )}&returnUrl=${encodeURIComponent("/studio/tools")}`;

    // "google:gmail" → tools named google_gmail_* — the executable platform
    // tools this card represents, used for per-agent assignment.
    const toolPrefix = `${item.id.replace(":", "_")}_`;
    const itemTools = platformTools.filter((tool) =>
      tool.name?.startsWith(toolPrefix),
    );

    return {
      id: item.id,
      name: item.displayName,
      displayName: item.displayName,
      description: item.description,
      category: "google_workspace" as const,
      categoryLabel: "Google Workspace",
      connectionMode: "oauth" as const,
      status,
      statusLabel: waiting ? account ? "Google linked" : "Google review" : statusLabel(status),
      actionLabel: waiting ? account ? "Manage access" : "Connect Google" : actionLabel(status, "oauth"),
      icon: item.icon,
      tags: [...item.tags],
      pendingScopes,
      // During a rolling release the site can precede the permissions API.
      supportsWorkspacePermissions: googleProvider?.supportsWorkspacePermissions === true,
      verified: Boolean(googleProvider?.isActive) && !waiting,
      sourceLabel: "Google Workspace",
      documentationUrl: item.docs,
      authProviderKey: googleProviderKey,
      oauthScopes: [...item.scopes],
      grantedScopes: grants,
      coveredScopes: account?.coveredScopes,
      disabledScopes: account?.disabledScopes,
      oauthConnectionId: oauthConnectionFor(
        connections,
        GOOGLE_PROVIDER_ALIASES,
      )?.connectionId,
      connectUrl,
      tools: itemTools,
    };
  });

  const oauthItems = oauthAppSeed.map((item) => {
    const social = ["oauth:x", "oauth:instagram"].includes(item.id);
    const status = oauthStatus(providers, social ? [] : connections, [...item.providerKeys]);
    const unavailable = status === "needs_configuration";
    const setupVia = !unavailable ? undefined : item.id === "oauth:slack" ? "channel:slack" as const :
      item.id === "oauth:hubspot" && findProvider(providers, ["hubspot_mcp"])?.isActive ? "oauth:hubspot-mcp" as const : undefined;
    const reason = setupVia === "channel:slack" ? "Use Slack channel" :
      setupVia ? "Use HubSpot MCP" :
      item.id === "oauth:instagram" ? "Instagram publishing unavailable" :
      item.id === "oauth:x" ? "X publishing off" :
      item.id === "oauth:zoom" ? "Zoom access pending" :
      item.id === "oauth:teams" ? "Microsoft setup pending" :
      item.id === "oauth:canva" ? "Canva access pending" : "Provider unavailable";
    const providerKey =
      findProvider(providers, [...item.providerKeys])?.providerKey ??
      item.providerKeys[0];
    const connectUrl = `/oauth/connect?provider=${encodeURIComponent(
      providerKey,
    )}&scopes=${encodeURIComponent(item.scopes.join(" "))}&label=${encodeURIComponent(
      item.displayName,
    )}&returnUrl=${encodeURIComponent("/studio/tools")}`;
    const itemTools = platformTools.filter((tool) => {
      const providerKey = tool.apiSpec?.oauthProviderKey;
      return (
        typeof providerKey === "string" &&
        (item.providerKeys as readonly string[]).includes(providerKey)
      );
    });

    return {
      id: item.id,
      name: item.displayName,
      displayName: item.displayName,
      description: item.description,
      category: "oauth" as const,
      categoryLabel:
        ["oauth:x", "oauth:instagram"].includes(item.id) ? "Social accounts" : "OAuth Applications",
      connectionMode: "oauth" as const,
      status,
      setupVia,
      statusLabel: unavailable ? reason : statusLabel(status),
      actionLabel: unavailable ? (setupVia ? reason : "View requirements") : actionLabel(status, "oauth"),
      icon: item.icon,
      tags: [...item.tags],
      verified: status === "connected" || status === "available",
      sourceLabel:
        ["oauth:x", "oauth:instagram"].includes(item.id) ? "Agent social account" : "OAuth",
      documentationUrl: item.docs,
      authProviderKey: social ? item.providerKeys[0] : providerKey,
      oauthScopes: social ? [] : [...item.scopes],
      grantedScopes: social ? [] : grantedScopesFor(connections, [...item.providerKeys]),
      oauthConnectionId: social ? undefined : oauthConnectionFor(connections, [...item.providerKeys])
        ?.connectionId,
      connectUrl: social || unavailable || ["oauth:zoom", "oauth:teams"].includes(item.id) ? undefined : connectUrl,
      tools: social ? [] : itemTools,
    };
  });

  const mcpItems = mcpSeed.map((item) => {
    const connected = mcpServers.some((server) =>
      server.status === "connected" && server.presetId === item.id && server.toolsCount > 0,
    );
    const status: ToolCatalogStatus = connected ? "connected" : "available";
    return {
      id: item.id,
      name: item.displayName,
      displayName: item.displayName,
      description: item.description,
      category: "mcp_api" as const,
      categoryLabel: item.id === "mcp:linear" ? "Work apps" : item.template.connectionType === "higgsfield-api" ? "Media" : item.template.connectionType === "meeting-api" ? "Meetings" : item.template.connectionType === "channel-webhook" ? "Channel connections" : "MCP/API Integrations",
      connectionMode: "mcp" as const,
      status,
      statusLabel: statusLabel(status),
      actionLabel: actionLabel(status, "mcp"),
      icon: item.icon,
      tags: [...item.tags],
      verified: true,
      sourceLabel: item.id === "mcp:linear" || item.template.connectionType === "higgsfield-api" ? "Account" : item.template.connectionType === "meeting-api" ? "Meetings" : item.template.connectionType === "channel-webhook" ? "Incoming webhook" : "MCP",
      documentationUrl: item.docs,
      mcpTemplate: item.template,
    };
  });

  const systemItems = staticTools.map((tool) => ({
    id: `system:${tool.toolId}`,
    name: tool.name,
    displayName: tool.displayName || tool.name,
    description:
      tool.description || "Platform-supported capability available to agents.",
    category: "system" as const,
    categoryLabel: "Platform Tools",
    connectionMode: "system" as const,
    status: "connected" as const,
    statusLabel: "Built in",
    actionLabel: "View",
    icon: tool.name.toLowerCase().includes("search") ? "Search" : "Wrench",
    tags: tool.tags?.length ? tool.tags : ["platform", "system"],
    verified: true,
    sourceLabel: "Agent Commons",
    tool,
    workflowNode: {
      kind: "tool" as const,
      nodeType: "tool" as const,
      toolId: tool.toolId,
      toolName: tool.name,
      schema: tool.schema,
    },
  }));

  const customItems = userTools.map((tool) => ({
    id: `custom:${tool.toolId}`,
    name: tool.name,
    displayName: tool.displayName || tool.name,
    description: tool.description || "Custom tool created in your workspace.",
    category: "custom" as const,
    categoryLabel: "Custom Tools",
    connectionMode: "custom" as const,
    status: "connected" as const,
    statusLabel: tool.visibility || "Private",
    actionLabel: "Open",
    icon: "PlugZap",
    tags: tool.tags?.length ? tool.tags : ["custom"],
    sourceLabel: "Custom",
    tool,
    workflowNode: {
      kind: "tool" as const,
      nodeType: "tool" as const,
      toolId: tool.toolId,
      toolName: tool.name,
      schema: tool.schema,
    },
  }));

  const agentItems = agents.map((agent) => ({
    id: `agent:${agent.agentId}`,
    name: agent.name,
    displayName: agent.name,
    description:
      agent.description ||
      agent.persona ||
      "Use this agent as a reasoning step in a workflow.",
    category: "agents" as const,
    categoryLabel: "Agent Processors",
    connectionMode: "agent" as const,
    status: "connected" as const,
    statusLabel: "Available",
    actionLabel: "Use in workflow",
    icon: "Bot",
    tags: ["agent", "workflow"],
    sourceLabel: "Your agents",
    agent,
    workflowNode: {
      kind: "agent_processor" as const,
      nodeType: "agent_processor" as const,
      agentId: agent.agentId,
      config: {
        agentId: agent.agentId,
        prompt:
          "Process the provided workflow data and return a concise structured result.",
      },
    },
  }));

  const workflowItems = workflows.map((workflow) => ({
    id: `workflow:${workflow.workflowId}`,
    name: workflow.name,
    displayName: workflow.name,
    description:
      workflow.description ||
      "Reusable workflow that can run as a composed workflow node.",
    category: "workflows" as const,
    categoryLabel: "Workflow Invocations",
    connectionMode: "workflow" as const,
    status: "connected" as const,
    statusLabel: workflow.isActive ? "Active" : "Draft",
    actionLabel: "Use in workflow",
    icon: "Workflow",
    tags: workflow.tags?.length ? workflow.tags : ["workflow"],
    sourceLabel: "Your workflows",
    workflow,
    workflowNode: {
      kind: "workflow" as const,
      nodeType: "workflow" as const,
      workflowId: workflow.workflowId,
      config: { workflowId: workflow.workflowId },
    },
  }));

  return [
    ...googleItems,
    ...oauthItems,
    ...mcpItems,
    ...systemItems,
    ...customItems,
    ...agentItems,
    ...workflowItems,
  ];
}

// Resolve only the two built-in alternatives, and never silently keep or grant permissions.
export function setupItem(items: ToolCatalogItem[], id: string) {
  const original = items.find(item => item.id === id);
  if (original?.status !== "needs_configuration" || !original.setupVia) return original;
  if (!((id === "oauth:slack" && original.setupVia === "channel:slack") ||
        (id === "oauth:hubspot" && original.setupVia === "oauth:hubspot-mcp"))) return original;
  return items.find(item => item.id === original.setupVia && ["available", "connected"].includes(item.status)) ?? original;
}
