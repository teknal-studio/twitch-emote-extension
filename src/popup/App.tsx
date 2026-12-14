import { useRef, useState } from 'preact/hooks';
import { call } from '../shared/messages';
import type { Combo, SendResult } from '../shared/types';
import { Builder } from './Builder';
import { ComboList } from './ComboList';
import { useChannel, useCombos, useEmotes, useSession, useTheme } from './hooks';
import { BackIcon, GearIcon, PlusIcon } from './icons';

export type Screen = 'list' | 'builder' | 'settings';

const NO_CHANNEL = 'Open a Twitch channel to send';
const UNREACHABLE = "Couldn't reach the extension. Try again.";

export function App() {
  const [screen, setScreen] = useState<Screen>('list');
  // The combo the builder is editing; null for a new one.
  const [editing, setEditing] = useState<Combo | null>(null);
  const { session, login } = useSession();
  const channel = useChannel(session);
  const { combos, error: combosError, reload } = useCombos();
  const { list, byName, loading: emotesLoading, refresh: refreshEmotes } = useEmotes(session, channel);
  const theme = useTheme();

  // Until the worker answers, draw nothing rather than flash the login button.
  if (session === null) return <div class="popup" />;
  if (session.status === 'loggedOut') return <LoginScreen login={login} />;

  const openBuilder = (combo: Combo | null) => { setEditing(combo); setScreen('builder'); };

  if (screen === 'builder') {
    // The list refreshes itself through onCombosChanged once a save lands.
    return <Builder key={editing?.id ?? 'new'} combo={editing ?? undefined} list={list} byName={byName}
      theme={theme} emotesLoading={emotesLoading} onDone={() => setScreen('list')} onRefreshEmotes={refreshEmotes} />;
  }
  if (screen === 'settings') return <Placeholder title="Settings" onBack={() => setScreen('list')} />;

  const sendDisabledReason = channel ? null : NO_CHANNEL;
  const onSend = async (combo: Combo): Promise<SendResult> => {
    if (!channel) return { ok: false, reason: NO_CHANNEL };
    try {
      return await call({ type: 'chat/send', broadcasterId: channel.id, text: combo.text });
    } catch {
      return { ok: false, reason: UNREACHABLE };
    }
  };

  return (
    <div class="popup">
      <header class="header">
        <div class="header-bar">
          <h1 class="title">Emote Combos</h1>
          <button type="button" class="btn btn-icon" aria-label="New combo" title="New combo"
            onClick={() => openBuilder(null)}><PlusIcon /></button>
          <button type="button" class="btn btn-icon" aria-label="Settings" title="Settings"
            onClick={() => setScreen('settings')}><GearIcon /></button>
        </div>
        <p role="status" class={channel ? 'status-line live' : 'status-line'}>
          {channel ? `Sending to: ${channel.displayName}` : NO_CHANNEL}
        </p>
      </header>
      <main class="scroll">
        {/* Delete is built with the settings screen. */}
        {combosError
          ? (
            <div class="load-error">
              <p>{combosError}</p>
              <button type="button" class="btn btn-quiet" onClick={reload}>Try again</button>
            </div>
          )
          : <ComboList combos={combos} byName={byName} theme={theme} sendDisabledReason={sendDisabledReason}
              onSend={onSend} onEdit={openBuilder} onDelete={() => {}} />}
      </main>
    </div>
  );
}

function LoginScreen({ login }: { login: () => Promise<void> }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A ref, not state: a second click can arrive before the re-render that disables the button.
  const inFlight = useRef(false);

  const start = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError(null);
    // Chrome usually closes the popup when the Twitch window opens; the next open asks session/get.
    try { await login(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    inFlight.current = false;
    setPending(false);
  };

  return (
    <div class="popup login">
      <button type="button" class="btn btn-primary btn-large" onClick={start} disabled={pending}>
        {pending ? 'Waiting for Twitch…' : 'Log in with Twitch'}
      </button>
      {error && <p role="alert" class="login-note">{error}</p>}
    </div>
  );
}

function Placeholder({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div class="popup">
      <header class="header">
        <div class="header-bar">
          <button type="button" class="btn btn-icon" aria-label="Back" title="Back" onClick={onBack}>
            <BackIcon />
          </button>
          <h1 class="title">{title}</h1>
        </div>
      </header>
      <main class="scroll" />
    </div>
  );
}
