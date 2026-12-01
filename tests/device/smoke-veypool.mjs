// Plays veypool inside the real app (Windows WebView2 or Android WebView) or a browser, through the
// Chrome DevTools Protocol, and checks that everything works.
// Usage: node smoke-veypool.mjs <cdp-url | lite:<cdp-url>> <results-dir> <platform>
import { chromium } from 'playwright-core';
import { connectLite } from './cdp-lite.mjs';
import { vmChecks } from './vm-checks.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [cdp = 'http://127.0.0.1:9222', out = 'device-results', platform = 'device'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const results = []; const errors = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, info: String(info) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${info}`); };
const shot = async (page, name) => { try { await page.screenshot({ path: join(out, `${platform}-veypool-${name}.png`) }); } catch (e) { console.log('screenshot failed', name, e.message); } };
const FPS_MIN = Number(process.env.FPS_MIN || 25);

let browser = null, page = null;
if (cdp.startsWith('lite:')) page = await connectLite(cdp.slice(5));
else {
  browser = await chromium.connectOverCDP(cdp, { timeout: 60000 });
  for (let i = 0; i < 60 && !page; i++) {
    for (const c of browser.contexts()) for (const p of c.pages()) if ((await p.title().catch(() => '')).includes('veypool')) page = p;
    if (!page) await new Promise((r) => setTimeout(r, 1000));
  }
}
if (!page) { console.log('veypool page not found'); process.exit(2); }
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
const fpsFor = (ms) => page.evaluate((ms) => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; performance.now() - t0 < ms ? requestAnimationFrame(f) : res(n / (ms / 1000)); }; requestAnimationFrame(f); }), ms);
const drag = async (from, to, steps = 8) => {
  const pts = []; for (let k = 0; k <= steps; k++) pts.push({ x: from.x + (to.x - from.x) * k / steps, y: from.y + (to.y - from.y) * k / steps });
  if (page.swipePath) { await page.swipePath(pts); await page.waitForTimeout(200); return; }
  await page.mouse.move(pts[0].x, pts[0].y); await page.mouse.down(); for (const p of pts.slice(1)) await page.mouse.move(p.x, p.y); await page.mouse.up(); await page.waitForTimeout(200);
};
const tap = async (pt) => { if (page.tapAt) await page.tapAt(pt.x, pt.y); else await page.mouse.click(pt.x, pt.y); await page.waitForTimeout(120); };
const st = () => page.evaluate(() => { const g = vp.game; return g ? { turn: g.turn, broke: g.broke, hand: g.hand, moving: g.moving, over: g.over, winner: g.winner, shots: g.shots, on: g.balls.filter((b) => b.on).length, groups: g.players.map((p) => p.group) } : null; });
// puts only the given balls on the table: [[n, x, y], ...]; the cue ball is ball 0
const setup = (balls, extra = {}) => page.evaluate(([balls, extra]) => { const g = vp.game; for (const b of g.balls) { b.on = false; b.vx = 0; b.vy = 0; } for (const [n, x, y] of balls) { const b = g.balls[n]; b.on = true; b.x = x; b.y = y; } g.broke = true; g.open = false; g.hand = false; g.kitchen = false; g.turn = 0; g.over = false; Object.assign(g, extra.g || {}); if (extra.groups) extra.groups.forEach((x, i) => (g.players[i].group = x)); }, [balls, extra]);
const shoot = (angle, power) => page.evaluate(([a, p]) => { vp.fire(a, p, 0); vp.fast(); const g = vp.game; return { turn: g.turn, hand: g.hand, over: g.over, winner: g.winner, cueOn: g.cue.on }; }, [angle, power]);

