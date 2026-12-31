import { useEffect, useRef, useState } from 'preact/hooks';
import type { Session } from '../shared/types';
import { BackIcon } from './icons';

export interface SettingsProps {
  session: Extract<Session, { status: 'loggedIn' }>;
  onLogout: () => Promise<void>;
  onRefreshEmotes: () => void;
  /** When the emote list was fetched (ms); null when there is no list. */
  fetchedAt: number | null;
  emotesLoading: boolean;
  /** The last emote request failed. */
  emotesError: boolean;
  onBack: () => void;
}

function updatedText(fetchedAt: number | null, now: number): string {
  if (fetchedAt === null) return 'Emotes not loaded';
  const minutes = Math.floor(Math.max(0, now - fetchedAt) / 60_000);
  if (minutes < 1) return 'Updated just now';
  if (minutes < 60) return `Updated ${minutes} min ago`;
  return `Updated ${Math.floor(minutes / 60)} h ago`;
}

export function Settings({
  session, onLogout, onRefreshEmotes, fetchedAt, emotesLoading, emotesError, onBack,
}: SettingsProps) {
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState(false);
  // A ref, not state: a second click can arrive before the re-render that disables the button.
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  const logout = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setLoggingOut(true);
    setError(false);
    try { await onLogout(); } catch { if (mounted.current) setError(true); }
    inFlight.current = false;
    if (mounted.current) setLoggingOut(false);
  };

  return (
    <div class="popup">
      <header class="header">
        <div class="header-bar">
          <button type="button" class="btn btn-icon" aria-label="Back" title="Back" onClick={onBack}>
            <BackIcon />
          </button>
          <h1 class="title">Settings</h1>
        </div>
      </header>
      <main class="scroll settings">
        <p class="settings-account">Logged in as {session.login}</p>
        <section class="settings-section">
          <button type="button" class="btn btn-quiet" onClick={onRefreshEmotes} disabled={emotesLoading}
            aria-busy={emotesLoading || undefined}>
            {emotesLoading ? 'Refreshing…' : 'Refresh my emotes'}
          </button>
          <p role="status" class="settings-note">
            {emotesLoading || (emotesError && fetchedAt === null) ? '' : updatedText(fetchedAt, Date.now())}
          </p>
          {emotesError && !emotesLoading
            && <p role="alert" class="settings-error">Couldn't refresh your emotes. Try again.</p>}
        </section>
        <section class="settings-section">
          <button type="button" class="btn btn-quiet" onClick={logout} disabled={loggingOut}>Log out</button>
          {error && <p role="alert" class="settings-error">Couldn't log out. Try again.</p>}
        </section>
        <a class="settings-link" href="https://ko-fi.com/teknal?ref=twitch-emote-extension-settings"
          target="_blank" rel="noopener noreferrer">
          Buy TEKNAL a coffee
        </a>
      </main>
    </div>
  );
}
