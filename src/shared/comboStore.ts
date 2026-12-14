import { MAX_MESSAGE_LENGTH } from '../config';
import { normalizeText } from './tokenize';
import type { Combo, EmoteRef } from './types';

const ITEM_PREFIX = 'combo:';
const ORDER_KEY = 'comboOrder';

export type ComboErrorKind = 'empty' | 'tooLong' | 'quota' | 'rate';

const MESSAGES: Record<ComboErrorKind, string> = {
  empty: 'Add at least one emote or word',
  tooLong: `This combo is over ${MAX_MESSAGE_LENGTH} characters`,
  quota: 'Chrome sync storage is full. Delete a combo and try again.',
  rate: 'Saving too fast. Wait a moment and try again.',
};

export class ComboError extends Error {
  constructor(public kind: ComboErrorKind) {
    super(MESSAGES[kind]);
    this.name = 'ComboError';
  }
}

export interface ComboInput {
  id?: string;
  name?: string;
  text: string;
  emotes: EmoteRef[];
}

const itemKey = (id: string) => `${ITEM_PREFIX}${id}`;

async function readOrder(): Promise<string[]> {
  const stored = (await chrome.storage.sync.get(ORDER_KEY))[ORDER_KEY];
  return Array.isArray(stored) ? (stored as string[]) : [];
}

async function readAllCombos(): Promise<Map<string, Combo>> {
  const all = await chrome.storage.sync.get(null);
  const combos = new Map<string, Combo>();
  for (const [key, value] of Object.entries(all)) {
    if (key.startsWith(ITEM_PREFIX)) combos.set(key.slice(ITEM_PREFIX.length), value as Combo);
  }
  return combos;
}

export async function listCombos(): Promise<Combo[]> {
  const [order, combos] = await Promise.all([readOrder(), readAllCombos()]);
  const listed: Combo[] = [];
  const seen = new Set<string>();
  for (const id of order) {
    const combo = combos.get(id);
    if (combo && !seen.has(id)) { listed.push(combo); seen.add(id); }
  }
  const unordered = [...combos.values()]
    .filter(c => !seen.has(c.id))
    .sort((a, b) => a.createdAt - b.createdAt);
  return [...listed, ...unordered];
}

async function setSync(items: Record<string, unknown>): Promise<void> {
  try {
    await chrome.storage.sync.set(items);
  } catch (e) {
    if (e instanceof Error) {
      // Chrome's write-rate errors also say "quota": MAX_WRITE_OPERATIONS_PER_MINUTE / _PER_HOUR.
      if (e.message.includes('MAX_WRITE_OPERATIONS')) throw new ComboError('rate');
      if (/quota/i.test(e.message)) throw new ComboError('quota'); // QUOTA_BYTES, QUOTA_BYTES_PER_ITEM, …
    }
    throw e;
  }
}

export async function saveCombo(input: ComboInput): Promise<Combo> {
  const text = normalizeText(input.text);
  if (text.length === 0) throw new ComboError('empty');
  if (text.length > MAX_MESSAGE_LENGTH) throw new ComboError('tooLong');

  const id = input.id ?? crypto.randomUUID();
  const key = itemKey(id);
  const existing = (await chrome.storage.sync.get(key))[key] as Combo | undefined;
  const now = Date.now();
  const name = input.name?.trim();

  const combo: Combo = {
    id,
    ...(name ? { name } : {}),
    text,
    emotes: input.emotes,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  const order = await readOrder();
  const nextOrder = order.includes(id) ? order : [...order, id];
  await setSync({ [key]: combo, [ORDER_KEY]: nextOrder });
  return combo;
}

export async function deleteCombo(id: string): Promise<void> {
  // Remove the item first: an id left in comboOrder with no item is skipped when listing.
  await chrome.storage.sync.remove(itemKey(id));
  const order = await readOrder();
  await setSync({ [ORDER_KEY]: order.filter(x => x !== id) });
}

export async function reorderCombos(ids: string[]): Promise<void> {
  const combos = await readAllCombos();
  await setSync({ [ORDER_KEY]: ids.filter(id => combos.has(id)) });
}

export function onCombosChanged(cb: () => void): () => void {
  const listener = (changes: Record<string, unknown>, areaName: string) => {
    if (areaName !== 'sync') return;
    if (Object.keys(changes).some(k => k.startsWith(ITEM_PREFIX) || k === ORDER_KEY)) cb();
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