await page.evaluate(() => { localStorage.clear(); localStorage.setItem('veypool.debug', '1'); location.reload(); });
await page.waitForFunction(() => window.vp && document.querySelector('.logo'), null, { timeout: 30000 });
await page.evaluate(() => { vp.save.settings.music = false; });
await page.waitForTimeout(400);
await shot(page, '1-menu');
check('menu loads', (await page.textContent('.logo')) === 'veypool');
const vp0 = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]);
check('screen size', vp0[0] > 200 && vp0[1] > 200, vp0.join('x'));
check('font loaded', await page.evaluate(() => document.fonts.check('700 16px Fredoka')));

// play the computer (Easy)
await page.click('[data-act=levels]'); await page.waitForTimeout(200);
check('levels: Easy open, Medium and Hard locked', await page.evaluate(() => document.querySelectorAll('.lvl').length === 3 && document.querySelectorAll('.lvl.locked').length === 2));
await page.click('[data-act=cpu][data-arg="0"]'); await page.waitForTimeout(500);
let s = await st();
check('game starts: 16 balls, you break with ball in hand', s.on === 16 && s.turn === 0 && s.hand && !s.broke, JSON.stringify(s));
await shot(page, '2-break');
// drag the cue ball behind the line
const cue0 = await page.evaluate(() => vp.view.ballScreen(0));
const to1 = await page.evaluate(() => vp.view.toScreen(380, 300));
await drag(cue0, to1);
const c1 = await page.evaluate(() => ({ x: vp.game.cue.x, y: vp.game.cue.y }));
check('ball in hand: dragging moves the white ball', Math.abs(c1.x - 380) < 12 && Math.abs(c1.y - 300) < 12, JSON.stringify(c1));
const to2 = await page.evaluate(() => vp.view.toScreen(1200, 300));
await drag(await page.evaluate(() => vp.view.ballScreen(0)), to2);
check('for the break the white ball stays behind the line', await page.evaluate(() => vp.game.cue.x <= 500));
// aim with a tap on the table
const aimPt = await page.evaluate(() => vp.view.toScreen(1500, 500));
await tap(aimPt);
const aim = await page.evaluate(() => { const c = vp.game.cue; return Math.abs(Math.atan2(Math.sin(vp.view.aim - Math.atan2(500 - c.y, 1500 - c.x)), Math.cos(vp.view.aim - Math.atan2(500 - c.y, 1500 - c.x)))); });
check('tapping the table aims the cue there', aim < 0.03, aim.toFixed(3));
// break with a real pull on the power bar
const bar = await page.evaluate(() => { const r = document.getElementById('power').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }), portrait = await page.evaluate(() => document.body.classList.contains('portrait'));
const p0 = portrait ? { x: bar.x + bar.width - 8, y: bar.y + bar.height / 2 } : { x: bar.x + bar.width / 2, y: bar.y + 8 };
const p1 = portrait ? { x: bar.x + 8, y: p0.y } : { x: p0.x, y: bar.y + bar.height - 8 };
await drag(p0, p1, 10);
await page.waitForTimeout(150);
check('pulling the power bar breaks', await page.evaluate(() => vp.game.moving || vp.game.broke));
const fps = await fpsFor(2000);
check('frame rate while balls roll', fps >= FPS_MIN, `${fps.toFixed(1)} fps`);
await shot(page, '3-break-moving');
await page.waitForFunction(() => !vp.game.moving, null, { timeout: 20000 }).catch(() => {});
s = await st();
check('after the break the balls stop and the game goes on', !s.moving && s.broke && s.on >= 8, JSON.stringify(s));
await page.waitForTimeout(400); await shot(page, '4-after-break');

