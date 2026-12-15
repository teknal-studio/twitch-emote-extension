import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { call } from '../shared/messages';
import { listCombos, onCombosChanged } from '../shared/comboStore';
import type { Channel, Combo, Emote, EmoteList, Session } from '../shared/types';

export type Theme = 'light' | 'dark';

/**
 * The session as the worker reports it; null until `session/get` answers.
 * `recheck()` asks again, for when a reply suggests the session has ended; a failed ask changes nothing.
 */
export function useSession(): {
  session: Session | null; login(): Promise<void>; logout(): Promise<void>; recheck(): Promise<void>;
} {
  const [session, setSession] = useState<Session | null>(null);
  // Only the latest request's answer applies, so a recheck asked before a login or logout can't undo it.
  const latest = useRef(0);
  // While a login or logout is in flight its answer decides the session: a recheck then is skipped.
  const acting = useRef(0);

  useEffect(() => {
    const request = ++latest.current;
    call({ type: 'session/get' }).then(
      s => { if (request === latest.current) setSession(s); },
      () => { if (request === latest.current) setSession({ status: 'loggedOut' }); },
    );
    return () => { latest.current++; };
  }, []);

  const act = useCallback(async (type: 'auth/login' | 'auth/logout') => {
    const request = ++latest.current;
    acting.current++;
    try {
      const s = await call({ type });
      if (request === latest.current) setSession(s);
    } finally {
      acting.current--;
    }
  }, []);

  // Both reject with the worker's error so the caller can show it.
  const login = useCallback(() => act('auth/login'), [act]);
  const logout = useCallback(() => act('auth/logout'), [act]);
  const recheck = useCallback(async () => {
    if (acting.current > 0) return;
    const request = ++latest.current;
    try {
      const s = await call({ type: 'session/get' });
      if (request === latest.current) setSession(s);
    } catch { /* keep the current state */ }
  }, []);

  return { session, login, logout, recheck };
}

/** The Twitch channel in the active tab, or null (logged out, not a channel, or lookup failed). */
export function useChannel(session: Session | null): Channel | null {
  const [channel, setChannel] = useState<Channel | null>(null);
  const userId = session?.status === 'loggedIn' ? session.userId : null;

  useEffect(() => {
    setChannel(null);
    if (userId === null) return;
    let live = true;
    (async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      return call({ type: 'channel/resolve', url: tab?.url });
    })().then(
      c => { if (live) setChannel(c); },
      () => { if (live) setChannel(null); },
    );
    return () => { live = false; };
  }, [userId]);

  return channel;
}

const LOAD_FAILED = "Couldn't load your combos.";

/** Saved combos in display order, kept in step with sync storage. `error` is set when a read fails. */
export function useCombos(): { combos: Combo[]; error: string | null; reload(): void } {
  const [combos, setCombos] = useState<Combo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const reload = useCallback(() => {
    const request = ++latest.current;
    listCombos().then(
      list => { if (request === latest.current) { setCombos(list); setError(null); } },
      () => { if (request === latest.current) setError(LOAD_FAILED); },
    );
  }, []);

  useEffect(() => {
    reload();
    const off = onCombosChanged(reload);
    return () => { latest.current++; off(); };
  }, [reload]);

  return { combos, error, reload };
}

/**
 * The viewer's emote list; null while loading or if it can't be fetched.
 * `loading` is true from the start of a request until it settles; `error` says the last request failed.
 * A failed forced refresh keeps the list already shown. `onLoggedOut` is called when the worker
 * answers null (no login) although `session` is logged in.
 */
export function useEmotes(session: Session | null, channel: Channel | null, onLoggedOut?: () => void): {
  list: EmoteList | null; byName: Map<string, Emote> | null; loading: boolean; error: boolean; refresh(): void;
} {
  const [state, setState] = useState<{ list: EmoteList | null; byName: Map<string, Emote> | null }>(
    { list: null, byName: null });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const latest = useRef(0);
  const loggedOutRef = useRef(onLoggedOut);
  loggedOutRef.current = onLoggedOut;
  const loggedIn = session?.status === 'loggedIn';
  const userId = loggedIn ? session.userId : null;
  const broadcasterId = channel?.id;

  const load = useCallback((force: boolean) => {
    const request = ++latest.current;
    if (userId === null) { setState({ list: null, byName: null }); setLoading(false); setError(false); return; }
    setLoading(true);
    call({ type: 'emotes/get', ...(broadcasterId ? { broadcasterId } : {}), ...(force ? { force } : {}) }).then(
      list => {
        if (request !== latest.current) return;
        setState(list ? { list, byName: new Map(list.emotes.map(e => [e.name, e])) } : { list: null, byName: null });
        setLoading(false);
        setError(false);
        if (list === null) loggedOutRef.current?.();
      },
      () => {
        if (request !== latest.current) return;
        if (!force) setState({ list: null, byName: null });
        setLoading(false);
        setError(true);
      },
    );
  }, [userId, broadcasterId]);

  useEffect(() => {
    load(false);
    return () => { latest.current++; };
  }, [load]);

  const refresh = useCallback(() => load(true), [load]);
  return { ...state, loading, error, refresh };
}

/**
 * True once the page's load event has fired. Chrome keeps the toolbar popup hidden until then, and a
 * remote image requested earlier delays the event: one stalled image would keep the popup from opening.
 */
export function usePageLoaded(): boolean {
  const [loaded, setLoaded] = useState(() => document.readyState === 'complete');

  useEffect(() => {
    if (loaded) return;
    const done = () => setLoaded(true);
    if (document.readyState === 'complete') { done(); return; } // it fired before this effect ran
    window.addEventListener('load', done);
    return () => window.removeEventListener('load', done);
  }, [loaded]);

  return loaded;
}

const DARK_QUERY = '(prefers-color-scheme: dark)';

/** Follows the system colour scheme; dark when it can't be read. */
export function useTheme(): Theme {
  const [theme, setTheme] = useState<Theme>(() =>
    typeof matchMedia === 'function' && !matchMedia(DARK_QUERY).matches ? 'light' : 'dark');

  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const query = matchMedia(DARK_QUERY);
    const update = () => setTheme(query.matches ? 'dark' : 'light');
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  return theme;
}
