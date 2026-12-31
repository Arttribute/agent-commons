import { directMeeting } from './direct-meetings';
import { OAuthTokenInjectionService } from '~/oauth/oauth-token-injection.service';
import { safeFetch } from '~/utils/safe-fetch';

jest.mock('~/utils/safe-fetch', () => ({ safeFetch: jest.fn() }));
const http = safeFetch as jest.Mock;
const account = { status: 'active', connectionId: 'selected', providerUserId: 'host',
  scopes: ['meeting:write:meeting', 'meeting:read:meeting', 'cloud_recording:read:meeting_transcript',
    'Calendars.ReadWrite', 'OnlineMeetings.Read', 'OnlineMeetingTranscript.Read.All'] };
const resolve = jest.fn().mockResolvedValue(account);
const grant = jest.fn().mockResolvedValue('synthetic');
const tokens = new OAuthTokenInjectionService({ getConnectionByOwner: resolve } as any, { getFreshAccessToken: grant } as any);
const run = (provider: 'zoom' | 'teams', input: object) =>
  directMeeting(tokens, 'owner', provider, { connectionId: account.connectionId, confirmed: true, ...input });
const json = (data: object) => http.mockResolvedValueOnce(Response.json(data));
const create = { action: 'create', title: 'Synthetic', startsAt: '2099-12-31T18:00:00Z', minutes: 45 };
const meetingId = '12345678912';
const zoom = 'https://us02web.zoom.us/j/' + meetingId + '?pwd=secret';
const teams = 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=%7B%7D';
const vtt = 'WEBVTT\n\n00:01.000 --> 00:02.000\nSynthetic';

