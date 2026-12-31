import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { meetingInvite } from '~/mcp/meeting-tools';
import { providerBytes } from '~/mcp/provider-json';
import type { OAuthTokenInjectionService } from '~/oauth/oauth-token-injection.service';
import { safeFetch } from '~/utils/safe-fetch';

type Provider = 'zoom' | 'teams';
const invalid = () => new BadRequestException('Check the meeting, action and confirmation.');
const denied = () => new ForbiddenException('Check the connected account, permissions and meeting availability.');
const unavailable = () => new ServiceUnavailableException('The provider could not confirm this action. Check your meetings before retrying.');
const scopes = {
  zoom: { create: 'meeting:write:meeting', details: 'meeting:read:meeting', transcript: 'cloud_recording:read:meeting_transcript' },
  teams: { create: 'Calendars.ReadWrite', details: 'OnlineMeetings.Read', transcript: 'OnlineMeetingTranscript.Read.All' },
};
const graph = 'https://graph.microsoft.com/v1.0/me/';
const zoom = 'https://api.zoom.us/v2/';
const safeId = (s: unknown): s is string => typeof s === 'string' && /^[\w+=-]{1,1024}$/.test(s);
const zoomId = (s: unknown): s is string => typeof s === 'string' && /^\d{9,11}$/.test(s);

function join(value: unknown, provider: Provider, id?: string) {
  const link = meetingInvite({ url: value, consent: true });
  const { hostname, pathname } = new URL(link);
  if (provider === 'teams' ? hostname !== 'teams.microsoft.com' || /'/.test(link) :
    !/^(?:[a-z0-9-]+\.)?zoom\.(us|com)$/.test(hostname) || pathname.split('/')[2] !== id) throw invalid();
  return link;
}

function schedule(input: Record<string, unknown>) {
  const { title, startsAt, minutes } = input;
  if (typeof title !== 'string' || !title.trim() || title.length > 160 || /[\p{Cc}\p{Cf}]/u.test(title) ||
      typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440 ||
      typeof startsAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(startsAt)) throw invalid();
  const start = new Date(startsAt);
  if (!(start.getTime() > Date.now()) || !start.toISOString().startsWith(startsAt.slice(0, 19))) throw invalid();
  return { title: title.trim(), minutes, start: start.toISOString(), end: new Date(+start + minutes * 60_000).toISOString() };
}

type ZoomMeeting = { id?: number; host_id?: string; join_url?: string; start_time?: string; topic?: string };
type ZoomTranscript = { host_id?: string; can_download?: boolean; download_url?: string };
type Event = { id?: string; onlineMeeting?: { joinUrl?: string } };
type TeamsMeeting = { id?: string; subject?: string; startDateTime?: string; joinWebUrl?: string };
type Transcript = { id?: string; createdDateTime?: string; meetingId?: string };

