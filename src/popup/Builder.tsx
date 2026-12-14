import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { MAX_MESSAGE_LENGTH } from '../config';
import { ComboError, saveCombo } from '../shared/comboStore';
import { emoteImageUrl } from '../shared/emoteUrl';
import { mergeSnapshot, normalizeText } from '../shared/tokenize';
import type { Combo, Emote, EmoteList } from '../shared/types';
import { ComboPreview } from './ComboPreview';
import { EmoteGrid } from './EmoteGrid';
import type { Theme } from './hooks';
import { BackIcon } from './icons';

export interface BuilderProps {
  /** Present when editing; absent for a new combo. */
  combo?: Combo;
  list: EmoteList | null;
  byName: Map<string, Emote> | null;
  theme: Theme;
  /** True while the emote list is being fetched. */
  emotesLoading: boolean;
  /** Leave the builder: after a save, or on Cancel/Back. */
  onDone: () => void;
  onRefreshEmotes: () => void;
}

const SAVE_FAILED = "Couldn't save. Try again.";
const MIN_PARTIAL = 2;
const MAX_SUGGESTIONS = 8;
// ARIA 1.2 puts the combobox role on the text field itself; Preact's types only allow "textbox" on a textarea.
const COMBOBOX_ROLE = { role: 'combobox' } as unknown as { role: 'textbox' };

/** The run of non-space characters ending at the caret. */
const wordBefore = (text: string, caret: number) => /\S+$/.exec(text.slice(0, caret))?.[0] ?? '';

const alphabetical = (a: string, b: string) =>
  a.toLowerCase().localeCompare(b.toLowerCase()) || (a < b ? -1 : a > b ? 1 : 0);

/** Emote names starting with `partial`: exact-case prefix matches first, then the rest, each A–Z. */
function suggest(partial: string, byName: Map<string, Emote> | null): string[] {
  if (partial.length < MIN_PARTIAL || !byName) return [];
  const lower = partial.toLowerCase();
  const exact: string[] = [];
  const loose: string[] = [];
  for (const name of byName.keys()) {
    if (name.startsWith(partial)) exact.push(name);
    else if (name.toLowerCase().startsWith(lower)) loose.push(name);
  }
  return [...exact.sort(alphabetical), ...loose.sort(alphabetical)].slice(0, MAX_SUGGESTIONS);
}

