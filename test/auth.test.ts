import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installChromeFake, type ChromeFake } from './chromeFake';
import { saveTokens, loadTokens } from '../src/background/tokenStore';
import {
  forceRefresh, getAccessToken, getSession, login, logout, validate,
} from '../src/background/auth';
import { REVOKE_URL, TOKEN_URL, VALIDATE_URL } from '../src/config';

let fake: ChromeFake;
let fetchMock: ReturnType<typeof vi.fn>;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function tokenRequests() {
  return fetchMock.mock.calls.filter(([url]) => url === TOKEN_URL);
}
function bodyOf(call: unknown[]): URLSearchParams {
  return new URLSearchParams(((call[1] as RequestInit).body as URLSearchParams).toString());
}

const stored = (over: Partial<Parameters<typeof saveTokens>[0]> = {}) => ({
  accessToken: 'old-access', refreshToken: 'old-refresh',
  expiresAt: Date.now() + 3600_000, userId: '42', login: 'ben', ...over,
});

beforeEach(() => {
  fake = installChromeFake();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

function mockLoginFetches() {
  fetchMock.mockImplementation(async (url: string) => {
    if (url === TOKEN_URL) return json({ access_token: 'a1', refresh_token: 'r1', expires_in: 14000 });
    if (url === VALIDATE_URL) return json({ user_id: '42', login: 'ben' });
    return json({}, 404);
  });
}
function redirectWithSentState(code = 'abc') {
  fake.chrome.identity.launchWebAuthFlow = vi.fn(async ({ url }: { url: string }) => {
    const state = new URL(url).searchParams.get('state');
    return `${fake.chrome.identity.getRedirectURL()}?code=${code}&state=${state}`;
  }) as never;
}

describe('login', () => {
  it('login stores tokens locally and returns the session', async () => {
    mockLoginFetches();
    redirectWithSentState();
    const session = await login();
    expect(session).toEqual({ status: 'loggedIn', userId: '42', login: 'ben' });
    const body = bodyOf(tokenRequests()[0]);
    expect(body.get('client_id')).toBeTruthy();
    expect(body.get('code')).toBe('abc');
    expect(body.get('code_verifier')).toBeTruthy();
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('redirect_uri')).toBe(fake.chrome.identity.getRedirectURL());
    expect(body.has('client_secret')).toBe(false);
    expect(fake.local.tokens).toMatchObject({
      accessToken: 'a1', refreshToken: 'r1', userId: '42', login: 'ben',
    });
    expect(Object.keys(fake.sync)).toHaveLength(0);
  });

  it('login rejects when the returned state differs', async () => {
    mockLoginFetches();
    fake.chrome.identity.launchWebAuthFlow = vi.fn(async () =>
      `${fake.chrome.identity.getRedirectURL()}?code=abc&state=forged`) as never;
    await expect(login()).rejects.toThrow(/state/i);
    expect(tokenRequests()).toHaveLength(0);
    expect(fake.local.tokens).toBeUndefined();
  });

  it('login returns loggedOut when the viewer closes the window', async () => {
    fake.chrome.identity.launchWebAuthFlow = vi.fn(async () => {
      throw new Error('The user did not approve access.');
    }) as never;
    expect(await login()).toEqual({ status: 'loggedOut' });
    expect(fake.local.tokens).toBeUndefined();
  });

  it('a redirect carrying error= (viewer cancelled on Twitch) returns loggedOut without a token request', async () => {
    mockLoginFetches();
    fake.chrome.identity.launchWebAuthFlow = vi.fn(async ({ url }: { url: string }) => {
      const state = new URL(url).searchParams.get('state');
      return `${fake.chrome.identity.getRedirectURL()}?error=access_denied&error_description=The+user+denied+you+access&state=${state}`;
    }) as never;
    expect(await login()).toEqual({ status: 'loggedOut' });
    expect(tokenRequests()).toHaveLength(0);
    expect(fake.local.tokens).toBeUndefined();
  });

  it('an error= redirect with the wrong state still rejects', async () => {
    fake.chrome.identity.launchWebAuthFlow = vi.fn(async () =>
      `${fake.chrome.identity.getRedirectURL()}?error=access_denied&state=forged`) as never;
    await expect(login()).rejects.toThrow(/state/i);
  });

  it('two login() calls while the Twitch window is open call launchWebAuthFlow once and both get the session', async () => {
    mockLoginFetches();
    let release!: (url: string) => void;
    let sentUrl = '';
    fake.chrome.identity.launchWebAuthFlow = vi.fn(({ url }: { url: string }) => {
      sentUrl = url;
      return new Promise<string>((resolve) => { release = resolve; });
    }) as never;
    const first = login();
    const second = login();
    await vi.waitFor(() => expect(sentUrl).not.toBe(''));
    release(`${fake.chrome.identity.getRedirectURL()}?code=abc&state=${new URL(sentUrl).searchParams.get('state')}`);
    const expected = { status: 'loggedIn', userId: '42', login: 'ben' };
    expect(await first).toEqual(expected);
    expect(await second).toEqual(expected);
    expect(fake.chrome.identity.launchWebAuthFlow).toHaveBeenCalledTimes(1);
  });
});

describe('tokens', () => {
  it('getAccessToken returns the stored token when more than 5 minutes remain', async () => {
    await saveTokens(stored({ expiresAt: Date.now() + 6 * 60_000 }));
    expect(await getAccessToken()).toBe('old-access');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('getAccessToken returns null when logged out', async () => {
    expect(await getAccessToken()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('getAccessToken refreshes when under 5 minutes remain and stores the NEW refresh token', async () => {
    await saveTokens(stored({ expiresAt: Date.now() + 4 * 60_000 }));
    fetchMock.mockResolvedValue(json({ access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 14000 }));
    expect(await getAccessToken()).toBe('new-access');
    const body = bodyOf(tokenRequests()[0]);
    expect(body.get('grant_type')).toBe('refresh_token');
    expect(body.get('refresh_token')).toBe('old-refresh');
    expect(body.get('client_id')).toBeTruthy();
    const t = await loadTokens();
    expect(t).toMatchObject({ accessToken: 'new-access', refreshToken: 'new-refresh', userId: '42', login: 'ben' });
    expect(t!.expiresAt).toBeGreaterThan(Date.now() + 13_000_000);
  });

  it('two getAccessToken calls during one expiry make exactly one refresh request', async () => {
    await saveTokens(stored({ expiresAt: Date.now() + 1000 }));
    fetchMock.mockResolvedValue(json({ access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 14000 }));
    const [a, b] = await Promise.all([getAccessToken(), getAccessToken()]);
    expect(a).toBe('new-access'); expect(b).toBe('new-access');
    expect(tokenRequests()).toHaveLength(1);
  });

  it('forceRefresh refreshes even when the token is fresh', async () => {
    await saveTokens(stored());
    fetchMock.mockResolvedValue(json({ access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 14000 }));
    expect(await forceRefresh()).toBe('new-access');
    expect(tokenRequests()).toHaveLength(1);
  });

  it('a refresh answered 400 clears tokens and returns null', async () => {
    await saveTokens(stored({ expiresAt: Date.now() + 1000 }));
    fetchMock.mockResolvedValue(json({ status: 400, message: 'Invalid refresh token' }, 400));
    expect(await getAccessToken()).toBeNull();
    expect(fake.local.tokens).toBeUndefined();
    expect(await getSession()).toEqual({ status: 'loggedOut' });
  });

  it('a refresh that fails on the network returns null and keeps the tokens', async () => {
    await saveTokens(stored({ expiresAt: Date.now() + 1000 }));
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await getAccessToken()).toBeNull();
    expect(fake.local.tokens).toBeDefined();
  });
});

describe('refresh racing logout or login', () => {
  const refreshBody = { access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 14000 };
  const revokeCalls = () => fetchMock.mock.calls.filter(([url]) => url === REVOKE_URL);

  function holdRefresh() {
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === REVOKE_URL) return new Response('', { status: 200 });
      if (url === VALIDATE_URL) return json({ user_id: '99', login: 'other' });
      const grant = (init!.body as URLSearchParams).get('grant_type');
      if (grant === 'refresh_token') {
        await held;
        return json(refreshBody);
      }
      return json({ access_token: 'login-access', refresh_token: 'login-refresh', expires_in: 14000 });
    });
    return release;
  }

  it('a refresh that finishes after logout does not log the viewer back in, and revokes its new token', async () => {
    await saveTokens(stored({ expiresAt: Date.now() + 1000 }));
    const release = holdRefresh();
    const refreshing = getAccessToken();
    await vi.waitFor(() => expect(tokenRequests()).toHaveLength(1));
    await logout();
    release();
    expect(await refreshing).toBeNull();
    expect(fake.local.tokens).toBeUndefined();
    expect(await getSession()).toEqual({ status: 'loggedOut' });
    const revoked = revokeCalls().map((c) => bodyOf(c).get('token'));
    expect(revoked).toContain('old-access');
    expect(revoked).toContain('new-access');
  });

  it('a refresh that finishes after a new login leaves the new login untouched', async () => {
    await saveTokens(stored({ expiresAt: Date.now() + 1000 }));
    const release = holdRefresh();
    const refreshing = getAccessToken();
    await vi.waitFor(() => expect(tokenRequests()).toHaveLength(1));
    redirectWithSentState();
    expect(await login()).toEqual({ status: 'loggedIn', userId: '99', login: 'other' });
    release();
    expect(await refreshing).toBe('login-access');
    expect(await loadTokens()).toMatchObject({
      accessToken: 'login-access', refreshToken: 'login-refresh', userId: '99', login: 'other',
    });
  });
});

describe('session', () => {
  it('getSession reads storage, so it survives a module reload', async () => {
    await saveTokens(stored());
    vi.resetModules();
    const fresh = await import('../src/background/auth');
    expect(await fresh.getSession()).toEqual({ status: 'loggedIn', userId: '42', login: 'ben' });
  });

  it('getSession is loggedOut with no tokens', async () => {
    expect(await getSession()).toEqual({ status: 'loggedOut' });
  });

  it('validate keeps the session on 200 and clears it on 401', async () => {
    await saveTokens(stored());
    fetchMock.mockResolvedValueOnce(json({ user_id: '42', login: 'ben' }));
    expect(await validate()).toEqual({ status: 'loggedIn', userId: '42', login: 'ben' });
    expect(fetchMock.mock.calls[0][0]).toBe(VALIDATE_URL);
    fetchMock.mockResolvedValueOnce(json({ status: 401 }, 401));
    expect(await validate()).toEqual({ status: 'loggedOut' });
    expect(fake.local.tokens).toBeUndefined();
  });

  it('validate with no tokens is loggedOut without calling fetch', async () => {
    expect(await validate()).toEqual({ status: 'loggedOut' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('validate keeps the session when the network fails', async () => {
    await saveTokens(stored());
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await validate()).toEqual({ status: 'loggedIn', userId: '42', login: 'ben' });
    expect(fake.local.tokens).toBeDefined();
  });

  it('logout clears tokens, the emote cache and the channel cache, keeps combos, and revokes both tokens', async () => {
    await saveTokens(stored());
    await fake.chrome.storage.local.set({ emoteCache: { fetchedAt: 1 }, channels: { x: { login: 'x', id: '1', displayName: 'X' } } });
    await fake.chrome.storage.sync.set({ combos: [{ id: 'c1' }] });
    fetchMock.mockResolvedValue(new Response('', { status: 200 }));
    expect(await logout()).toEqual({ status: 'loggedOut' });
    const revokes = fetchMock.mock.calls.filter(([url]) => url === REVOKE_URL);
    expect(revokes.map((c) => bodyOf(c).get('token')).sort()).toEqual(['old-access', 'old-refresh']);
    for (const c of revokes) {
      expect(bodyOf(c).get('client_id')).toBeTruthy();
      expect((c[1] as RequestInit).method).toBe('POST');
    }
    expect(fake.local.tokens).toBeUndefined();
    expect(fake.local.emoteCache).toBeUndefined();
    expect(fake.local.channels).toBeUndefined();
    expect(fake.sync.combos).toEqual([{ id: 'c1' }]);
  });

  it('logout removes local state before any revoke request is sent', async () => {
    await saveTokens(stored());
    const seen: unknown[] = [];
    fetchMock.mockImplementation(async () => { seen.push(fake.local.tokens); return new Response('', { status: 200 }); });
    await logout();
    expect(seen).toEqual([undefined, undefined]);
  });

  it('logout resolves and clears local state even when the revoke request never answers', async () => {
    await saveTokens(stored());
    await fake.chrome.storage.local.set({ emoteCache: { fetchedAt: 1 }, channels: {} });
    fetchMock.mockImplementation(() => new Promise<Response>(() => {}));
    expect(await logout()).toEqual({ status: 'loggedOut' });
    expect(fake.local.tokens).toBeUndefined();
    expect(fake.local.emoteCache).toBeUndefined();
    expect(fake.local.channels).toBeUndefined();
  });

  it('each revoke request is aborted after 5 seconds', async () => {
    vi.useFakeTimers();
    try {
      await saveTokens(stored());
      fetchMock.mockImplementation(() => new Promise<Response>(() => {}));
      await logout();
      const signals = fetchMock.mock.calls.map((c) => (c[1] as RequestInit).signal!);
      expect(signals).toHaveLength(2);
      vi.advanceTimersByTime(4_999);
      expect(signals.every((s) => !s.aborted)).toBe(true);
      vi.advanceTimersByTime(1);
      expect(signals.every((s) => s.aborted)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('logout still clears everything when revoke fails', async () => {
    await saveTokens(stored());
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await logout()).toEqual({ status: 'loggedOut' });
    expect(fake.local.tokens).toBeUndefined();
  });
});

describe('refresh time limit', () => {
  it('gives up on a refresh request that never answers after 10 seconds, keeping the tokens', async () => {
    vi.useFakeTimers();
    try {
      await saveTokens(stored());
      // A stalled connection: the request only ends when it is aborted.
      fetchMock.mockImplementation((_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }));
      let settled: string | null | undefined;
      const pending = forceRefresh().then((value) => { settled = value; });
      await vi.advanceTimersByTimeAsync(9_999);
      expect(settled).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      await pending;
      expect(settled).toBeNull();
      expect((await loadTokens())?.refreshToken).toBe('old-refresh');
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not abort a refresh that answers in time', async () => {
    await saveTokens(stored());
    fetchMock.mockImplementation(async () =>
      json({ access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 14000 }));
    expect(await forceRefresh()).toBe('new-access');
    expect((fetchMock.mock.calls[0][1] as RequestInit).signal?.aborted).toBe(false);
  });
});
