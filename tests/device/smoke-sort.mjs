// One test for every match-3 game made from the shared engine. The game id comes from M3_GAME.
// Usage: M3_GAME=veyjewel node smoke-m3.mjs <cdp-url | lite:<cdp-url>> <results-dir> <platform>
import { chromium } from 'playwright-core';
import { connectLite } from './cdp-lite.mjs';
import { vmChecks } from './vm-checks.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const GAME = process.env.M3_GAME;
const [cdp = 'http://127.0.0.1:9222', out = 'device-results', platform = 'device'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const results = [], errors = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, info: String(info) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${info}`); };
const shot = async (page, name) => { try { await page.screenshot({ path: join(out, `${platform}-${GAME}-${name}.png`) }); } catch (e) { console.log('screenshot failed', name, e.message); } };
const FPS_MIN = Number(process.env.FPS_MIN || 25);
let browser = null, page = null;
if (cdp.startsWith('lite:')) page = await connectLite(cdp.slice(5));
else {
  browser = await chromium.connectOverCDP(cdp, { timeout: 60000 });
  for (let i = 0; i < 60 && !page; i++) { for (const c of browser.contexts()) for (const p of c.pages()) if ((await p.title().catch(() => '')).includes(GAME)) page = p; if (!page) await new Promise((r) => setTimeout(r, 1000)); }
}
if (!page) { console.log(`${GAME} page not found`); process.exit(2); }
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
const fpsFor = (ms) => page.evaluate((ms) => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; performance.now() - t0 < ms ? requestAnimationFrame(f) : res(n / (ms / 1000)); }; requestAnimationFrame(f); }), ms);
const settle = () => page.waitForFunction(() => !m3.busy, null, { timeout: 20000 }).catch(() => {});
// One test for every sort game made from the shared engine.
const swipe = async (a, b) => {
  const p = await page.evaluate(([a, b]) => [m3.view.pos(...a), m3.view.pos(...b)], [a, b]);
  const pts = []; for (let k = 0; k <= 6; k++) pts.push({ x: p[0].x + (p[1].x - p[0].x) * k / 6, y: p[0].y + (p[1].y - p[0].y) * k / 6 });
  if (page.swipePath) await page.swipePath(pts); else { await page.mouse.move(pts[0].x, pts[0].y); await page.mouse.down(); for (const q of pts.slice(1)) await page.mouse.move(q.x, q.y); await page.mouse.up(); }
};
const tap = async (pt) => { if (page.tapAt) await page.tapAt(pt.x, pt.y); else await page.mouse.click(pt.x, pt.y); await page.waitForTimeout(150); };

await page.evaluate((g) => { localStorage.clear(); localStorage.setItem(`${g}.debug`, '1'); location.reload(); }, GAME);
await page.waitForFunction(() => window.m3 && document.querySelector('.m3-title'), null, { timeout: 30000 });
await page.evaluate(() => { m3.save.settings.music = false; m3.write(); });
await page.waitForTimeout(800);
await shot(page, '1-map');
check('level map loads', (await page.textContent('.m3-title b')) === GAME);
check('screen size', await page.evaluate(() => innerWidth > 200 && innerHeight > 200), await page.evaluate(() => `${innerWidth}x${innerHeight}`));
check('font loaded', await page.evaluate(() => document.fonts.check('700 16px Fredoka')));
check('pictures load', await page.evaluate(() => Promise.all([0, 1, 2].map((k) => new Promise((r) => { const i = new Image(); i.onload = () => r(i.naturalWidth > 0); i.onerror = () => r(false); i.src = `./art/t${k}.webp`; }))).then((a) => a.every(Boolean))));
await page.click('[data-a=play]'); await page.waitForTimeout(300);
check('Play shows the level goals', await page.evaluate(() => !!document.querySelector('.m3-card .m3-goal')));
await page.click('[data-a=go]'); await page.waitForTimeout(800);
check('level 1 starts with mixed tubes', await page.evaluate(() => m3.mode === 'play' && m3.ses.g.tubes.length >= 5), await page.evaluate(() => m3.ses.g.tubes.length));
await shot(page, '2-level');
// a real pour: tap one tube, then another it can pour into
const pair = await page.evaluate(() => { const ts = m3.ses.g.tubes; for (let a = 0; a < ts.length; a++) for (let b = 0; b < ts.length; b++) if (a !== b && ts[a].length && ts[b].length < 4 && (ts[b].length === 0 || ts[b][ts[b].length - 1] === ts[a][ts[a].length - 1])) return [a, b]; return null; });
const at = (i) => page.evaluate((i) => { const s = m3.ses; return { x: s.pos[i][0], y: s.pos[i][1] - s.th / 2 }; }, i);
const m0 = await page.evaluate(() => m3.ses.moves), n0 = await page.evaluate((p) => m3.ses.g.tubes[p[1]].length, pair);
await tap(await at(pair[0])); await tap(await at(pair[1]));
const fps = await fpsFor(700); await settle();
check('tapping two tubes pours and uses a move', await page.evaluate(([m0, n0, b]) => m3.ses.moves === m0 - 1 && m3.ses.g.tubes[b].length > n0, [m0, n0, pair[1]]));
check('frame rate while pouring', fps >= FPS_MIN, `${fps.toFixed(1)} fps`);
// a pour that is not allowed does nothing
const bad = await page.evaluate(() => { const ts = m3.ses.g.tubes; for (let a = 0; a < ts.length; a++) for (let b = 0; b < ts.length; b++) if (a !== b && ts[a].length && ts[b].length && ts[b].length < 4 && ts[b][ts[b].length - 1] !== ts[a][ts[a].length - 1]) return [a, b]; return null; });
const m1 = await page.evaluate(() => m3.ses.moves);
if (bad) { await page.evaluate(() => { m3.ses.sel = -1; }); await tap(await at(bad[0])); await tap(await at(bad[1])); await page.waitForTimeout(400); }
check('pouring onto a different colour is not allowed', bad && await page.evaluate((m1) => m3.ses.moves === m1, m1));
await page.evaluate(() => { m3.ses.sel = -1; });
const u0 = await page.evaluate(() => m3.save.boost.undo);
await page.click('[data-b=undo]'); await page.waitForTimeout(300);
check('undo takes the last pour back', await page.evaluate((u0) => m3.save.boost.undo === u0 - 1 && m3.ses.g.history.length === 0, u0));
const t0 = await page.evaluate(() => m3.ses.g.tubes.length);
await page.click('[data-b=tube]'); await page.waitForTimeout(300);
check('the extra tube booster adds an empty tube', await page.evaluate((t0) => m3.ses.g.tubes.length === t0 + 1, t0));
await shot(page, '3-tube');
// win
await page.evaluate(() => m3.winNow());
await page.waitForFunction(() => !!document.querySelector('.results.win'), null, { timeout: 60000 }).catch(() => {});
check('finishing the goals wins the level with stars', await page.evaluate(() => !!document.querySelector('.results.win') && m3.save.top === 2 && Number(m3.save.stars[0]) >= 1));
check('win screen has Challenge a friend (3 stars) and More veymia games', await page.evaluate(() => document.querySelectorAll('.results .vm-more-g').length === 4 && !!document.querySelector('.results .vm-share')));
await shot(page, '4-win');
await page.click('[data-a=next]'); await page.waitForTimeout(300);
check('Next level shows level 2', await page.evaluate(() => /Level 2/.test(document.querySelector('.m3-card h2')?.textContent || '')));
await page.click('[data-a=go]'); await page.waitForTimeout(1200); await settle();
await page.evaluate(() => m3.loseNow());
await page.waitForFunction(() => !!document.querySelector('.results.lose'), null, { timeout: 10000 }).catch(() => {});
check('running out of moves shows Try again', await page.evaluate(() => !!document.querySelector('.results.lose [data-a=retry]')));
await page.click('[data-a=close]'); await page.waitForTimeout(400);
// map scrolls
const y0 = await page.evaluate(() => { m3.save.top = 60; m3.toMap(); return 0; });
await page.waitForTimeout(300);
const before = await page.evaluate(() => document.querySelector('[data-a=play]').textContent);
check('the map button follows your progress', /60/.test(before), before);
// daily
await page.evaluate(() => m3.start(0, true)); await page.waitForTimeout(800); await settle();
const s1 = await page.evaluate(() => JSON.stringify(m3.ses.g.lv.tubes));
await page.evaluate(() => m3.start(0, true)); await page.waitForTimeout(800); await settle();
check('daily level: the same level all day', s1 === await page.evaluate(() => JSON.stringify(m3.ses.g.lv.tubes)));
await page.evaluate(() => m3.winNow());
await page.waitForFunction(() => !!document.querySelector('.results.win'), null, { timeout: 60000 }).catch(() => {});
check('daily level counts toward the streak', await page.evaluate(() => m3.save.daily.streak === 1));
await page.click('[data-a=close]'); await page.waitForTimeout(400);
// levels far ahead are generated and playable
check('level 500 can be made and started', await page.evaluate(() => { const lv = m3.levelFor(500); m3.start(500); return lv.goals.length > 0 && m3.ses.g.tubes.length > 4; }));
await page.waitForTimeout(800); await settle(); await page.evaluate(() => m3.toMap());
await vmChecks(page, check, shot, async () => { await page.evaluate(() => { m3.start(1); }); await page.waitForTimeout(1000); await page.evaluate(() => m3.winNow()); await page.waitForFunction(() => !!document.querySelector('.results.win'), null, { timeout: 60000 }).catch(() => {}); await page.evaluate(() => m3.toMap()); }, async () => { await page.evaluate(() => m3.toMap()); });
await page.evaluate(() => m3.toMap()); await page.waitForTimeout(200);
await page.evaluate(() => { m3.write(); location.reload(); });
await page.waitForFunction(() => window.m3 && document.querySelector('.m3-title'), null, { timeout: 30000 });
check('save survives restart', await page.evaluate(() => m3.save.top >= 60 && m3.save.daily.streak === 1));
await page.evaluate((g) => localStorage.removeItem(`${g}.debug`), GAME);
check('no script errors', errors.length === 0, errors.slice(0, 5).join(' | '));
writeFileSync(join(out, `${platform}-${GAME}-results.json`), JSON.stringify({ platform, results, errors }, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
if (browser) await browser.close().catch(() => {}); else page.close();
process.exit(failed.length ? 1 : 0);
