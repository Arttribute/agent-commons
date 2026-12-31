import { BadRequestException } from '@nestjs/common';
import { safeFetch } from '~/utils/safe-fetch';
import { meetingAction, meetingInvite, type MeetingConnection } from './meeting-tools';

const maxBytes = 8_000_000;
const text = (v: unknown) => typeof v === 'string' ? v : '';

// Never return raw provider objects, meeting URLs, errors or signed downloads.
// Some transcripts are large. Bound decoded bytes, including chunked responses.
async function request(url: string, headers: Record<string, string>, body?: object) {
  const response = await safeFetch(url, {
    method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(20_000),
    headers: { ...headers, Accept: 'application/json', ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  if (!response.ok || Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel();
    throw new Error('Provider unavailable');
  }
  if (!response.body || response.status === 204) return {};
  const reader = response.body.getReader();
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new Error('Response too large');
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  return size ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

function recent(items: any[]) {
  const meetings = items.slice(0, 10).map(item => ({
    id: text(item.id).slice(0, 160),
    title: text(item.title ?? item.name ?? item.bot_name).slice(0, 180),
    date: text(item.dateString ?? item.happenedAt ?? item.created_at ?? item.join_at).slice(0, 40),
    ...(item.status_changes && { status: text(item.status_changes.at(-1)?.code).slice(0, 60) }),
  }));
  return { meetings };
}

function transcript(data: unknown, offset: number) {
  const full = Array.isArray(data) ? data.map(line => {
    const words = Array.isArray(line.words) ? line.words.map((w: any) => text(w.text)).join(' ') : text(line.text);
    const speaker = text(line.speaker_name ?? line.speaker ?? line.participant?.name ?? line.source?.name);
    return words ? (speaker ? speaker + ': ' : '') + words : '';
  }).filter(Boolean).join('\n') : text(data);
  if (!full.trim()) return { message: 'No transcript available yet. Check processing and access in the meeting provider.' };
  const end = offset + 8000;
  return { transcript: full.slice(offset, end), ...(end < full.length && { nextOffset: end }) };
}

async function recall(config: MeetingConnection, serverId: string, action: string, id: string, offset: number, invite?: unknown) {
  const base = `https://${config.region}.recall.ai/api/v1/bot/`;
  const auth = { Authorization: 'Token ' + config.apiKey };
  const belongs = (bot: any) => bot.metadata?.agent_commons === serverId;
  if (action === 'join') {
    const created = await request(base, auth, {
      bot_name: config.botName, meeting_url: meetingInvite(invite),
      metadata: { agent_commons: serverId },
      chat: { on_bot_join: { send_to: 'everyone', message: 'An Agent Commons AI notetaker is transcribing this meeting. Ask the host to remove it at any time.' } },
      recording_config: {
        video_mixed_mp4: null, participant_events: null, meeting_metadata: null,
        transcript: { provider: { recallai_streaming: { language_code: 'auto', mode: 'prioritize_accuracy' } } },
        retention: { type: 'timed', hours: 24 },
      },
    });
    if (!text(created.id)) throw new Error('Invite not confirmed');
    return { message: 'Join requested. Check the lobby and admit the notetaker. Use Recent meetings to check status.', botId: text(created.id) };
  }
  if (action === 'recent') {
    const data = await request(base + '?metadata__agent_commons=' + encodeURIComponent(serverId), auth);
    return recent(data.results.filter(belongs));
  }
  const bot = await request(base + id + '/', auth);
  if (bot.id !== id || !belongs(bot)) throw new Error('Unknown bot');
  if (action === 'leave') {
    await request(base + id + '/leave_call/', auth, {});
    return { message: 'Leave requested. Confirm the notetaker has left in the meeting.' };
  }
  const download = bot.recordings?.at(-1)?.media_shortcuts?.transcript?.data?.download_url;
  if (!download) return transcript(null, offset);
  const target = new URL(download);
  if (target.protocol !== 'https:' || target.username || target.password || target.port ||
      !/(?:^|\.)(?:recall\.ai|amazonaws\.com|cloudfront\.net)$/.test(target.hostname)) throw new Error('Invalid download');
  // Provider-signed media URLs must never receive our Recall API key.
  return transcript(await request(target.href, {}), offset);
}

export async function runMeeting(config: MeetingConnection, serverId: string, name: string,
  args: Record<string, unknown>, invite?: unknown) {
  const action = meetingAction(config.provider, name, args);
  const id = text(args.meetingId);
  const offset = Number(args.offset ?? 0);
  const bearer = { Authorization: 'Bearer ' + config.apiKey };
  const list = action === 'recent';
  try {
    switch (config.provider) {
      case 'fireflies': {
        const query = list
          ? 'query { transcripts(limit: 10) { id title dateString } }'
          : action === 'join'
            ? 'mutation Invite($url: String!) { addToLiveMeeting(meeting_link: $url) { success } }'
            : 'query Read($id: String!) { transcript(id: $id) { sentences { speaker_name text } } }';
        const variables = list ? {} : action === 'join' ? { url: meetingInvite(invite) } : { id };
        const { data, errors } = await request('https://api.fireflies.ai/graphql', bearer, { query, variables });
        if (errors?.length || !data) throw new Error('Request failed');
        if (action === 'join') {
          if (data.addToLiveMeeting?.success !== true) throw new Error('Invite not confirmed');
          return { message: 'Fireflies received the join request. Confirm admission in the meeting. Check Fireflies for the transcript afterwards.' };
        }
        return list ? recent(data.transcripts) : transcript(data.transcript?.sentences, offset);
      }
      case 'granola': {
        const data = await request('https://public-api.granola.ai/v1/notes' + (list ? '?page_size=10' : '/' + id + '?include=transcript'), bearer);
        return list ? recent(data.notes) : transcript(data.transcript, offset);
      }
      case 'otter': {
        const { data } = await request('https://api.otter.ai/v1/conversations' +
          (list ? '?include_shared=false&limit=10' : '/' + id + '?include=transcript'), bearer);
        return list ? recent(data) : transcript(data.relationships?.transcript?.content, offset);
      }
      case 'tldv': {
        const data = await request('https://pasta.tldv.io/v1alpha1/meetings' +
          (list ? '?limit=10&onlyParticipated=true' : '/' + id + '/transcript'),
          { 'x-api-key': config.apiKey, 'User-Agent': 'AgentCommons-tldv-integration/1.0' });
        return list ? recent(data.results) : transcript(data.data, offset);
      }
      case 'recall': return await recall(config, serverId, action, id, offset, invite);
    }
  } catch {
    throw new BadRequestException('Check the provider, plan and meeting access before trying again.');
  }
}
