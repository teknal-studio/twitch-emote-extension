import { useEffect, useRef, useState } from 'preact/hooks';
import type { Combo, Emote, SendResult } from '../shared/types';
import { ComboPreview } from './ComboPreview';
import type { Theme } from './hooks';
import { GripIcon, MoreIcon } from './icons';

export interface ComboRowProps {
  combo: Combo;
  byName: Map<string, Emote> | null;
  sendDisabledReason: string | null;
  onSend: () => Promise<SendResult>;
  onEdit: () => void;
  /** Rejects when the delete fails; the row then stays and says so. */
  onDelete: () => void | Promise<void>;
  /** Present only when the list can be reordered: the row then shows a drag handle. */
  reorder?: RowReorder;
  theme?: Theme;
}

export interface RowReorder {
  onDragStart: (e: DragEvent, row: HTMLElement | null) => void;
  onDragOver: (e: DragEvent) => void;
  onDrop: (e: DragEvent) => void;
  onDragEnd: () => void;
  /** This row is the one being dragged. */
  dragging: boolean;
  /** Where the dragged combo will land relative to this row, while the pointer is over it. */
  dropHint: 'before' | 'after' | null;
  /** Null at the edge of the list, where there is nowhere to move. */
  onMoveUp: (() => void) | null;
  onMoveDown: (() => void) | null;
}

type Feedback = { kind: 'ok' | 'error'; text: string } | null;

const FLASH_MS = 1500;
const UNREACHABLE = "Couldn't reach the extension. Try again.";

export function ComboRow({ combo, byName, sendDisabledReason, onSend, onEdit, onDelete, reorder, theme = 'dark' }: ComboRowProps) {
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [sending, setSending] = useState(false);
  // A ref, not state: a second click can arrive before the re-render that disables Send.
  const inFlight = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(true);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(false);
  const deleteInFlight = useRef(false);
  const row = useRef<HTMLLIElement>(null);

  useEffect(() => () => { mounted.current = false; clearTimeout(timer.current); }, []);

  // A success flashes over the row and fades on its own; a refusal stays in the row until the next action.
  const show = (next: Feedback) => {
    clearTimeout(timer.current);
    if (!mounted.current) return;
    setFeedback(next);
    if (next?.kind === 'ok') timer.current = setTimeout(() => setFeedback(null), FLASH_MS);
  };

  const send = async () => {
    if (inFlight.current || sendDisabledReason !== null) return;
    inFlight.current = true;
    setSending(true);
    show(null);
    let result: SendResult;
    try { result = await onSend(); } catch { result = { ok: false, reason: UNREACHABLE }; }
    inFlight.current = false;
    if (!mounted.current) return;
    setSending(false);
    show(result.ok ? { kind: 'ok', text: 'Sent' } : { kind: 'error', text: result.reason });
  };

  const confirmDelete = async () => {
    if (deleteInFlight.current) return;
    deleteInFlight.current = true;
    setDeleting(true);
    setDeleteError(false);
    let failed = false;
    try { await onDelete(); } catch { failed = true; }
    deleteInFlight.current = false;
    if (!mounted.current) return;
    setDeleting(false);
    if (failed) setDeleteError(true); else setConfirming(false);
  };

  const askDelete = () => { setDeleteError(false); setConfirming(true); };

  const copy = async () => {
    show(null);
    try {
      await navigator.clipboard.writeText(combo.text);
      show({ kind: 'ok', text: 'Copied to Clipboard!' });
    } catch {
      show({ kind: 'error', text: "Couldn't copy" });
    }
  };

  const rowClass = ['row', reorder && 'has-handle', reorder?.dragging && 'dragging',
    reorder?.dropHint && `drop-${reorder.dropHint}`].filter(Boolean).join(' ');

  return (
    <li class={rowClass} ref={row} onDragOver={reorder?.onDragOver} onDrop={reorder?.onDrop}>
      {reorder && (
        <button type="button" class="row-handle" aria-label="Reorder" title="Drag to reorder"
          draggable onDragStart={e => reorder.onDragStart(e, row.current)} onDragEnd={reorder.onDragEnd}>
          <GripIcon />
        </button>
      )}
      <div class="row-body">
        {combo.name && <div class="row-name">{combo.name}</div>}
        <ComboPreview text={combo.text} snapshot={combo.emotes} byName={byName} theme={theme} />
        {confirming ? (
          <div class="row-actions">
            <span class="row-confirm-text">Delete this combo?</span>
            <button type="button" class="btn btn-danger" onClick={confirmDelete} disabled={deleting}>Confirm</button>
            <button type="button" class="btn btn-quiet" onClick={() => { setConfirming(false); setDeleteError(false); }}
              disabled={deleting}>Cancel</button>
          </div>
        ) : (
          <div class="row-actions">
            <button type="button" class="btn btn-primary" onClick={send}
              disabled={sendDisabledReason !== null || sending}
              title={sendDisabledReason ?? undefined} aria-busy={sending || undefined}>Send</button>
            <button type="button" class="btn btn-quiet" onClick={copy}>Copy</button>
            <RowMenu onEdit={onEdit} onDelete={askDelete}
              onMoveUp={reorder?.onMoveUp ?? null} onMoveDown={reorder?.onMoveDown ?? null} />
          </div>
        )}
        {/* One live region: a success floats centred over the row, a refusal sits in it. */}
        <div role="status" class={feedback?.kind === 'ok' ? 'row-flash'
          : feedback?.kind === 'error' ? 'row-feedback error' : 'row-feedback'}>
          {feedback?.text}
        </div>
        {deleteError && <div role="alert" class="row-feedback error">Couldn't delete. Try again.</div>}
      </div>
    </li>
  );
}

interface RowMenuProps {
  onEdit: () => void;
  onDelete: () => void;
  onMoveUp: (() => void) | null;
  onMoveDown: (() => void) | null;
}

function RowMenu({ onEdit, onDelete, onMoveUp, onMoveDown }: RowMenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const onPointer = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    return () => document.removeEventListener('mousedown', onPointer);
  }, [open]);

  const close = () => { setOpen(false); toggle.current?.focus(); };
  const pick = (action: () => void) => () => { setOpen(false); action(); };

  return (
    <div class="menu-wrap" ref={root}
      onKeyDown={e => { if (e.key === 'Escape' && open) { e.stopPropagation(); close(); } }}>
      <button type="button" class="btn btn-icon" aria-label="More" aria-haspopup="menu"
        aria-expanded={open} ref={toggle} onClick={() => setOpen(o => !o)}><MoreIcon /></button>
      {open && (
        <div class="menu" role="menu">
          <button type="button" role="menuitem" class="menu-item" onClick={pick(onEdit)}>Edit</button>
          {onMoveUp && <button type="button" role="menuitem" class="menu-item" onClick={pick(onMoveUp)}>Move up</button>}
          {onMoveDown && <button type="button" role="menuitem" class="menu-item" onClick={pick(onMoveDown)}>Move down</button>}
          <button type="button" role="menuitem" class="menu-item danger" onClick={pick(onDelete)}>Delete</button>
        </div>
      )}
    </div>
  );
}
