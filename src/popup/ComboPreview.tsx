import { emoteImageUrl } from '../shared/emoteUrl';
import { tokenize } from '../shared/tokenize';
import type { Emote, EmoteRef } from '../shared/types';
import { usePageLoaded, type Theme } from './hooks';

export interface ComboPreviewProps {
  text: string;
  snapshot: EmoteRef[];
  byName: Map<string, Emote> | null;
  theme: Theme;
}

/** A combo drawn as it will look in chat: emote images and plain words. */
export function ComboPreview({ text, snapshot, byName, theme }: ComboPreviewProps) {
  const pageLoaded = usePageLoaded();
  return (
    <span class="preview">
      {tokenize(text, byName, snapshot).map((seg, i) => seg.kind === 'emote'
        ? <img key={i} class={seg.missing ? 'emote missing' : 'emote'}
            src={pageLoaded ? emoteImageUrl(seg.id, seg.animated, theme) : undefined} alt={seg.name}
            title={seg.missing ? `You may no longer have this emote: ${seg.name}` : seg.name}
            height={28} draggable={false} />
        : <span key={i} class="word">{seg.text}</span>)}
    </span>
  );
}
