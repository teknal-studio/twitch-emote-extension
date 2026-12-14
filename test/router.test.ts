import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installChromeFake, type ChromeFake } from './chromeFake';
import { saveTokens } from '../src/background/tokenStore';
import { TOKEN_URL, VALIDATE_URL } from '../src/config';

let fake: ChromeFake;
let fetchMock: ReturnType<typeof vi.fn>;

const LOGGED_IN = { status: 'loggedIn', userId: '42', login: 'ben' } as const;
const LOGGED_OUT = { status: 'loggedOut' } as const;
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  fake = installChromeFake();
  fetchMock = vi.fn(async () => new Response('{}', { status: 404 }));
  vi.stubGlobal('fetch', fetchMock);
  vi.resetModules();
});

afterEach(() => {
  vi.doUnmock('../src/background/auth');
  vi.doUnmock('../src/background/helix');
  vi.doUnmock('../src/background/emoteCache');
  vi.doUnmock('../src/background/channels');
});

async function mockedWorker() {
  const m = {
    login: vi.fn(async () => LOGGED_IN),
    logout: vi.fn(async () => LOGGED_OUT),
    getSession: vi.fn(async () => LOGGED_IN),
    getAccessToken: vi.fn(async () => 'tok'),
    validate: vi.fn(async () => LOGGED_IN),
    getEmotes: vi.fn(async () => ({ emotes: [], owners: {}, template: 't', fetchedAt: 1 })),
    resolveChannel: vi.fn(async () => ({ login: 'x', id: '1', displayName: 'X' })),
    sendChatMessage: vi.fn(async () => ({ ok: true }) as const),
  };
  vi.doMock('../src/background/auth', () => ({
    login: m.login, logout: m.logout, getSession: m.getSession, validate: m.validate,
    getAccessToken: m.getAccessToken,
  }));
  vi.doMock('../src/background/helix', async () => ({
    ...(await vi.importActual<object>('../src/background/helix')),
    sendChatMessage: m.sendChatMessage,
  }));
  vi.doMock('../src/background/emoteCache', () => ({ getEmotes: m.getEmotes }));
  vi.doMock('../src/background/channels', () => ({ resolveChannel: m.resolveChannel }));
  const index = await import('../src/background/index');
  const messages = await import('../src/shared/messages');
  const helix = await import('../src/background/helix');
  return { m, index, messages, helix };
}

