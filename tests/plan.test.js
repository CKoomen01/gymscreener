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
