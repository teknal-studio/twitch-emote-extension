import type { Emote, EmoteRef, Segment } from './types';

export function normalizeText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

export function tokenize(
  text: string,
  current: Map<string, Emote> | null,
  snapshot: EmoteRef[],
): Segment[] {
  const snapshotByName = new Map(snapshot.map((ref) => [ref.name, ref]));
  return text.split(' ').filter((word) => word !== '').map((word): Segment => {
    const live = current?.get(word);
    if (live) {
      return { kind: 'emote', name: word, id: live.id,
        animated: live.formats.includes('animated'), missing: false };
    }
    const saved = snapshotByName.get(word);
    if (saved) {
      return { kind: 'emote', name: word, id: saved.id,
        animated: saved.animated, missing: current !== null };
    }
    return { kind: 'text', text: word };
  });
}

export function snapshotFor(text: string, current: Map<string, Emote>): EmoteRef[] {
  const refs = new Map<string, EmoteRef>();
  for (const word of text.split(' ')) {
    const emote = current.get(word);
    if (emote && !refs.has(word)) {
      refs.set(word, { name: word, id: emote.id, animated: emote.formats.includes('animated') });
    }
  }
  return [...refs.values()];
}

/**
 * The snapshot to save for edited text: live emotes first (when the list is loaded), then any
 * previously snapshotted emote still in the text that isn't already included. An emote the viewer
 * may no longer have keeps its snapshot, so it is still drawn (marked) rather than turned into a word.
 */
export function mergeSnapshot(text: string, current: Map<string, Emote> | null, previous: EmoteRef[]): EmoteRef[] {
  const merged = current ? snapshotFor(text, current) : [];
  const words = new Set(text.split(' '));
  const included = new Set(merged.map((ref) => ref.name));
  for (const ref of previous) {
    if (words.has(ref.name) && !included.has(ref.name)) {
      merged.push(ref);
      included.add(ref.name);
    }
  }
  return merged;
}
