import { network, sendSocialPost, socialDraft, verifySocialProfile } from './social-profile';

describe('Public agent profiles', () => {
  const original = global.fetch;
  const api = jest.fn();
  beforeEach(() => { global.fetch = api.mockReset(); });
  afterEach(() => { global.fetch = original; });
  const response = (body: unknown) => ({ ok: true, json: async () => body });
  const x = { id: '21', username: 'newsagent', description: 'AI agent operated by Example' };

  it('only accepts the declared networks and plain drafts with room for the disclosure', () => {
    expect(() => network('constructor')).toThrow();
    for (const draft of [{ text: 'a'.repeat(280) }, { text: ' ' }, { text: '\u202ehello' },
      { text: 'hello', imageUrl: 'https://example.com/photo.jpg' }, { text: 'post', approved: true }]) {
      expect(() => socialDraft('x', draft)).toThrow();
    }
    expect(socialDraft('x', { text: '  Hello  ' })).toEqual({ text: 'AI agent · Hello' });
    expect(api).not.toHaveBeenCalled();
  });

  it.each(['https://example.org/file.png', 'http://example.org/a.jpg', 'https://user:secret@example.org/a.jpg',
    'https://example.org/a.jpg?key=secret', 'https://example.org/a.jpg#id', 'https://127.0.0.1/p.jpg',
    'https://host.local/p.jpg', 'https://internal/p.jpg', 'file:///tmp/file.jpeg'])('rejects unsafe photo address %s', imageUrl => {
    expect(() => socialDraft('instagram', { text: 'Caption', imageUrl })).toThrow();
    expect(api).not.toHaveBeenCalled();
  });

  it.each([{ id: '12' }, { username: 'other' }, { description: 'I like my AI agent' }, { description: '' }])(
    'stops before publishing when the profile or disclosure changes', async patch => {
      api.mockResolvedValueOnce(response({ data: { ...x, ...patch } }));
      await expect(sendSocialPost('x', 'private', '21', x.username, { text: 'News' })).rejects.toThrow();
      expect(api).toHaveBeenCalledTimes(1);
    });

  it('checks the profile and publishes exactly the reviewed text', async () => {
    api.mockResolvedValueOnce(response({ data: x })).mockResolvedValueOnce(response({ data: { id: '54' } }));
    await expect(sendSocialPost('x', 'private', '21', x.username, { text: 'News' })).resolves.toEqual({ postId: '54' });
    expect(api.mock.calls[1][0]).toBe('https://api.x.com/2/tweets');
    expect(JSON.parse(api.mock.calls[1][1].body)).toEqual({ text: 'AI agent · News' });
  });

  it('only sends the URL to Meta and publishes the container once', async () => {
    api.mockResolvedValueOnce(response({ user_id: '21', username: x.username, biography: x.description }))
      .mockResolvedValueOnce(response({ id: '38' })).mockResolvedValueOnce(response({ id: '67' }));
    const imageUrl = 'https://images.example.org/public.jpg';
    await expect(sendSocialPost('instagram', 'private', '21', x.username, { text: 'News', imageUrl })).resolves.toEqual({ postId: '67' });
    expect(api).toHaveBeenCalledTimes(3);
    for (const [url, options] of api.mock.calls) {
      expect(new URL(url).origin).toBe('https://graph.instagram.com');
      expect(url).not.toContain('private');
      expect(options.redirect).toBe('error');
    }
    expect(JSON.parse(api.mock.calls[1][1].body)).toEqual({ image_url: imageUrl, caption: 'AI agent · News' });
    expect(JSON.parse(api.mock.calls[2][1].body)).toEqual({ creation_id: '38' });
  });

  it('never returns provider diagnostics or credentials on network errors', async () => {
    api.mockRejectedValueOnce(new Error('private'));
    await expect(verifySocialProfile('x', 'private', '21', x.username)).rejects.toThrow(/^The provider did not confirm the operation\. Check the account before trying again\.$/);
  });
});
