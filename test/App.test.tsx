import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { installChromeFake, type ChromeFake } from './chromeFake';
import { App } from '../src/popup/App';
import { saveCombo } from '../src/shared/comboStore';
import { call } from '../src/shared/messages';
import type { Channel, Session } from '../src/shared/types';

vi.mock('../src/shared/messages', () => ({ call: vi.fn() }));
type AnyRequest = { type: string; broadcasterId?: string };
const callMock = call as unknown as Mock<(req: AnyRequest) => Promise<unknown>>;

const LOGGED_IN: Session = { status: 'loggedIn', userId: 'u1', login: 'viewer' };
const LOGGED_OUT: Session = { status: 'loggedOut' };
const CHANNEL: Channel = { login: 'somechannel', id: 'b42', displayName: 'SomeChannel' };

interface Replies {
  session?: Session | Promise<Session>;
  login?: () => Promise<Session>;
  channel?: Channel | null;
}

let fake: ChromeFake;

function route({ session = LOGGED_IN, login, channel = null }: Replies = {}) {
  callMock.mockImplementation(async (req: AnyRequest) => {
    switch (req.type) {
      case 'session/get': return session;
      case 'auth/login': return login ? login() : LOGGED_IN;
      case 'channel/resolve': return channel;
      case 'emotes/get': return null;
      case 'chat/send': return { ok: true };
      default: throw new Error(`unexpected ${req.type}`);
    }
  });
}

const callsOf = (type: string) => callMock.mock.calls.filter(([req]) => req.type === type);

beforeEach(() => {
  fake = installChromeFake();
  (fake.chrome.tabs.query as unknown as Mock<() => Promise<chrome.tabs.Tab[]>>).mockResolvedValue([{ url: 'https://www.twitch.tv/somechannel' } as chrome.tabs.Tab]);
  callMock.mockReset();
});

afterEach(cleanup);

describe('App', () => {
  it('logged out: renders a "Log in with Twitch" button and nothing else', async () => {
    await saveCombo({ name: 'hype', text: 'LETS GO', emotes: [] });
    route({ session: LOGGED_OUT });
    const { container } = render(<App />);
    await screen.findByRole('button', { name: 'Log in with Twitch' });
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(container.textContent).toBe('Log in with Twitch');
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('banner')).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('clicking "Log in with Twitch" sends auth/login once; a second click while pending sends nothing', async () => {
    route({ session: LOGGED_OUT, login: () => new Promise<Session>(() => {}) });
    render(<App />);
    const button = await screen.findByRole('button', { name: 'Log in with Twitch' });
    // Native clicks, not fireEvent: no act() flush between them, as with a real double click.
    button.click();
    button.click();
    await screen.findByText('Waiting for Twitch…');
    fireEvent.click(button);
    expect(callsOf('auth/login')).toHaveLength(1);
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it('a login that resolves while open shows the list; one that rejects re-enables the button with the error', async () => {
    let resolveLogin!: (s: Session) => void;
    route({ session: LOGGED_OUT, login: () => new Promise<Session>(r => { resolveLogin = r; }) });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Log in with Twitch' }));
    await act(async () => { resolveLogin(LOGGED_IN); });
    expect(await screen.findByRole('button', { name: 'New combo' })).toBeTruthy();

    cleanup();
    route({ session: LOGGED_OUT, login: () => Promise.reject(new Error('The login window was closed')) });
    render(<App />);
    const button = await screen.findByRole('button', { name: 'Log in with Twitch' });
    fireEvent.click(button);
    expect(await screen.findByText('The login window was closed')).toBeTruthy();
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  it('on open, shows the list when session/get says loggedIn (login finished while the popup was closed)', async () => {
    await saveCombo({ name: 'hype', text: 'LETS GO', emotes: [] });
    route({ session: LOGGED_IN });
    render(<App />);
    expect(await screen.findByText('hype')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Log in with Twitch' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeTruthy();
  });

  it('before session/get answers, renders nothing (no flash of the login button)', async () => {
    route({ session: new Promise<Session>(() => {}) });
    const { container } = render(<App />);
    await act(async () => {});
    expect(screen.queryByRole('button')).toBeNull();
    expect(container.textContent).toBe('');
  });

  it('logged in, tab not a channel: status line "Open a Twitch channel to send"', async () => {
    await saveCombo({ text: 'LETS GO', emotes: [] });
    route({ channel: null });
    render(<App />);
    expect(await screen.findByText('Open a Twitch channel to send')).toBeTruthy();
    const send = await screen.findByRole('button', { name: 'Send' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
  });

  it('logged in on a channel: status line "Sending to: <displayName>", Send enabled', async () => {
    await saveCombo({ text: 'LETS GO', emotes: [] });
    route({ channel: CHANNEL });
    render(<App />);
    expect(await screen.findByText('Sending to: SomeChannel')).toBeTruthy();
    const send = screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement;
    expect(send.disabled).toBe(false);
    expect(callsOf('channel/resolve')[0][0]).toEqual({ type: 'channel/resolve', url: 'https://www.twitch.tv/somechannel' });
    await waitFor(() => expect(callsOf('emotes/get').some(([r]) => r.broadcasterId === 'b42')).toBe(true));
  });

  it('Send calls chat/send with that channel id and the combo text', async () => {
    await saveCombo({ text: 'Kappa LETS GO', emotes: [] });
    route({ channel: CHANNEL });
    render(<App />);
    await screen.findByText('Sending to: SomeChannel');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Sent')).toBeTruthy();
    expect(callsOf('chat/send')).toEqual([[{ type: 'chat/send', broadcasterId: 'b42', text: 'Kappa LETS GO' }]]);
  });

  it('a chat/send that rejects shows "Couldn\'t reach the extension. Try again."', async () => {
    await saveCombo({ text: 'LETS GO', emotes: [] });
    route({ channel: CHANNEL });
    const routed = callMock.getMockImplementation()!;
    callMock.mockImplementation(async (req: AnyRequest) => {
      if (req.type === 'chat/send') throw new Error('No response from the extension');
      return routed(req);
    });
    render(<App />);
    await screen.findByText('Sending to: SomeChannel');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText("Couldn't reach the extension. Try again.")).toBeTruthy();
  });

  it('no combos and logged in: shows the prompt pointing at +', async () => {
    route();
    render(<App />);
    expect(await screen.findByText(/No combos yet/)).toBeTruthy();
    expect(screen.getByText(/No combos yet/).textContent).toContain('+');
  });

  it('the list re-renders when onCombosChanged fires', async () => {
    route();
    render(<App />);
    await screen.findByText(/No combos yet/);
    await act(async () => { await saveCombo({ name: 'gg', text: 'GG', emotes: [] }); });
    expect(await screen.findByText('gg')).toBeTruthy();
    expect(screen.queryByText(/No combos yet/)).toBeNull();
  });

  it('+ and the gear switch screens, and Back returns to the list', async () => {
    route();
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'New combo' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }));
    expect(await screen.findByText(/No combos yet/)).toBeTruthy();
  });
});
