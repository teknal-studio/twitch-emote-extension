import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { installChromeFake, type ChromeFake } from './chromeFake';
import { Builder } from '../src/popup/Builder';
import { listCombos, saveCombo } from '../src/shared/comboStore';
import type { Combo, Emote, EmoteList } from '../src/shared/types';

const emote = (id: string, name: string, ownerId = '0', type = 'globals'): Emote =>
  ({ id, name, type, ownerId, formats: ['static'], themes: ['dark'], scales: ['2.0'] });
const LIST: EmoteList = {
  emotes: [emote('25', 'Kappa'), emote('26', 'KappaPride'), emote('27', 'LUL'), emote('28', 'kappaLow'),
    emote('30', 'subHype', 'b1', 'subscriptions')],
  owners: { b1: 'alpha' }, template: '', fetchedAt: 0,
};
const byNameOf = (list: EmoteList) => new Map(list.emotes.map(e => [e.name, e]));

let fake: ChromeFake;

beforeEach(() => { fake = installChromeFake(); });
afterEach(cleanup);

interface Props {
  combo?: Combo;
  list?: EmoteList | null;
  emotesLoading?: boolean;
  onDone?: () => void;
  onRefreshEmotes?: () => void;
}

function renderBuilder({ combo, list = LIST, emotesLoading = false, onDone = () => {}, onRefreshEmotes = () => {} }: Props = {}) {
  render(<Builder combo={combo} list={list} byName={list ? byNameOf(list) : null} theme="dark"
    emotesLoading={emotesLoading} onDone={onDone} onRefreshEmotes={onRefreshEmotes} />);
  return {
    field: screen.getByRole('combobox') as HTMLTextAreaElement,
    name: screen.getByPlaceholderText('Name (optional)') as HTMLInputElement,
  };
}

/** Types into the field as a user would: the caret ends up where `caret` says (default: the end). */
function type(field: HTMLTextAreaElement, value: string, caret = value.length) {
  field.value = value;
  field.setSelectionRange(caret, caret);
  fireEvent.input(field);
}

const pickFromGrid = (name: string) =>
  fireEvent.click(within(screen.getByTestId('emote-grid')).getByRole('button', { name }));
const options = () => screen.queryAllByRole('option').map(o => o.textContent);
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }));