describe('direct meeting owner controls', () => {
  beforeEach(() => { jest.clearAllMocks(); http.mockReset(); });

  it('refuses arbitrary fields, path construction, cross-provider links and missing confirmation', async () => {
    for (const input of [{ ...create, attendees: ['other'] }, { ...create, confirmed: 1 },
      { ...create, minutes: 0 }, { ...create, startsAt: '2099-02-30T12:00:00Z' },
      { ...create, startsAt: '2020-01-01T12:00:00Z' }, { ...create, title: ' ' },
      { action: 'details', joinUrl: zoom }, { action: 'details', joinUrl: teams.replace('.com', '.com.evil.test') },
      { action: 'details', joinUrl: teams + "' or true" },
      { action: 'transcript', meetingId: '..', transcriptId: 'file' },
      { action: 'transcript', meetingId, transcriptId: 'file?access_token=bad' },
      { action: 'transcripts', meetingId: 'a/../b' }]) {
      await expect(run('teams', input)).rejects.toThrow();
    }
    await expect(run('zoom', { action: 'details', meetingId: '1234567890/recordings' })).rejects.toThrow();
    await expect(run('zoom', { ...create, connectionId: 'different' })).rejects.toThrow();
    expect(grant).not.toHaveBeenCalled();
    expect(http).not.toHaveBeenCalled();
  });

  it('requires an active user connection for the exact action, even after a refresh', async () => {
    for (const patch of [{ scopes: ['meeting:read:meeting'] }, { status: 'revoked' }, { providerUserId: '' }]) {
      resolve.mockResolvedValueOnce({ ...account, ...patch });
      await expect(run('zoom', create)).rejects.toThrow();
    }
    expect(grant).not.toHaveBeenCalled();
    resolve.mockResolvedValueOnce(account).mockResolvedValueOnce({ ...account, scopes: [] });
    await expect(run('teams', create)).rejects.toThrow();
    expect(http).not.toHaveBeenCalled();
  });

  it('schedules only as the user, without exposing host credentials or starting a recording', async () => {
    const record = { join_url: zoom, id: +meetingId, host_id: 'host', start_url: 'private', password: 'hidden' };
    json(record);
    expect(await run('zoom', create)).toEqual({ meetingId, joinUrl: zoom });
    expect(resolve).toHaveBeenCalledWith('owner', 'zoom', 'user');
    const [url, init] = http.mock.calls[0];
    expect(url).toBe('https://api.zoom.us/v2/users/me/meetings');
    expect(init).toMatchObject({ redirect: 'error', method: 'POST', headers: { Authorization: 'Bearer synthetic' } });
    expect(JSON.parse(init.body)).toMatchObject({ duration: 45, settings: { auto_recording: 'none', waiting_room: true, join_before_host: false } });
    json({ ...record, host_id: 'other' });
    await expect(run('zoom', { action: 'details', meetingId })).rejects.toThrow();
    json({ ...record, join_url: 'https://zoom.us/j/000000000' });
    await expect(run('zoom', { action: 'details', meetingId })).rejects.toThrow();
  });

  it('only downloads a selected Zoom transcript from a vetted route', async () => {
    const input = { action: 'transcript', meetingId };
    const url = 'https://us02web.zoom.us/rec/meeting/transcript/download/episode.1';
    for (const bad of [url.replace('zoom.us', 'zoom.us.invalid'), url.replace('zoom.us', 'zoom.us@evil.test'),
      url.replace('/transcript/', '/audio/'), url + '?token=oops', url.replace('https:', 'http:')]) {
      json({ host_id: 'host', can_download: true, download_url: bad });
      await expect(run('zoom', input)).rejects.toThrow();
    }
    json({ host_id: 'another', can_download: true, download_url: url });
    await expect(run('zoom', input)).rejects.toThrow();
    expect(http).toHaveBeenCalledTimes(6);
    json({ host_id: 'host', can_download: true, download_url: url });
    http.mockResolvedValueOnce(new Response(vtt));
    await expect(run('zoom', input)).resolves.toEqual({ text: vtt });
    expect(http).toHaveBeenLastCalledWith(url, expect.objectContaining({ redirect: 'error', method: 'GET' }));
  });

  it('creates an empty Teams calendar event and looks up the separate meeting by exact join link', async () => {
    json({ id: 'event', onlineMeeting: { joinUrl: teams }, organizer: 'private' });
    expect(await run('teams', create)).toEqual({ eventId: 'event', title: create.title, joinUrl: teams, startsAt: new Date(create.startsAt).toISOString() });
    const [url, init] = http.mock.calls[0];
    expect(url).toBe('https://graph.microsoft.com/v1.0/me/events');
    expect(JSON.parse(init.body)).toMatchObject({ onlineMeetingProvider: 'teamsForBusiness', attendees: [],
      end: { dateTime: '2099-12-31T18:45:00.000', timeZone: 'UTC' } });
    json({ value: [{ id: 'meeting', joinWebUrl: teams, participants: ['other'] }] });
    expect(await run('teams', { action: 'details', joinUrl: teams })).toEqual({ meetingId: 'meeting', joinUrl: teams });
    expect(new URL(http.mock.calls[1][0]).searchParams.get('$filter')).toBe("JoinWebUrl eq '" + teams + "'");
  });

  it('keeps Graph content URLs, next links and upstream errors private', async () => {
    json({ value: [{ id: 'file=', transcriptContentUrl: 'private' }, { id: 'wrong', meetingId: 'other' }], '@odata.nextLink': 'private' });
    expect(await run('teams', { action: 'transcripts', meetingId })).toEqual({ transcripts: [{ transcriptId: 'file=' }] });
    const input = { action: 'transcript', meetingId, transcriptId: 'file=' };
    http.mockResolvedValueOnce(new Response(vtt));
    expect(await run('teams', input)).toEqual({ text: vtt });
    expect(http.mock.calls[1][0]).toBe('https://graph.microsoft.com/v1.0/me/onlineMeetings/' + meetingId + '/transcripts/file%3D/content');
    for (const response of [new Response('private', { status: 403 }), new Response('login'), new Response(vtt, { headers: { 'content-length': '2000001' } })]) {
      http.mockResolvedValueOnce(response);
      await expect(run('teams', input)).rejects.toThrow(/Check/);
    }
  });
});
