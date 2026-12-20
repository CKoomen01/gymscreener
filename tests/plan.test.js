import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cheapestCover, planPeriods } from '../core/pricing.js';

test('billigste blanding av pakningsstørrelser', () => {
  const small = { id: 's', a: 0.3, price: 99 };
  const big = { id: 'b', a: 1, price: 249 };
  // 1,3 kg: 1 kg + 300 g er billigere enn 2 × 1 kg og 5 × 300 g
  const r = cheapestCover([small, big], 1.3);
  assert.equal(r.cost, 348);
  assert.deepEqual(r.items.map((x) => [x.id, x.qty]).sort(), [['b', 1], ['s', 1]]);
  // Lite behov: én liten pakke
  assert.equal(cheapestCover([small, big], 0.15).cost, 99);
});

test('periodeplan: mer per måned for kort periode, og «rekker» dekker perioden', () => {
  const prod = (k, g, price) => ({ k, s: 'gymgrossisten', n: k, c: 'kreatin', sc: 'monohydrat', g, ag: g, v: [{ id: k, p: price, st: true }] });
  const products = [prod('k300', 300, 99), prod('k1000', 1000, 249)];
  const needs = [{ id: 'k', label: 'Kreatin', unit: 'kgActive', perDay: 0.005, filter: () => true }];
  const plan = planPeriods(needs, products, { delivery: 'cheapest' }, {}, { maxShops: 1 });
  assert.equal(plan.length, 4);
  for (const r of plan) assert.ok(r.lasts >= r.days, `${r.months} mnd rekker ${r.lasts} dager`);
  assert.ok(plan[0].perMonth > plan[3].perMonth);
});

test('kurvpris bakover i tid bruker prisen som gjaldt den dagen', async () => {
  const { productsOnDay, toIndex } = await import('../core/basket.js');
  const prod = { k: 'a', s: 'gymgrossisten', n: 'a', c: 'kreatin', sc: 'monohydrat', g: 500, ag: 500, v: [{ id: 'x', p: 200, st: false, mp: 150 }] };
  const history = { start: '2026-11-01', series: { 'a|x': { c: [[0, 300], [5, 250]], l: 10 } } };
  assert.equal(productsOnDay([prod], history, 3)[0].v[0].p, 300);
  assert.equal(productsOnDay([prod], history, 7)[0].v[0].p, 250);
  assert.equal(productsOnDay([prod], history, 7)[0].v[0].mp, null);
  assert.equal(productsOnDay([prod], history, 11).length, 0);
  assert.deepEqual(toIndex([null, 200, 180, 220]).map((v) => (v === null ? null : Math.round(v))), [null, 100, 90, 110]);
});

test('smaksprøver rangeres ikke, og utsolgte dager telles ikke bakover i tid', async () => {
  const { isSample } = await import('../core/pricing.js');
  const { addSnapshot } = await import('../core/history.js');
  const { productsOnDay } = await import('../core/basket.js');
  assert.equal(isSample({ n: 'Whey 80 Samples (30 g)', c: 'protein', g: 30 }), true);
  assert.equal(isSample({ n: 'Whey 80 1 kg', c: 'protein', g: 1000 }), false);
  assert.equal(isSample({ n: 'Vitamin D 60 kapsler', c: 'vitaminer', g: 20 }), false);
  const prod = (st) => ({ k: 'a', s: 'apex', n: 'a', c: 'kreatin', g: 500, ag: 500, v: [{ id: 'x', p: 100, st }] });
  let h = addSnapshot(null, [prod(true)], '2026-12-01');
  h = addSnapshot(h, [prod(false)], '2026-12-03');
  h = addSnapshot(h, [prod(true)], '2026-12-05');
  assert.deepEqual(h.series['a|x'].s, [[0, 1], [2, 0], [4, 1]]);
  assert.equal(productsOnDay([prod(true)], h, 1).length, 1);
  assert.equal(productsOnDay([prod(true)], h, 3).length, 0);
  assert.equal(productsOnDay([prod(true)], h, 4).length, 1);
  // Dager før lagerloggen startet får første kjente status (ingen falsk prisøkning når loggen begynner)
  const h2 = { start: '2026-12-01', series: { 'a|x': { c: [[0, 100]], l: 9, s: [[6, 0], [8, 1]] } } };
  assert.equal(productsOnDay([prod(true)], h2, 2).length, 0);
  assert.equal(productsOnDay([prod(true)], h2, 8).length, 1);
});

test('alt fra én butikk vurderes, også når butikken ikke er billigst på noen vare', async () => {
  const { optimizeCart } = await import('../core/pricing.js');
  const prod = (k, s, sc, price) => ({ k, s, n: k, c: 'kreatin', sc, g: 500, ag: 500, v: [{ id: k, p: price, st: true }] });
  const products = [prod('a1', 'gymgrossisten', 'mono', 100), prod('b1', 'sportylab', 'hcl', 100), prod('a2', 'bodylab', 'mono', 105), prod('b2', 'bodylab', 'hcl', 105)];
  const need = (id, sc) => ({ id, label: id, unit: 'kgActive', amount: 0.5, filter: (p) => p.sc === sc });
  const r = optimizeCart([need('a', 'mono'), need('b', 'hcl')], products, { delivery: 'cheapest' }, {}, { perNeed: 1, split: false });
  const best = r.solutions[0];
  assert.equal(best.orders.length, 1);
  assert.equal(best.orders[0].shop, 'bodylab');
});
