import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { MeetingConnection } from './meeting-tools';
import { providerJson } from './provider-json';

const platformNames = { google_meet: 'Google Meet', zoom: 'Zoom', microsoft_teams: 'Teams', microsoft_teams_live: 'Teams' } as const;
const invalid = () => new BadRequestException('Check the meeting status and open a new review.');
type Bot = {
  id?: string; join_at?: string;
  metadata?: { agent_commons?: string; ac_mode?: string };
  status_changes?: { code?: string; created_at?: string }[];
  recordings?: { started_at?: string }[];
  meeting_url?: string | { platform?: string; meeting_id?: string; meeting_code?: string };
};

function room(bot: Bot) {
  const location = bot.meeting_url;
  let platform = 'Meeting';
  let code: string | undefined;
  if (location && typeof location === 'object' && Object.hasOwn(platformNames, location.platform ?? '')) {
    platform = platformNames[location.platform as keyof typeof platformNames];
    code = location.meeting_code || location.meeting_id;
  } else if (typeof location === 'string') {
    try {
      const url = new URL(location);
      if (url.hostname === 'meet.google.com') platform = 'Google Meet';
      else if (/^(?:[a-z0-9-]+\.)?zoom\.(us|com)$/.test(url.hostname)) platform = 'Zoom';
      else if (url.hostname === 'teams.microsoft.com') platform = 'Teams';
      code = url.pathname.split('/').filter(Boolean).at(-1);
    } catch { /* Do not echo provider data. */ }
  }
  const suffix = typeof code === 'string' && /^(?:\d{8,22}|[a-z]{3}-[a-z]{4}-[a-z]{3})$/i.test(code)
    ? code.replaceAll('-', '').slice(-4) : undefined;
  return { platform, suffix };
}

function eligible(bot: Bot, action: string) {
  const last = bot.status_changes?.at(-1)?.code;
  const live = last === 'in_call_recording' || last === 'in_call_not_recording';
  if (action === 'cancel') return !bot.recordings?.length && Date.parse(bot.join_at ?? '') > Date.now() &&
    (!last || last === 'ready' || last === 'scheduled');
  if (action === 'transcript') return !!bot.recordings?.length && ['done', 'call_ended'].includes(last ?? '');
  if (action === 'chat') return last === 'in_call_recording' && ['chat', 'voice'].includes(bot.metadata?.ac_mode ?? '');
  if (action === 'leave') return live || ['joining_call', 'in_waiting_room'].includes(last ?? '');
  return (action === 'present' || action === 'stop') && live;
}

// Fetch only this agent connection. Derive stable, review-specific choices so
// the client never has to retain a bot ID. Ignore upstream pagination URLs.
export async function meetingTargets(config: MeetingConnection, serverId: string, reviewId: string, action: string) {
  if (config.provider !== 'recall' || !['us-west-2', 'us-east-1', 'eu-central-1', 'ap-northeast-1'].includes(config.region ?? '')) throw invalid();
  const base = 'https://' + config.region + '.recall.ai/api/v1/bot/';
  const ids = new Set<string>();
  const targets = [];
  const date = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
  const filter = new URLSearchParams({ metadata__agent_commons: serverId, join_at_after: date(-2) });
  if (action !== 'cancel') filter.set('join_at_before', date(2));
  let more = false;
  try {
    for (let page = 1; page <= 4; page++) {
      filter.set('page', String(page));
      const data = await providerJson(base + '?' + filter, { Authorization: 'Token ' + config.apiKey }, undefined, 2_000_000);
      if (!Array.isArray(data.results)) throw invalid();
      for (const bot of data.results as Bot[]) {
        if (bot?.metadata?.agent_commons !== serverId || typeof bot.id !== 'string' ||
            !/^[\w-]{1,160}$/.test(bot.id) || ids.has(bot.id) || !eligible(bot, action)) continue;
        ids.add(bot.id);
        const start = Date.parse(bot.join_at ?? bot.status_changes?.[0]?.created_at ?? '');
        const key = createHash('sha256').update(JSON.stringify([reviewId, serverId, action, bot.id])).digest('base64url');
        targets.push({ id: bot.id, key, ...room(bot), ...(Number.isFinite(start) && { start: new Date(start).toISOString() }) });
      }
      more = !!data.next;
      if (!more) break;
    }
  } catch { throw invalid(); }
  return { targets, more };
}
