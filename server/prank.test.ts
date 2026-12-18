import { describe, expect, it } from 'vitest';
import { PRANK_PASS_MS, checkPrankPass, issuePrankPass } from './prank.js';

const secret = 'test-secret-long-enough';
const now = 1_800_000_000_000;

describe('prank passes', () => {
  const { pass, expiresAt } = issuePrankPass(secret, now);
  it('works for exactly 24 hours', () => {
    expect(checkPrankPass(pass, secret, now)).toBe(now + PRANK_PASS_MS);
    expect(checkPrankPass(pass, secret, expiresAt - 1)).toBe(expiresAt);
    expect(checkPrankPass(pass, secret, expiresAt)).toBeNull();
  });
  it('rejects a pass with its expiry edited', () => {
    const later = (expiresAt + 1000).toString(36);
    expect(checkPrankPass(`${later}.${pass.split('.')[1]}`, secret, now + 5000)).toBeNull();
  });
  it('rejects junk, the wrong secret, and everything when no secret is set', () => {
    for (const bad of [undefined, null, 5, {}, '', '.', 'a.b', `${pass}.x`]) expect(checkPrankPass(bad, secret, now)).toBeNull();
    expect(checkPrankPass(pass, 'another-secret-long-enough', now)).toBeNull();
    expect(checkPrankPass(pass, undefined, now)).toBeNull();
  });
  it('refuses to issue with a missing or short secret', () => {
    expect(() => issuePrankPass('', now)).toThrow(/PRANK_SECRET/);
  });
});
