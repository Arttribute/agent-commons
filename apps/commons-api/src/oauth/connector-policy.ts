import { BadRequestException, ForbiddenException } from '@nestjs/common';

const google = 'https://www.googleapis.com/auth/';
// Only request or use Google scopes cleared on the public site.
// Staging can demonstrate pending permissions with the test account.
const publicWorkspaceScopes = new Set([
  'openid', 'email', google + 'calendar.calendarlist.readonly', google + 'meetings.space.settings',
]);

// Until Workspace processing has been approved for each model route,
// only a private, single-use review can receive Google tool results.
export function requiresPrivateReview(provider?: string) {
  return !!provider && ['google_workspace', 'google', 'google_oauth'].includes(provider);
}

export function pendingWorkspaceScopes(providerKey: string, scopes: string[], origin = process.env.APP_ORIGIN) {
  if (!requiresPrivateReview(providerKey)) return [];
  if (origin?.replace(/\/+$/, '') === 'https://staging.agentcommons.io') return [];
  if (process.env.NODE_ENV !== 'production' && (!origin || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(origin))) return [];
  return [...new Set(scopes.filter((scope) => !publicWorkspaceScopes.has(scope)))];
}

// Check the action itself, even when an older, broader token covers it.
export function assertWorkspaceActionAvailable(providerKey: string, scopes?: string[]) {
  if (!requiresPrivateReview(providerKey)) return;
  if (!scopes?.length || pendingWorkspaceScopes(providerKey, scopes).length) {
    throw new ForbiddenException('This action is waiting for Google verification.');
  }
}

const alternatives: Record<string, string[]> = {
  'gmail.readonly': ['gmail.modify'],
  'gmail.send': ['gmail.compose', 'gmail.modify'],
  'drive.metadata.readonly': ['drive.readonly', 'drive'],
  'spreadsheets.readonly': ['spreadsheets', 'drive.readonly', 'drive'],
  'calendar.events.owned': ['calendar.events', 'calendar'],
  'calendar.events.owned.readonly': ['calendar.events.owned', 'calendar.events.readonly', 'calendar.events', 'calendar.readonly', 'calendar'],
  'calendar.events.readonly': ['calendar.events', 'calendar.readonly', 'calendar'],
  'calendar.calendarlist.readonly': ['calendar.readonly', 'calendar'],
  'calendar.events': ['calendar'],
};

// A product-level block wins over a broader legacy or overlapping Google grant.
export function hasToolScopes(granted: string[] = [], required?: string[], disabled: string[] = []) {
  return !!required?.length && required.every((scope) => {
    if (disabled.includes(scope)) return false;
    if (granted.includes(scope)) return true;
    if (!scope.startsWith(google)) return false;
    const key = scope.slice(google.length);
    if (key.startsWith('gmail.') && granted.includes('https://mail.google.com/')) return true;
    return alternatives[key]?.some((other) => granted.includes(google + other)) ?? false;
  });
}

const origins = new Map<string, string[]>([
  ['github', ['https://api.github.com']],
  ['google_workspace', ['https://gmail.googleapis.com', 'https://www.googleapis.com', 'https://sheets.googleapis.com', 'https://meet.googleapis.com']],
  ['x', ['https://api.x.com']],
  ['hubspot', ['https://api.hubapi.com']],
  ['slack', ['https://slack.com']],
  ['canva', ['https://api.canva.com']],
]);

export function assertProviderDestination(provider: string, target: string) {
  const url = new URL(target);
  if (url.username || url.password || !origins.get(provider)?.includes(url.origin)) {
    throw new ForbiddenException('The destination is not registered for this connector.');
  }
}

export function needsReview(spec: {
  method?: string;
  path?: string;
  requiresConfirmation?: boolean;
  oauthProviderKey?: string;
}) {
  if (spec.requiresConfirmation) return true;
  if (['GET', 'HEAD'].includes(spec.method?.toUpperCase() ?? '')) return false;
  // HubSpot's search endpoint is read-only despite using POST.
  return !(spec.oauthProviderKey === 'hubspot' &&
    spec.method?.toUpperCase() === 'POST' && spec.path === '/crm/v3/objects/contacts/search');
}

export function isPlatformConnector(tool: any) {
  return tool?.ownerType === 'platform' && tool.visibility === 'platform' &&
    tool.apiSpec?.authType === 'oauth2' && !!tool.apiSpec.oauthProviderKey;
}

export type ApprovalMode = 'never' | 'request' | 'automatic';

export function parseApprovalMode(value: unknown): ApprovalMode {
  if (value === 'never' || value === 'request' || value === 'automatic') return value;
  throw new BadRequestException('Choose Never, Request or Automatic.');
}

export function agentApproval(
  assignment: { isEnabled: boolean | null; approvalMode?: string | null },
  spec: Parameters<typeof needsReview>[0],
): ApprovalMode {
  if (!assignment.isEnabled) return 'never';
  const mode = assignment.approvalMode == null
    ? (needsReview(spec) ? 'request' : 'automatic')
    : parseApprovalMode(assignment.approvalMode);
  return mode === 'automatic' && requiresPrivateReview(spec.oauthProviderKey) ? 'request' : mode;
}
