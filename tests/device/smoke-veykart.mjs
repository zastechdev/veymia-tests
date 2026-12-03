// Plays veykart inside the real app (Windows WebView2 or Android WebView) or a browser, through the
// Chrome DevTools Protocol, and checks that everything works.
// Usage: node smoke-veykart.mjs <cdp-url | lite:<cdp-url>> <results-dir> <platform>
import { chromium } from 'playwright-core';
import { connectLite } from './cdp-lite.mjs';
import { vmChecks } from './vm-checks.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [cdp = 'http://127.0.0.1:9222', out = 'device-results', platform = 'device'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const results = []; const errors = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, info: String(info) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${info}`); };
const shot = async (page, name) => { try { await page.screenshot({ path: join(out, `${platform}-veykart-${name}.png`) }); } catch (e) { console.log('screenshot failed', name, e.message); } };
// The test machines have no graphics chip, so 3D is drawn in software there and runs slowly;
// this only checks the game keeps running. Real phones and PCs draw it on their graphics chip.
const FPS_MIN = Number(process.env.FPS_MIN_3D || 1);

let browser = null, page = null;
if (cdp.startsWith('lite:')) page = await connectLite(cdp.slice(5));
else {
  browser = await chromium.connectOverCDP(cdp, { timeout: 60000 });
  for (let i = 0; i < 60 && !page; i++) {
    for (const c of browser.contexts()) for (const p of c.pages()) if ((await p.title().catch(() => '')).includes('veykart')) page = p;
    if (!page) await new Promise((r) => setTimeout(r, 1000));
  }
}
if (!page) { console.log('veykart page not found'); process.exit(2); }
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
const fpsFor = (ms) => page.evaluate((ms) => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; performance.now() - t0 < ms ? requestAnimationFrame(f) : res(n / (ms / 1000)); }; requestAnimationFrame(f); }), ms);
const ready = () => page.waitForFunction(() => window.vk && document.querySelector('#ui .card h1'), null, { timeout: 60000 });
const raceReady = () => page.waitForFunction(() => window.vk && vk.phase === 'count', null, { timeout: 60000 });

