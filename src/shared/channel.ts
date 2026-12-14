const HOSTS = new Set(['twitch.tv', 'www.twitch.tv', 'm.twitch.tv']);
const RESERVED = new Set(('directory videos settings subscriptions inventory drops wallet search ' +
  'downloads turbo jobs p friends following store prime payments privacy legal team teams user ' +
  'annual-recap activate login signup bits checkout messages moderator popout embed').split(' '));
const WRAPPERS = new Set(['popout', 'moderator', 'embed']);
const LOGIN = /^[a-z0-9_]{1,25}$/;

export function channelLoginFromUrl(url: string | undefined): string | null {
  if (!url) return null;
  let parsed: URL;
  try { parsed = new URL(url); } catch { return null; }
  if (parsed.protocol !== 'https:' || !HOSTS.has(parsed.hostname)) return null;
  const segments = parsed.pathname.split('/').filter((s) => s !== '');
  const first = segments[0]?.toLowerCase();
  // /popout/moderator/<login>/… is the mod-view popout; other wrappers put the login second.
  const at = !first || !WRAPPERS.has(first) ? 0
    : first === 'popout' && segments[1]?.toLowerCase() === 'moderator' ? 2 : 1;
  const candidate = segments[at]?.toLowerCase();
  if (candidate === undefined || RESERVED.has(candidate)) return null;
  return LOGIN.test(candidate) ? candidate : null;
}
