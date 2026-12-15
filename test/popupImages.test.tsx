import { act, cleanup, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ComboPreview } from '../src/popup/ComboPreview';

// Chrome keeps a toolbar popup hidden until its page's load event, and an image requested before
// that event delays it. One stalled emote image then means the popup never appears.
let readyState: DocumentReadyState;

beforeEach(() => {
  Object.defineProperty(document, 'readyState', { configurable: true, get: () => readyState });
});
afterEach(() => {
  cleanup();
  delete (document as { readyState?: unknown }).readyState;
});

const preview = () => (
  <ComboPreview text="Kappa hi" snapshot={[{ name: 'Kappa', id: '25', animated: false }]} byName={null} theme="dark" />
);
const URL_25 = 'https://static-cdn.jtvnw.net/emoticons/v2/25/static/dark/2.0';

describe('emote images and the popup load event', () => {
  it('requests no emote image until the page has loaded, then requests it', () => {
    readyState = 'interactive';
    render(preview());
    expect(screen.getByAltText('Kappa').hasAttribute('src')).toBe(false);
    act(() => { readyState = 'complete'; window.dispatchEvent(new Event('load')); });
    expect(screen.getByAltText('Kappa').getAttribute('src')).toBe(URL_25);
  });

  it('requests the image straight away once the page has loaded', () => {
    readyState = 'complete';
    render(preview());
    expect(screen.getByAltText('Kappa').getAttribute('src')).toBe(URL_25);
  });
});
