import type { Combo, Emote, SendResult } from '../shared/types';
import { ComboRow } from './ComboRow';
import type { Theme } from './hooks';

export interface ComboListProps {
  combos: Combo[];
  byName: Map<string, Emote> | null;
  theme: Theme;
  sendDisabledReason: string | null;
  onSend: (combo: Combo) => Promise<SendResult>;
  onEdit: (combo: Combo) => void;
  onDelete: (combo: Combo) => void;
}

export function ComboList({ combos, byName, theme, sendDisabledReason, onSend, onEdit, onDelete }: ComboListProps) {
  if (combos.length === 0) {
    return (
      <p class="empty">
        No combos yet. Press <span class="empty-key">+</span> to make your first one.
      </p>
    );
  }
  return (
    <ul class="list">
      {combos.map(combo => (
        <ComboRow key={combo.id} combo={combo} byName={byName} theme={theme}
          sendDisabledReason={sendDisabledReason}
          onSend={() => onSend(combo)} onEdit={() => onEdit(combo)} onDelete={() => onDelete(combo)} />
      ))}
    </ul>
  );
}
