// Opens veymia.com pages in Chrome like a visitor, clicks each part of a game tile and the featured card, and prints where each click goes.
// It runs once with the page's script and once with scripts turned off, to show the links work without it.
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const sizes = { desktop: { width: 1366, height: 900 }, phone: { width: 390, height: 844, isMobile: true, hasTouch: true } };
const pages = ['/', '/games/', '/online-games/'];
const targets = ['a.pt-cover', 'a.pt-act', 'a.pt-name', 'a.pt-go[data-plat=web]', 'a.pt-go[data-plat=win]', 'a.pt-go[data-plat=apk]'];
let bad = 0;
for (const js of [true, false]) for (const [sz, vp] of Object.entries(sizes)) for (const path of pages) {
  const list = path === '/' ? [...targets.map((t) => '#pt-grid ' + t), ...['a.pt-cover', 'a.pt-play', 'a.pt-go[data-plat=web]', 'a.pt-go[data-plat=win]', 'a.pt-go[data-plat=apk]'].map((t) => '.pt-big ' + t)] : targets.map((t) => '#pt-grid ' + t);
  for (const sel of list) {
    const p = await browser.newPage(); await p.setViewport(vp); await p.setJavaScriptEnabled(js);
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto('https://veymia.com' + path, { waitUntil: 'networkidle2' });
    let went = 'no navigation';
    await p.setRequestInterception(true);
    p.on('request', (r) => { if (r.isNavigationRequest() && r.frame() === p.mainFrame()) { went = r.url(); r.abort(); } else r.continue(); });
    const el = await p.$(sel);
    if (!el) { console.log(`BAD ${js ? 'script' : 'NO script'} ${sz} ${path} ${sel}: not found`); bad = 1; await p.close(); continue; }
    await el.scrollIntoView();
    if (vp.hasTouch) await el.tap(); else await el.click();
    await new Promise((r) => setTimeout(r, 1200));
    const want = sel.includes('cover') || sel.includes('pt-name') ? '/games/' : sel.includes('win') ? '-setup.exe' : sel.includes('apk') ? '.apk' : 'play.veymia.com/';
    const ok = went.includes(want) && (want !== 'play.veymia.com/' || !went.includes('/downloads/'));
    if (!ok) bad = 1;
    console.log(`${ok ? 'OK ' : 'BAD'} ${js ? 'script' : 'NO script'} ${sz} ${path} ${sel} -> ${went}${errs.length ? ' errors: ' + errs.join(' | ') : ''}`);
    await p.close();
  }
}
const p = await browser.newPage(); await p.goto('https://veymia.com/', { waitUntil: 'networkidle2' });
console.log('scripts on home: ' + (await p.$$eval('script[src]', (s) => s.map((x) => x.getAttribute('src')).join(' '))));
for (const [sz, vp] of Object.entries(sizes)) { await p.setViewport({ ...vp, height: sz === 'phone' ? 2400 : 1900 }); await p.goto('https://veymia.com/', { waitUntil: 'networkidle2' }); await p.screenshot({ path: sz + '.png' }); console.log('=== ' + sz + '.png'); console.log(readFileSync(sz + '.png').toString('base64')); }
await browser.close();
process.exit(bad);
// run 1797438567
