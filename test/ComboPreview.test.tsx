import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/preact';
import { ComboPreview } from '../src/popup/ComboPreview';
import type { Emote } from '../src/shared/types';

const emote = (id: string, name: string, formats = ['static']): Emote =>
  ({ id, name, type: 'globals', ownerId: '0', formats, themes: ['light', 'dark'], scales: ['1.0', '2.0', '3.0'] });

afterEach(cleanup);

describe('ComboPreview', () => {
  it('draws an emote as <img alt="LUL" title="LUL"> with the 2.0 address, and words as text', () => {
    const byName = new Map([['LUL', emote('425618', 'LUL')]]);
    const { container, getByRole } = render(
      <ComboPreview text="LUL LETS GO" snapshot={[]} byName={byName} theme="dark" />,
    );
    const img = getByRole('img') as HTMLImageElement;
    expect(img.getAttribute('alt')).toBe('LUL');
    expect(img.getAttribute('title')).toBe('LUL');
    expect(img.getAttribute('src')).toBe('https://static-cdn.jtvnw.net/emoticons/v2/425618/static/dark/2.0');
    expect(container.textContent).toContain('LETS');
    expect(container.textContent).toContain('GO');
  });

  it('a missing emote has title "You may no longer have this emote: subHype"', () => {
    const byName = new Map([['LUL', emote('425618', 'LUL')]]);
    const { getByAltText } = render(
      <ComboPreview text="subHype LUL" snapshot={[{ name: 'subHype', id: '99', animated: false }]}
        byName={byName} theme="dark" />,
    );
    const img = getByAltText('subHype');
    expect(img.getAttribute('title')).toBe('You may no longer have this emote: subHype');
    expect(getByAltText('LUL').getAttribute('title')).toBe('LUL');
  });

  it('with byName null and a snapshot, still draws images', () => {
    const { getAllByRole } = render(
      <ComboPreview text="Kappa Kappa" snapshot={[{ name: 'Kappa', id: '25', animated: true }]}
        byName={null} theme="light" />,
    );
    const imgs = getAllByRole('img');
    expect(imgs).toHaveLength(2);
    expect(imgs[0].getAttribute('title')).toBe('Kappa');
    expect(imgs[0].getAttribute('src')).toBe('https://static-cdn.jtvnw.net/emoticons/v2/25/animated/light/2.0');
  });
});
