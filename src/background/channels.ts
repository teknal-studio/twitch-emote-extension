import type { Channel } from '../shared/types';
import { channelLoginFromUrl } from '../shared/channel';
import { getSession } from './auth';
import { helixFetch } from './helix';

const KEY = 'channels';

export async function resolveChannel(url: string | undefined): Promise<Channel | null> {
  const login = channelLoginFromUrl(url);
  if (login === null) return null;
  if ((await getSession()).status !== 'loggedIn') return null;
  const stored = (await chrome.storage.local.get(KEY))[KEY] as Record<string, Channel> | undefined;
  if (stored && Object.hasOwn(stored, login)) return stored[login];
  try {
    const response = await helixFetch(`/users?login=${encodeURIComponent(login)}`);
    if (response.status !== 200) return null;
    const user = (await response.json())?.data?.[0];
    if (!user || typeof user.id !== 'string') return null;
    const channel: Channel = { login, id: user.id, displayName: user.display_name || login };
    // Re-read so concurrent lookups don't overwrite each other.
    const latest = (await chrome.storage.local.get(KEY))[KEY] as Record<string, Channel> | undefined;
    await chrome.storage.local.set({ [KEY]: { ...latest, [login]: channel } });
    return channel;
  } catch {
    return null; // logged out or network failure: nothing is cached
  }
}
