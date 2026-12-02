// Plays veyludo inside the real app (Windows WebView2 or Android WebView) or a browser, through the
// Chrome DevTools Protocol, and checks that everything works.
// Usage: node smoke-veyludo.mjs <cdp-url | lite:<cdp-url>> <results-dir> <platform>
import { chromium } from 'playwright-core';
import { connectLite } from './cdp-lite.mjs';
import { vmChecks } from './vm-checks.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [cdp = 'http://127.0.0.1:9222', out = 'device-results', platform = 'device'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const results = []; const errors = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, info: String(info) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${info}`); };
const shot = async (page, name) => { try { await page.screenshot({ path: join(out, `${platform}-veyludo-${name}.png`) }); } catch (e) { console.log('screenshot failed', name, e.message); } };
const FPS_MIN = Number(process.env.FPS_MIN || 25);

let browser = null, page = null;
if (cdp.startsWith('lite:')) page = await connectLite(cdp.slice(5));
else {
  browser = await chromium.connectOverCDP(cdp, { timeout: 60000 });
  for (let i = 0; i < 60 && !page; i++) {
    for (const c of browser.contexts()) for (const p of c.pages()) if ((await p.title().catch(() => '')).includes('veyludo')) page = p;
    if (!page) await new Promise((r) => setTimeout(r, 1000));
  }
}
if (!page) { console.log('veyludo page not found'); process.exit(2); }
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
const fpsFor = (ms) => page.evaluate((ms) => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; performance.now() - t0 < ms ? requestAnimationFrame(f) : res(n / (ms / 1000)); }; requestAnimationFrame(f); }), ms);
const tap = async (pt) => { if (page.tapAt) await page.tapAt(pt.x, pt.y); else await page.mouse.click(pt.x, pt.y); await page.waitForTimeout(150); };
const idle = () => page.waitForFunction(() => vl.human() || vl.game.over || vl.ended, null, { timeout: 20000 }).catch(() => {});
const st = () => page.evaluate(() => { const g = vl.game; return { turn: g.turn, rolled: g.rolled, dice: g.dice, tok: g.tok.map((t) => [...t]), over: g.over, winner: g.winner, movable: [...vl.view.movable] }; });
// set token positions: tok = [red, green, yellow, blue]; it becomes the player's turn
const setup = (tok) => page.evaluate((tok) => { const g = vl.game; g.tok = tok.map((t) => [...t]); g.turn = 0; g.rolled = false; g.sixes = 0; }, tok);

await page.evaluate(() => { localStorage.clear(); localStorage.setItem('veyludo.debug', '1'); location.reload(); });
await page.waitForFunction(() => window.vl && document.querySelector('.logo'), null, { timeout: 30000 });
await page.evaluate(() => { vl.save.settings.music = false; vl.save.settings.fast = true; });
await page.waitForTimeout(400);
await shot(page, '1-menu');
check('menu loads', (await page.textContent('.logo')) === 'veyludo');
const vp0 = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]);
check('screen size', vp0[0] > 200 && vp0[1] > 200, vp0.join('x'));
check('font loaded', await page.evaluate(() => document.fonts.check('700 16px Fredoka')));

