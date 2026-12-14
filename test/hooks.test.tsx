import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/preact';
import { useEmotes, useSession } from '../src/popup/hooks';
import { call } from '../src/shared/messages';
import type { Channel, EmoteList, Session } from '../src/shared/types';

vi.mock('../src/shared/messages', () => ({ call: vi.fn() }));
const callMock = call as unknown as Mock<(req: { type: string }) => Promise<unknown>>;

const LOGGED_IN: Session = { status: 'loggedIn', userId: 'u1', login: 'viewer' };
const CHANNEL: Channel = { login: 'somechannel', id: 'b42', displayName: 'SomeChannel' };
const LIST: EmoteList = {
  emotes: [{ id: '25', name: 'Kappa', type: 'globals', ownerId: '0', formats: ['static'], themes: ['dark'], scales: ['2.0'] }],
  owners: {}, template: '', fetchedAt: 0,
};

beforeEach(() => {
  callMock.mockReset();
  callMock.mockResolvedValue(LIST);
});

afterEach(cleanup);

describe('useEmotes', () => {
  it('builds byName from the list and refresh() asks again with force: true', async () => {
    const { result } = renderHook(() => useEmotes(LOGGED_IN, CHANNEL));
    await waitFor(() => expect(result.current.byName?.get('Kappa')?.id).toBe('25'));
    expect(callMock.mock.calls).toEqual([[{ type: 'emotes/get', broadcasterId: 'b42' }]]);

    await act(async () => { result.current.refresh(); });
    expect(callMock.mock.calls[1]).toEqual([{ type: 'emotes/get', broadcasterId: 'b42', force: true }]);
  });

  it('logged out: asks for nothing and stays null', async () => {
    const { result } = renderHook(() => useEmotes({ status: 'loggedOut' }, null));
    await act(async () => {});
    expect(callMock).not.toHaveBeenCalled();
    expect(result.current.list).toBeNull();
    expect(result.current.byName).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it('loading is true from the start of a request until it settles, resolved or rejected', async () => {
    let settle!: { resolve: (l: EmoteList) => void; reject: (e: Error) => void };
    callMock.mockImplementation(() => new Promise((resolve, reject) => { settle = { resolve, reject }; }));
    const { result } = renderHook(() => useEmotes(LOGGED_IN, CHANNEL));
    await waitFor(() => expect(result.current.loading).toBe(true));
    await act(async () => { settle.reject(new Error('Twitch is down')); });
    expect(result.current.loading).toBe(false);
    expect(result.current.list).toBeNull();

    await act(async () => { result.current.refresh(); });
    expect(result.current.loading).toBe(true);
    await act(async () => { settle.resolve(LIST); });
    expect(result.current.loading).toBe(false);
    expect(result.current.list).toBe(LIST);
  });
});

describe('useEmotes errors', () => {
  it('a failed forced refresh keeps the previous list and byName and sets error; a success clears it', async () => {
    const { result } = renderHook(() => useEmotes(LOGGED_IN, CHANNEL));
    await waitFor(() => expect(result.current.list).toBe(LIST));
    expect(result.current.error).toBe(false);
    const byName = result.current.byName;

    callMock.mockRejectedValueOnce(new Error('Twitch is down'));
    await act(async () => { result.current.refresh(); });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe(true);
    expect(result.current.list).toBe(LIST);
    expect(result.current.byName).toBe(byName);

    await act(async () => { result.current.refresh(); });
    await waitFor(() => expect(result.current.error).toBe(false));
    expect(result.current.list).toBe(LIST);
  });

  it('a failed first load sets error with no list', async () => {
    callMock.mockRejectedValue(new Error('Twitch is down'));
    const { result } = renderHook(() => useEmotes(LOGGED_IN, CHANNEL));
    await waitFor(() => expect(result.current.error).toBe(true));
    expect(result.current.list).toBeNull();
  });

  it('calls onLoggedOut when emotes/get answers null for a logged-in session', async () => {
    callMock.mockResolvedValue(null);
    const onLoggedOut = vi.fn();
    renderHook(() => useEmotes(LOGGED_IN, CHANNEL, onLoggedOut));
    await waitFor(() => expect(onLoggedOut).toHaveBeenCalledTimes(1));
  });
});

describe('useSession', () => {
  it('recheck() asks session/get again and updates the session', async () => {
    callMock.mockResolvedValueOnce(LOGGED_IN).mockResolvedValueOnce({ status: 'loggedOut' });
    const { result } = renderHook(() => useSession());
    await waitFor(() => expect(result.current.session).toEqual(LOGGED_IN));
    await act(async () => { await result.current.recheck(); });
    expect(result.current.session).toEqual({ status: 'loggedOut' });
    expect(callMock.mock.calls).toEqual([[{ type: 'session/get' }], [{ type: 'session/get' }]]);
  });

  it('a recheck during a logout is skipped, and one answered after a logout started is dropped', async () => {
    let endLogout!: (s: Session) => void;
    let answerRecheck!: (s: Session) => void;
    callMock.mockImplementation(async (req) => {
      if (req.type === 'auth/logout') return new Promise<Session>(r => { endLogout = r; });
      return LOGGED_IN;
    });
    const { result } = renderHook(() => useSession());
    await waitFor(() => expect(result.current.session).toEqual(LOGGED_IN));

    let loggingOut!: Promise<void>;
    await act(async () => { loggingOut = result.current.logout(); });
    await act(async () => { await result.current.recheck(); });
    expect(callMock.mock.calls.filter(([r]) => r.type === 'session/get')).toHaveLength(1);
    await act(async () => { endLogout({ status: 'loggedOut' }); await loggingOut; });
    expect(result.current.session).toEqual({ status: 'loggedOut' });

    callMock.mockImplementation(async (req) => req.type === 'session/get'
      ? new Promise<Session>(r => { answerRecheck = r; })
      : new Promise<Session>(r => { endLogout = r; }));
    let rechecking!: Promise<void>;
    await act(async () => { rechecking = result.current.recheck(); });
    await act(async () => { loggingOut = result.current.logout(); });
    await act(async () => { answerRecheck(LOGGED_IN); await rechecking; });
    expect(result.current.session).toEqual({ status: 'loggedOut' });
    await act(async () => { endLogout({ status: 'loggedOut' }); await loggingOut; });
    expect(result.current.session).toEqual({ status: 'loggedOut' });
  });

  it('a recheck that fails leaves the session as it was', async () => {
    callMock.mockResolvedValueOnce(LOGGED_IN).mockRejectedValueOnce(new Error('No response from the extension'));
    const { result } = renderHook(() => useSession());
    await waitFor(() => expect(result.current.session).toEqual(LOGGED_IN));
    await act(async () => { await result.current.recheck(); });
    expect(result.current.session).toEqual(LOGGED_IN);
  });
});
