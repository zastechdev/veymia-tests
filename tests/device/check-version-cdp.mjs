// Prints the version of the game running in a Windows app (WebView2 debugging port).
// Usage: node check-version-cdp.mjs http://127.0.0.1:9222 <game>
import { chromium } from 'playwright-core';
const [cdp, game] = process.argv.slice(2);
let v = null;
for (let i = 0; i < 40 && !v; i++) {
  try {
    const b = await chromium.connectOverCDP(cdp, { timeout: 5000 });
    for (const c of b.contexts()) for (const p of c.pages()) { const t = await p.title().catch(() => ''); if (t.includes(game)) v = await p.evaluate(() => window.__vmVersion || null).catch(() => null); }
    await b.close().catch(() => {});
  } catch { /* app not ready */ }
  if (!v) await new Promise((r) => setTimeout(r, 3000));
}
console.log(`version=${v}`);
process.exit(0);
