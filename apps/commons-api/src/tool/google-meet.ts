import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import type { OAuthTokenInjectionService } from '~/oauth/oauth-token-injection.service';
import { assertWorkspaceActionAvailable } from '~/oauth/connector-policy';
import { providerBytes } from '~/mcp/provider-json';
import { safeFetch } from '~/utils/safe-fetch';

const provider = 'google_workspace';
const base = 'https://meet.googleapis.com/v2/';
const prefix = 'https://www.googleapis.com/auth/meetings.space.';
const invalid = () => new BadRequestException('Check the Meet code, selected action and confirmation.');
const codePattern = /^(?:https:\/\/meet\.google\.com\/)?([a-z]{3}-[a-z]{4}-[a-z]{3})\/?$/i;
const recordPattern = /^conferenceRecords\/[\w-]{1,256}$/;
const transcriptPattern = /^conferenceRecords\/[\w-]{1,256}\/transcripts\/[\w-]{1,256}$/;
const roomPattern = /^spaces\/[\w-]{1,256}$/;

type Space = {
  name?: string; meetingCode?: string;
  config?: { artifactConfig?: {
    transcriptionConfig?: { autoTranscriptionGeneration?: string };
    smartNotesConfig?: { autoSmartNotesGeneration?: string };
  } };
};

type Timed = { startTime?: string; endTime?: string };
type Artifact = Timed & { name?: string; state?: string; docsDestination?: { document?: string } };
type Page = {
  conferenceRecords?: (Timed & { name: string })[];
  transcripts?: Artifact[]; smartNotes?: Artifact[];
  transcriptEntries?: (Timed & { text?: string; languageCode?: string })[];
  nextPageToken?: string;
};

function spaceResult(space: Space) {
  const code = space.meetingCode?.match(codePattern)?.[1];
  if (!code) throw invalid();
  const settings = space.config?.artifactConfig;
  return {
    code, url: 'https://meet.google.com/' + code,
    transcription: settings?.transcriptionConfig?.autoTranscriptionGeneration === 'ON',
    smartNotes: settings?.smartNotesConfig?.autoSmartNotesGeneration === 'ON',
  };
}

function times(row: Timed) {
  return { startTime: row.startTime, endTime: row.endTime };
}

