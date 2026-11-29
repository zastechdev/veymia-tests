// Checks the veymia features every game shares: season banner, daily gift, season rewards, shop, looks, effects.
// Call from a game's play-test while its main menu is showing. `points` plays something worth season points.
export async function vmChecks(page, check, shot, points, menu = async () => page.evaluate(() => window.__vm.h.onClose?.())) {
  await page.waitForTimeout(1500); await menu(); await page.waitForTimeout(300);
  const ok = await page.evaluate(() => !!window.__vm);
  check('veymia system loaded', ok); if (!ok) return;
  await page.evaluate(() => window.__vm.debug().setNow('2026-12-15'));
  await menu(); await page.waitForTimeout(300);
  check('season banner in the menu (Winter)', await page.evaluate(() => /Winter/.test(document.querySelector('.vm-season')?.textContent || '')));
  // a phone or PC set to "reduce motion" gets no falling effects, by design
  const calm = await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  check(calm ? 'no falling effects when the device asks for less motion' : 'snow is falling', await page.evaluate((calm) => document.getElementById('vm-fx').classList.contains('off') === calm, calm));
  // daily gift
  await page.click('[data-vm=daily]'); await page.waitForTimeout(250);
  const g0 = await page.evaluate(() => window.__vm.store.s.gems);
  await page.click('[data-vm=take-daily]'); await page.waitForTimeout(250);
  check('daily gift gives gems once a day', await page.evaluate((g0) => window.__vm.store.s.gems === g0 + 10 && !window.__vm.store.dailyReady(window.__vm.now()) && !document.querySelector('[data-vm=take-daily]'), g0));
  await shot(page, 'vm-daily');
  // season track
  await page.click('[data-vm=close]'); await page.waitForTimeout(150);
  await page.click('[data-vm=season]'); await page.waitForTimeout(250);
  check('season screen: 10 reward tiers, free and pass', await page.evaluate(() => document.querySelectorAll('.vm-tier').length === 10 && document.querySelectorAll('.vm-cell.prem').length >= 5));
  check('season pass is "coming soon" (no fake purchase)', await page.evaluate(() => /Coming soon/.test(document.querySelector('.vm-pass')?.textContent || '')));
  await page.click('[data-vm=close]'); await page.waitForTimeout(150);
  // playing earns season points
  const p0 = await page.evaluate(() => { const v = window.__vm; return v.store.season(v.season.key).pts; });
  await points();
  const p1 = await page.evaluate(() => { const v = window.__vm; return v.store.season(v.season.key).pts; });
  check('playing earns season points', p1 > p0, `${p0} -> ${p1}`);
  // reach tier 3 and claim the season look, then use it
  await page.evaluate(() => { const v = window.__vm; v.store.addPoints(v.season.key, 60); }); await menu();
  await page.evaluate(() => window.__vm.open('season')); await page.waitForTimeout(250);
  await page.click('[data-vm=claim-all]'); await page.waitForTimeout(250);
  const slot0 = await page.evaluate(() => window.__vm.h.slots[0].id);
  check('season rewards claimed: the winter look is owned', await page.evaluate((s) => window.__vm.store.owns(`winter-${s}`), slot0));
  await shot(page, 'vm-season');
  // shop: buy a gem look and use it
  await page.evaluate(() => { window.__vm.store.s.gems += 400; window.__vm.store.save(); window.__vm.open('shop'); }); await page.waitForTimeout(250);
  const before = await page.evaluate(() => window.__vm.store.s.gems);
  await page.click(`[data-vm=buy][data-arg="aurora-${slot0}"]`); await page.waitForTimeout(300);
  check('shop: buying a look with gems works and uses it', await page.evaluate(([s, b]) => window.__vm.store.owns(`aurora-${s}`) && window.__vm.store.s.gems === b - 300 && window.__vm.store.s.eq[s] === `aurora-${s}`, [slot0, before]));
  await shot(page, 'vm-shop');
  check('paid items say "coming soon" (no fake purchase)', await page.evaluate(async () => { window.__vm.open('shop'); document.querySelector('[data-vm=tab][data-arg=gems]').click(); await new Promise((r) => setTimeout(r, 150)); const b = document.querySelector('[data-vm=pay]'); b.click(); await new Promise((r) => setTimeout(r, 150)); return /open soon/.test(document.getElementById('vm-toasts')?.textContent || ''); }));
  // effects off and back on
  await page.evaluate(() => { window.__vm.open('shop'); document.querySelector('[data-vm=tab][data-arg=fx]').click(); }); await page.waitForTimeout(150);
  await page.click('[data-vm=fx][data-arg=off]'); await page.waitForTimeout(150);
  const off = await page.evaluate(() => document.getElementById('vm-fx').classList.contains('off'));
  await page.click('[data-vm=fx][data-arg=auto]'); await page.waitForTimeout(150);
  check('seasonal effects can be turned off and on', off && await page.evaluate((calm) => document.getElementById('vm-fx').classList.contains('off') === calm, calm));
  await page.click('[data-vm=close]'); await page.waitForTimeout(150);
  // other seasons resolve correctly
  check('season calendar: Ramadan, Eid, Halloween, New Year on their dates', await page.evaluate(() => { const v = window.__vm, at = (d) => { v.debug().setNow(d); return v.season.id; }; const r = [at('2027-02-20'), at('2027-03-10'), at('2027-10-25'), at('2027-01-02'), at('2027-07-01')].join(','); v.debug().setNow(window.__vm.debug().dayKey(new Date())); return r === 'ramadan,eid,halloween,newyear,summer'; }));
  await page.evaluate(() => window.__vm.h.onClose?.());
}
