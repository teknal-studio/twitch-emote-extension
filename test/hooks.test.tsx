import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/preact';
import { useEmotes } from '../src/popup/hooks';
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
