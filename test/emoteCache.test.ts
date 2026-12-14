import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installChromeFake, type ChromeFake } from './chromeFake';
import { saveTokens } from '../src/background/tokenStore';
import { getEmotes } from '../src/background/emoteCache';
import { NotLoggedInError, TwitchUnreachableError } from '../src/background/helix';
import type { EmoteList } from '../src/shared/types';

let fake: ChromeFake;
let fetchMock: ReturnType<typeof vi.fn>;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const api = (id: string, owner = '0', over: object = {}) => ({
  id, name: `E${id}`, emote_type: 'globals', emote_set_id: '0', owner_id: owner,
  format: ['static', 'animated'], scale: ['1.0', '2.0'], theme_mode: ['light', 'dark'], ...over,
});
const TEMPLATE = 'https://static-cdn.jtvnw.net/emoticons/v2/{{id}}/{{format}}/{{theme_mode}}/{{scale}}';

/** Routes /chat/emotes/user and /users requests to the handlers. */
function route(handlers: {
  emotes?: (params: URLSearchParams) => Response;
  users?: (params: URLSearchParams) => Response;
}) {
  fetchMock.mockImplementation(async (url: string) => {
    const u = new URL(url);
    if (u.pathname.endsWith('/chat/emotes/user')) return handlers.emotes!(u.searchParams);
    if (u.pathname.endsWith('/users')) return handlers.users!(u.searchParams);
    return json({}, 404);
  });
}
const callsTo = (suffix: string) =>
  fetchMock.mock.calls.filter(([u]) => new URL(u as string).pathname.endsWith(suffix));

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
  fake = installChromeFake();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  await saveTokens({
    accessToken: 'tok', refreshToken: 'ref', expiresAt: Date.now() + 10 * 3600_000,
    userId: '42', login: 'ben',
  });
});
afterEach(() => vi.useRealTimers());

const noUsers = () => json({ data: [] });

