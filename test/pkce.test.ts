import { describe, it, expect } from 'vitest';
import { createVerifier, challengeFor, randomString } from '../src/background/pkce';

describe('pkce', () => {
  it('verifier is 43-128 URL-safe characters and differs each call', () => {
    const a = createVerifier(), b = createVerifier();
    expect(a).toMatch(/^[A-Za-z0-9\-._~]{43,128}$/);
    expect(a).not.toBe(b);
  });
  it('randomString differs each call', () => {
    expect(randomString()).not.toBe(randomString());
    expect(randomString()).toMatch(/^[A-Za-z0-9\-_]{43}$/);
  });
  it('challenge matches the RFC 7636 appendix B vector', async () => {
    expect(await challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'))
      .toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
});
