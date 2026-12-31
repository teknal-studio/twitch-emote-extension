import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { installChromeFake, type ChromeFake } from './chromeFake';
import { App } from '../src/popup/App';
import { saveCombo } from '../src/shared/comboStore';
import { call } from '../src/shared/messages';
import type { Channel, Emote, EmoteList, Session } from '../src/shared/types';

vi.mock('../src/shared/messages', () => ({ call: vi.fn() }));
type AnyRequest = { type: string; broadcasterId?: string };
const callMock = call as unknown as Mock<(req: AnyRequest) => Promise<unknown>>;

const LOGGED_IN: Session = { status: 'loggedIn', userId: 'u1', login: 'viewer' };
const LOGGED_OUT: Session = { status: 'loggedOut' };
const CHANNEL: Channel = { login: 'somechannel', id: 'b42', displayName: 'SomeChannel' };

interface Replies {
  session?: Session | Promise<Session>;
  login?: () => Promise<Session>;
  channel?: Channel | null | (() => Promise<Channel | null>);
  emotes?: (req: AnyRequest) => Promise<EmoteList | null>;
}

const emote = (id: string, name: string): Emote =>
  ({ id, name, type: 'globals', ownerId: '0', formats: ['static'], themes: ['dark'], scales: ['2.0'] });
const emoteList = (...emotes: Emote[]): EmoteList => ({ emotes, owners: {}, template: '', fetchedAt: 0 });
const srcOf = (img: HTMLElement) => img.getAttribute('src') ?? '';

let fake: ChromeFake;