describe('getEmotes', () => {
  it('follows pagination.cursor until it is absent and merges every page', async () => {
    route({
      emotes: (p) => p.get('after') === 'c1'
        ? json({ data: [api('2')], template: TEMPLATE, pagination: {} })
        : json({ data: [api('1')], template: TEMPLATE, pagination: { cursor: 'c1' } }),
      users: noUsers,
    });
    const list = await getEmotes({});
    expect(list.emotes.map((e) => e.id)).toEqual(['1', '2']);
    expect(callsTo('/chat/emotes/user')).toHaveLength(2);
    expect(new URL(callsTo('/chat/emotes/user')[0][0] as string).searchParams.get('user_id')).toBe('42');
    expect(list.template).toBe(TEMPLATE);
  });

  it('stops after 50 pages and returns what was fetched', async () => {
    route({
      emotes: (p) => {
        const n = Number(p.get('after') ?? '0');
        return json({ data: [api(`${n}`)], template: TEMPLATE, pagination: { cursor: `${n + 1}` } });
      },
      users: noUsers,
    });
    const list = await getEmotes({});
    expect(callsTo('/chat/emotes/user')).toHaveLength(50);
    expect(list.emotes).toHaveLength(50);
    expect(list.emotes.at(-1)?.id).toBe('49');
  });

  it('stops when a cursor repeats and returns what was fetched', async () => {
    route({
      emotes: (p) => p.get('after') === 'c1'
        ? json({ data: [api('2')], template: TEMPLATE, pagination: { cursor: 'c1' } })
        : json({ data: [api('1')], template: TEMPLATE, pagination: { cursor: 'c1' } }),
      users: noUsers,
    });
    const list = await getEmotes({});
    expect(callsTo('/chat/emotes/user')).toHaveLength(2);
    expect(list.emotes.map((e) => e.id)).toEqual(['1', '2']);
  });

  it('concurrent calls that both need a refetch share one set of page requests', async () => {
    route({
      emotes: (p) => p.get('broadcaster_id')
        ? json({ data: [api('9', '77')], template: TEMPLATE, pagination: {} })
        : p.get('after') === 'c1'
          ? json({ data: [api('2')], template: TEMPLATE, pagination: {} })
          : json({ data: [api('1')], template: TEMPLATE, pagination: { cursor: 'c1' } }),
      users: noUsers,
    });
    const [a, b, c] = await Promise.all([getEmotes({}), getEmotes({ force: true }), getEmotes({ broadcasterId: '77' })]);
    const base = callsTo('/chat/emotes/user').filter(([u]) => !new URL(u as string).searchParams.has('broadcaster_id'));
    expect(base).toHaveLength(2);
    expect(callsTo('/chat/emotes/user')).toHaveLength(3);
    expect(a.emotes.map((e) => e.id)).toEqual(['1', '2']);
    expect(b.emotes.map((e) => e.id)).toEqual(['1', '2']);
    expect(c.emotes.map((e) => e.id)).toEqual(['1', '2', '9']);
    // Once settled, a later forced refresh fetches again.
    await getEmotes({ force: true });
    expect(callsTo('/chat/emotes/user')).toHaveLength(5);
  });

  it('maps API fields to Emote and writes the EmoteList to emoteCache', async () => {
    route({
      emotes: () => json({ data: [api('1', '55', { emote_type: 'follower' })], template: TEMPLATE, pagination: {} }),
      users: noUsers,
    });
    const list = await getEmotes({});
    expect(list.emotes[0]).toEqual({
      id: '1', name: 'E1', type: 'follower', ownerId: '55',
      formats: ['static', 'animated'], themes: ['light', 'dark'], scales: ['1.0', '2.0'],
    });
    expect(list.fetchedAt).toBe(1_000_000);
    expect(fake.local.emoteCache).toEqual({ userId: '42', list });
  });

  it('returns the cache without fetching when it is under 1 hour old', async () => {
    const cached: EmoteList = { emotes: [], owners: {}, template: 'T', fetchedAt: Date.now() - 3_599_999 };
    fake.local.emoteCache = { userId: '42', list: cached };
    expect(await getEmotes({})).toEqual(cached);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refetches when the cache is exactly 1 hour old, and when force is true', async () => {
    route({ emotes: () => json({ data: [api('1')], template: TEMPLATE, pagination: {} }), users: noUsers });
    fake.local.emoteCache = { userId: '42', list: { emotes: [], owners: {}, template: 'T', fetchedAt: Date.now() - 3_600_000 } };
    expect((await getEmotes({})).emotes).toHaveLength(1);
    const calls = fetchMock.mock.calls.length;
    await getEmotes({});
    expect(fetchMock.mock.calls.length).toBe(calls);
    await getEmotes({ force: true });
    expect(fetchMock.mock.calls.length).toBeGreaterThan(calls);
  });

  it("with broadcasterId, adds that channel's follower emotes without duplicating ids or caching them", async () => {
    route({
      emotes: (p) => p.get('broadcaster_id')
        ? json({ data: [api('1'), api('9', '77', { emote_type: 'follower' })], template: TEMPLATE, pagination: {} })
        : json({ data: [api('1')], template: TEMPLATE, pagination: {} }),
      users: (p) => json({ data: p.getAll('id').includes('77') ? [{ id: '77', login: 'chan', display_name: 'Chan' }] : [] }),
    });
    const list = await getEmotes({ broadcasterId: '77' });
    expect(list.emotes.map((e) => e.id)).toEqual(['1', '9']);
    expect(list.owners['77']).toBe('Chan');
    expect((fake.local.emoteCache as { list: EmoteList }).list.emotes.map((e) => e.id)).toEqual(['1']);
  });

  it('returns the cached list when the follower-emote request fails', async () => {
    route({
      emotes: (p) => p.get('broadcaster_id')
        ? json({}, 500)
        : json({ data: [api('1')], template: TEMPLATE, pagination: {} }),
      users: noUsers,
    });
    expect((await getEmotes({ broadcasterId: '77' })).emotes.map((e) => e.id)).toEqual(['1']);
  });

  it('fills owners via /users?id=, 100 ids per request, skipping "" and "0"', async () => {
    const ids = Array.from({ length: 150 }, (_, i) => `${i + 1}`);
    route({
      emotes: () => json({
        data: [...ids.map((id) => api(`e${id}`, id)), api('z0', '0'), api('z1', '')],
        template: TEMPLATE, pagination: {},
      }),
      users: (p) => json({ data: p.getAll('id').filter((id) => id !== '150')
        .map((id) => ({ id, login: `l${id}`, display_name: `Name${id}` })) }),
    });
    const list = await getEmotes({});
    const userCalls = callsTo('/users');
    expect(userCalls).toHaveLength(2);
    const sizes = userCalls.map(([u]) => new URL(u as string).searchParams.getAll('id').length);
    expect(sizes).toEqual([100, 50]);
    expect(userCalls.flatMap(([u]) => new URL(u as string).searchParams.getAll('id')))
      .not.toContain('0');
    expect(list.owners['1']).toBe('Name1');
    expect('150' in list.owners).toBe(false);
  });

  it('still returns emotes when the owner-name request fails', async () => {
    route({
      emotes: () => json({ data: [api('1', '5')], template: TEMPLATE, pagination: {} }),
      users: () => json({}, 500),
    });
    const list = await getEmotes({});
    expect(list.emotes).toHaveLength(1);
    expect(list.owners).toEqual({});
  });

  it('if a refetch fails and a cache exists, returns the stale cache', async () => {
    // Two hours old, so a refetch is due: the fixture must not count as fresh.
    const stale: EmoteList = { emotes: [], owners: {}, template: 'T', fetchedAt: Date.now() - 2 * 3_600_000 };
    fake.local.emoteCache = { userId: '42', list: stale };
    fetchMock.mockResolvedValue(json({}, 500));
    expect(await getEmotes({})).toEqual(stale);
    expect(fetchMock).toHaveBeenCalled();
  });

  it('returns the stale cache when the token refresh cannot reach Twitch', async () => {
    await saveTokens({ accessToken: 'tok', refreshToken: 'ref', expiresAt: Date.now() + 1000, userId: '42', login: 'ben' });
    const stale: EmoteList = { emotes: [], owners: {}, template: 'T', fetchedAt: Date.now() - 2 * 3_600_000 };
    fake.local.emoteCache = { userId: '42', list: stale };
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await getEmotes({})).toEqual(stale);
    expect(fetchMock).toHaveBeenCalled();
  });

  it('rethrows TwitchUnreachableError when the token refresh cannot reach Twitch and there is no cache', async () => {
    await saveTokens({ accessToken: 'tok', refreshToken: 'ref', expiresAt: Date.now() + 1000, userId: '42', login: 'ben' });
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(getEmotes({})).rejects.toBeInstanceOf(TwitchUnreachableError);
  });

  it('throws when the fetch fails and there is no cache', async () => {
    fetchMock.mockResolvedValue(json({}, 500));
    await expect(getEmotes({})).rejects.toThrow();
  });

  it('throws NotLoggedInError when logged out', async () => {
    installChromeFake();
    await expect(getEmotes({})).rejects.toBeInstanceOf(NotLoggedInError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  describe('account binding', () => {
    const other: EmoteList = {
      emotes: [{ id: 'old', name: 'Old', type: 'globals', ownerId: '0', formats: [], themes: [], scales: [] }],
      owners: {}, template: 'T', fetchedAt: Date.now(),
    };
    const loginAs = (userId: string) => saveTokens({
      accessToken: 'tok', refreshToken: 'ref', expiresAt: Date.now() + 10 * 3600_000, userId, login: 'x',
    });

    it("ignores another account's fresh cache and returns the current account's emotes", async () => {
      fake.local.emoteCache = { userId: '42', list: other };
      await loginAs('99');
      route({ emotes: (p) => json({ data: [api(`n${p.get('user_id')}`)], template: TEMPLATE, pagination: {} }), users: noUsers });
      const list = await getEmotes({});
      expect(list.emotes.map((e) => e.id)).toEqual(['n99']);
      expect((fake.local.emoteCache as { userId: string }).userId).toBe('99');
    });

    it("does not fall back to another account's cache when the refetch fails", async () => {
      fake.local.emoteCache = { userId: '42', list: other };
      await loginAs('99');
      fetchMock.mockResolvedValue(json({}, 500));
      await expect(getEmotes({})).rejects.toThrow();
    });

    it('does not write when the session changes while the fetch is in flight', async () => {
      route({ emotes: () => json({ data: [api('1')], template: TEMPLATE, pagination: {} }), users: noUsers });
      const inner = fetchMock.getMockImplementation()! as (u: string, i: RequestInit) => Promise<Response>;
      fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
        const response = await inner(url, init);
        if (url.includes('/chat/emotes/user')) await loginAs('99');
        return response;
      });
      await expect(getEmotes({})).rejects.toBeInstanceOf(Error);
      expect(fake.local.emoteCache).toBeUndefined();
    });

    it('throws NotLoggedInError and writes nothing when the viewer logs out mid-fetch', async () => {
      route({ emotes: () => json({ data: [api('1')], template: TEMPLATE, pagination: {} }), users: noUsers });
      const inner = fetchMock.getMockImplementation()! as (u: string, i: RequestInit) => Promise<Response>;
      fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
        const response = await inner(url, init);
        if (url.includes('/chat/emotes/user')) delete fake.local.tokens;
        return response;
      });
      await expect(getEmotes({})).rejects.toBeInstanceOf(NotLoggedInError);
      expect(fake.local.emoteCache).toBeUndefined();
    });

    it('ignores an old-shape cache value', async () => {
      fake.local.emoteCache = other;
      route({ emotes: () => json({ data: [api('1')], template: TEMPLATE, pagination: {} }), users: noUsers });
      expect((await getEmotes({})).emotes.map((e) => e.id)).toEqual(['1']);
    });
  });
});
