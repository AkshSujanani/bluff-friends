// Prank links: signed links that let their holder in on a prank game for 24 hours.
// Only the server can check one, so editing the link or changing a device's clock does nothing.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const PRANK_PASS_MS = 24 * 60 * 60_000;
const MIN_SECRET = 16;

const sign = (body: string, secret: string) => createHmac('sha256', secret).update(`prank:${body}`).digest('base64url');

/** Creates a pass that stops working 24 hours after `now`. */
export function issuePrankPass(secret: string, now = Date.now()): { pass: string; expiresAt: number } {
  if (secret.length < MIN_SECRET) throw new Error(`PRANK_SECRET must be at least ${MIN_SECRET} characters`);
  const expiresAt = now + PRANK_PASS_MS;
  const body = expiresAt.toString(36);
  return { pass: `${body}.${sign(body, secret)}`, expiresAt };
}

/** When the pass runs out, or null if it is forged, expired, or pranks are turned off (no secret). */
export function checkPrankPass(pass: unknown, secret: string | undefined, now = Date.now()): number | null {
  if (!secret || secret.length < MIN_SECRET || typeof pass !== 'string' || pass.length > 200) return null;
  const [body, mac, extra] = pass.split('.');
  if (!body || !mac || extra !== undefined) return null;
  const want = Buffer.from(sign(body, secret));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  const expiresAt = parseInt(body, 36);
  return expiresAt > now && expiresAt <= now + PRANK_PASS_MS ? expiresAt : null;
}