// These credentials are deliberately absent from the generic tool destination
// allowlist. No agent, arbitrary URL, chat session or provider redirect gets them.
export async function directMeeting(tokens: OAuthTokenInjectionService, owner: string, provider: Provider, input: unknown) {
  if (!owner || !input || typeof input !== 'object' || Array.isArray(input)) throw invalid();
  const body = input as Record<string, unknown>;
  const { connectionId, confirmed, action, meetingId, transcriptId, joinUrl } = body;
  if (!safeId(connectionId) || confirmed !== true ||
      !(action === 'create' || action === 'details' || action === 'transcript' || (provider === 'teams' && action === 'transcripts'))) throw invalid();
  const scope = scopes[provider][action === 'transcripts' ? 'transcript' : action];
  const account = () => tokens.resolveOAuthConnection({ providerKey: provider, sessionInitiator: owner });
  function only(...fields: string[]) {
    const allowed = new Set(['action', 'connectionId', 'confirmed', ...fields]);
    if (Object.keys(body).some(k => !allowed.has(k))) throw invalid();
  }

  async function request<T>(url: string, data?: object, vtt = false) {
    const check = async () => {
      const c = await account();
      if (!c?.providerUserId || c.connectionId !== connectionId || !c.scopes.includes(scope)) throw denied();
      return c.providerUserId;
    };
    const userId = await check();
    const token = await tokens.getFreshAccessToken(connectionId as string);
    // A refresh or a concurrent reconnect can remove a previously granted scope.
    if (await check() !== userId) throw denied();
    try {
      const res = await safeFetch(url, {
        method: data ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15_000),
        headers: { Authorization: 'Bearer ' + token, Accept: vtt ? 'text/vtt' : 'application/json',
          ...(data && { 'Content-Type': 'application/json' }) },
        body: data && JSON.stringify(data),
      });
      if ([400, 401, 403, 404, 409].includes(res.status)) {
        await res.body?.cancel();
        throw denied();
      }
      const value = (await providerBytes(res, vtt ? 2_000_000 : 512_000)).toString('utf8');
      if (vtt && !/^\uFEFF?WEBVTT(?:\s|$)/.test(value)) throw unavailable();
      const result = vtt ? value : JSON.parse(value);
      if (!result || (!vtt && typeof result !== 'object')) throw unavailable();
      return { result: result as T, userId };
    } catch (err) {
      if (err instanceof ForbiddenException) throw err;
      throw unavailable();
    }
  }

  if (action === 'create') only('title', 'startsAt', 'minutes');
  if (provider === 'zoom') {
    if (action !== 'create') {
      only('meetingId');
      if (!zoomId(meetingId)) throw invalid();
    }
    if (action === 'transcript') {
      const { result, userId } = await request<ZoomTranscript>(zoom + 'meetings/' + meetingId + '/transcript');
      // Zoom provides a separate bearer-authenticated URL. Accept just the fixed
      // transcript download route on Zoom, with no ports, query or redirects.
      if (result.host_id !== userId || !result.can_download || typeof result.download_url !== 'string' ||
          !/^https:\/\/(?:[a-z0-9-]+\.)?zoom\.us\/{1,2}rec\/meeting\/transcript\/download\/[\w.~-]{3,2048}$/.test(result.download_url)) throw denied();
      return { text: (await request<string>(result.download_url, undefined, true)).result };
    }
    const scheduled = action === 'create' ? schedule(body) : null;
    const { result, userId } = scheduled ? await request<ZoomMeeting>(zoom + 'users/me/meetings', {
      topic: scheduled.title, type: 2, start_time: scheduled.start, timezone: 'UTC', duration: scheduled.minutes,
      settings: { waiting_room: true, join_before_host: false, use_pmi: false, auto_recording: 'none' },
    }) : await request<ZoomMeeting>(zoom + 'meetings/' + meetingId);
    const id = String(result.id);
    if (result.host_id !== userId || !zoomId(id) || (!scheduled && id !== meetingId)) throw denied();
    return { meetingId: id, joinUrl: join(result.join_url, provider, id), title: result.topic, startsAt: result.start_time };
  }

  if (action === 'create') {
    // A calendar-backed event supports transcripts. A standalone Graph onlineMeeting does not.
    const { title, start, end } = schedule(body);
    const utc = (iso: string) => ({ dateTime: iso.slice(0, -1), timeZone: 'UTC' });
    const { result } = await request<Event>(graph + 'events', {
      subject: title, start: utc(start), end: utc(end), isOnlineMeeting: true,
      onlineMeetingProvider: 'teamsForBusiness', transactionId: randomUUID(), attendees: [],
    });
    if (!safeId(result.id) || !result.onlineMeeting?.joinUrl) throw unavailable();
    return { eventId: result.id, joinUrl: join(result.onlineMeeting.joinUrl, provider), title, startsAt: start };
  }
  if (action === 'details') {
    only('joinUrl');
    const url = join(joinUrl, provider);
    const query = new URLSearchParams({ $filter: "JoinWebUrl eq '" + url + "'" });
    const { result } = await request<{ value: TeamsMeeting[] }>(graph + 'onlineMeetings?' + query);
    const row = result.value?.[0];
    const normalize = (link: string) => link.replace(/%[a-f0-9]{2}/gi, hex => hex.toUpperCase());
    if (result.value?.length !== 1 || !safeId(row?.id) || normalize(join(row.joinWebUrl, provider)) !== normalize(url)) throw denied();
    return { meetingId: row.id, joinUrl: url, title: row.subject, startsAt: row.startDateTime };
  }
  if (!safeId(meetingId)) throw invalid();
  const path = graph + 'onlineMeetings/' + encodeURIComponent(meetingId) + '/transcripts';
  if (action === 'transcripts') {
    only('meetingId');
    const { result } = await request<{ value: Transcript[] }>(path);
    if (!Array.isArray(result.value)) throw unavailable();
    return { transcripts: result.value.filter(t => safeId(t.id) && (!t.meetingId || t.meetingId === meetingId))
      .map(t => ({ transcriptId: t.id, createdAt: t.createdDateTime })) };
  }
  only('meetingId', 'transcriptId');
  if (!safeId(transcriptId)) throw invalid();
  return { text: (await request<string>(path + '/' + encodeURIComponent(transcriptId) + '/content', undefined, true)).result };
}