describe('router', () => {
  it('routes each request type to its function and returns the result', async () => {
    const { m, messages } = await mockedWorker();
    const { call } = messages;
    expect(await call({ type: 'session/get' })).toEqual(LOGGED_IN);
    expect(await call({ type: 'auth/login' })).toEqual(LOGGED_IN);
    expect(await call({ type: 'auth/logout' })).toEqual(LOGGED_OUT);
    expect((await call({ type: 'emotes/get', broadcasterId: '9', force: true }))?.template).toBe('t');
    expect(m.getEmotes).toHaveBeenCalledWith({ broadcasterId: '9', force: true });
    expect(await call({ type: 'channel/resolve', url: 'https://www.twitch.tv/x' }))
      .toEqual({ login: 'x', id: '1', displayName: 'X' });
    expect(m.resolveChannel).toHaveBeenCalledWith('https://www.twitch.tv/x');
    expect(await call({ type: 'chat/send', broadcasterId: '9', text: 'Kappa' })).toEqual({ ok: true });
    expect(m.sendChatMessage).toHaveBeenCalledWith('9', 'Kappa');
  });

  it('emotes/get returns null when logged out instead of throwing', async () => {
    const { m, messages, helix } = await mockedWorker();
    m.getEmotes.mockRejectedValueOnce(new helix.NotLoggedInError());
    expect(await messages.call({ type: 'emotes/get' })).toBeNull();
  });

  it('emotes/get propagates other errors as a rejected call()', async () => {
    const { m, messages } = await mockedWorker();
    m.getEmotes.mockRejectedValueOnce(new Error('Twitch is down'));
    await expect(messages.call({ type: 'emotes/get' })).rejects.toThrow('Twitch is down');
  });

  it('chat/send normalises nothing: the text sent is exactly the text received', async () => {
    const { m, messages } = await mockedWorker();
    const text = '  Kappa   Kappa \n PogChamp  ';
    await messages.call({ type: 'chat/send', broadcasterId: '9', text });
    expect(m.sendChatMessage).toHaveBeenCalledWith('9', text);
  });

  it('chat/send rejects bad input without calling Twitch', async () => {
    const { m, messages } = await mockedWorker();
    const send = (req: unknown) => messages.call(req as never);
    expect(await send({ type: 'chat/send', broadcasterId: '9', text: 'a'.repeat(501) }))
      .toEqual({ ok: false, reason: 'This combo is over 500 characters' });
    expect(await send({ type: 'chat/send', broadcasterId: '9', text: '' }))
      .toEqual({ ok: false, reason: 'Nothing to send' });
    expect(await send({ type: 'chat/send', broadcasterId: '', text: 'hi' }))
      .toEqual({ ok: false, reason: 'Nothing to send' });
    expect(await send({ type: 'chat/send', broadcasterId: 5, text: 'hi' }))
      .toEqual({ ok: false, reason: 'Nothing to send' });
    expect(await send({ type: 'chat/send', broadcasterId: '9', text: 7 }))
      .toEqual({ ok: false, reason: 'Nothing to send' });
    expect(m.sendChatMessage).not.toHaveBeenCalled();
    expect(await send({ type: 'chat/send', broadcasterId: '9', text: 'a'.repeat(500) }))
      .toEqual({ ok: true });
  });

  it('an unknown type rejects with "Unknown request"', async () => {
    const { index, messages } = await mockedWorker();
    await expect(index.handle({ type: 'nope' } as never)).rejects.toThrow('Unknown request');
    await expect(messages.call({ type: 'nope' } as never)).rejects.toThrow('Unknown request');
  });

  it('a thrown error reaches the popup as a rejected call(), not a hung promise', async () => {
    const { m, messages } = await mockedWorker();
    m.login.mockRejectedValueOnce(new Error('State mismatch'));
    await expect(messages.call({ type: 'auth/login' })).rejects.toThrow('State mismatch');
    m.logout.mockRejectedValueOnce('plain string');
    await expect(messages.call({ type: 'auth/logout' })).rejects.toThrow('plain string');
  });

  it('call() rejects when no listener answers', async () => {
    const { messages } = await mockedWorker();
    fake.chrome.runtime.sendMessage = vi.fn(async () => undefined) as never;
    await expect(messages.call({ type: 'session/get' })).rejects.toThrow('No response from the extension');
  });

  it('ignores messages from other senders', async () => {
    const { m } = await mockedWorker();
    expect(await fake.emitMessage({ type: 'session/get' }, { id: 'someone-else' })).toBeUndefined();
    expect(await fake.emitMessage({ type: 'session/get' }, {})).toBeUndefined();
    expect(m.getSession).not.toHaveBeenCalled();
    expect(await fake.emitMessage({ type: 'session/get' }))
      .toEqual({ ok: true, value: LOGGED_IN });
  });

  it('replies with the wire format', async () => {
    const { m } = await mockedWorker();
    m.getSession.mockRejectedValueOnce(new Error('boom'));
    expect(await fake.emitMessage({ type: 'session/get' })).toEqual({ ok: false, error: 'boom' });
    expect(await fake.emitMessage({ type: 'zzz' })).toEqual({ ok: false, error: 'Unknown request' });
  });
});

