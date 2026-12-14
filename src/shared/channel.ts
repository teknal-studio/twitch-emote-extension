const HOSTS = new Set(['twitch.tv', 'www.twitch.tv', 'm.twitch.tv']);
const RESERVED = new Set(('directory videos settings subscriptions inventory drops wallet search ' +
  'downloads turbo jobs p friends following store prime payments privacy legal team teams user ' +
  'annual-recap').split(' '));
const WRAPPERS = new Set(['popout', 'moderator', 'embed']);
const LOGIN = /^[a-z0-9_]{1,25}$/;

export function channelLoginFromUrl(url: string | undefined): string | null {
  if (!url) return null;
  let parsed: URL;
  try { parsed = new URL(url); } catch { return null; }
  if (parsed.protocol !== 'https:' || !HOSTS.has(parsed.hostname)) return null;
  const segments = parsed.pathname.split('/').filter((s) => s !== '');
  const first = segments[0]?.toLowerCase();
  if (first === undefined) return null;
  const candidate = WRAPPERS.has(first) ? segments[1]?.toLowerCase()
    : RESERVED.has(first) ? undefined : first;
  return candidate !== undefined && LOGIN.test(candidate) ? candidate : null;
}
