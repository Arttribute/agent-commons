import { ForbiddenException } from '@nestjs/common';

const google = 'https://www.googleapis.com/auth/';
const alternatives: Record<string, string[]> = {
  'gmail.readonly': ['gmail.modify'],
  'gmail.send': ['gmail.compose', 'gmail.modify'],
  'drive.metadata.readonly': ['drive.readonly', 'drive'],
  'spreadsheets.readonly': ['spreadsheets', 'drive.readonly', 'drive'],
  'calendar.events.readonly': ['calendar.events', 'calendar.readonly', 'calendar'],
  'calendar.calendarlist.readonly': ['calendar.readonly', 'calendar'],
  'calendar.events': ['calendar'],
};

export function hasToolScopes(granted: string[] = [], required?: string[]) {
  return !!required?.length && required.every((scope) => {
    if (granted.includes(scope)) return true;
    if (!scope.startsWith(google)) return false;
    const key = scope.slice(google.length);
    if (key.startsWith('gmail.') && granted.includes('https://mail.google.com/')) return true;
    return alternatives[key]?.some((other) => granted.includes(google + other)) ?? false;
  });
}

const origins = new Map<string, string[]>([
  ['github', ['https://api.github.com']],
  ['google_workspace', ['https://gmail.googleapis.com', 'https://www.googleapis.com', 'https://sheets.googleapis.com']],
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
