// Opens veymia.com pages in Chrome like a visitor, clicks Play and each platform icon on a game tile, and prints where each click goes.
import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const sizes = { desktop: { width: 1366, height: 900 }, phone: { width: 390, height: 844, isMobile: true, hasTouch: true } };
const pages = ['/', '/games/', '/online-games/'];
for (const [sz, vp] of Object.entries(sizes)) {
  for (const path of pages) {
    const targets = ['.pt-act', '.pt-go[data-plat=web]', '.pt-go[data-plat=win]', '.pt-go[data-plat=apk]'];
    for (const sel of targets) {
      const p = await browser.newPage(); await p.setViewport(vp);
      const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
      await p.goto('https://veymia.com' + path, { waitUntil: 'networkidle2' });
      const js = await p.evaluate(() => fetch('/scripts/portal.js').then((r) => r.text()).then((t) => (t.includes('pt-go') ? 'new script' : 'OLD script')));
      let went = 'no navigation';
      await p.setRequestInterception(true);
      p.on('request', (r) => { if (r.isNavigationRequest() && r.frame() === p.mainFrame()) { went = r.url(); r.abort(); } else r.continue(); });
      const el = await p.$(`#pt-grid .pt-tile ${sel}`) || await p.$(sel);
      if (!el) { console.log(`${sz} ${path} ${sel}: not found`); await p.close(); continue; }
      await el.scrollIntoView();
      if (vp.hasTouch) await el.tap(); else await el.click();
      await new Promise((r) => setTimeout(r, 1500));
      console.log(`${sz} ${path} ${sel} -> ${went} [${js}]${errs.length ? ' errors: ' + errs.join(' | ') : ''}`);
      await p.close();
    }
  }
}
await browser.close();
