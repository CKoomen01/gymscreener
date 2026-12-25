import test from 'node:test';
import assert from 'node:assert/strict';
import { checkHealth, staleShops } from '../core/health.js';
import { dueAlerts, evaluate, parseWatches, refillEnd } from '../core/watch.js';
import { saleCheck } from '../core/history.js';
import { unifyKeys } from '../core/match.js';
import { acceptAnswer, applyEnrich, pickTodo } from '../core/enrich.js';
import { isBundle, classify, matchKey } from '../core/normalize.js';
import { orderTotal, amountPerPackage, UNKNOWN_SHIPPING } from '../core/pricing.js';

const NOW = Date.parse('2026-12-20T12:00:00Z');
const ago = (h) => new Date(NOW - h * 3600000).toISOString();
const prod = (o) => ({ k: 'life:1', s: 'life', n: 'Kreatin 500 g', c: 'kreatin', sc: 'monohydrat', g: 500, u: 'https://x', mk: 'a', v: [{ id: '1', p: 150, st: 1, fg: [] }], ...o });
// Historikk der varen har kostet `prices[i]` på dag i
const hist = (prices, key = 'life:1|1') => ({ start: '2026-12-01', series: { [key]: { c: prices.map((p, i) => [i, p]), l: prices.length - 1 } } });
const day = (i) => new Date(Date.parse('2026-12-01') + i * 86400000).toISOString().slice(0, 10);

test('butikksvikt meldes én gang, og én gang når den er løst', () => {
  const bad = { tights: { status: 'stale', count: 100, scannedAt: ago(72), reason: 'butikken blokkerer skannet (HTTP 403)' }, life: { status: 'ok', count: 90, scannedAt: ago(1) } };
  const a = checkHealth(bad, {}, NOW);
  assert.deepEqual(a.problems.map((p) => p.shop), ['tights']);
  assert.match(a.problems[0].text, /3 døgn.*403/);
  const b = checkHealth(bad, a.state, NOW);
  assert.equal(b.problems.length, 0);
  const c = checkHealth({ tights: { status: 'ok', count: 100, scannedAt: ago(1) } }, b.state, NOW);
  assert.deepEqual(c.recovered, ['tights']);
  assert.deepEqual([...staleShops(bad, NOW)], ['tights']);
});

test('brått fall i antall varer meldes', () => {
  const r = checkHealth({ life: { status: 'ok', count: 40, scannedAt: ago(1) } }, { life: { counts: [100, 102, 99], alerted: null } }, NOW);
  assert.equal(r.problems[0].kind, 'faa');
});

test('målpris varsles én gang til prisen faller videre', () => {
  const w = { id: 'x', t: 'maal', n: 'Kreatin', c: 'kreatin', u: 'kgActive', max: 300 };
  const p = [prod()];
  const a = dueAlerts([w], p, null, {}, day(5));
  assert.equal(a.due.length, 1);
  assert.equal(dueAlerts([w], p, null, a.state, day(6)).due.length, 0);
  assert.equal(dueAlerts([w], [prod({ v: [{ id: '1', p: 120, st: 1, fg: [] }] })], null, a.state, day(6)).due.length, 1);
  assert.equal(evaluate({ ...w, max: 299 }, p, null).hit, false);
  // Gamle priser, pakker og utsolgte varer utløser ikke varsel
  for (const o of [{ old: 1 }, { bd: 1 }, { v: [{ id: '1', p: 150, st: 0, fg: [] }] }]) assert.equal(evaluate(w, [prod(o)], null).best, null);
});

test('laveste pris hittil krever nok historikk og en reelt lavere pris', () => {
  const w = { id: 'x', t: 'lavest', n: 'K', c: 'kreatin', k: 'life:1', u: 'pakke' };
  const twenty = Array(20).fill(180);
  assert.equal(evaluate(w, [prod()], hist([...twenty, 150]), day(20)).hit, true);
  assert.equal(evaluate(w, [prod()], hist([...Array(20).fill(150), 150]), day(20)).hit, false);
  assert.equal(evaluate(w, [prod()], hist([180, 180, 150]), day(2)).hit, false);
});

test('påfyll varsler rett før tomt, og tidligere ved god pris', () => {
  const w = { id: 'x', t: 'paafyll', n: 'K', c: 'kreatin', k: 'life:1', u: 'pakke', end: day(30) };
  const flat = hist(Array(27).fill(150));
  assert.equal(evaluate(w, [prod()], flat, day(10)).hit, false);
  assert.equal(evaluate(w, [prod()], flat, day(20)).hit, false);
  assert.equal(evaluate(w, [prod()], flat, day(26)).stage, 'snart');
  assert.equal(evaluate(w, [prod()], hist([...Array(20).fill(200), 150]), day(20)).stage, 'godpris');
  assert.equal(refillEnd(prod(), 1, 0.005, '2026-12-01'), '2027-03-11'); // 500 g / 5 g = 100 dager
});

test('ugyldig varselkode gir tom liste', () => {
  assert.deepEqual(parseWatches('ikke json'), []);
  assert.equal(parseWatches('[{"id":"a","t":"maal","c":"kreatin"},{"t":"maal"},null]').length, 1);
});

