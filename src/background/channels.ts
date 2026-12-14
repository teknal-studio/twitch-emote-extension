import type { Channel } from '../shared/types';
import { channelLoginFromUrl } from '../shared/channel';
import { getSession } from './auth';
import { helixFetch } from './helix';

const KEY = 'channels';
const MAX_AGE_MS = 24 * 3_600_000;

interface CachedChannel extends Channel { cachedAt?: number; }
type ChannelCache = Record<string, CachedChannel>;

const readCache = async () => (await chrome.storage.local.get(KEY))[KEY] as ChannelCache | undefined;

/** A cached entry under 24 hours old; an entry without `cachedAt` counts as expired. */
function fresh(entry: CachedChannel | undefined): Channel | null {
  if (!entry || typeof entry.cachedAt !== 'number' || Date.now() - entry.cachedAt >= MAX_AGE_MS) return null;
  return { login: entry.login, id: entry.id, displayName: entry.displayName };
}

export async function resolveChannel(url: string | undefined): Promise<Channel | null> {
  const login = channelLoginFromUrl(url);
  if (login === null) return null;
  if ((await getSession()).status !== 'loggedIn') return null;
  const stored = await readCache();
  const cached = stored && Object.hasOwn(stored, login) ? fresh(stored[login]) : null;
  if (cached) return cached;
  try {
    const response = await helixFetch(`/users?login=${encodeURIComponent(login)}`);
    if (response.status !== 200) return null;
    const user = (await response.json())?.data?.[0];
    if (!user || typeof user.id !== 'string') return null;
    const channel: Channel = { login, id: user.id, displayName: user.display_name || login };
    // Re-read so concurrent lookups don't overwrite each other.
    const latest = await readCache();
    await chrome.storage.local.set({ [KEY]: { ...latest, [login]: { ...channel, cachedAt: Date.now() } } });
    return channel;
  } catch {
    return null; // logged out, Twitch unreachable or a network failure: nothing is cached
  }
}