// rules
await page.evaluate(() => { clearTimeout(0); vp.start('cpu', 0); });
await setup([[0, 400, 400], [1, 200, 200], [9, 1500, 700], [8, 1000, 500]], { groups: ['solids', 'stripes'] });
let r = await shoot(Math.atan2(-1, -1), 0.35);
check('potting your own ball keeps your turn', r.turn === 0 && !r.hand && !(await page.evaluate(() => vp.game.ball(1).on)), JSON.stringify(r));
await setup([[0, 300, 300], [1, 1500, 300], [9, 1500, 700], [8, 1000, 500]], { groups: ['solids', 'stripes'] });
r = await shoot(Math.atan2(-1, -1), 0.5);
check('potting the white ball is a foul: the other player gets ball in hand', r.turn === 1 && r.hand && r.cueOn, JSON.stringify(r));
await page.evaluate(() => { clearTimeout(0); vp.start('cpu', 0); });
await setup([[0, 400, 700], [1, 1700, 200], [9, 1000, 700], [8, 1000, 300]], { groups: ['solids', 'stripes'] });
r = await shoot(0, 0.4);
check('hitting the other group first is a foul', r.turn === 1 && r.hand, JSON.stringify(r));
await page.evaluate(() => { vp.start('cpu', 0); });
await setup([[0, 400, 400], [8, 200, 200], [1, 1500, 700]], { groups: ['solids', 'stripes'] });
r = await shoot(Math.atan2(-1, -1), 0.35);
await page.waitForTimeout(1200);
check('potting the 8-ball too early loses', r.over && r.winner === 1 && await page.evaluate(() => !!document.querySelector('.results.lose')), JSON.stringify(r));
await page.evaluate(() => { vp.ui.close(); vp.start('cpu', 0); });
await setup([[0, 400, 400], [8, 200, 200], [12, 1500, 700]], { groups: ['solids', 'stripes'] });
r = await shoot(Math.atan2(-1, -1), 0.35);
await page.waitForTimeout(1200);
check('potting the 8-ball after your group wins', r.over && r.winner === 0 && await page.evaluate(() => vp.save.wins[0] === 1 && !!document.querySelector('.results.win')), JSON.stringify(r));
check('end screen has Challenge a friend and More veymia games', await page.evaluate(() => !!document.querySelector('.results .vm-share') && document.querySelectorAll('.results .vm-more-g').length === 4));
await shot(page, '5-win');
check('a win opens Medium', await page.evaluate(() => { vp.ui.showLevels(); return document.querySelectorAll('.lvl.locked').length === 1; }));