describe('Builder', () => {
  it('clicking a grid emote appends its name with a single separating space', () => {
    const { field } = renderBuilder();
    pickFromGrid('Kappa');
    expect(field.value).toBe('Kappa ');
    pickFromGrid('LUL');
    expect(field.value).toBe('Kappa LUL ');
    type(field, 'Kappa LUL hi');
    pickFromGrid('Kappa');
    expect(field.value).toBe('Kappa LUL hi Kappa ');
    expect(document.activeElement).toBe(field);
    expect(field.selectionStart).toBe(field.value.length);
  });

  it('typing "Kap" offers Kappa; choosing it replaces the partial word with "Kappa "', () => {
    const { field } = renderBuilder();
    type(field, 'Kap');
    expect(field.getAttribute('aria-expanded')).toBe('true');
    const listbox = screen.getByRole('listbox');
    expect(field.getAttribute('aria-controls')).toBe(listbox.id);
    // Exact-case prefix matches first, then the rest, alphabetically.
    expect(options()).toEqual(['Kappa', 'KappaPride', 'kappaLow']);
    fireEvent.click(screen.getByRole('option', { name: 'Kappa' }));
    expect(field.value).toBe('Kappa ');
    expect(field.selectionStart).toBe(6);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(field.getAttribute('aria-expanded')).toBe('false');
  });

  it('autocomplete replaces only the word before the caret, mid-text', () => {
    const { field } = renderBuilder();
    type(field, 'LUL Kap LUL', 7);
    fireEvent.click(screen.getByRole('option', { name: 'Kappa' }));
    expect(field.value).toBe('LUL Kappa  LUL');
    expect(field.selectionStart).toBe(10);
  });

  it('autocomplete needs 2 characters and shows at most 8 matches', () => {
    const many: EmoteList = { ...LIST, emotes: Array.from({ length: 12 }, (_, i) => emote(`${i}`, `ab${i}`)) };
    const { field } = renderBuilder({ list: many });
    type(field, 'a');
    expect(screen.queryByRole('listbox')).toBeNull();
    type(field, 'ab');
    expect(options()).toHaveLength(8);
  });

  it('autocomplete keyboard: arrows move the highlight, Enter or Tab chooses, Escape closes', () => {
    const { field } = renderBuilder();
    type(field, 'Kap');
    const first = screen.getByRole('option', { name: 'Kappa' });
    expect(field.getAttribute('aria-activedescendant')).toBe(first.id);
    expect(first.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    const second = screen.getByRole('option', { name: 'KappaPride' });
    expect(field.getAttribute('aria-activedescendant')).toBe(second.id);
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(false);
    expect(field.value).toBe('KappaPride ');

    type(field, 'KappaPride LU');
    expect(fireEvent.keyDown(field, { key: 'Tab' })).toBe(false);
    expect(field.value).toBe('KappaPride LUL ');

    type(field, 'KappaPride LUL Ka');
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(field.value).toBe('KappaPride LUL Ka');
  });

  it('Enter during IME composition does nothing: no suggestion is picked', () => {
    const { field } = renderBuilder();
    type(field, 'Kap');
    expect(fireEvent.keyDown(field, { key: 'Enter', isComposing: true })).toBe(true);
    expect(field.value).toBe('Kap');
    expect(screen.getByRole('listbox')).toBeTruthy();
    fireEvent.keyDown(field, { key: 'ArrowDown', isComposing: true });
    expect(screen.getByRole('option', { name: 'Kappa' }).getAttribute('aria-selected')).toBe('true');
  });

  it('Enter chooses for the word at the field\'s caret at that moment', () => {
    const { field } = renderBuilder();
    type(field, 'Kap LU', 3);
    // The caret moves without an event the builder tracks.
    field.setSelectionRange(6, 6);
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(field.value).toBe('Kap LUL ');
  });

  it('Enter with the autocomplete closed does not add a newline', () => {
    const { field } = renderBuilder();
    type(field, 'hello');
    expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(false);
  });

  it('the preview updates as the text changes', () => {
    const { field } = renderBuilder();
    const preview = screen.getByTestId('builder-preview');
    type(field, 'Kappa LOL');
    expect(within(preview).getByAltText('Kappa').getAttribute('src')).toContain('/25/');
    expect(within(preview).getByText('LOL')).toBeTruthy();
    type(field, 'LUL');
    expect(within(preview).queryByAltText('Kappa')).toBeNull();
    expect(within(preview).getByAltText('LUL')).toBeTruthy();
  });

  it('shows a "n / 500" counter', () => {
    const { field } = renderBuilder();
    expect(screen.getByText('0 / 500')).toBeTruthy();
    // Counts the normalised text: runs of spaces collapse, the ends are trimmed.
    type(field, '  Kappa   hi ');
    expect(screen.getByText('8 / 500')).toBeTruthy();
    type(field, 'a'.repeat(501));
    const counter = screen.getByText('501 / 500');
    expect(counter.classList.contains('over')).toBe(true);
  });

  it('Save is blocked with "Add at least one emote or word" when the text is empty', async () => {
    const onDone = vi.fn();
    const { field } = renderBuilder({ onDone });
    type(field, '   ');
    save();
    expect((await screen.findByRole('alert')).textContent).toBe('Add at least one emote or word');
    expect(onDone).not.toHaveBeenCalled();
    expect(await listCombos()).toEqual([]);
  });

  it('Save is blocked with "This combo is over 500 characters" at 501', async () => {
    const onDone = vi.fn();
    const { field } = renderBuilder({ onDone });
    type(field, 'a'.repeat(501));
    const button = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    save();
    expect((await screen.findByRole('alert')).textContent).toBe('This combo is over 500 characters');
    expect(onDone).not.toHaveBeenCalled();
    expect(await listCombos()).toEqual([]);
  });

  it('Save stores normalised text, the name, and snapshotFor(text)', async () => {
    const onDone = vi.fn();
    const { field, name } = renderBuilder({ onDone });
    fireEvent.input(name, { target: { value: '  hype ' } });
    type(field, '  Kappa   LETS  GO subHype Kappa ');
    save();
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    const [stored] = await listCombos();
    expect(stored).toMatchObject({
      name: 'hype',
      text: 'Kappa LETS GO subHype Kappa',
      emotes: [{ name: 'Kappa', id: '25', animated: false }, { name: 'subHype', id: '30', animated: false }],
    });
  });

  it('a quota failure shows "Chrome sync storage is full. Delete a combo and try again." and keeps the form', async () => {
    const onDone = vi.fn();
    const { field, name } = renderBuilder({ onDone });
    fireEvent.input(name, { target: { value: 'hype' } });
    type(field, 'Kappa GG');
    fake.failNextSyncSet('Resource::kQuotaBytes quota exceeded');
    save();
    expect((await screen.findByRole('alert')).textContent)
      .toBe('Chrome sync storage is full. Delete a combo and try again.');
    expect(onDone).not.toHaveBeenCalled();
    expect(field.value).toBe('Kappa GG');
    expect(name.value).toBe('hype');
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('a write-rate failure shows "Saving too fast. Wait a moment and try again."', async () => {
    const onDone = vi.fn();
    const { field } = renderBuilder({ onDone });
    type(field, 'Kappa GG');
    fake.failNextSyncSet('This request exceeds the MAX_WRITE_OPERATIONS_PER_MINUTE quota.');
    save();
    expect((await screen.findByRole('alert')).textContent).toBe('Saving too fast. Wait a moment and try again.');
    expect(onDone).not.toHaveBeenCalled();
    expect(field.value).toBe('Kappa GG');
  });

  it('any other save failure shows "Couldn\'t save. Try again." and keeps the form', async () => {
    const onDone = vi.fn();
    const { field } = renderBuilder({ onDone });
    type(field, 'Kappa GG');
    fake.failNextSyncSet('sync is broken');
    save();
    expect((await screen.findByRole('alert')).textContent).toBe("Couldn't save. Try again.");
    expect(onDone).not.toHaveBeenCalled();
    expect(field.value).toBe('Kappa GG');
  });

  it('two fast clicks on Save save once, and Save is disabled while saving', async () => {
    const set = vi.fn(() => new Promise<void>(() => {}));
    fake.chrome.storage.sync.set = set as never;
    const { field } = renderBuilder();
    type(field, 'Kappa');
    const button = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    // Native clicks, not fireEvent: no act() flush between them, as with a real double click.
    button.click();
    button.click();
    await waitFor(() => expect(set).toHaveBeenCalled());
    await new Promise(r => setTimeout(r, 0));
    expect(set).toHaveBeenCalledTimes(1);
    expect(button.disabled).toBe(true);
  });

  it('edit mode is pre-filled and saves with the same id', async () => {
    const existing = await saveCombo({ name: 'hype', text: 'Kappa GG', emotes: [{ name: 'Kappa', id: '25', animated: false }] });
    const onDone = vi.fn();
    const { field, name } = renderBuilder({ combo: existing, onDone });
    expect(screen.getByRole('heading', { name: 'Edit combo' })).toBeTruthy();
    expect(field.value).toBe('Kappa GG');
    expect(name.value).toBe('hype');
    type(field, 'Kappa GG LUL');
    save();
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    const all = await listCombos();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ id: existing.id, name: 'hype', text: 'Kappa GG LUL', createdAt: existing.createdAt });
  });

  it('editing keeps snapshotted emotes the loaded list lacks', async () => {
    const followRef = { name: 'otherFollow', id: '99', animated: false };
    const existing = await saveCombo({ text: 'otherFollow Kappa', emotes: [followRef] });
    const onDone = vi.fn();
    const { name } = renderBuilder({ combo: existing, onDone });
    fireEvent.input(name, { target: { value: 'renamed' } });
    save();
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    const [stored] = await listCombos();
    expect(stored.name).toBe('renamed');
    expect(stored.emotes).toEqual([{ name: 'Kappa', id: '25', animated: false }, followRef]);
  });

  it('new mode is titled "New combo" and starts empty', () => {
    const { field, name } = renderBuilder();
    expect(screen.getByRole('heading', { name: 'New combo' })).toBeTruthy();
    expect(field.value).toBe('');
    expect(name.value).toBe('');
  });

  it('Cancel calls onDone without saving', async () => {
    const onDone = vi.fn();
    const { field } = renderBuilder({ onDone });
    type(field, 'Kappa');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onDone).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onDone).toHaveBeenCalledTimes(2);
    expect(await listCombos()).toEqual([]);
  });

  it('while emotes load, shows "Loading your emotes…" where the grid goes', () => {
    renderBuilder({ list: null, emotesLoading: true });
    expect(screen.getByText('Loading your emotes…')).toBeTruthy();
    expect(screen.queryByPlaceholderText('Search your emotes')).toBeNull();
  });

  it('if emotes failed to load, offers Try again; typing and Save still work with plain-text previews', async () => {
    const onRefreshEmotes = vi.fn();
    const onDone = vi.fn();
    const { field } = renderBuilder({ list: null, onRefreshEmotes, onDone });
    expect(screen.getByText("Couldn't load your emotes.")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRefreshEmotes).toHaveBeenCalledTimes(1);

    type(field, 'Kappa GG');
    expect(within(screen.getByTestId('builder-preview')).getByText('Kappa')).toBeTruthy();
    save();
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect((await listCombos())[0]).toMatchObject({ text: 'Kappa GG', emotes: [] });
  });

  it('editing with no emote list keeps the combo\'s saved snapshot', async () => {
    const snapshot = [{ name: 'Kappa', id: '25', animated: false }];
    const existing = await saveCombo({ text: 'Kappa', emotes: snapshot });
    const onDone = vi.fn();
    const { field } = renderBuilder({ combo: existing, list: null, onDone });
    type(field, 'Kappa GG');
    save();
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect((await listCombos())[0].emotes).toEqual(snapshot);
  });
});
