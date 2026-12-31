import { googleMeet } from './google-meet';
import { OAuthTokenInjectionService } from '~/oauth/oauth-token-injection.service';
import { safeFetch } from '~/utils/safe-fetch';

jest.mock('~/utils/safe-fetch', () => ({ safeFetch: jest.fn() }));
const http = safeFetch as jest.Mock;
const scope = 'https://www.googleapis.com/auth/meetings.space.';
const meeting = 'https://meet.google.com/abc-defg-hij';
const base = { connectionId: 'selected', confirmed: true };
const room = { name: 'spaces/stable_ID', meetingCode: 'abc-defg-hij', phoneAccess: 'private number' };
const account = { status: 'active', connectionId: base.connectionId, scopes: ['settings', 'readonly', 'created'].map(x => scope + x) };
const resolve = jest.fn().mockResolvedValue(account);
const grant = jest.fn().mockResolvedValue('synthetic');
const tokens = new OAuthTokenInjectionService({ getConnectionByOwner: resolve, incrementUsage: jest.fn() } as any,
  { getFreshAccessToken: grant } as any);
const run = (input: object) => googleMeet(tokens, 'owner', { ...base, ...input });
const reply = (body: object) => http.mockResolvedValueOnce(new Response(JSON.stringify(body)));

describe('Meet v2 private controls', () => {
  const origin = process.env.APP_ORIGIN;
  beforeEach(() => {
    jest.clearAllMocks();
    http.mockReset();
    process.env.APP_ORIGIN = 'https://staging.agentcommons.io';
  });
  afterEach(() => {
    if (origin == null) delete process.env.APP_ORIGIN; else process.env.APP_ORIGIN = origin;
  });

  it('distinguishes ineligible Workspace features without relaying raw Google errors', async () => {
    reply(room);
    http.mockResolvedValueOnce(Response.json({ error: { message: 'private', details: [{ reason: 'FEATURE_UNAVAILABLE_TO_USER' }] } }, { status: 403 }));
    await expect(run({ action: 'update', meeting, transcription: false })).rejects.toMatchObject({
      response: { code: 'MEET_FEATURE_UNAVAILABLE', statusCode: 403 },
    });
  });

  it('rejects invalid URLs, unconfirmed operations, other accounts and invalid paths before access', async () => {
    for (const input of [
      { action: 'settings', meeting: meeting + '?authuser=0' },
      { action: 'settings', meeting: meeting.replace('.com', '.com.invalid') },
      { action: 'settings', meeting, connectionId: 'swapped' },
      { action: 'create', confirmed: false },
      { action: 'update', meeting, transcription: true },
      { action: 'update', meeting, smartNotes: true, consent: 'true' },
      { action: 'update', meeting, smartNotes: false, recording: true },
      { action: 'records', meeting: 'abc-defg-hij" or "x' },
      { action: 'transcripts', record: 'conferenceRecords/../spaces' },
      { action: 'entries', transcript: 'conferenceRecords/id/transcripts/../../list' },
    ]) await expect(run(input)).rejects.toThrow();
    expect(grant).not.toHaveBeenCalled();
    expect(http).not.toHaveBeenCalled();
  });

  it('blocks pending actions on production even with a broad grant, and matches the existing account', async () => {
    process.env.APP_ORIGIN = 'https://www.agentcommons.io';
    await expect(run({ action: 'create' })).rejects.toThrow(/verification/);
    await expect(run({ action: 'records', meeting })).rejects.toThrow(/verification/);
    await expect(run({ action: 'entries', transcript: 'conferenceRecords/r/transcripts/t' })).rejects.toThrow(/verification/);
    expect(resolve).not.toHaveBeenCalled();
    resolve.mockResolvedValueOnce({ ...account, scopes: [scope + 'readonly'] });
    await expect(run({ action: 'settings', meeting })).rejects.toThrow();
    expect(grant).not.toHaveBeenCalled();
    reply(room);
    await expect(run({ action: 'settings', meeting })).resolves.toEqual({
      code: 'abc-defg-hij', url: meeting, transcription: false, smartNotes: false,
    });
    expect(resolve).toHaveBeenCalledWith('owner', 'google_workspace', 'user');
    expect(http).toHaveBeenCalledWith('https://meet.googleapis.com/v2/spaces/abc-defg-hij',
      expect.objectContaining({ redirect: 'error', method: 'GET', headers: expect.objectContaining({ Authorization: 'Bearer synthetic' }) }));
  });

  it('patches only selected fields using a canonical resource and never follows a provider URL', async () => {
    reply(room);
    reply({ ...room, config: { artifactConfig: { smartNotesConfig: { autoSmartNotesGeneration: 'ON' } } } });
    await expect(run({ action: 'update', meeting, smartNotes: true, consent: true })).resolves.toMatchObject({ smartNotes: true });
    const [url, init] = http.mock.calls[1];
    expect(url).toBe('https://meet.googleapis.com/v2/spaces/stable_ID?updateMask=config.artifactConfig.smartNotesConfig.autoSmartNotesGeneration');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body)).toEqual({ name: room.name, config: { artifactConfig: { smartNotesConfig: { autoSmartNotesGeneration: 'ON' } } } });
    reply({ ...room, name: 'spaces/../../account' });
    await expect(run({ action: 'update', meeting, transcription: false })).rejects.toThrow();
    expect(http).toHaveBeenCalledTimes(3);
  });

  it('limits records to the selected space and projects document links, pages and transcript content', async () => {
    const record = 'conferenceRecords/one', transcript = record + '/transcripts/text';
    reply(room);
    await expect(run({ action: 'create' })).resolves.toMatchObject({ url: meeting });
    reply({ conferenceRecords: [{ name: record, phoneAccess: 'private' }], nextPageToken: 'second' });
    await expect(run({ action: 'records', meeting })).resolves.toEqual({ records: [{ name: record }], nextPageToken: 'second' });
    expect(new URL(http.mock.calls[1][0]).searchParams.get('filter')).toEqual('space.meeting_code = "abc-defg-hij"');
    reply({ smartNotes: [{ name: record + '/smartNotes/one', docsDestination: { document: 'id', exportUri: 'https://untrusted.invalid' } }] });
    await expect(run({ action: 'smartNotes', record })).resolves.toMatchObject({ files: [{ url: 'https://docs.google.com/document/d/id/view' }] });
    reply({ transcripts: [{ name: transcript }] });
    await expect(run({ action: 'transcripts', record })).resolves.toMatchObject({ files: [{ name: transcript }] });
    reply({ transcriptEntries: [{ text: 'Synthetic test', participant: 'private' }] });
    await expect(run({ action: 'entries', transcript, pageToken: 'test&x=1' })).resolves.toEqual({ entries: [{ text: 'Synthetic test' }] });
    expect(new URL(http.mock.calls[4][0]).searchParams.get('pageToken')).toBe('test&x=1');
  });

  it('hides provider responses and does not retry writes', async () => {
    http.mockResolvedValueOnce(new Response('private data', { status: 503 }));
    await expect(run({ action: 'create' })).rejects.toThrow(/Check Meet/);
    expect(http).toHaveBeenCalledTimes(1);
  });
});
