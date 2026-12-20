import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findDrops, groupByProduct, linkFor } from '../core/alerts.js';

const prod = (k, variants, extra = {}) => ({ k, s: 'bodylab', n: k, u: `https://x/${k}`, g: 1000, v: variants, ...extra });
const v = (id, p, st = 1, f = null) => ({ id, p, st, f, u: null });

test('finner fall på 40 % eller mer siden forrige skann', () => {
  const prev = [prod('a', [v('1', 500), v('2', 500)]), prod('b', [v('1', 300)])];
  const cur = [prod('a', [v('1', 300), v('2', 299)]), prod('b', [v('1', 200)])];
  const drops = findDrops(prev, cur, null, { today: '2026-11-29' });
  // a/1: -40 % (med), a/2: -40,2 % (med), b/1: -33 % (ikke med)
  assert.deepEqual(drops.map((d) => d.key), ['a|2', 'a|1']);
  assert.equal(drops[0].source, 'skann');
});

test('ignorerer utsolgte varer og prisøkninger', () => {
  const prev = [prod('a', [v('1', 500), v('2', 100)])];
  const cur = [prod('a', [v('1', 100, 0), v('2', 300)])];
  assert.equal(findDrops(prev, cur, null).length, 0);
});

test('bruker prishistorikken når varianten manglet i forrige skann', () => {
  const history = { start: '2026-11-20', series: { 'a|1': { c: [[0, 400]], l: 7 } } };
  const cur = [prod('a', [v('1', 200)])];
  const drops = findDrops([], cur, history, { today: '2026-11-29' });
  assert.equal(drops.length, 1);
  assert.equal(drops[0].source, 'historikk');
  // For gammel historikk (> 7 dager) brukes ikke
  assert.equal(findDrops([], cur, history, { today: '2026-12-20' }).length, 0);
});

test('sammenligner per gram når pakningsstørrelsen endres', () => {
  const prev = [prod('a', [v('1', 500)], { g: 2000 })];
  const cur = [prod('a', [v('1', 250)], { g: 1000 })]; // samme kilopris
  assert.equal(findDrops(prev, cur, null).length, 0);
});

test('slår sammen smaker av samme produkt og bruker variantlenke', () => {
  const prev = [prod('a', [v('1', 500, 1, 'Sjokolade'), v('2', 500, 1, 'Vanilje')])];
  const cur = [prod('a', [v('1', 250, 1, 'Sjokolade'), { ...v('2', 250, 1, 'Vanilje'), u: 'https://x/a?v=2' }])];
  const g = groupByProduct(findDrops(prev, cur, null));
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].flavors.sort(), ['Sjokolade', 'Vanilje']);
  assert.ok(linkFor(g[0]).startsWith('https://x/a'));
});

test('blander ikke produkter som deler varenummer', () => {
  // Samme k og variant-id, men ulike produkter (ulik lenke), slik Hardcore Dealer har
  const a = { k: 'hcd:1', s: 'hcdealer', n: 'Gainer', u: 'https://x/gainer', g: 3500, v: [v('4-1', 1800)] };
  const b = { k: 'hcd:1', s: 'hcdealer', n: 'Whey', u: 'https://x/whey', g: 3500, v: [v('4-1', 600)] };
  assert.equal(findDrops([a, b], [b, a], null).length, 0);
  const history = { start: '2026-11-20', series: { 'hcd:1|4-1': { c: [[0, 1800]], l: 8 } } };
  assert.equal(findDrops([], [a, b], history, { today: '2026-11-29' }).length, 0);
});

test('kurvvarsel: treff når en periode faller minst 20 % per måned', async () => {
  const { basketDrops } = await import('../core/alerts.js');
  const { planPeriods } = await import('../core/pricing.js');
  const prod = (p) => ({ k: 'a', s: 'gymgrossisten', n: 'a', c: 'kreatin', sc: 'mono', g: 1000, ag: 1000, v: [{ id: 'x', p, st: true }] });
  const needs = [{ id: 'k', label: 'k', unit: 'kgActive', perDay: 0.005, filter: () => true }];
  assert.equal(basketDrops(planPeriods, needs, [prod(300)], [prod(290)]).length, 0);
  const hits = basketDrops(planPeriods, needs, [prod(600)], [prod(300)]);
  assert.ok(hits.length > 0 && hits.every((h) => h.drop >= 0.2));
});
