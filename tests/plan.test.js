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
