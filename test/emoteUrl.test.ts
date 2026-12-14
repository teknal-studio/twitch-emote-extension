import { describe, expect, it } from 'vitest';
import { emoteImageUrl } from '../src/shared/emoteUrl';

describe('emoteImageUrl', () => {
  it('builds static and animated CDN addresses', () => {
    expect(emoteImageUrl('25', false, 'dark'))
      .toBe('https://static-cdn.jtvnw.net/emoticons/v2/25/static/dark/2.0');
    expect(emoteImageUrl('7', true, 'light'))
      .toBe('https://static-cdn.jtvnw.net/emoticons/v2/7/animated/light/2.0');
  });
});
