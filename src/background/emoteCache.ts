import type { Emote, EmoteList } from '../shared/types';
import { getSession } from './auth';
import { helixFetch, NotLoggedInError } from './helix';

const KEY = 'emoteCache';
const MAX_AGE_MS = 3_600_000;
const OWNER_CHUNK = 100;

interface ApiEmote {
  id: string; name: string; emote_type: string; owner_id: string;
  format: string[]; scale: string[]; theme_mode: string[];
}
interface EmotePage { emotes: Emote[]; template: string; cursor?: string; }

function toEmote(e: ApiEmote): Emote {
  return {
    id: e.id, name: e.name, type: e.emote_type, ownerId: e.owner_id,
    formats: e.format ?? [], themes: e.theme_mode ?? [], scales: e.scale ?? [],
  };
}

async function fetchPage(userId: string, broadcasterId?: string, after?: string): Promise<EmotePage> {
  const params = new URLSearchParams({ user_id: userId });
  if (after) params.set('after', after);
  if (broadcasterId) params.set('broadcaster_id', broadcasterId);
  const response = await helixFetch(`/chat/emotes/user?${params}`);
  if (response.status !== 200) throw new Error(`Twitch emotes request failed (${response.status})`);
  const body = await response.json();
  return {
    emotes: (body.data as ApiEmote[]).map(toEmote),
    template: body.template ?? '',
    cursor: body.pagination?.cursor || undefined,
  };
}

async function fetchAllPages(userId: string): Promise<{ emotes: Emote[]; template: string }> {
  const emotes: Emote[] = [];
  let template = '';
  let after: string | undefined;
  do {
    const page = await fetchPage(userId, undefined, after);
    emotes.push(...page.emotes);
    template = page.template || template;
    after = page.cursor;
  } while (after);
  return { emotes, template };
}

/** Adds display names for the given ids; failures leave `owners` as it was. */
async function resolveOwners(ids: Iterable<string>, owners: Record<string, string>): Promise<void> {
  const wanted = [...new Set(ids)].filter((id) => id !== '' && id !== '0' && !(id in owners));
  for (let i = 0; i < wanted.length; i += OWNER_CHUNK) {
    try {
      const query = wanted.slice(i, i + OWNER_CHUNK).map((id) => `id=${encodeURIComponent(id)}`).join('&');
      const response = await helixFetch(`/users?${query}`);
      if (response.status !== 200) continue;
      for (const user of (await response.json()).data ?? []) owners[user.id] = user.display_name;
    } catch (error) {
      if (error instanceof NotLoggedInError) throw error;
    }
  }
}

async function loadFresh(userId: string): Promise<EmoteList> {
  const { emotes, template } = await fetchAllPages(userId);
  const fetchedAt = Date.now();
  const owners: Record<string, string> = {};
  await resolveOwners(emotes.map((e) => e.ownerId), owners);
  const list: EmoteList = { emotes, owners, template, fetchedAt };
  await chrome.storage.local.set({ [KEY]: list });
  return list;
}

async function withFollowerEmotes(list: EmoteList, userId: string, broadcasterId: string): Promise<EmoteList> {
  try {
    const page = await fetchPage(userId, broadcasterId);
    const have = new Set(list.emotes.map((e) => e.id));
    const extra = page.emotes.filter((e) => !have.has(e.id));
    const owners = { ...list.owners };
    await resolveOwners([broadcasterId, ...extra.map((e) => e.ownerId)], owners);
    return { ...list, emotes: [...list.emotes, ...extra], owners };
  } catch (error) {
    if (error instanceof NotLoggedInError) throw error;
    return list;
  }
}

export async function getEmotes(opts: { broadcasterId?: string; force?: boolean }): Promise<EmoteList> {
  const session = await getSession();
  if (session.status !== 'loggedIn') throw new NotLoggedInError();
  const cached = (await chrome.storage.local.get(KEY))[KEY] as EmoteList | undefined;
  const fresh = cached !== undefined && Date.now() - cached.fetchedAt < MAX_AGE_MS;
  let list: EmoteList;
  if (cached !== undefined && fresh && !opts.force) {
    list = cached;
  } else {
    try {
      list = await loadFresh(session.userId);
    } catch (error) {
      if (error instanceof NotLoggedInError || cached === undefined) throw error;
      list = cached;
    }
  }
  return opts.broadcasterId ? withFollowerEmotes(list, session.userId, opts.broadcasterId) : list;
}
