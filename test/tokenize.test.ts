import { describe, expect, it } from 'vitest';
import { mergeSnapshot, normalizeText, snapshotFor, tokenize } from '../src/shared/tokenize';
import type { Emote } from '../src/shared/types';

const emote = (name: string, id: string, formats = ['static']): Emote =>
  ({ id, name, type: 'globals', ownerId: '0', formats, themes: ['light','dark'], scales: ['1.0','2.0','3.0'] });
const current = new Map([['LUL', emote('LUL','425618')], ['Kappa', emote('Kappa','25')]]);

describe('tokenize', () => {
  it('normalizeText makes one trimmed line', () => {
    expect(normalizeText('  LUL\n\tLUL   Kappa \r\n')).toBe('LUL LUL Kappa');
  });
  it('mixes emotes and words in order', () => {
    expect(tokenize('LUL GG Kappa', current, [])).toEqual([
      { kind: 'emote', name: 'LUL', id: '425618', animated: false, missing: false },
      { kind: 'text', text: 'GG' },
      { kind: 'emote', name: 'Kappa', id: '25', animated: false, missing: false },
    ]);
  });
  it('is case-sensitive', () => {
    expect(tokenize('lul', current, [])).toEqual([{ kind: 'text', text: 'lul' }]);
  });
  it('uses the snapshot when the list is not loaded', () => {
    expect(tokenize('subHype', null, [{ name: 'subHype', id: '9', animated: true }]))
      .toEqual([{ kind: 'emote', name: 'subHype', id: '9', animated: true, missing: false }]);
  });
  it('marks a snapshotted emote missing when the loaded list lacks it', () => {
    expect(tokenize('subHype', current, [{ name: 'subHype', id: '9', animated: true }])[0])
      .toMatchObject({ kind: 'emote', missing: true });
  });
  it('joined back, segments reproduce the text', () => {
    const text = 'LUL :) <b> Kappa';
    const words = tokenize(text, current, []).map(s => s.kind === 'emote' ? s.name : s.text);
    expect(words.join(' ')).toBe(text);
  });
  it('snapshotFor lists each used emote once, animated when available', () => {
    const m = new Map([['Wave', emote('Wave','7',['static','animated'])]]);
    expect(snapshotFor('Wave hi Wave', m)).toEqual([{ name: 'Wave', id: '7', animated: true }]);
  });
});

describe('mergeSnapshot', () => {
  const kappaRef = { name: 'Kappa', id: '25', animated: false };
  const lulRef = { name: 'LUL', id: '425618', animated: false };
  const followRef = { name: 'otherFollow', id: '99', animated: true };

  it('with a complete list, gives snapshotFor(text)', () => {
    expect(mergeSnapshot('Kappa hi LUL', current, [{ name: 'Kappa', id: 'old', animated: true }]))
      .toEqual([kappaRef, lulRef]);
  });

  it('keeps a previously snapshotted emote still in the text that the list lacks, after the live ones', () => {
    expect(mergeSnapshot('otherFollow Kappa', current, [followRef, kappaRef]))
      .toEqual([kappaRef, followRef]);
  });

  it('drops a previously snapshotted emote no longer in the text, with or without a list', () => {
    expect(mergeSnapshot('Kappa', current, [followRef])).toEqual([kappaRef]);
    expect(mergeSnapshot('Kappa hi', null, [kappaRef, followRef])).toEqual([kappaRef]);
    // Whole words only: "otherFollowers" does not keep "otherFollow".
    expect(mergeSnapshot('otherFollowers', null, [followRef])).toEqual([]);
  });
});
