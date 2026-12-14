import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { installChromeFake, type ChromeFake } from './chromeFake';
import { ComboList, type ComboListProps } from '../src/popup/ComboList';
import { saveCombo, listCombos } from '../src/shared/comboStore';
import type { Combo } from '../src/shared/types';

const mk = (id: string, text: string, name?: string): Combo =>
  ({ id, text, ...(name ? { name } : {}), emotes: [], createdAt: 1, updatedAt: 1 });

const COMBOS = [mk('a', 'Kappa Kappa', 'hype'), mk('b', 'PogChamp wow', 'Surprise'), mk('c', 'LUL lol')];

let fake: ChromeFake;
beforeEach(() => { fake = installChromeFake(); });
afterEach(cleanup);

const noop = () => {};
const renderList = (props: Partial<ComboListProps> = {}) =>
  render(<ComboList combos={COMBOS} byName={null} theme="dark" sendDisabledReason={null}
    onSend={async () => ({ ok: true })} onEdit={noop} onDelete={() => Promise.resolve()} onReload={noop} {...props} />);

const rows = () => screen.getAllByRole('listitem');
const rowTexts = () => rows().map(r => r.textContent ?? '');
const openMenu = (row: HTMLElement) => fireEvent.click(within(row).getByRole('button', { name: 'More' }));
const stored = async () => (await listCombos()).map(c => c.id);

async function seed() {
  const ids: string[] = [];
  for (const c of COMBOS) ids.push((await saveCombo({ name: c.name, text: c.text, emotes: [] })).id);
  return await listCombos();
}

describe('ComboList search', () => {
  it('filters by case-insensitive substring of name or text, and clearing restores the list', () => {
    renderList();
    const box = screen.getByRole('searchbox', { name: 'Search combos' });
    fireEvent.input(box, { target: { value: 'KAPPA' } });
    expect(rows()).toHaveLength(1);
    fireEvent.input(box, { target: { value: 'surpr' } });
    expect(rowTexts()[0]).toContain('Surprise');
    expect(rows()).toHaveLength(1);
    fireEvent.input(box, { target: { value: '' } });
    expect(rows()).toHaveLength(3);
  });

  it('with no matches shows "No combos match"', () => {
    renderList();
    fireEvent.input(screen.getByRole('searchbox', { name: 'Search combos' }), { target: { value: 'zzz' } });
    expect(screen.getByText('No combos match')).toBeTruthy();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });
});

