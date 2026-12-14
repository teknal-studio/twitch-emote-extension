import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installChromeFake, type ChromeFake } from './chromeFake';
import {
  ComboError, deleteCombo, listCombos, onCombosChanged, reorderCombos, saveCombo,
} from '../src/shared/comboStore';

let fake: ChromeFake;

beforeEach(() => {
  fake = installChromeFake();
  vi.useRealTimers();
});

describe('comboStore', () => {
  it('saves a new combo at the end of the order with an id and both timestamps', async () => {
    const a = await saveCombo({ text: 'LUL', emotes: [{ name: 'LUL', id: '1', animated: false }] });
    const b = await saveCombo({ text: 'Kappa', emotes: [] });
    expect(a.id).toBeTruthy();
    expect(a.createdAt).toBe(a.updatedAt);
    expect(typeof a.createdAt).toBe('number');
    expect(fake.sync.comboOrder).toEqual([a.id, b.id]);
    expect(fake.sync[`combo:${a.id}`]).toEqual(a);
    expect((await listCombos()).map(c => c.id)).toEqual([a.id, b.id]);
  });

  it('normalises text on save: "  LUL\\n LUL " is stored as "LUL LUL"', async () => {
    const c = await saveCombo({ text: '  LUL\n LUL ', emotes: [] });
    expect(c.text).toBe('LUL LUL');
    expect((await listCombos())[0].text).toBe('LUL LUL');
  });

  it('rejects empty or whitespace-only text with kind "empty"', async () => {
    await expect(saveCombo({ text: '', emotes: [] })).rejects.toMatchObject({
      kind: 'empty', message: 'Add at least one emote or word',
    });
    await expect(saveCombo({ text: ' \n\t ', emotes: [] })).rejects.toBeInstanceOf(ComboError);
    expect(await listCombos()).toEqual([]);
  });

  it('accepts 500 characters and rejects 501 with kind "tooLong"', async () => {
    const ok = await saveCombo({ text: 'a'.repeat(500), emotes: [] });
    expect(ok.text.length).toBe(500);
    await expect(saveCombo({ text: 'a'.repeat(501), emotes: [] })).rejects.toMatchObject({
      kind: 'tooLong', message: 'This combo is over 500 characters',
    });
    expect(await listCombos()).toHaveLength(1);
  });

  it('measures the limit on normalised text', async () => {
    const text = `${'a'.repeat(250)}   \n  ${'b'.repeat(249)}`; // normalises to 500
    const c = await saveCombo({ text, emotes: [] });
    expect(c.text.length).toBe(500);
  });

  it('saving with an existing id keeps createdAt and position, updates updatedAt', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    const a = await saveCombo({ name: 'one', text: 'LUL', emotes: [] });
    const b = await saveCombo({ text: 'Kappa', emotes: [] });
    vi.setSystemTime(5000);
    const a2 = await saveCombo({ id: a.id, name: 'uno', text: 'LUL LUL', emotes: [] });
    expect(a2.id).toBe(a.id);
    expect(a2.createdAt).toBe(1000);
    expect(a2.updatedAt).toBe(5000);
    expect(a2.name).toBe('uno');
    expect(fake.sync.comboOrder).toEqual([a.id, b.id]);
    expect((await listCombos()).map(c => c.text)).toEqual(['LUL LUL', 'Kappa']);
  });

  it('saving with an unknown id treats it as a new combo with that id', async () => {
    const a = await saveCombo({ text: 'LUL', emotes: [] });
    const c = await saveCombo({ id: 'custom', text: 'Kappa', emotes: [] });
    expect(c.id).toBe('custom');
    expect(fake.sync.comboOrder).toEqual([a.id, 'custom']);
  });

  it('an empty name is stored as no name', async () => {
    const a = await saveCombo({ name: '   ', text: 'LUL', emotes: [] });
    expect('name' in a).toBe(false);
    expect('name' in (fake.sync[`combo:${a.id}`] as object)).toBe(false);
    const b = await saveCombo({ name: '  hi  ', text: 'LUL', emotes: [] });
    expect(b.name).toBe('hi');
    const c = await saveCombo({ id: b.id, name: '', text: 'LUL', emotes: [] });
    expect('name' in c).toBe(false);
  });

  it('delete removes the item and its id from comboOrder', async () => {
    const a = await saveCombo({ text: 'LUL', emotes: [] });
    const b = await saveCombo({ text: 'Kappa', emotes: [] });
    await deleteCombo(a.id);
    expect(`combo:${a.id}` in fake.sync).toBe(false);
    expect(fake.sync.comboOrder).toEqual([b.id]);
    expect((await listCombos()).map(c => c.id)).toEqual([b.id]);
  });

  it('reorder stores the new order; listCombos returns it', async () => {
    const a = await saveCombo({ text: 'a', emotes: [] });
    const b = await saveCombo({ text: 'b', emotes: [] });
    const c = await saveCombo({ text: 'c', emotes: [] });
    await reorderCombos([c.id, a.id, b.id]);
    expect(fake.sync.comboOrder).toEqual([c.id, a.id, b.id]);
    expect((await listCombos()).map(x => x.id)).toEqual([c.id, a.id, b.id]);
  });

  it('reorder drops unknown ids', async () => {
    const a = await saveCombo({ text: 'a', emotes: [] });
    const b = await saveCombo({ text: 'b', emotes: [] });
    await reorderCombos([b.id, 'ghost', a.id]);
    expect(fake.sync.comboOrder).toEqual([b.id, a.id]);
  });

  it('combos missing from comboOrder are listed last by createdAt; order ids with no item are skipped', async () => {
    const mk = (id: string, createdAt: number) => ({ id, text: id, emotes: [], createdAt, updatedAt: createdAt });
    fake.sync['combo:x'] = mk('x', 300);
    fake.sync['combo:y'] = mk('y', 100);
    fake.sync['combo:z'] = mk('z', 200);
    fake.sync.comboOrder = ['z', 'missing'];
    expect((await listCombos()).map(c => c.id)).toEqual(['z', 'y', 'x']);
  });

  it('a quota failure rejects with kind "quota" and leaves stored combos unchanged', async () => {
    fake.failNextSyncSet('QUOTA_BYTES_PER_ITEM quota exceeded');
    await expect(saveCombo({ text: 'LUL', emotes: [] })).rejects.toMatchObject({
      kind: 'quota', message: 'Chrome sync storage is full. Delete a combo and try again.',
    });
    expect(await listCombos()).toEqual([]);
    expect(fake.sync.comboOrder).toBeUndefined();
  });

  it('quota detection is case-insensitive; other storage failures are rethrown unchanged', async () => {
    fake.failNextSyncSet('quota_bytes exceeded');
    await expect(saveCombo({ text: 'LUL', emotes: [] })).rejects.toMatchObject({ kind: 'quota' });
    fake.failNextSyncSet('disk on fire');
    const err = await saveCombo({ text: 'LUL', emotes: [] }).catch(e => e);
    expect(err).not.toBeInstanceOf(ComboError);
    expect(err.message).toBe('disk on fire');
  });

  it.each([
    'This request exceeds the MAX_WRITE_OPERATIONS_PER_MINUTE quota.',
    'This request exceeds the MAX_WRITE_OPERATIONS_PER_HOUR quota.',
  ])('a write-rate failure (%s) rejects with kind "rate"', async (message) => {
    fake.failNextSyncSet(message);
    await expect(saveCombo({ text: 'LUL', emotes: [] })).rejects.toMatchObject({
      kind: 'rate', message: 'Saving too fast. Wait a moment and try again.',
    });
  });

  it('a QUOTA_BYTES failure is kind "quota"', async () => {
    fake.failNextSyncSet('This request exceeds the QUOTA_BYTES quota.');
    await expect(saveCombo({ text: 'LUL', emotes: [] })).rejects.toMatchObject({ kind: 'quota' });
  });

  it('onCombosChanged fires for a sync change to a combo key and not for a local change', async () => {
    const cb = vi.fn();
    onCombosChanged(cb);
    await fake.chrome.storage.local.set({ 'combo:q': { a: 1 } });
    expect(cb).not.toHaveBeenCalled();
    await saveCombo({ text: 'LUL', emotes: [] });
    expect(cb).toHaveBeenCalled();
  });

  it('onCombosChanged fires for comboOrder and ignores unrelated sync keys', async () => {
    const cb = vi.fn();
    onCombosChanged(cb);
    await fake.chrome.storage.sync.set({ other: 1 });
    expect(cb).not.toHaveBeenCalled();
    await fake.chrome.storage.sync.set({ comboOrder: [] });
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('the unsubscribe function removes the listener', async () => {
    const cb = vi.fn();
    const off = onCombosChanged(cb);
    await fake.chrome.storage.sync.set({ comboOrder: [] });
    expect(cb).toHaveBeenCalledTimes(1);
    off();
    await fake.chrome.storage.sync.set({ comboOrder: ['a'] });
    expect(cb).toHaveBeenCalledTimes(1);
  });
});