// Explicit, account-bound owner requests only. No tool dispatch, chat input,
// storage, content logging, media stream or Drive permission is involved.
export async function googleMeet(tokens: OAuthTokenInjectionService, owner: string, input: unknown) {
  if (!owner || !input || typeof input !== 'object' || Array.isArray(input)) throw invalid();
  const body = input as Record<string, unknown>;
  const { action, connectionId, confirmed, consent, meeting, transcription, smartNotes, record, transcript, pageToken } = body;
  if (confirmed !== true || typeof connectionId !== 'string' || !connectionId || connectionId.length > 128) throw invalid();

  function only(...keys: string[]) {
    const allowed = new Set(['connectionId', 'action', 'confirmed', ...keys]);
    if (Object.keys(body).some(field => !allowed.has(field))) throw invalid();
  }

  async function request<T>(scope: 'settings' | 'created' | 'readonly', path: string, method = 'GET', data?: object): Promise<T> {
    const oauthScopes = [prefix + scope];
    assertWorkspaceActionAvailable(provider, oauthScopes);
    const url = base + path;
    const { headers } = await tokens.injectOAuthToken({
      toolConfig: { authType: 'oauth2', oauthProviderKey: provider, oauthScopes },
      sessionInitiator: owner, expectedConnectionId: connectionId as string,
      httpRequest: { url, method, headers: { Accept: 'application/json', ...(data && { 'Content-Type': 'application/json' }) } },
    });
    try {
      const res = await safeFetch(url, {
        headers, method, body: data && JSON.stringify(data), redirect: 'error', signal: AbortSignal.timeout(12_000),
      });
      if ([400, 403, 404, 412].includes(res.status)) {
        if (method === 'PATCH' && res.status === 403 && res.body) {
          // Return a stable eligibility code only. Errors can contain provider
          // identifiers and must never be forwarded or logged.
          const detail = await providerBytes(new Response(res.body), 32_768)
            .then(bytes => JSON.parse(bytes.toString('utf8'))).catch(() => null);
          if (Array.isArray(detail?.error?.details) && detail.error.details.some((d: any) => d?.reason === 'FEATURE_UNAVAILABLE_TO_USER')) {
            throw new ForbiddenException({ statusCode: 403, code: 'MEET_FEATURE_UNAVAILABLE',
              message: 'This Google account cannot change the selected setting.' });
          }
        } else await res.body?.cancel();
        throw new ForbiddenException('Check the meeting link, host permissions and Workspace feature availability.');
      }
      return JSON.parse((await providerBytes(res, 2_000_000)).toString('utf8'));
    } catch (err) {
      if (err instanceof ForbiddenException) throw err;
      throw new ServiceUnavailableException('Google Meet could not confirm this request. Check Meet before retrying.');
    }
  }

  if (action === 'create') {
    only();
    return spaceResult(await request<Space>('created', 'spaces', 'POST', {}));
  }

  const code = typeof meeting === 'string' && meeting.trim().match(codePattern)?.[1]?.toLowerCase();
  if (action === 'settings' || action === 'update') {
    if (!code) throw invalid();
    if (action === 'settings') {
      only('meeting');
      return spaceResult(await request<Space>('settings', 'spaces/' + code));
    }
    only('meeting', 'consent', 'transcription', 'smartNotes');
    if ((transcription === undefined && smartNotes === undefined) ||
        (transcription !== undefined && typeof transcription !== 'boolean') ||
        (smartNotes !== undefined && typeof smartNotes !== 'boolean') ||
        ((transcription || smartNotes) && consent !== true)) throw invalid();
    const current = await request<Space>('settings', 'spaces/' + code);
    if (!current.name || !roomPattern.test(current.name) || current.meetingCode !== code) throw invalid();
    const mask: string[] = [];
    const artifactConfig: Record<string, object> = {};
    if (transcription !== undefined) {
      mask.push('config.artifactConfig.transcriptionConfig.autoTranscriptionGeneration');
      artifactConfig.transcriptionConfig = { autoTranscriptionGeneration: transcription ? 'ON' : 'OFF' };
    }
    if (smartNotes !== undefined) {
      mask.push('config.artifactConfig.smartNotesConfig.autoSmartNotesGeneration');
      artifactConfig.smartNotesConfig = { autoSmartNotesGeneration: smartNotes ? 'ON' : 'OFF' };
    }
    const path = current.name + '?' + new URLSearchParams({ updateMask: mask.join(',') });
    return spaceResult(await request<Space>('settings', path, 'PATCH', { name: current.name, config: { artifactConfig } }));
  }

  const query = new URLSearchParams({ pageSize: action === 'entries' ? '50' : '10' });
  if (pageToken !== undefined) {
    if (typeof pageToken !== 'string' || !pageToken.length || pageToken.length > 4096) throw invalid();
    query.set('pageToken', pageToken);
  }
  if (action === 'records' && code) {
    only('meeting', 'pageToken');
    // Never enumerate the user's other meeting rooms.
    query.set('filter', 'space.meeting_code = "' + code + '"');
    const page = await request<Page>('readonly', 'conferenceRecords?' + query);
    return {
      records: (page.conferenceRecords ?? []).filter(r => recordPattern.test(r.name)).map(r => ({ name: r.name, ...times(r) })),
      nextPageToken: page.nextPageToken,
    };
  }
  if ((action === 'transcripts' || action === 'smartNotes') && typeof record === 'string' && recordPattern.test(record)) {
    only('record', 'pageToken');
    const page = await request<Page>('readonly', record + '/' + action + '?' + query);
    const files = (page[action] ?? []).flatMap(row => {
      if (!row.name?.startsWith(record + '/' + action + '/') || !/^[\w-]{1,256}$/.test(row.name.split('/')[3]) ||
          row.name.split('/').length !== 4) return [];
      const id = row.docsDestination?.document;
      const url = id && /^[\w-]{1,256}$/.test(id) ? 'https://docs.google.com/document/d/' + id + '/view' : undefined;
      return [{ ...times(row), name: row.name, state: row.state, url }];
    });
    return { files, nextPageToken: page.nextPageToken };
  }
  if (action === 'entries' && typeof transcript === 'string' && transcriptPattern.test(transcript)) {
    only('transcript', 'pageToken');
    const page = await request<Page>('readonly', transcript + '/entries?' + query);
    return {
      entries: (page.transcriptEntries ?? []).map(r => ({ ...times(r), text: r.text, languageCode: r.languageCode })),
      nextPageToken: page.nextPageToken,
    };
  }
  throw invalid();
}
