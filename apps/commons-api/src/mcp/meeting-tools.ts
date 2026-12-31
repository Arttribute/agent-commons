import { BadRequestException } from '@nestjs/common';

export const meetingProviders = {
  fireflies: 'Fireflies',
  tldv: 'tl;dv',
  granola: 'Granola',
  otter: 'Otter',
  recall: 'Recall.ai',
} as const;

export type MeetingProvider = keyof typeof meetingProviders;
export type MeetingConnection = {
  provider: MeetingProvider;
  apiKey: string;
  region?: string;
  verificationSecret?: string;
  linkedBy: string;
  botName: string;
  avatar?: string;
  agentId?: string;
};

export const workspaceSecret = (value: unknown): value is string =>
  typeof value === 'string' && /^whsec_[a-zA-Z0-9+/]{22,120}={0,2}$/.test(value);

const regions = ['us-east-1', 'us-west-2', 'eu-central-1', 'ap-northeast-1'];

export function meetingConfig(config: Record<string, unknown>, ownerId: string, agentName?: string | null): MeetingConnection {
  const { provider, apiKey, region, verificationSecret } = config;
  if (!ownerId || typeof provider !== 'string' || !Object.hasOwn(meetingProviders, provider) ||
      typeof apiKey !== 'string' || !/^[\x21-\x7e]{8,2048}$/.test(apiKey) ||
      Object.keys(config).some(k => !['provider', 'apiKey', 'region', 'verificationSecret'].includes(k)) ||
      (verificationSecret !== undefined && (provider !== 'recall' || !workspaceSecret(verificationSecret))) ||
      (provider === 'recall' ? typeof region !== 'string' || !regions.includes(region) : region !== undefined)) {
    throw new BadRequestException('Check the meeting provider, API key and region.');
  }
  return { provider: provider as MeetingProvider, apiKey, region: region as string | undefined,
    ...(workspaceSecret(verificationSecret) && { verificationSecret }), linkedBy: ownerId, botName: meetingName(agentName) };
}

export function meetingName(agentName?: string | null) {
  const name = agentName?.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 24) || 'Agent Commons';
  return `AI transcription - ${name}`;
}

const actions = {
  recent: 'List recent meetings. Only the owner can open the list of titles, dates and IDs.',
  transcript: 'Read one transcript privately by meeting ID. Ask for the ID, never a link or passcode.',
  join: 'Ask the owner to invite a visible AI notetaker to Google Meet, Zoom or Microsoft Teams now or at a future time chosen in review. The owner enters the link and can allow the confirmed host to request files authorized in Library or queue specific slides during approval. Timed shows and signed spoken cues work after leaving the app. Never ask for links or passwords in chat. Do not retry.',
  chat: 'Propose one short plain-text message to everyone in a live Recall meeting. Requires a Chat or Live voice invite and owner approval. Never include a meeting link, private notes or credentials. Do not retry.',
  present: 'Ask the owner to approve a single visible slide, sheet or agent browser snapshot for everyone in this active Recall meeting. Never include files, links, screenshots or approval in arguments.',
  stop: 'Ask to stop sharing the presentation in this Recall meeting.',
  cancel: 'Cancel a future Recall invitation. Only for this agent’s scheduled bot. Does not change the calendar or remove past recordings.',
  leave: 'Remove this agent’s Recall.ai notetaker from a call.',
};

export function meetingTools(provider: MeetingProvider) {
  const keys: (keyof typeof actions)[] = ['recent', 'transcript'];
  if (provider === 'recall' || provider === 'fireflies') keys.push('join');
  if (provider === 'recall') keys.push('leave', 'chat', 'cancel', 'present', 'stop');
  return keys.map(action => {
    const needsId = action === 'present' || action === 'stop' || action === 'transcript' || action === 'leave' || action === 'chat' || action === 'cancel';
    const properties: Record<string, unknown> = {};
    if (needsId) properties.meetingId = { type: 'string', description: provider === 'recall' ? 'Optional. Omit to select this agent’s meeting privately.' : 'Meeting, conversation or note ID' };
    if (action === 'chat') properties.text = { type: 'string', minLength: 1, maxLength: 360, description: 'One line for the whole meeting' };
    if (action === 'transcript') properties.offset = { type: 'integer', minimum: 0, description: 'Character offset for the next section' };
    return {
      name: `agc_${provider}_${action}`,
      description: `${meetingProviders[provider]} — ${actions[action]}` +
        (needsId && provider === 'recall' ? ' Omit meetingId. Agent Commons finds this agent’s calls. Never ask for an ID.' : ''),
      inputSchema: { type: 'object' as const, additionalProperties: false, properties, required: action === 'chat' ? ['text'] : needsId && provider !== 'recall' ? ['meetingId'] : [] },
    };
  });
}