describe('ComboList row menu and delete', () => {
  it('the row menu has Edit and Delete', () => {
    renderList();
    openMenu(rows()[1]);
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeTruthy();
  });

  it('Delete asks "Delete this combo?" and deletes only after Confirm', async () => {
    const onDelete = vi.fn(() => Promise.resolve());
    renderList({ onDelete });
    openMenu(rows()[1]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(screen.getByText('Delete this combo?')).toBeTruthy();
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Delete this combo?')).toBeNull();
    expect(onDelete).not.toHaveBeenCalled();

    openMenu(rows()[1]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(onDelete).toHaveBeenCalledTimes(1));
    expect(onDelete).toHaveBeenCalledWith(COMBOS[1]);
  });

  it('a double click on Confirm deletes once', async () => {
    const onDelete = vi.fn(() => new Promise<void>(() => {}));
    renderList({ onDelete });
    openMenu(rows()[0]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const confirm = screen.getByRole('button', { name: 'Confirm' });
    confirm.click();
    confirm.click();
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('a failed delete shows "Couldn\'t delete. Try again." and keeps the row', async () => {
    renderList({ onDelete: () => Promise.reject(new Error('nope')) });
    openMenu(rows()[0]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect((await screen.findByRole('alert')).textContent).toBe("Couldn't delete. Try again.");
    expect(rows()).toHaveLength(3);
  });
});

describe('ComboList reorder', () => {
  it('dropping row 3 above row 1 calls reorderCombos with the new id order', async () => {
    const combos = await seed();
    const [a, b, c] = combos.map(x => x.id);
    renderList({ combos });
    const handles = screen.getAllByRole('button', { name: 'Reorder' });
    expect(handles).toHaveLength(3);
    fireEvent.dragStart(handles[2]);
    fireEvent.dragOver(rows()[0]);
    fireEvent.drop(rows()[0]);
    // Optimistic: the list is already reordered.
    expect(rowTexts()[0]).toContain('LUL');
    await waitFor(async () => expect(await stored()).toEqual([c, a, b]));
  });

  it('while dragging, the row under the pointer shows where the combo will land', async () => {
    const combos = await seed();
    renderList({ combos });
    const handles = screen.getAllByRole('button', { name: 'Reorder' });
    // Dragging the last row up: it lands before the row it is over.
    fireEvent.dragStart(handles[2]);
    expect(rows()[2].classList.contains('dragging')).toBe(true);
    fireEvent.dragOver(rows()[0]);
    expect(rows()[0].classList.contains('drop-before')).toBe(true);
    fireEvent.dragOver(rows()[1]);
    expect(rows()[0].classList.contains('drop-before')).toBe(false);
    expect(rows()[1].classList.contains('drop-before')).toBe(true);
    // Over itself there is nowhere to move.
    fireEvent.dragOver(rows()[2]);
    expect(rows().some(r => /drop-/.test(r.className))).toBe(false);
    fireEvent.dragEnd(handles[2]);
    expect(rows().some(r => /drop-|dragging/.test(r.className))).toBe(false);
  });

  it('dragging a row down shows the landing spot after the row it is over, cleared on drop', async () => {
    const combos = await seed();
    renderList({ combos });
    fireEvent.dragStart(screen.getAllByRole('button', { name: 'Reorder' })[0]);
    fireEvent.dragOver(rows()[2]);
    expect(rows()[2].classList.contains('drop-after')).toBe(true);
    fireEvent.drop(rows()[2]);
    expect(rows().some(r => /drop-|dragging/.test(r.className))).toBe(false);
  });

  it('hovering a row with nothing being dragged highlights nothing and is not a drop target', async () => {
    const combos = await seed();
    renderList({ combos });
    // dragOver returns false when a handler called preventDefault, which is what makes a drop target.
    expect(fireEvent.dragOver(rows()[1])).toBe(true);
    expect(rows().some(r => /drop-|dragging/.test(r.className))).toBe(false);
    fireEvent.dragStart(screen.getAllByRole('button', { name: 'Reorder' })[0]);
    expect(fireEvent.dragOver(rows()[1])).toBe(false);
  });

  it('dropping a row on itself saves nothing and clears the highlight', async () => {
    const combos = await seed();
    const before = await stored();
    renderList({ combos });
    fireEvent.dragStart(screen.getAllByRole('button', { name: 'Reorder' })[1]);
    fireEvent.dragOver(rows()[1]);
    fireEvent.drop(rows()[1]);
    expect(rows().some(r => /drop-|dragging/.test(r.className))).toBe(false);
    expect(rowTexts()[0]).not.toContain('LUL');
    expect(await stored()).toEqual(before);
  });

  it('a drop with no drag in progress reorders nothing', async () => {
    const combos = await seed();
    const before = await stored();
    renderList({ combos });
    fireEvent.drop(rows()[0]);
    expect(await stored()).toEqual(before);
  });

  it('the landing spot matches where the combo ends up', async () => {
    const combos = await seed();
    const [a, b, c] = combos.map(x => x.id);
    renderList({ combos });
    // Row 1 dragged onto row 2: shown after row 2, and stored after it.
    fireEvent.dragStart(screen.getAllByRole('button', { name: 'Reorder' })[0]);
    fireEvent.dragOver(rows()[1]);
    expect(rows()[1].classList.contains('drop-after')).toBe(true);
    fireEvent.drop(rows()[1]);
    await waitFor(async () => expect(await stored()).toEqual([b, a, c]));
  });

  it('a failed reorder calls onReload to restore the stored order', async () => {
    const combos = await seed();
    const onReload = vi.fn();
    renderList({ combos, onReload });
    fake.failNextSyncSet('boom');
    const handles = screen.getAllByRole('button', { name: 'Reorder' });
    fireEvent.dragStart(handles[0]);
    fireEvent.drop(rows()[2]);
    await waitFor(() => expect(onReload).toHaveBeenCalled());
  });

  it('is unavailable while a search is active', () => {
    renderList();
    expect(screen.getAllByRole('button', { name: 'Reorder' })).toHaveLength(3);
    fireEvent.input(screen.getByRole('searchbox', { name: 'Search combos' }), { target: { value: 'o' } });
    expect(screen.queryAllByRole('button', { name: 'Reorder' })).toHaveLength(0);
    openMenu(rows()[0]);
    expect(screen.queryByRole('menuitem', { name: 'Move up' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Move down' })).toBeNull();
  });

  it('"Move up" and "Move down" in the row menu reorder by one place', async () => {
    const combos = await seed();
    const [a, b, c] = combos.map(x => x.id);
    renderList({ combos });
    openMenu(rows()[0]);
    expect(screen.queryByRole('menuitem', { name: 'Move up' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move down' }));
    await waitFor(async () => expect(await stored()).toEqual([b, a, c]));
    expect(rowTexts()[0]).toContain('PogChamp');

    openMenu(rows()[2]);
    expect(screen.queryByRole('menuitem', { name: 'Move down' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move up' }));
    await waitFor(async () => expect(await stored()).toEqual([b, c, a]));
  });
});
