// Prints a 24-hour prank link: PRANK_SECRET=... npm run prank-link -- https://your-site
import { issuePrankPass } from './prank.js';

try {
  const { pass, expiresAt } = issuePrankPass(process.env.PRANK_SECRET ?? '');
  const url = new URL(process.argv[2] ?? 'http://localhost:5173');
  url.searchParams.set('prank', pass);
  console.log(`${url}\nExpires ${new Date(expiresAt).toLocaleString()}. Don't send it to the person you're pranking.`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