export const selectRecallMeeting = (name: string) => /^agc_recall_(present|stop|chat|leave|cancel|transcript)$/.test(name);

export function meetingAction(provider: MeetingProvider, name: string, args: Record<string, unknown>, review = false) {
  const tool = meetingTools(provider).find(t => t.name === name);
  if (!tool || !args || typeof args !== 'object' || Array.isArray(args) ||
      Object.keys(args).some(k => !Object.hasOwn(tool.inputSchema.properties, k)) ||
      (Object.hasOwn(tool.inputSchema.properties, 'meetingId') &&
       !(review && provider === 'recall' && args.meetingId === undefined) && (typeof args.meetingId !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(args.meetingId))) ||
      (name === 'agc_recall_chat' && (typeof args.text !== 'string' || !args.text.trim() || args.text.length > 360 ||
        /[<>\p{Cc}\p{Cf}\p{Zl}\p{Zp}]|https?:\/\/|(?:meet\.google|teams\.microsoft|teams\.live)\.com|zoom\.(?:us|com)\//iu.test(args.text))) ||
      (args.offset !== undefined && (typeof args.offset !== 'number' || !Number.isSafeInteger(args.offset) || args.offset < 0 || args.offset > 8_000_000))) {
    throw new BadRequestException('Check the meeting action and ID. Enter private links only at approval.');
  }
  return name.split('_')[2] as keyof typeof actions;
}

export const reservedMeetingName = (name: string) => /^agc_(recall|fireflies|otter|granola|tldv)_/i.test(name);

// Only the human approval supplies a join URL. Do not accept pasted invitations,
// redirect links, arbitrary subdomains, embedded credentials or a model's consent.
export function meetingInvite(value: unknown) {
  const invalid = () => new BadRequestException('Confirm permission and use a direct Meet, Zoom or Teams join link.');
  if (!value || typeof value !== 'object') throw invalid();
  const { url, consent } = value as Record<string, unknown>;
  if (Object.keys(value).some(k => k !== 'url' && k !== 'consent') || consent !== true || typeof url !== 'string' || url.length > 3000 ||
      !/^https:\/\/[a-z0-9.-]+\//i.test(url) || /[\s\\#]|%0[ad]|%2[ef]|\/\.\.?\//i.test(url)) throw invalid();
  let target: URL;
  try { target = new URL(url); } catch { throw invalid(); }
  const { hostname, pathname, searchParams } = target;
  const allowed = (keys: string[]) => [...searchParams].every(([key, val]) =>
    keys.includes(key) && searchParams.getAll(key).length === 1 && val.length < 1500 && !/[\r\n\\]|:\/\//.test(val));
  if (hostname === 'meet.google.com' && /^\/[a-z]{3}-[a-z]{4}-[a-z]{3}\/?$/i.test(pathname) &&
      allowed(['authuser', 'hs', 'pli', 'ijlm'])) return target.origin + pathname;
  if (/^(?:[a-z0-9-]+\.)?zoom\.(?:us|com)$/.test(hostname) && /^\/j\/\d{9,11}\/?$/.test(pathname) &&
      allowed(['pwd', 'omn', 'from', 'jst', 'tk', 'uname'])) {
    const pwd = searchParams.get('pwd');
    if (pwd !== null && !/^[\w.~-]{1,256}$/.test(pwd)) throw invalid();
    return target.origin + pathname + (pwd ? '?pwd=' + pwd : '');
  }
  if (['teams.microsoft.com', 'teams.live.com'].includes(hostname) &&
      (/^\/meet\/\d{8,22}\/?$/.test(pathname) ||
       /^\/l\/meetup-join\/19(?:%3a|:)meeting_[a-z0-9_=%-]+(?:%40|@)thread\.v2\/0\/?$/i.test(pathname)) &&
      allowed(['context', 'p', 'anon', 'deeplinkId', 'type', 'tenantId'])) return target.href;
  throw invalid();
}
