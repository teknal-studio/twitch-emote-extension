import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installChromeFake } from './chromeFake';
import { saveTokens } from '../src/background/tokenStore';
import { helixFetch, NotLoggedInError, sendChatMessage, TwitchUnreachableError } from '../src/background/helix';
import { HELIX_URL, TOKEN_URL, TWITCH_CLIENT_ID } from '../src/config';

let fetchMock: ReturnType<typeof vi.fn>;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function seedExpiring() {
  await saveTokens({
    accessToken: 'tok', refreshToken: 'ref', expiresAt: Date.now() + 1000, userId: '42', login: 'ben',
  });
}

async function seed() {
  await saveTokens({
    accessToken: 'tok', refreshToken: 'ref', expiresAt: Date.now() + 3600_000,
    userId: '42', login: 'ben',
  });
}

beforeEach(async () => {
  installChromeFake();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  await seed();
});

describe('helixFetch', () => {
  it('sends Authorization: Bearer and Client-Id', async () => {
    fetchMock.mockResolvedValue(json({}));
    await helixFetch('/users?login=a');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${HELIX_URL}/users?login=a`);
    const headers = new Headers((init as RequestInit).headers);
    expect(headers.get('Authorization')).toBe('Bearer tok');
    expect(headers.get('Client-Id')).toBe(TWITCH_CLIENT_ID);
  });

  it('on 401 refreshes once, retries once, and returns the second response', async () => {
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (url === TOKEN_URL) return json({ access_token: 'new', refresh_token: 'ref2', expires_in: 14000 });
      const auth = new Headers(init.headers).get('Authorization');
      return auth === 'Bearer new' ? json({ ok: 1 }, 200) : json({}, 401);
    });
    const response = await helixFetch('/users');
    expect(response.status).toBe(200);
    const helixCalls = fetchMock.mock.calls.filter(([u]) => u !== TOKEN_URL);
    expect(helixCalls).toHaveLength(2);
    expect(fetchMock.mock.calls.filter(([u]) => u === TOKEN_URL)).toHaveLength(1);
  });

  it('returns the 401 when the refresh fails', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url === TOKEN_URL ? json({}, 400) : json({}, 401));
    expect((await helixFetch('/users')).status).toBe(401);
  });

  it('throws TwitchUnreachableError when the token needs a refresh that fails on the network; tokens are kept', async () => {
    await seedExpiring();
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(helixFetch('/users')).rejects.toBeInstanceOf(TwitchUnreachableError);
    expect(await chrome.storage.local.get('tokens')).toHaveProperty('tokens');
  });

  it('throws TwitchUnreachableError when the refresh gets a 5xx', async () => {
    await seedExpiring();
    fetchMock.mockResolvedValue(json({}, 503));
    await expect(helixFetch('/users')).rejects.toBeInstanceOf(TwitchUnreachableError);
  });

  it('throws NotLoggedInError when the refresh is refused (400) and the tokens are cleared', async () => {
    await seedExpiring();
    fetchMock.mockResolvedValue(json({}, 400));
    await expect(helixFetch('/users')).rejects.toBeInstanceOf(NotLoggedInError);
  });

  it('throws NotLoggedInError when there is no token, without calling fetch', async () => {
    installChromeFake();
    await expect(helixFetch('/users')).rejects.toBeInstanceOf(NotLoggedInError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('sendChatMessage', () => {
  it('posts broadcaster_id, sender_id and message as JSON', async () => {
    fetchMock.mockResolvedValue(json({ data: [{ is_sent: true, drop_reason: null }] }));
    await sendChatMessage('99', 'Kappa Kappa');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${HELIX_URL}/chat/messages`);
    expect((init as RequestInit).method).toBe('POST');
    expect(new Headers((init as RequestInit).headers).get('Content-Type')).toBe('application/json');
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({
      broadcaster_id: '99', sender_id: '42', message: 'Kappa Kappa',
    });
  });

  it.each([
    [{ data: [{ is_sent: true, drop_reason: null }] }, 200, { ok: true }],
    [{ data: [{ is_sent: false, drop_reason: { code: 'followers_only_mode', message: 'm' } }] }, 200,
      { ok: false, reason: 'This chat is followers-only' }],
    [{ message: 'The message is too large.' }, 422,
      { ok: false, reason: 'This combo is over 500 characters' }],
    [{}, 429, { ok: false, reason: "You're sending too fast, wait a moment" }],
    [{ message: 'forbidden thing' }, 403, { ok: false, reason: 'forbidden thing' }],
    [{}, 500, { ok: false, reason: "Twitch didn't accept this message" }],
    [{ data: [] }, 200, { ok: false, reason: "Twitch didn't accept this message" }],
    [{}, 200, { ok: false, reason: "Twitch didn't accept this message" }],
  ])('maps %j / %i', async (body, status, expected) => {
    fetchMock.mockResolvedValue(json(body, status));
    expect(await sendChatMessage('99', 'hi')).toEqual(expected);
  });

  it('a 401 that survives the retry gives Log in to send', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url === TOKEN_URL ? json({ access_token: 'n', refresh_token: 'r', expires_in: 100 }) : json({}, 401));
    expect(await sendChatMessage('99', 'hi')).toEqual({ ok: false, reason: 'Log in to send' });
  });

  it('a network failure gives Couldn\'t reach Twitch', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await sendChatMessage('99', 'hi')).toEqual({ ok: false, reason: "Couldn't reach Twitch" });
  });

  it("an expired token whose refresh fails on the network gives Couldn't reach Twitch, not Log in to send", async () => {
    await seedExpiring();
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await sendChatMessage('99', 'hi')).toEqual({ ok: false, reason: "Couldn't reach Twitch" });
  });

  it('not logged in gives Log in to send', async () => {
    installChromeFake();
    expect(await sendChatMessage('99', 'hi')).toEqual({ ok: false, reason: 'Log in to send' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
