import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installChromeFake, type ChromeFake } from './chromeFake';
import { saveTokens } from '../src/background/tokenStore';
import { getEmotes } from '../src/background/emoteCache';
import { NotLoggedInError } from '../src/background/helix';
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
    expect(fake.local.emoteCache).toEqual(list);
  });

  it('returns the cache without fetching when it is under 1 hour old', async () => {
    const cached: EmoteList = { emotes: [], owners: {}, template: 'T', fetchedAt: Date.now() - 3_599_999 };
    fake.local.emoteCache = cached;
    expect(await getEmotes({})).toEqual(cached);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refetches when the cache is exactly 1 hour old, and when force is true', async () => {
    route({ emotes: () => json({ data: [api('1')], template: TEMPLATE, pagination: {} }), users: noUsers });
    fake.local.emoteCache = { emotes: [], owners: {}, template: 'T', fetchedAt: Date.now() - 3_600_000 };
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
    expect((fake.local.emoteCache as EmoteList).emotes.map((e) => e.id)).toEqual(['1']);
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
    const stale: EmoteList = { emotes: [], owners: {}, template: 'T', fetchedAt: 1 };
    fake.local.emoteCache = stale;
    fetchMock.mockResolvedValue(json({}, 500));
    expect(await getEmotes({})).toEqual(stale);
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
});