describe('session/get', () => {
  const expiring = () => saveTokens({
    accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 1000, userId: '42', login: 'ben',
  });
  const tokenCalls = () => fetchMock.mock.calls.filter(([url]) => url === TOKEN_URL);

  it('with a token near expiry whose refresh is refused, answers loggedOut', async () => {
    await expiring();
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    fetchMock.mockImplementation(async (url: string) => {
      if (url === TOKEN_URL) await held; // the refresh answers only after session/get was asked
      return new Response('{}', { status: url === TOKEN_URL ? 400 : 200 });
    });
    await import('../src/background/index');
    const reply = fake.emitMessage({ type: 'session/get' });
    await flush();
    release();
    expect(await reply).toEqual({ ok: true, value: LOGGED_OUT });
    expect(fake.local.tokens).toBeUndefined();
    expect(tokenCalls().length).toBeGreaterThan(0);
  });

  it('with a token near expiry whose refresh fails on the network, keeps the tokens and answers loggedIn', async () => {
    await expiring();
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await import('../src/background/index');
    expect(await fake.emitMessage({ type: 'session/get' })).toEqual({ ok: true, value: LOGGED_IN });
    expect(fake.local.tokens).toBeDefined();
  });

  it('with a fresh token, answers from storage without a refresh', async () => {
    await saveTokens({ accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3600_000, userId: '42', login: 'ben' });
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ user_id: '42' }), { status: 200 }));
    await import('../src/background/index');
    expect(await fake.emitMessage({ type: 'session/get' })).toEqual({ ok: true, value: LOGGED_IN });
    expect(tokenCalls()).toHaveLength(0);
  });

  it('with no tokens, answers loggedOut without calling fetch', async () => {
    await import('../src/background/index');
    expect(await fake.emitMessage({ type: 'session/get' })).toEqual({ ok: true, value: LOGGED_OUT });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('hourly token check', () => {
  it('ensureValidateAlarm creates "validate-token" every 60 minutes, once', async () => {
    const { index } = await mockedWorker();
    const create = fake.chrome.alarms.create as unknown as ReturnType<typeof vi.fn>;
    create.mockClear();
    await index.ensureValidateAlarm(); // the alarm already exists from worker start
    expect(create).not.toHaveBeenCalled();
  });

  it('creates the alarm with a 60 minute period when absent', async () => {
    const { index } = await mockedWorker();
    await flush();
    const create = fake.chrome.alarms.create as unknown as ReturnType<typeof vi.fn>;
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith('validate-token', { periodInMinutes: 60 });
    await index.ensureValidateAlarm();
    await index.ensureValidateAlarm();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('worker start validates the token and re-creates the alarm', async () => {
    await saveTokens({
      accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3600_000, userId: '42', login: 'ben',
    });
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ user_id: '42' }), { status: 200 }));
    await import('../src/background/index');
    await flush();
    expect(fetchMock.mock.calls.some(([url]) => url === VALIDATE_URL)).toBe(true);
    expect(await fake.chrome.alarms.get('validate-token')).toMatchObject({ periodInMinutes: 60 });
  });

  it('runtime startup and install also validate and ensure the alarm', async () => {
    const { m } = await mockedWorker();
    await flush();
    m.validate.mockClear();
    fake.emitStartup();
    fake.emitInstalled();
    await flush();
    expect(m.validate).toHaveBeenCalledTimes(2);
  });

  it('a failing validate on start does not cause an unhandled rejection', async () => {
    const unhandled = vi.fn();
    const proc = (globalThis as unknown as { process: { on(e: string, f: () => void): void; off(e: string, f: () => void): void } }).process;
    proc.on('unhandledRejection', unhandled);
    const { m } = await mockedWorker();
    m.validate.mockRejectedValue(new Error('offline'));
    fake.emitStartup();
    await flush();
    await flush();
    proc.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('the "validate-token" alarm runs validate; a 401 logs the session out', async () => {
    await saveTokens({
      accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3600_000, userId: '42', login: 'ben',
    });
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ user_id: '42' }), { status: 200 }));
    await import('../src/background/index');
    await flush();
    expect(fake.local.tokens).toBeDefined();
    fetchMock.mockClear();
    fetchMock.mockResolvedValue(new Response('{}', { status: 401 }));
    fake.emitAlarm('other');
    await flush();
    expect(fetchMock).not.toHaveBeenCalled();
    fake.emitAlarm('validate-token');
    await flush();
    expect(fetchMock.mock.calls.some(([url]) => url === VALIDATE_URL)).toBe(true);
    expect(fake.local.tokens).toBeUndefined();
  });
});