/** Build a new combo or edit one: text with emote autocomplete, live preview, and a grid of every emote. */
export function Builder({ combo, list, byName, theme, emotesLoading, onDone, onRefreshEmotes }: BuilderProps) {
  const [name, setName] = useState(combo?.name ?? '');
  const [text, setText] = useState(combo?.text ?? '');
  const [caret, setCaret] = useState(text.length);
  const [dismissed, setDismissed] = useState(false);
  const [active, setActive] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  /** Where to put the caret after a change made by code, applied once the new text is rendered. */
  const pendingCaret = useRef<number | null>(null);
  // A ref, not state: a second click can arrive before the re-render that disables Save.
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const ids = useId();
  const listboxId = `${ids}-suggestions`;
  const counterId = `${ids}-counter`;
  const errorId = `${ids}-error`;

  useEffect(() => {
    const el = field.current;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
    return () => { mounted.current = false; };
  }, []);

  useLayoutEffect(() => {
    const at = pendingCaret.current;
    if (at === null || !field.current) return;
    pendingCaret.current = null;
    field.current.focus();
    field.current.setSelectionRange(at, at);
  }, [text]);

  const normalized = normalizeText(text);
  const over = normalized.length > MAX_MESSAGE_LENGTH;
  const matches = dismissed ? [] : suggest(wordBefore(text, caret), byName);
  const open = matches.length > 0;
  const highlighted = Math.min(active, matches.length - 1);
  const optionId = (i: number) => `${ids}-option-${i}`;

  const replaceText = (next: string, at: number) => {
    pendingCaret.current = at;
    setText(next);
    setCaret(at);
    setError(null);
  };

  /** The caret as the field has it now; the tracked state can lag behind it. */
  const caretNow = () => field.current?.selectionStart ?? caret;

  /** Swap the partial word before the caret for the chosen emote and a space. */
  const choose = (emoteName: string, at = caretNow()) => {
    const start = at - wordBefore(text, at).length;
    const head = text.slice(0, start) + emoteName + ' ';
    replaceText(head + text.slice(at), head.length);
  };

  const append = (emoteName: string) => {
    const next = text === '' || /\s$/.test(text) ? `${text}${emoteName} ` : `${text} ${emoteName} `;
    replaceText(next, next.length);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.isComposing) return; // an IME is composing: its keys are not ours
    const at = (e.currentTarget as HTMLTextAreaElement).selectionStart;
    const current = at === caret ? matches : dismissed ? [] : suggest(wordBefore(text, at), byName);
    if (current.length > 0) {
      const n = current.length;
      const highlighted = Math.min(active, n - 1);
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive((highlighted + 1) % n); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setActive((highlighted - 1 + n) % n); return; }
      if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
        e.preventDefault();
        choose(current[highlighted], at);
        return;
      }
      if (e.key === 'Escape') { e.preventDefault(); setDismissed(true); return; }
    }
    // A combo is one chat line.
    if (e.key === 'Enter') e.preventDefault();
  };

  const trackCaret = (e: Event) => setCaret((e.currentTarget as HTMLTextAreaElement).selectionStart);

  const save = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setError(null);
    try {
      await saveCombo({
        ...(combo ? { id: combo.id } : {}),
        name,
        text,
        emotes: mergeSnapshot(normalized, byName, combo?.emotes ?? []),
      });
      inFlight.current = false;
      if (mounted.current) onDone();
    } catch (e) {
      inFlight.current = false;
      if (!mounted.current) return;
      setSaving(false);
      setError(e instanceof ComboError ? e.message : SAVE_FAILED);
    }
  };

  return (
    <div class="popup">
      <header class="header">
        <div class="header-bar">
          <button type="button" class="btn btn-icon" aria-label="Back" title="Back" onClick={onDone}>
            <BackIcon />
          </button>
          <h1 class="title">{combo ? 'Edit Combo' : 'New Combo'}</h1>
        </div>
      </header>

      <div class="builder-form">
        <input type="text" class="input" placeholder="Name (optional)" aria-label="Name" value={name}
          onInput={e => setName(e.currentTarget.value)} />
        <div class="combo-field">
          <textarea ref={field} class="input combo-input" rows={2} value={text}
            placeholder="Type words and emote names, or pick below"
            {...COMBOBOX_ROLE} aria-label="Combo" aria-autocomplete="list" aria-expanded={open}
            aria-controls={listboxId} aria-activedescendant={open ? optionId(highlighted) : undefined}
            aria-describedby={error ? `${counterId} ${errorId}` : counterId}
            onInput={e => {
              setText(e.currentTarget.value);
              setCaret(e.currentTarget.selectionStart);
              setDismissed(false);
              setActive(0);
              setError(null);
            }}
            onKeyDown={onKeyDown} onKeyUp={trackCaret} onClick={trackCaret}
            onBlur={() => setDismissed(true)} />
          {open && (
            <ul id={listboxId} role="listbox" aria-label="Matching emotes" class="suggest">
              {matches.map((m, i) => {
                const emote = byName?.get(m);
                return (
                  <li key={m} id={optionId(i)} role="option" aria-selected={i === highlighted}
                    class={i === highlighted ? 'suggest-item active' : 'suggest-item'}
                    // Keep focus (and the caret) in the field.
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => choose(m)}>
                    {emote && <img src={emoteImageUrl(emote.id, emote.formats.includes('animated'), theme)}
                      alt="" height={20} draggable={false} />}
                    <span>{m}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <span id={counterId} class={over ? 'counter over' : 'counter'}>
          {`${normalized.length} / ${MAX_MESSAGE_LENGTH}`}
        </span>
        <div class="builder-preview" data-testid="builder-preview">
          {normalized
            ? <ComboPreview text={normalized} snapshot={combo?.emotes ?? []} byName={byName} theme={theme} />
            : <span class="builder-preview-empty">Your combo will show here</span>}
        </div>
        {error && <p id={errorId} role="alert" class="builder-error">{error}</p>}
      </div>

      <div class="builder-grid scroll">
        {list
          ? <EmoteGrid list={list} theme={theme} onPick={append} />
          : emotesLoading
            ? <p class="grid-note">Loading your emotes…</p>
            : (
              <div class="load-error">
                <p>Couldn't load your emotes.</p>
                <button type="button" class="btn btn-quiet" onClick={onRefreshEmotes}>Try again</button>
              </div>
            )}
      </div>

      <footer class="footer-bar">
        <button type="button" class="btn btn-quiet" onClick={onDone}>Cancel</button>
        <button type="button" class="btn btn-primary" onClick={save} disabled={saving}
          aria-busy={saving || undefined}>Save</button>
      </footer>
    </div>
  );
}
