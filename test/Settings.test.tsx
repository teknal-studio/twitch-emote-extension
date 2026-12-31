import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { Settings, type SettingsProps } from '../src/popup/Settings';

afterEach(cleanup);

const renderSettings = (props: Partial<SettingsProps> = {}) =>
  render(<Settings session={{ status: 'loggedIn', userId: 'u1', login: 'viewer' }}
    onLogout={() => Promise.resolve()} onRefreshEmotes={() => {}} fetchedAt={Date.now()}
    emotesLoading={false} emotesError={false} onBack={() => {}} {...props} />);

describe('Settings', () => {
  it('shows "Logged in as <login>", "Log out" and "Refresh my emotes"', () => {
    renderSettings();
    expect(screen.getByText('Logged in as viewer')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Log out' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Refresh my emotes' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy();
  });

  it('shows a coffee link with the Settings referral', () => {
    renderSettings();
    const link = screen.getByRole('link', { name: 'Buy TEKNAL a coffee' });
    expect(link.textContent).toBe('Buy TEKNAL a coffee');
    expect(link.getAttribute('href')).toBe('https://ko-fi.com/teknal?ref=twitch-emote-extension-settings');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('Back calls onBack', () => {
    const onBack = vi.fn();
    renderSettings({ onBack });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalled();
  });

  it('Refresh calls onRefreshEmotes; while loading it reads "Refreshing…" and is disabled', () => {
    const onRefreshEmotes = vi.fn();
    const { rerender } = renderSettings({ onRefreshEmotes });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh my emotes' }));
    expect(onRefreshEmotes).toHaveBeenCalledTimes(1);
    rerender(<Settings session={{ status: 'loggedIn', userId: 'u1', login: 'viewer' }} onLogout={() => Promise.resolve()}
      onRefreshEmotes={onRefreshEmotes} fetchedAt={Date.now()} emotesLoading={true} emotesError={false} onBack={() => {}} />);
    const busy = screen.getByRole('button', { name: 'Refreshing…' }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
  });

  it('describes when the list was fetched', () => {
    const now = Date.now();
    renderSettings({ fetchedAt: now - 5_000 });
    expect(screen.getByRole('status').textContent).toBe('Updated just now');
    cleanup();
    renderSettings({ fetchedAt: now - 5 * 60_000 });
    expect(screen.getByRole('status').textContent).toBe('Updated 5 min ago');
    cleanup();
    renderSettings({ fetchedAt: now - 3 * 3_600_000 });
    expect(screen.getByRole('status').textContent).toBe('Updated 3 h ago');
  });

  it('a failed refresh shows "Couldn\'t refresh your emotes. Try again." as an alert, not "Emotes not loaded"', () => {
    renderSettings({ emotesError: true, fetchedAt: null });
    expect(screen.getByRole('alert').textContent).toBe("Couldn't refresh your emotes. Try again.");
    expect(screen.queryByText('Emotes not loaded')).toBeNull();
    cleanup();
    renderSettings({ emotesError: true, fetchedAt: Date.now() - 5 * 60_000 });
    expect(screen.getByRole('alert').textContent).toBe("Couldn't refresh your emotes. Try again.");
    expect(screen.getByRole('status').textContent).toBe('Updated 5 min ago');
  });

  it('no alert while refreshing or when the last refresh worked', () => {
    renderSettings({ emotesError: true, emotesLoading: true });
    expect(screen.queryByRole('alert')).toBeNull();
    cleanup();
    renderSettings({ emotesError: false, fetchedAt: null });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Emotes not loaded');
  });

  it('Log out calls onLogout once even on a double click', () => {
    const onLogout = vi.fn(() => new Promise<void>(() => {}));
    renderSettings({ onLogout });
    const button = screen.getByRole('button', { name: 'Log out' });
    button.click();
    button.click();
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it('a failed log out stays put and shows "Couldn\'t log out. Try again."', async () => {
    renderSettings({ onLogout: () => Promise.reject(new Error('x')) });
    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));
    expect((await screen.findByRole('alert')).textContent).toBe("Couldn't log out. Try again.");
    expect((screen.getByRole('button', { name: 'Log out' }) as HTMLButtonElement).disabled).toBe(false);
  });
});