await page.click('[data-act=levels]'); await page.waitForTimeout(200);
check('levels: Easy open, Medium and Hard locked', await page.evaluate(() => document.querySelectorAll('.lvl').length === 3 && document.querySelectorAll('.lvl.locked').length === 2));
await page.click('[data-act=players][data-arg="2"]'); await page.waitForTimeout(150);
await page.click('[data-act=cpu][data-arg="0"]'); await page.waitForTimeout(500);
let s = await st();
check('2-player game: you are Blue, all tokens in the yard, your turn', s.turn === 0 && s.tok.flat().every((p) => p === -1) && await page.evaluate(() => vl.game.seats.length === 2 && vl.game.seats[0].color === 3), JSON.stringify(s));
await shot(page, '2-start');
// a real tap on the dice
const dice = await page.evaluate(() => ({ x: vl.view.dx, y: vl.view.dy }));
await tap(dice);
// read at once: after a roll without a 6 the computer plays next and rolls too
const r1 = await page.evaluate(() => ({ rolls: vl.game.rolls, dice: vl.game.dice }));
await page.waitForTimeout(700);
s = await st();
check('tapping the dice rolls it', r1.rolls >= 1 && r1.dice >= 1 && r1.dice <= 6, `rolls ${r1.rolls} dice ${r1.dice}`);
await idle();
// rules
await page.evaluate(() => { vl.start('cpu', 0); }); await page.waitForTimeout(300);
await setup([[-1, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1]]);
await page.evaluate(() => vl.rollAs(3)); await page.waitForTimeout(1200);
check('no 6: tokens stay in the yard and the turn passes', await page.evaluate(() => vl.game.turn === 1 && vl.game.tok[3].every((p) => p === -1)));
await idle();
await page.evaluate(() => { vl.start('cpu', 0); }); await page.waitForTimeout(300);
await setup([[-1, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, 10]]);
await page.evaluate(() => vl.rollAs(6)); await page.waitForTimeout(300);
s = await st();
check('a 6 lets you choose: bring a token out or move one', s.movable.length === 2, JSON.stringify(s.movable));
// tap the yard token for real
const yard = await page.evaluate(() => { const g = vl.game, t = g.tok[3].indexOf(-1); const v = vl.view; const [x, y] = [v.bx + (0 + 1.5 + (t % 2) * 3 + 0.5) * v.cs, v.by + (9 + 1.5 + Math.floor(t / 2) * 3 + 0.5) * v.cs]; return { x, y }; });
await tap(yard); await page.waitForTimeout(900);
s = await st();
check('tapping a token moves it out onto the start square', s.tok[3].includes(0), JSON.stringify(s.tok[3]));
check('after a 6 you roll again', s.turn === 0 && !s.rolled);
await shot(page, '3-out');
// knock out: blue at 5 (absolute 44), red sits 3 ahead (absolute 47 is a star, safe) -> use 2 ahead (absolute 46)
await page.evaluate(() => { vl.start('cpu', 0); }); await page.waitForTimeout(300);
await setup([[-1, -1, -1, -1], [33, -1, -1, -1], [-1, -1, -1, -1], [5, -1, -1, -1]]); // green 33 -> absolute (13+33)%52 = 46
await page.evaluate(() => vl.rollAs(2)); await page.waitForTimeout(1500);
s = await st();
check('landing on a token knocks it back to its yard', s.tok[1][0] === -1 && s.tok[3][0] === 7, JSON.stringify(s.tok));
check('knocking a token out gives another roll', s.turn === 0);
await page.evaluate(() => { vl.start('cpu', 0); }); await page.waitForTimeout(300);
await setup([[-1, -1, -1, -1], [34, -1, -1, -1], [-1, -1, -1, -1], [5, -1, -1, -1]]); // green on absolute 47: a star
await page.evaluate(() => vl.rollAs(3)); await page.waitForTimeout(1500);
check('tokens on a star square are safe', await page.evaluate(() => vl.game.tok[1][0] >= 34 && vl.game.tok[3][0] >= 8));
await idle();
await page.evaluate(() => { vl.start('cpu', 0); }); await page.waitForTimeout(300);
await setup([[-1, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1], [54, -1, -1, -1]]);
await page.evaluate(() => vl.rollAs(4)); await page.waitForTimeout(1200);
check('you need the exact number to reach the middle', await page.evaluate(() => vl.game.tok[3][0] === 54));
await idle();
await page.evaluate(() => { vl.start('cpu', 0); }); await page.waitForTimeout(300);
await setup([[-1, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1], [56, 56, 56, 53]]);
await page.evaluate(() => vl.rollAs(3)); await page.waitForTimeout(2600);
check('getting the last token home wins', await page.evaluate(() => vl.game.over && vl.game.winner === 0 && vl.save.wins[0] === 1 && !!document.querySelector('.results.win')));
check('end screen has Challenge a friend and More veymia games', await page.evaluate(() => !!document.querySelector('.results .vm-share') && document.querySelectorAll('.results .vm-more-g').length === 4));
await shot(page, '4-win');
check('a win opens Medium', await page.evaluate(() => { vl.ui.showLevels(); return document.querySelectorAll('.lvl.locked').length === 1; }));
// full games
await page.evaluate(() => { vl.ui.close(); vl.save.players = 4; vl.start('cpu', 1); });
const full = await page.evaluate(() => vl.auto());
await page.waitForFunction(() => !!document.querySelector('.results'), null, { timeout: 15000 }).catch(() => {});
check('a full 4-player game reaches the end', full && full.over, JSON.stringify(full));
await shot(page, '5-full');
// the computer plays its own turns
await page.evaluate(() => { vl.ui.close(); vl.start('cpu', 1); });
await page.evaluate(() => vl.rollAs(1)); // no token out: turn passes to the computers
await page.waitForFunction(() => vl.game.turn === 0 && vl.game.rolls >= 4, null, { timeout: 25000 }).catch(() => {});
check('the computers play their turns and it comes back to you', await page.evaluate(() => vl.game.turn === 0 && vl.game.rolls >= 4), await page.evaluate(() => vl.game.rolls));
const fps = await fpsFor(1500);
check('frame rate', fps >= FPS_MIN, `${fps.toFixed(1)} fps`);
// pass and play
await page.evaluate(() => { vl.menu(); vl.start('two', 0, 3); }); await page.waitForTimeout(300);
check('pass and play: 3 players, all human', await page.evaluate(() => vl.game.seats.length === 3 && vl.game.seats.every((s) => !s.cpu) && document.querySelector('#players').textContent.includes('Blue')));
await shot(page, '6-pass');
// daily
await page.evaluate(() => { vl.menu(); vl.start('daily', 1); });
const d1 = await page.evaluate(() => vl.game.seed);
await page.evaluate(() => { vl.start('daily', 1); });
check('daily race: the same dice all day', d1 === await page.evaluate(() => vl.game.seed));
const dr = await page.evaluate(() => vl.auto());
await page.waitForFunction(() => !!document.querySelector('.results'), null, { timeout: 15000 }).catch(() => {});
check('daily race counts toward the streak', dr.over && await page.evaluate(() => vl.save.daily.streak === 1), JSON.stringify(dr));
// continue later
await page.evaluate(() => { vl.ui.close(); vl.start('cpu', 0); });
await setup([[-1, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1], [12, -1, -1, -1]]);
await page.evaluate(() => vl.rollAs(2)); await page.waitForTimeout(1000); await idle();
await page.evaluate(() => { vl.storeRun(); vl.menu(); }); await page.waitForTimeout(200);
check('menu offers Continue', (await page.locator('[data-act=resume]').count()) === 1);
await page.click('[data-act=resume]'); await page.waitForTimeout(400);
check('continue brings the same board back', await page.evaluate(() => vl.game.tok[3][0] >= 14));
// boards
await page.evaluate(() => { vl.menu(); vl.ui.showThemes(); }); await page.waitForTimeout(100);
await page.click('[data-act=theme][data-arg=wood]'); await page.waitForTimeout(150);
check('a won game opens the wooden board', await page.evaluate(() => vl.save.board === 'wood' && vl.view.theme.id === 'wood'));
await page.evaluate(() => { vl.ui.close(); vl.start('cpu', 0); }); await page.waitForTimeout(500);
await shot(page, '7-wood');
await page.evaluate(() => { vl.menu(); }); await page.waitForTimeout(300);
await vmChecks(page, check, shot, async () => { await page.evaluate(() => { vl.ui.close(); vl.start('cpu', 0); vl.auto(); }); await page.waitForTimeout(2200); await page.evaluate(() => { vl.menu(); }); }, async () => { await page.evaluate(() => { vl.ui.close(); vl.menu(); }); });
await page.evaluate(() => { vl.ui.close(); vl.menu(); });
await page.waitForTimeout(200);
await page.evaluate(() => { localStorage.setItem('veyludo.save.v1', JSON.stringify(vl.save)); location.reload(); });
await page.waitForFunction(() => window.vl && document.querySelector('.logo'), null, { timeout: 30000 });
check('save survives restart', await page.evaluate(() => vl.save.board === 'wood' && vl.save.wins[0] >= 1 && vl.save.daily.streak === 1));
await page.evaluate(() => { localStorage.removeItem('veyludo.debug'); });
check('no script errors', errors.length === 0, errors.slice(0, 5).join(' | '));
writeFileSync(join(out, `${platform}-veyludo-results.json`), JSON.stringify({ platform, results, errors }, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
if (browser) await browser.close().catch(() => {}); else page.close();
process.exit(failed.length ? 1 : 0);