function route({ session = LOGGED_IN, login, channel = null, emotes }: Replies = {}) {
  callMock.mockImplementation(async (req: AnyRequest) => {
    switch (req.type) {
      case 'session/get': return session;
      case 'auth/login': return login ? login() : LOGGED_IN;
      case 'channel/resolve': return typeof channel === 'function' ? channel() : channel;
      case 'emotes/get': return emotes ? emotes(req) : null;
      case 'chat/send': return { ok: true };
      case 'auth/logout': return LOGGED_OUT;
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
    expect(screen.queryByRole('link')).toBeNull();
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
    // The button's own label is the status: no separate status element.
    await waitFor(() => expect(button.textContent).toBe('Waiting for Twitch…'));
    expect(screen.getByRole('button', { name: 'Waiting for Twitch…' })).toBe(button);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.queryByRole('status')).toBeNull();
    expect(document.body.textContent).toBe('Waiting for Twitch…');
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
    expect(await screen.findByRole('button', { name: 'New Combo' })).toBeTruthy();

    cleanup();
    route({ session: LOGGED_OUT, login: () => Promise.reject(new Error('The login window was closed')) });
    render(<App />);
    const button = await screen.findByRole('button', { name: 'Log in with Twitch' });
    fireEvent.click(button);
    expect(await screen.findByText('The login window was closed')).toBeTruthy();
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect(button.textContent).toBe('Log in with Twitch');
  });

  it('on open, shows the list when session/get says loggedIn (login finished while the popup was closed)', async () => {
    await saveCombo({ name: 'hype', text: 'LETS GO', emotes: [] });
    route({ session: LOGGED_IN });
    render(<App />);
    expect(await screen.findByText('hype')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Log in with Twitch' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeTruthy();
  });

  it('links to Ko-fi from the signed-in header with the menu bar referral', async () => {
    route({ session: LOGGED_IN });
    render(<App />);
    const header = await screen.findByRole('banner');
    const link = within(header).getByRole('link', { name: 'Buy TEKNAL a coffee' });
    expect(link.title).toBe('Buy TEKNAL a coffee');
    expect(link.getAttribute('href')).toBe('https://ko-fi.com/teknal?ref=twitch-emote-extension-menubar');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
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

  it('a chat/send answered "Log in to send" re-checks the session and shows the login-only screen when it ended', async () => {
    await saveCombo({ text: 'LETS GO', emotes: [] });
    route({ channel: CHANNEL, emotes: async () => emoteList(emote('25', 'Kappa')) });
    const routed = callMock.getMockImplementation()!;
    let ended = false;
    callMock.mockImplementation(async (req: AnyRequest) => {
      if (req.type === 'chat/send') { ended = true; return { ok: false, reason: 'Log in to send' }; }
      if (req.type === 'session/get' && ended) return LOGGED_OUT;
      return routed(req);
    });
    const { container } = render(<App />);
    await screen.findByText('Sending to: SomeChannel');
    expect(callsOf('session/get')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByRole('button', { name: 'Log in with Twitch' });
    expect(container.textContent).toBe('Log in with Twitch');
    expect(callsOf('session/get')).toHaveLength(2);
  });

  it('another failed send does not re-check the session', async () => {
    await saveCombo({ text: 'LETS GO', emotes: [] });
    route({ channel: CHANNEL, emotes: async () => emoteList(emote('25', 'Kappa')) });
    const routed = callMock.getMockImplementation()!;
    callMock.mockImplementation(async (req: AnyRequest) =>
      req.type === 'chat/send' ? { ok: false, reason: "Couldn't reach Twitch" } : routed(req));
    render(<App />);
    await screen.findByText('Sending to: SomeChannel');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText("Couldn't reach Twitch")).toBeTruthy();
    expect(callsOf('session/get')).toHaveLength(1);
  });

  it('an emotes/get answered null while logged in re-checks the session and shows the login-only screen when it ended', async () => {
    await saveCombo({ name: 'hype', text: 'LETS GO', emotes: [] });
    route({ channel: CHANNEL });
    const routed = callMock.getMockImplementation()!;
    let asked = 0;
    callMock.mockImplementation(async (req: AnyRequest) => {
      if (req.type === 'session/get') return ++asked === 1 ? LOGGED_IN : LOGGED_OUT;
      if (req.type === 'emotes/get') return null;
      return routed(req);
    });
    const { container } = render(<App />);
    await screen.findByRole('button', { name: 'Log in with Twitch' });
    expect(container.textContent).toBe('Log in with Twitch');
    expect(asked).toBeGreaterThanOrEqual(2);
  });

  it('no combos and logged in: shows the prompt pointing at +', async () => {
    route();
    render(<App />);
    expect(await screen.findByText(/No combos yet/)).toBeTruthy();
    expect(screen.getByText(/No combos yet/).textContent).toContain('New Combo');
    // The header button says what it does in words.
    expect(screen.getByRole('button', { name: 'New Combo' }).textContent).toBe('New Combo');
  });

  it('the list re-renders when onCombosChanged fires', async () => {
    route();
    render(<App />);
    await screen.findByText(/No combos yet/);
    await act(async () => { await saveCombo({ name: 'gg', text: 'GG', emotes: [] }); });
    expect(await screen.findByText('gg')).toBeTruthy();
    expect(screen.queryByText(/No combos yet/)).toBeNull();
  });

  it('a failed combo load shows "Couldn\'t load your combos." with Try again, not the empty prompt', async () => {
    const realGet = fake.chrome.storage.sync.get;
    fake.chrome.storage.sync.get = vi.fn(() => Promise.reject(new Error('sync unavailable'))) as never;
    route();
    render(<App />);
    expect(await screen.findByText("Couldn't load your combos.")).toBeTruthy();
    expect(screen.queryByText(/No combos yet/)).toBeNull();

    fake.chrome.storage.sync.get = realGet;
    fake.sync['combo:x'] = { id: 'x', name: 'gg', text: 'GG', emotes: [], createdAt: 1, updatedAt: 1 };
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('gg')).toBeTruthy();
    expect(screen.queryByText("Couldn't load your combos.")).toBeNull();
  });

  it('a late reply from the first emotes/get does not overwrite the second', async () => {
    await saveCombo({ text: 'LUL', emotes: [{ name: 'LUL', id: 'snap', animated: false }] });
    let resolveFirst!: (l: EmoteList) => void;
    route({
      channel: CHANNEL,
      emotes: req => req.broadcasterId
        ? Promise.resolve(emoteList(emote('fresh', 'LUL')))
        : new Promise<EmoteList>(r => { resolveFirst = r; }),
    });
    render(<App />);
    await waitFor(() => expect(srcOf(screen.getByAltText('LUL'))).toContain('/fresh/'));
    expect(callsOf('emotes/get')[0][0].broadcasterId).toBeUndefined();
    await act(async () => {
      resolveFirst(emoteList(emote('stale', 'LUL')));
      await new Promise(r => setTimeout(r, 0)); // let the late reply land
    });
    expect(srcOf(screen.getByAltText('LUL'))).toContain('/fresh/');
  });

  it('with an emote list, previews use the live emotes and mark ones no longer owned', async () => {
    await saveCombo({ text: 'Kappa subHype', emotes: [
      { name: 'Kappa', id: 'snapKappa', animated: false }, { name: 'subHype', id: 'snapHype', animated: false }] });
    route({ channel: CHANNEL, emotes: async () => emoteList(emote('liveKappa', 'Kappa')) });
    render(<App />);
    await waitFor(() => expect(srcOf(screen.getByAltText('Kappa'))).toContain('/liveKappa/'));
    expect(screen.getByAltText('subHype').getAttribute('title')).toBe('You may no longer have this emote: subHype');
  });

  it('a rejected emotes/get falls back to the snapshot, with nothing marked missing', async () => {
    await saveCombo({ text: 'Kappa subHype', emotes: [
      { name: 'Kappa', id: 'snapKappa', animated: false }, { name: 'subHype', id: 'snapHype', animated: false }] });
    route({ channel: CHANNEL, emotes: () => Promise.reject(new Error('Twitch is down')) });
    render(<App />);
    await screen.findByText('Sending to: SomeChannel');
    await waitFor(() => expect(callsOf('emotes/get').length).toBeGreaterThan(1));
    await act(async () => {});
    expect(srcOf(screen.getByAltText('Kappa'))).toContain('/snapKappa/');
    expect(screen.getByAltText('Kappa').getAttribute('title')).toBe('Kappa');
    expect(screen.getByAltText('subHype').getAttribute('title')).toBe('subHype');
  });

  it('a rejected channel/resolve gives no channel', async () => {
    await saveCombo({ text: 'LETS GO', emotes: [] });
    route({ channel: () => Promise.reject(new Error('lookup failed')) });
    render(<App />);
    await waitFor(() => expect(callsOf('channel/resolve')).toHaveLength(1));
    expect(await screen.findByText('Open a Twitch channel to send')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('+ and the gear switch screens, and Back returns to the list', async () => {
    route();
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'New Combo' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }));
    expect(await screen.findByText(/No combos yet/)).toBeTruthy();
  });

  it('+ opens an empty builder; saving returns to the list, which shows the new combo', async () => {
    route({ emotes: async () => emoteList(emote('25', 'Kappa')) });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'New Combo' }));
    expect(screen.getByRole('heading', { name: 'New Combo' })).toBeTruthy();
    const field = screen.getByRole('combobox') as HTMLTextAreaElement;
    expect(field.value).toBe('');
    fireEvent.click(await screen.findByRole('button', { name: 'Kappa' }));
    fireEvent.input(screen.getByPlaceholderText('Name (optional)'), { target: { value: 'hype' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('hype')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByAltText('Kappa')).toBeTruthy();
  });

  it("a row's Edit opens the builder filled with that combo", async () => {
    await saveCombo({ name: 'hype', text: 'LETS GO', emotes: [] });
    route();
    render(<App />);
    await screen.findByText('hype');
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(screen.getByRole('heading', { name: 'Edit Combo' })).toBeTruthy();
    expect((screen.getByRole('combobox') as HTMLTextAreaElement).value).toBe('LETS GO');
    expect((screen.getByPlaceholderText('Name (optional)') as HTMLInputElement).value).toBe('hype');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('hype')).toBeTruthy();

    // + after an edit starts empty again.
    fireEvent.click(screen.getByRole('button', { name: 'New Combo' }));
    expect((screen.getByRole('combobox') as HTMLTextAreaElement).value).toBe('');
  });

  it('deleting a combo through the row menu removes it from the list and from storage', async () => {
    await saveCombo({ name: 'hype', text: 'LETS GO', emotes: [] });
    route();
    render(<App />);
    await screen.findByText('hype');
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(screen.queryByText('hype')).toBeNull());
    expect(Object.keys(fake.sync).filter(k => k.startsWith('combo:'))).toEqual([]);
  });

  it('Settings shows the login; Refresh my emotes calls emotes/get with force: true and shows "Updated just now"', async () => {
    route({ emotes: async () => ({ ...emoteList(emote('25', 'Kappa')), fetchedAt: Date.now() }) });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy();
    expect(screen.getByText('Logged in as viewer')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh my emotes' }));
    await waitFor(() => expect(callMock.mock.calls.some(([r]) => r.type === 'emotes/get' && (r as { force?: boolean }).force === true)).toBe(true));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Updated just now'));
  });

  it('a failed Refresh my emotes shows "Couldn\'t refresh your emotes. Try again." and keeps the list', async () => {
    await saveCombo({ text: 'Kappa', emotes: [] });
    let fail = false;
    route({ emotes: async () => {
      if (fail) throw new Error('Twitch is down');
      return { ...emoteList(emote('25', 'Kappa')), fetchedAt: Date.now() };
    } });
    render(<App />);
    await waitFor(() => expect(srcOf(screen.getByAltText('Kappa'))).toContain('/25/'));
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fail = true;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh my emotes' }));
    expect((await screen.findByRole('alert')).textContent).toBe("Couldn't refresh your emotes. Try again.");
    expect(screen.getByRole('status').textContent).toBe('Updated just now');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(srcOf(await screen.findByAltText('Kappa'))).toContain('/25/');
  });

  it('Log out returns to the login-only screen; combos in storage are unchanged', async () => {
    await saveCombo({ name: 'hype', text: 'LETS GO', emotes: [] });
    const before = structuredClone(fake.sync);
    route();
    const { container } = render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));
    await screen.findByRole('button', { name: 'Log in with Twitch' });
    expect(container.textContent).toBe('Log in with Twitch');
    expect(callsOf('auth/logout')).toHaveLength(1);
    expect(fake.sync).toEqual(before);
  });
});