// a whole game against the computer, played to the end
await page.evaluate(() => { vp.ui.close(); vp.start('cpu', 1); });
const full = await page.evaluate(() => vp.auto(400, 2));
await page.waitForFunction(() => !!document.querySelector('.results'), null, { timeout: 15000 }).catch(() => {});
check('a full game against the computer reaches the end', full && full.over, JSON.stringify(full));
await shot(page, '6-full-game');
// the computer takes its turn by itself: miss on purpose, then the computer must play
await page.evaluate(() => { vp.ui.close(); vp.start('cpu', 0); });
await setup([[0, 300, 500], [1, 1500, 300], [9, 1500, 700], [8, 1700, 500]], { groups: ['solids', 'stripes'] });
await page.evaluate(() => { vp.fire(Math.PI, 0.2, 0); vp.fast(); });
check('a miss gives the computer the turn', (await st()).turn === 1);
await page.waitForFunction(() => vp.game.shots[1] > 0, null, { timeout: 20000 }).catch(() => {});
check('the computer plays its own turn', await page.evaluate(() => vp.game.shots[1] > 0));
await page.waitForFunction(() => !vp.game.moving, null, { timeout: 20000 }).catch(() => {});
// 2 players
await page.evaluate(() => { vp.menu(); vp.start('two'); }); await page.waitForTimeout(300);
check('2 players: names on the score bar', await page.evaluate(() => document.querySelector('#p0').textContent.includes('Player 1') && document.querySelector('#p1').textContent.includes('Player 2')));
// practice and daily
await page.evaluate(() => { vp.menu(); vp.start('practice'); });
await setup([[0, 400, 400], [3, 200, 200]], { g: { open: false } });
r = await shoot(Math.atan2(-1, -1), 0.35);
await page.waitForTimeout(1200);
check('practice: potting the last ball clears the table', r.over && await page.evaluate(() => vp.save.best === 1 && !!document.querySelector('.results')));
await page.evaluate(() => { vp.ui.close(); vp.start('daily'); });
const d1 = await page.evaluate(() => vp.game.balls.filter((b) => b.on).map((b) => `${b.n}:${Math.round(b.x)}`).join(','));
await page.evaluate(() => { vp.start('daily'); });
const d2 = await page.evaluate(() => vp.game.balls.filter((b) => b.on).map((b) => `${b.n}:${Math.round(b.x)}`).join(','));
check('daily challenge: the same table all day', d1 === d2 && d1.split(',').length >= 8, d1);
await shot(page, '7-daily');
const dr = await page.evaluate(() => vp.auto(200, 2));
await page.waitForFunction(() => !!document.querySelector('.results'), null, { timeout: 15000 }).catch(() => {});
check('daily challenge counts toward the streak', dr.over && await page.evaluate(() => vp.save.daily.streak === 1 && vp.save.daily.best > 0), JSON.stringify(dr));
check('daily end screen has its own share text', await page.evaluate(() => (document.querySelector('.results .vm-share')?.getAttribute('data-arg') || '').includes('shots')));
// continue later
await page.evaluate(() => { vp.ui.close(); vp.start('cpu', 0); });
await page.evaluate(() => { const g = vp.game; g.place(300, 400); vp.fire(0, 0.9, 0); vp.fast(); });
await page.waitForTimeout(300);
await page.evaluate(() => { vp.ui.close(); vp.menu(); }); await page.waitForTimeout(200);
check('menu offers Continue', (await page.locator('[data-act=resume]').count()) === 1);
const before = await page.evaluate(() => vp.save.run.balls.filter((b) => b[3]).length);
await page.click('[data-act=resume]'); await page.waitForTimeout(400);
check('continue brings the same table back', (await st()).on === before);
// tables (cloth colours)
await page.evaluate(() => { vp.menu(); vp.ui.showThemes(); }); await page.waitForTimeout(100);
await page.click('[data-act=theme][data-arg=blue]'); await page.waitForTimeout(150);
check('a won game opens the blue table', await page.evaluate(() => vp.save.cloth === 'blue' && vp.view.theme.id === 'blue'));
await page.evaluate(() => { vp.ui.close(); vp.start('practice'); }); await page.waitForTimeout(600);
await shot(page, '8-blue');
const fps2 = await fpsFor(2000);
check('frame rate with a full rack', fps2 >= FPS_MIN, `${fps2.toFixed(1)} fps`);
// veymia features shared by every game
await page.evaluate(() => { vp.menu(); });
await page.waitForTimeout(300);
await vmChecks(page, check, shot, async () => { await page.evaluate(() => { vp.ui.close(); vp.start('practice'); vp.auto(200, 2); }); await page.waitForTimeout(2200); await page.evaluate(() => { vp.menu(); }); }, async () => { await page.evaluate(() => { vp.ui.close(); vp.menu(); }); });
await page.evaluate(() => { vp.ui.close(); vp.menu(); });
await page.waitForTimeout(200);
await page.evaluate(() => { localStorage.setItem('veypool.save.v1', JSON.stringify(vp.save)); location.reload(); });
await page.waitForFunction(() => window.vp && document.querySelector('.logo'), null, { timeout: 30000 });
check('save survives restart', await page.evaluate(() => vp.save.cloth === 'blue' && vp.save.wins[0] >= 1 && vp.save.daily.streak === 1));
await page.evaluate(() => { localStorage.removeItem('veypool.debug'); });
check('no script errors', errors.length === 0, errors.slice(0, 5).join(' | '));
writeFileSync(join(out, `${platform}-veypool-results.json`), JSON.stringify({ platform, results, errors }, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
if (browser) await browser.close().catch(() => {}); else page.close();
process.exit(failed.length ? 1 : 0);
