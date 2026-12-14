import { useEffect, useRef, useState } from 'preact/hooks';
import { reorderCombos } from '../shared/comboStore';
import type { Combo, Emote, SendResult } from '../shared/types';
import { ComboRow, type RowReorder } from './ComboRow';
import type { Theme } from './hooks';

export interface ComboListProps {
  combos: Combo[];
  byName: Map<string, Emote> | null;
  theme: Theme;
  sendDisabledReason: string | null;
  onSend: (combo: Combo) => Promise<SendResult>;
  onEdit: (combo: Combo) => void;
  onDelete: (combo: Combo) => Promise<void>;
  /** Re-reads the stored order, called when saving a new order fails. */
  onReload: () => void;
}

const matches = (combo: Combo, query: string) =>
  (combo.name ?? '').toLowerCase().includes(query) || combo.text.toLowerCase().includes(query);

export function ComboList({ combos, byName, theme, sendDisabledReason, onSend, onEdit, onDelete, onReload }: ComboListProps) {
  const [query, setQuery] = useState('');
  // The new order shown straight away while it saves; dropped when the stored list changes.
  const [pending, setPending] = useState<Combo[] | null>(null);
  const dragId = useRef<string | null>(null);

  useEffect(() => { setPending(null); }, [combos]);

  if (combos.length === 0) {
    return (
      <p class="empty">
        No combos yet. Press <span class="empty-key">+</span> to make your first one.
      </p>
    );
  }

  const ordered = pending ?? combos;
  const needle = query.trim().toLowerCase();
  const searching = needle !== '';
  const shown = searching ? ordered.filter(c => matches(c, needle)) : ordered;

  const moveTo = (id: string, index: number) => {
    const from = ordered.findIndex(c => c.id === id);
    if (from < 0 || index < 0 || index >= ordered.length || from === index) return;
    const next = [...ordered];
    const [moved] = next.splice(from, 1);
    next.splice(index, 0, moved);
    setPending(next);
    reorderCombos(next.map(c => c.id)).catch(() => { setPending(null); onReload(); });
  };

  const reorderFor = (combo: Combo, index: number): RowReorder => ({
    onDragStart: (e, row) => {
      dragId.current = combo.id;
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', combo.id);
        if (row) e.dataTransfer.setDragImage(row, 0, 0);
      }
    },
    onDragOver: e => { if (dragId.current !== null) e.preventDefault(); },
    onDrop: e => {
      e.preventDefault();
      const id = dragId.current;
      dragId.current = null;
      if (id !== null) moveTo(id, index);
    },
    onDragEnd: () => { dragId.current = null; },
    onMoveUp: index > 0 ? () => moveTo(combo.id, index - 1) : null,
    onMoveDown: index < ordered.length - 1 ? () => moveTo(combo.id, index + 1) : null,
  });

  return (
    <>
      <div class="list-search">
        <input type="search" class="input" placeholder="Search combos" aria-label="Search combos"
          value={query} onInput={e => setQuery((e.target as HTMLInputElement).value)} />
      </div>
      {shown.length === 0
        ? <p class="empty">No combos match</p>
        : (
          <ul class="list">
            {shown.map(combo => (
              <ComboRow key={combo.id} combo={combo} byName={byName} theme={theme}
                sendDisabledReason={sendDisabledReason}
                reorder={searching ? undefined : reorderFor(combo, ordered.indexOf(combo))}
                onSend={() => onSend(combo)} onEdit={() => onEdit(combo)} onDelete={() => onDelete(combo)} />
            ))}
          </ul>
        )}
    </>
  );
}