test('tilbud sammenlignes med det varen faktisk har kostet', () => {
  const st = (prices) => ({ points: prices.map((price, day) => ({ day, price })), days: prices.length, max: Math.max(...prices) });
  assert.equal(saleCheck(st([...Array(20).fill(200), 150]), 150, 200).kind, 'ekte');
  const f = saleCheck(st(Array(20).fill(150)), 150, 200);
  assert.equal(f.kind, 'falsk');
  assert.equal(f.seen, false);
  assert.equal(saleCheck(st([150, 150]), 150, 200), null);
});

test('strekkode kobler produkter med ulike navn, men ikke ulike størrelser', () => {
  const v = (e) => [{ id: '1', p: 1, st: 1, e }];
  const ps = [prod({ s: 'a', mk: 'x', v: v('73') }), prod({ s: 'b', mk: 'y', v: v('73') }), prod({ s: 'c', mk: 'z', g: 1000, v: v('73') })];
  assert.equal(unifyKeys(ps), 1);
  assert.equal(ps[0].mk, ps[1].mk);
  assert.equal(ps[2].mk, 'z');
  assert.equal(matchKey('Star Nutrition', 'Kreatin Monohydrat 500 g', [], 500), matchKey('Star Nutrition', 'Star Nutrition Creatine Monohydrate – 500g', [], 500));
});

test('varer med bare allmenne ord i navnet blandes ikke', () => {
  const k = (n) => matchKey('Applied Nutrition', n, [], 1000);
  assert.notEqual(k('Cream of Rice 1kg'), k('Protein Cookie Dough Dessert 1kg'));
  const s = (n) => matchKey('Self Omninutrition', n, [], 1000);
  assert.notEqual(s('Soy Protein Isolate Vanilla, 1 kg'), s('Egg White Premium Chocolate, 1 kg'));
});

test('AI-svar godtas bare når sitatet står på siden og inneholder tallet', () => {
  const page = 'Næringsinnhold per 100 g: Energi 380 kcal | Protein | 74,5 g';
  assert.deepEqual(acceptAnswer('pp', { proteinPer100g: 74.5, quote: 'Protein | 74,5 g' }, page), { pp: 74.5 });
  assert.equal(acceptAnswer('pp', { proteinPer100g: 80, quote: 'Protein | 74,5 g' }, page), null);
  assert.equal(acceptAnswer('pp', { proteinPer100g: 74.5, quote: 'Protein 74,5 g per 100 g' }, page), null);
  assert.deepEqual(acceptAnswer('dose', { unitsPerDay: 2, quote: 'Ta to kapsler daglig' }, 'Bruk: Ta to kapsler daglig med mat'), { upd: 2 });
  const p = [prod({ c: 'vitaminer', cnt: 60, u: 'u1' })];
  assert.equal(applyEnrich(p, { u1: { upd: 2, at: ago(1) } }), 1);
  assert.equal(p[0].dd, 30);
  // XXL og Sportylab holdes utenfor AI-lesing
  assert.equal(pickTodo([prod({ s: 'xxl', c: 'protein' })], {}).length, 0);
});

test('pakker med ulike varer gjenkjennes og får ingen enhetspris', () => {
  for (const n of ['Whey 80 (900 g) + Pre Workout (200 g) bundle', 'Serious Mass Gainer 2727 g + Kreatinpulver 300 g', 'Performance Pakke: Kreatin + BCAA + Arginin', 'Vitamins Bundle: Overall health']) assert.equal(isBundle(n), true, n);
  for (const n of ['Ultimate EAA + Electrolytes 450g', 'Creatine + Electrolytes 300 g', 'D3 + K2 90 kapsler', 'Whey 1 kg + Bonus Products!', 'Omega-3 Startpakke (Informed Sport)', 'Novo Protein Wafer Bar Cookies & Cream, proteinbar']) assert.equal(isBundle(n), false, n);
  assert.equal(amountPerPackage(prod({ bd: 1 }), 'kg'), null);
});

test('kategorier: karbohydrater, C4 Protein og AAKG', () => {
  const c = (name) => classify({ name, brand: '', shopCategory: 'Proteinpulver' });
  assert.equal(c('Cream of Rice 1 kg').cat, 'karbo');
  assert.equal(c('C4 Protein Vanilla 900 g').cat, 'protein');
  assert.equal(c('AAKG Powder 300 g').cat, 'aminosyrer');
  assert.equal(c('Metapure Zero Carb added, Vanilje, 908gr').cat, 'protein');
  const h = (name) => classify({ name, brand: '', shopCategory: '' });
  for (const n of ['Organic Shop shower gel mango 280 ml', 'Weleda purifying gel cleanser 100 ml', 'Ekoplaza Rismelk Usøtet Øko 1L']) assert.equal(h(n), null, n);
  assert.equal(h('Applied Nutrition Endurance energigel cola 60 ml').cat, 'karbo');
  assert.equal(c('Proteinella Hazelnut 200 g'), null);
});

test('ukjent frakt gir merket anslag, og import får toll, mva. og gebyr', () => {
  const x = orderTotal('xxl', [{ price: 100, qty: 1, kg: 0.5 }], {}, null);
  assert.equal(x.shippingEstimated, true);
  assert.equal(x.total, 100 + UNKNOWN_SHIPPING);
  const m = orderTotal('myprotein', [{ price: 200, qty: 1, kg: 1 }], {}, null);
  const duty = 31.71;
  assert.ok(Math.abs(m.importTax - (duty + (200 + 79 + duty) * 0.15)) < 0.01);
  assert.ok(Math.abs(m.total - (200 + 79 + 278 + m.importTax)) < 0.01);
});
