import test from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../core/normalize.js';
import { rankRows, textOk } from '../core/rank.js';
import { optimizeCart } from '../core/pricing.js';
import { deadShops } from '../core/health.js';
import { rekey } from '../core/match.js';
import { applyPrices } from '../core/agentPrices.js';
import { isWanted } from '../src/cart.js';

const c = (name, shopCategory = '') => classify({ name, shopCategory });
const v = (p, f = null) => ({ id: `${p}${f}`, f, fg: [], p, lp: null, mp: null, st: 1 });
const prod = (o) => ({ k: `${o.s}:${o.n}`, c: 'kreatin', sc: 'monohydrat', b: null, mk: `kreatin:x|${o.g}`, sd: 0, ...o });

test('karbohydrater, luktesalt og godteri havner ikke i pre-workout', () => {
  assert.equal(c('Maltodextrin Natural, 1 kg', 'Pre-workout').cat, 'karbo');
  assert.deepEqual(c('Energy Gel Citrus med koffein, 40 g', 'Pre-workout'), { cat: 'karbo', sub: 'gel' });
  assert.equal(c('Luktesalt 40 g', 'PWO'), null);
  assert.equal(c('Luktsalt Candy Rush 30 g', 'PWO'), null);
  assert.equal(c('Druesukker cola, 40 g', 'Pre-workout'), null);
  assert.equal(c('PWO 500g', 'PWO').cat, 'pwo');
  assert.equal(c('ABE I PWO Gel I 60g', 'PWO').cat, 'pwo');
});

test('jern og C-vitamin: «uten jern» er ikke et jerntilskudd', () => {
  assert.notEqual(c('Bio-Balanse uten jern, 100 kapsler', 'Vitaminer')?.sub, 'jern');
  assert.equal(c('Jern 25 mg 110 kapsler').sub, 'jern');
  assert.equal(c('Vital Iron+Vitamin C, 100 tabs').sub, 'jern');
  assert.equal(c('Pharma Nord bio-vitamin-c 750 mg 150 tab').sub, 'c');
  assert.notEqual(c('Vitamin complex 60 kapsler')?.sub, 'c');
});

test('frakt i enhetsprisen kan endre hvem som er billigst', () => {
  const ps = [prod({ s: 'gymgrossisten', n: 'Liten', g: 400, v: [v(119)] }), prod({ s: 'gymgrossisten', n: 'Stor', g: 2000, v: [v(620)] })];
  const f = { cat: 'kreatin', unit: 'kgActive' };
  assert.equal(rankRows(ps, f, {}, {})[0].prod.n, 'Liten');
  const med = rankRows(ps, { ...f, ship: true }, {}, {});
  assert.equal(med[0].prod.n, 'Stor');
  assert.ok(Math.abs(med[0].metric - med[0].order.total / 2) < 1e-9);
});

test('samme vare på flere sider i samme butikk blir én rad', () => {
  const mk = (id, fl) => ({ ...prod({ s: 'gymgrossisten', n: 'PWO 500g', g: 500, v: [v(254, fl)] }), k: id });
  const rows = rankRows([mk('a', 'Cola'), mk('b', 'Eple')], { cat: 'kreatin', unit: 'kg' }, {}, {});
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].matching.map((x) => x.f), ['Cola', 'Eple']);
});

test('søk tåler bindestrek, mellomrom og butikknavn', () => {
  const p = { s: 'gymgrossisten', n: 'Whey-80 Myseprotein 1 kg', b: 'Star Nutrition' };
  for (const q of ['whey80', 'whey 80', 'WHEY-80 star', 'gymgrossisten whey']) assert.ok(textOk(p, q), q);
  assert.ok(!textOk(p, 'kasein'));
});

test('en bestemt vare i kurven finnes billigst på tvers av butikker, i hele pakker', () => {
  const ps = [prod({ s: 'gymgrossisten', n: 'A', g: 500, v: [v(300)] }), prod({ s: 'bodylab', n: 'B', g: 500, v: [v(200)] }), prod({ s: 'bodylab', n: 'Annen', g: 900, v: [v(10)] })];
  const n = { k: 'gymgrossisten:A', mk: 'kreatin:x|500' };
  const r = optimizeCart([{ id: 1, label: 'A', unit: 'pk', amount: 2, filter: (p) => isWanted(n, p) }], ps, {}, {});
  assert.equal(r.solutions[0].orders[0].items[0].prod.n, 'B');
  assert.equal(r.solutions[0].orders[0].items[0].qty, 2);
});

test('butikk uten priser på over to uker tas ut', () => {
  const now = Date.parse('2026-12-26T00:00:00Z');
  assert.deepEqual([...deadShops({ xxl: { scannedAt: '2026-12-07T00:00:00Z' }, life: { scannedAt: '2026-12-20T00:00:00Z' } }, now)], ['xxl']);
});

test('beholdte Tights-varer får koblingsnøkkel med kategori', () => {
  const p = { ...prod({ s: 'tights', n: 'ON Creatine Powder 317g', g: 317, v: [v(249)] }), k: 'tights:1', mk: '|on creatine|300' };
  const [out] = applyPrices({ id: 'tights', url: '' }, [p], { items: [{ id: '1', p: 200 }] }, () => []);
  rekey([out]); // skannet lager nøklene samlet, etter at alle butikker er hentet
  assert.match(out.mk, /^kreatin:/);
});
