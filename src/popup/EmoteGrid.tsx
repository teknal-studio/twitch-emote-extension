import { useMemo, useState } from 'preact/hooks';
import { emoteImageUrl } from '../shared/emoteUrl';
import type { Emote, EmoteList } from '../shared/types';
import type { Theme } from './hooks';

export interface EmoteGridProps {
  list: EmoteList;
  theme: Theme;
  onPick: (name: string) => void;
}

/** Drawing thousands of images at once is slow: show this many, then more on request. */
const PAGE = 200;

interface Group { key: string; label: string; emotes: Emote[] }

const isGlobal = (e: Emote) => e.type === 'globals' || e.ownerId === '' || e.ownerId === '0';

/** "Global", then one group per named owner A–Z (ignoring case), then "Other". API order within a group. */
function groupEmotes(emotes: Emote[], owners: Record<string, string>): Group[] {
  const global: Emote[] = [];
  const other: Emote[] = [];
  const byOwner = new Map<string, Emote[]>();
  for (const e of emotes) {
    if (isGlobal(e)) global.push(e);
    else if (owners[e.ownerId]) {
      const group = byOwner.get(e.ownerId);
      if (group) group.push(e); else byOwner.set(e.ownerId, [e]);
    } else other.push(e);
  }
  const ownerGroups = [...byOwner].map(([id, list]) => ({ key: `owner:${id}`, label: owners[id], emotes: list }))
    .sort((a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase()));
  return [{ key: 'global', label: 'Global', emotes: global }, ...ownerGroups, { key: 'other', label: 'Other', emotes: other }]
    .filter(g => g.emotes.length > 0);
}

/** Every emote the viewer can use, grouped by owner, searchable by name. */
export function EmoteGrid({ list, theme, onPick }: EmoteGridProps) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);

  const groups = useMemo(() => groupEmotes(list.emotes, list.owners), [list]);
  const needle = query.trim().toLowerCase();
  const matching = needle
    ? groups.map(g => ({ ...g, emotes: g.emotes.filter(e => e.name.toLowerCase().includes(needle)) }))
      .filter(g => g.emotes.length > 0)
    : groups;

  // Cap the whole grid, not each group: take the first `limit` emotes in display order.
  let left = limit;
  const shown = matching.map(g => {
    const emotes = g.emotes.slice(0, Math.max(left, 0));
    left -= emotes.length;
    return { ...g, emotes };
  }).filter(g => g.emotes.length > 0);
  const total = matching.reduce((n, g) => n + g.emotes.length, 0);

  return (
    <div class="grid" data-testid="emote-grid">
      <div class="grid-search">
        <input type="search" class="input" placeholder="Search your emotes" aria-label="Search your emotes"
          value={query}
          onInput={e => { setQuery(e.currentTarget.value); setLimit(PAGE); }} />
      </div>
      {shown.map(g => (
        <div key={g.key} role="group" aria-label={g.label} class="grid-group">
          <h2 class="grid-heading">{g.label}</h2>
          <div class="grid-emotes">
            {g.emotes.map(e => (
              <button key={`${e.id}:${e.name}`} type="button" class="grid-emote" title={e.name}
                onClick={() => onPick(e.name)}>
                <img src={emoteImageUrl(e.id, e.formats.includes('animated'), theme)} alt={e.name}
                  loading="lazy" height={28} draggable={false} />
              </button>
            ))}
          </div>
        </div>
      ))}
      {total === 0 && <p class="grid-note">{needle ? `No emotes match "${query.trim()}"` : 'No emotes'}</p>}
      {total > limit && (
        <div class="grid-more">
          <button type="button" class="btn btn-quiet" onClick={() => setLimit(l => l + PAGE)}>Show more</button>
        </div>
      )}
    </div>
  );
}
