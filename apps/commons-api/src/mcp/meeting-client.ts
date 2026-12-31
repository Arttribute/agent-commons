import { BadRequestException } from '@nestjs/common';
import { presentSnapshot } from './meeting-presentation';
import { recallInvitation } from './meeting-presence';
import { safeFetch } from '~/utils/safe-fetch';
import { providerJson as request } from './provider-json';
import { meetingAction, meetingInvite, type MeetingConnection } from './meeting-tools';

const text = (v: unknown) => typeof v === 'string' ? v : '';

function recent(items: any[]) {
  const meetings = items.slice(0, 10).map(item => ({
    id: text(item.id).slice(0, 160),
    title: text(item.title ?? item.name ?? item.bot_name).slice(0, 180),
    date: text(item.dateString ?? item.happenedAt ?? item.join_at ?? item.created_at).slice(0, 40),
    ...(['listen', 'chat', 'voice'].includes(item.metadata?.ac_mode) && { mode: item.metadata.ac_mode }),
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

function recallEventURL() {
  // Staging is deployed directly to the public ECS API. Production uses
  // the gateway. Never route test utterances to a production collector.
  if (process.env.APP_ENV === 'staging') {
    return 'https://ag-b7136e87d30944de9c1020597d7fb5ce.ecs.eu-west-1.on.aws/v1/meeting-events/recall';
  }
  if (process.env.APP_ENV === 'production') return 'https://api.agentcommons.io/v1/meeting-events/recall';
  throw new Error('Signed meeting events are unavailable in this environment');
}

async function recall(config: MeetingConnection, serverId: string, action: string, id: string, offset: number, message: string, invite?: unknown, extended = false) {
  const base = `https://${config.region}.recall.ai/api/v1/bot/`;
  const auth = { Authorization: 'Token ' + config.apiKey };
  const belongs = (bot: any) => bot.metadata?.agent_commons === serverId;
  if (action === 'join') {
    const { mode, settings, control } = await recallInvitation(config, invite, extended);
    const created = await request(base, auth, {
      ...settings,
      metadata: { agent_commons: serverId, ac_mode: mode },
      recording_config: {
        ...(control && control !== 'auto' && { realtime_endpoints: [{
          type: 'webhook', events: ['transcript.data'],
          url: recallEventURL(),
        }] }),
        video_mixed_mp4: null, participant_events: null, meeting_metadata: null,
        transcript: { provider: { recallai_streaming: { language_code: 'auto', mode: 'prioritize_accuracy' } } },
        retention: { type: 'timed', hours: 24 },
      },
    });
    if (!text(created.id)) throw new Error('Invite not confirmed');
    if (settings.join_at) return {
      message: 'Invitation scheduled. Keep the bot ID to cancel. If the event changes, cancel this invitation and schedule a new one.',
      botId: text(created.id), joinAt: settings.join_at,
    };
    return { message: 'Join requested. Check the lobby and admit the notetaker. Use Recent meetings to check status.', botId: text(created.id) };
  }
  if (action === 'recent') {
    const data = await request(base + '?metadata__agent_commons=' + encodeURIComponent(serverId), auth);
    return recent(data.results.filter(belongs));
  }
  const bot = await request(base + id + '/', auth);
  if (bot.id !== id || !belongs(bot)) throw new Error('Unknown bot');
  if (action === 'present' || action === 'stop') {
    if (action === 'present' && !['in_call_recording','in_call_not_recording'].includes(bot.status_changes?.at(-1)?.code)) {
      throw new Error('Check admission before presenting');
    }
    return presentSnapshot(base + id + '/', auth, action === 'stop', invite);
  }
  if (action === 'chat') {
    if (!['chat', 'voice'].includes(bot.metadata.ac_mode) ||
        bot.status_changes?.at(-1)?.code !== 'in_call_recording') throw new Error('Meeting chat unavailable');
    await request(base + id + '/send_chat_message/', auth, { to: 'everyone', message });
    return { message: 'Chat request accepted. Check the meeting for delivery.' };
  }
  if (action === 'cancel') {
    const time = Date.parse(text(bot.join_at)) - Date.now();
    const status = bot.status_changes?.at(-1)?.code;
    if (!(time > 0) || bot.recordings?.length || (status && !['ready', 'scheduled'].includes(status))) {
      throw new Error('Expected a scheduled bot');
    }
    // Recall directs cancellations inside its ten-minute start window to leave_call.
    if (time <= 600_000) await request(base + id + '/leave_call/', auth, {});
    else {
      const response = await safeFetch(base + id + '/', {
        method: 'DELETE', headers: auth, redirect: 'error', signal: AbortSignal.timeout(15_000),
      });
      await response.body?.cancel();
      if (!response.ok) throw new Error('Cancellation not confirmed');
    }
    return { message: 'Cancellation requested. Confirm in Recall. Calendar entries are unchanged.' };
  }
  if (action === 'leave') {
    if (['done', 'fatal', 'call_ended'].includes(bot.status_changes?.at(-1)?.code)) return { message: 'Meeting ended.' };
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
  args: Record<string, unknown>, invite?: unknown, extended = false) {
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
            ? 'mutation Invite($url: String!, $duration: Int!) { addToLiveMeeting(meeting_link: $url, duration: $duration) { success } }'
            : 'query Read($id: String!) { transcript(id: $id) { sentences { speaker_name text } } }';
        const variables = list ? {} : action === 'join' ? { url: meetingInvite(invite), duration: extended ? 60 : 15 } : { id };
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
      case 'recall': return await recall(config, serverId, action, id, offset, text(args.text), invite, extended);
    }
  } catch {
    throw new BadRequestException('Check the provider, plan and meeting access before trying again.');
  }
}
