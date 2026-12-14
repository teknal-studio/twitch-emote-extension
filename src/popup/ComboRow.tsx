import { useEffect, useRef, useState } from 'preact/hooks';
import type { Combo, Emote, SendResult } from '../shared/types';
import { ComboPreview } from './ComboPreview';
import type { Theme } from './hooks';
import { MoreIcon } from './icons';

export interface ComboRowProps {
  combo: Combo;
  byName: Map<string, Emote> | null;
  sendDisabledReason: string | null;
  onSend: () => Promise<SendResult>;
  onEdit: () => void;
  onDelete: () => void;
  theme?: Theme;
}

type Feedback = { kind: 'ok' | 'error'; text: string } | null;

const FLASH_MS = 1500;
const UNREACHABLE = "Couldn't reach the extension. Try again.";

export function ComboRow({ combo, byName, sendDisabledReason, onSend, onEdit, onDelete, theme = 'dark' }: ComboRowProps) {
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [sending, setSending] = useState(false);
  // A ref, not state: a second click can arrive before the re-render that disables Send.
  const inFlight = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(true);

  useEffect(() => () => { mounted.current = false; clearTimeout(timer.current); }, []);

  // "Sent" and "Copied" fade on their own; a refusal stays until the next action.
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

  const copy = async () => {
    show(null);
    try {
      await navigator.clipboard.writeText(combo.text);
      show({ kind: 'ok', text: 'Copied' });
    } catch {
      show({ kind: 'error', text: "Couldn't copy" });
    }
  };

  return (
    <li class="row">
      {combo.name && <div class="row-name">{combo.name}</div>}
      <ComboPreview text={combo.text} snapshot={combo.emotes} byName={byName} theme={theme} />
      <div role="status" class={feedback?.kind === 'error' ? 'row-feedback error' : 'row-feedback'}>
        {feedback?.text}
      </div>
      <div class="row-actions">
        <button type="button" class="btn btn-primary" onClick={send}
          disabled={sendDisabledReason !== null || sending}
          title={sendDisabledReason ?? undefined} aria-busy={sending || undefined}>Send</button>
        <button type="button" class="btn btn-quiet" onClick={copy}>Copy</button>
        <RowMenu onEdit={onEdit} onDelete={onDelete} />
      </div>
    </li>
  );
}

function RowMenu({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => void }) {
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
          <button type="button" role="menuitem" class="menu-item danger" onClick={pick(onDelete)}>Delete</button>
        </div>
      )}
    </div>
  );
}