await page.evaluate(() => { localStorage.clear(); localStorage.setItem('veykart.debug', '1'); location.reload(); });
await ready(); await page.waitForTimeout(800);
check('menu loads with the logo', await page.evaluate(() => /veykart/.test(document.querySelector('#ui h1').textContent)));
check('3D graphics (WebGL) work', await page.evaluate(() => !!vk.renderer.getContext() && vk.renderer.info.render.triangles > 1000), await page.evaluate(() => vk.renderer.info.render.triangles + ' triangles'));
check('kart model loaded with 4 wheels', await page.evaluate(() => vk.kart.wheels.length === 4));
check('5 karts and 3 difficulty levels to choose from', await page.evaluate(() => document.querySelectorAll('[data-kart]').length === 5 && document.querySelectorAll('[data-diff]').length === 3));
await shot(page, '1-menu');
await page.evaluate(() => document.querySelector('[data-kart="kart-oopi"]').click()); await page.waitForTimeout(600);
check('picking a kart remembers it', await page.evaluate(() => vk.save.kart === 'kart-oopi' && JSON.parse(localStorage.getItem('veykart.save.v1')).kart === 'kart-oopi'));
await page.evaluate(() => document.querySelector('[data-act="pick"]').click()); await page.waitForTimeout(300);
check('track select shows 3 tracks', await page.evaluate(() => document.querySelectorAll('[data-track]').length === 3));
await page.evaluate(() => document.querySelector('[data-track="0"]').click()); await raceReady();
check('race starts with you and 4 rivals on the grid', await page.evaluate(() => vk.rivals.length === 4 && vk.kart.id === 'kart-oopi'));
check('countdown shows', await page.evaluate(() => document.querySelector('#count').classList.contains('show')));
await shot(page, '2-grid');
await page.evaluate(() => vk.skipCount()); await page.waitForFunction(() => vk.phase === 'race', null, { timeout: 10000 }).catch(() => {});
await page.evaluate(() => { vk.override.throttle = 1; vk.override.steer = 0; });
// wait for 2.5 seconds of race time (slow test machines draw few frames a second)
await page.waitForFunction(() => vk.raceT > 2.5, null, { timeout: 90000 }).catch(() => {});
check('the kart drives forward', await page.evaluate(() => vk.kart.speed > 8), await page.evaluate(() => vk.kart.speed.toFixed(1)));
check('rivals drive too', await page.evaluate(() => vk.rivals.every((k) => k.speed > 5)));
const fps = await fpsFor(2500); check('frame rate while racing', fps >= FPS_MIN, `${fps.toFixed(1)} fps, quality ${await page.evaluate(() => vk.quality)}`);
await shot(page, '3-race');
// drift: hold drift while steering at speed, sparks charge, letting go gives a boost
await page.evaluate(() => { const k = vk.kart; k.place(vk.track, 200, 0); k.laps = 0; k.lastI = k.idx; k.speed = 32; vk.override.steer = 0.5; vk.override.drift = true; window.__boosted = false; });
// let go the moment the sparks appear (holding on into the wall would cancel the drift)
await page.evaluate(() => { const t = setInterval(() => { const k = vk.kart; if (k.charge >= 1) { window.__charged = true; vk.override.drift = false; vk.override.steer = 0; } if (window.__charged && k.boostT > 0) { window.__boosted = true; clearInterval(t); } }, 10); });
await page.waitForFunction(() => window.__charged, null, { timeout: 15000 }).catch(() => {});
check('drifting charges a mini-turbo (sparks)', await page.evaluate(() => !!window.__charged));
await shot(page, '4-drift');
await page.waitForFunction(() => window.__boosted, null, { timeout: 5000 }).catch(() => {});
check('letting go of a drift gives a boost', await page.evaluate(() => !!window.__boosted));
// items: a rocket flies at the kart ahead
await page.evaluate(() => { vk.kart.item = 'rocket'; vk.useItem(vk.kart); });
check('using a rocket launches it', await page.evaluate(() => vk.items.rockets.length >= 1 && vk.kart.item === null));
await page.evaluate(() => { vk.kart.item = 'shield'; vk.useItem(vk.kart); });
check('a shield protects you', await page.evaluate(() => vk.kart.shield > 0 && vk.kart.hit() === false));
// finish the race at once (the computer drives your kart)
await page.evaluate(() => { vk.auto = true; for (let i = 0; i < 300 && vk.phase !== 'done'; i++) vk.sim(1); });
check('the race finishes after 3 laps', await page.evaluate(() => vk.phase === 'done' && vk.kart.laps >= 3));
await page.waitForFunction(() => document.querySelectorAll('.results .res').length === 5, null, { timeout: 10000 }).catch(() => {});
check('results show all 5 karts in order', await page.evaluate(() => document.querySelectorAll('.results .res').length === 5 && !!document.querySelector('.res.me')));
await shot(page, '5-results');
// Grand Prix: points after race 1 and a Next race button
await page.evaluate(() => { vk.auto = false; return vk.startRace(0, 'gp'); }); await raceReady(); await page.evaluate(() => { vk.skipCount(); vk.auto = true; });
await page.waitForTimeout(300); await page.evaluate(() => { for (let i = 0; i < 300 && vk.phase !== 'done'; i++) vk.sim(1); });
await page.waitForFunction(() => document.querySelector('[data-act="gpnext"]'), null, { timeout: 10000 }).catch(() => {});
check('Grand Prix gives points and a next race', await page.evaluate(() => !!document.querySelector('[data-act="gpnext"]') && Object.keys(vk.gp.points).length === 5));
// Time Trial: just you, no items
await page.evaluate(() => { vk.auto = false; return vk.startRace(1, 'trial'); }); await raceReady();
check('Time Trial: no rivals, no item boxes', await page.evaluate(() => vk.rivals.length === 0 && !vk.items.group.visible));
await shot(page, '6-trial');
await page.evaluate(() => { vk.skipCount(); vk.auto = true; }); await page.waitForTimeout(300); await page.evaluate(() => { for (let i = 0; i < 300 && vk.phase !== 'done'; i++) vk.sim(1); });
await page.waitForFunction(() => /best|Finished/i.test(document.querySelector('#ui h1')?.textContent || ''), null, { timeout: 10000 }).catch(() => {});
check('Time Trial saves a best time', await page.evaluate(() => vk.save.best && vk.save.best['Sunset Speedway'] > 0));
// veymia: season banner, daily gift, season rewards, shop, looks (points come from finishing a race)
await page.evaluate(() => { vk.auto = false; vk.showMenu(); });
await vmChecks(page, check, shot, async () => { await page.evaluate(() => vk.startRace(0, 'trial')); await raceReady(); await page.evaluate(() => { vk.skipCount(); vk.auto = true; }); await page.waitForTimeout(300); await page.evaluate(() => { for (let i = 0; i < 300 && vk.phase !== 'done'; i++) vk.sim(1); vk.auto = false; vk.showMenu(); }); }, async () => { await page.evaluate(() => vk.showMenu()); });
// the save survives a restart
await page.evaluate(() => location.reload()); await ready();
check('save survives restart', await page.evaluate(() => vk.save.kart === 'kart-oopi' && vk.save.best['Sunset Speedway'] > 0));
await page.evaluate(() => { localStorage.removeItem('veykart.debug'); });
check('no script errors', errors.length === 0, errors.slice(0, 5).join(' | '));
writeFileSync(join(out, `${platform}-veykart-results.json`), JSON.stringify({ platform, results, errors }, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
if (browser) await browser.close().catch(() => {}); else page.close();
process.exit(failed.length ? 1 : 0);
