// Checks the veymia.com top bar on several pages at desktop and phone size: what links it holds, and that the logo opens the home page.
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const sizes = { desktop: { width: 1366, height: 900 }, phone: { width: 390, height: 844, isMobile: true, hasTouch: true } };
let bad = 0;
for (const [sz, vp] of Object.entries(sizes)) for (const path of ['/', '/games/', '/contact/', '/privacy/', '/games/veypool/']) {
  const p = await browser.newPage(); await p.setViewport(vp);
  await p.goto(`https://veymia.com${path}?h=${Date.now()}`, { waitUntil: 'networkidle2' });
  const links = await p.$$eval('.navbar_component a', (a) => a.filter((x) => x.offsetParent).map((x) => (x.textContent.trim() || x.getAttribute('aria-label')) + ' -> ' + x.getAttribute('href')));
  const homeInBar = links.some((l) => /^Home ->/.test(l));
  let went = 'no navigation';
  await p.setRequestInterception(true);
  p.on('request', (r) => { if (r.isNavigationRequest() && r.frame() === p.mainFrame()) { went = r.url(); r.abort(); } else r.continue(); });
  const logo = await p.$('.navbar_logo-link'); if (vp.hasTouch) await logo.tap(); else await logo.click();
  await new Promise((r) => setTimeout(r, 1000));
  const ok = !homeInBar && went === 'https://veymia.com/';
  if (!ok) bad = 1;
  console.log(`${ok ? 'OK ' : 'BAD'} ${sz} ${path}: top bar [${links.join(' | ')}], logo -> ${went}`);
  if (path === '/' || path === '/contact/') { await p.setRequestInterception(false); await p.screenshot({ path: 'h.png', clip: { x: 0, y: 0, width: vp.width, height: 260 } }); console.log(`=== ${sz}${path.replace(/\//g, '_')}.png`); console.log(readFileSync('h.png').toString('base64')); }
  await p.close();
}
await browser.close(); process.exit(bad);
