import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installChromeFake, type ChromeFake } from './chromeFake';
import { saveTokens } from '../src/background/tokenStore';
import { resolveChannel } from '../src/background/channels';

let fake: ChromeFake;
let fetchMock: ReturnType<typeof vi.fn>;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(async () => {
  fake = installChromeFake();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  await saveTokens({
    accessToken: 'tok', refreshToken: 'ref', expiresAt: Date.now() + 3600_000,
    userId: '42', login: 'ben',
  });
});

describe('resolveChannel', () => {
  it('returns null without fetching when the address is not a channel', async () => {
    expect(await resolveChannel('https://twitch.tv/directory')).toBeNull();
    expect(await resolveChannel(undefined)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('looks up /users?login= and returns { login, id, displayName }', async () => {
    fetchMock.mockResolvedValue(json({ data: [{ id: '7', login: 'shroud', display_name: 'Shroud' }] }));
    expect(await resolveChannel('https://www.twitch.tv/Shroud')).toEqual({
      login: 'shroud', id: '7', displayName: 'Shroud',
    });
    expect(fetchMock.mock.calls[0][0]).toContain('/users?login=shroud');
    expect(fake.local.channels).toEqual({ shroud: { login: 'shroud', id: '7', displayName: 'Shroud' } });
  });

  it('returns null when Twitch returns no user, and does not cache it', async () => {
    fetchMock.mockResolvedValue(json({ data: [] }));
    expect(await resolveChannel('https://twitch.tv/nobody')).toBeNull();
    expect(fake.local.channels).toBeUndefined();
  });

  it('returns null and caches nothing on a failed request', async () => {
    fetchMock.mockResolvedValueOnce(json({}, 500));
    expect(await resolveChannel('https://twitch.tv/shroud')).toBeNull();
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    expect(await resolveChannel('https://twitch.tv/shroud')).toBeNull();
    expect(fake.local.channels).toBeUndefined();
  });

  it('second lookup of the same login is served from storage', async () => {
    fetchMock.mockResolvedValue(json({ data: [{ id: '7', login: 'shroud', display_name: 'Shroud' }] }));
    await resolveChannel('https://twitch.tv/shroud');
    const again = await resolveChannel('https://twitch.tv/popout/shroud/chat');
    expect(again?.id).toBe('7');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns null when the token refresh cannot reach Twitch', async () => {
    await saveTokens({ accessToken: 'tok', refreshToken: 'ref', expiresAt: Date.now() + 1000, userId: '42', login: 'ben' });
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await resolveChannel('https://twitch.tv/shroud')).toBeNull();
    expect(fake.local.channels).toBeUndefined();
  });

  it('returns null when logged out', async () => {
    installChromeFake();
    expect(await resolveChannel('https://twitch.tv/shroud')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns null for a leftover cached channel when logged out', async () => {
    fake.local.channels = { shroud: { login: 'shroud', id: '7', displayName: 'Shroud' } };
    delete fake.local.tokens;
    expect(await resolveChannel('https://twitch.tv/shroud')).toBeNull();
  });
});
