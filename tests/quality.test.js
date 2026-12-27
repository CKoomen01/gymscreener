import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, parseCount, normBrand } from '../core/normalize.js';
import { rekey } from '../core/match.js';
import { fillFromOthers, settleStrength } from '../core/fill.js';
import { checkProducts } from '../core/sanity.js';
import { acceptAnswer, applyEnrich, needsEnrich, VERSION } from '../core/enrich.js';
import { amountPerPackage, bestUnit, perUnit, unitsFor } from '../core/pricing.js';
import { findDrops } from '../core/alerts.js';
import { rankRows } from '../core/rank.js';
import { amountPerDay, dosing, perUnitFrom, targetGroup } from '../core/dosing.js';
import { SHOPS, SHOP_IDS } from '../core/shops.js';
import { needsFor } from '../src/components/planItems.js';
import { isDue, verdict, weekId, weeklyReport } from '../core/weekly.js';

const v = (p, o = {}) => ({ id: `${p}`, f: null, fg: [], p, lp: null, mp: null, st: 1, ...o });
const prod = (o) => ({ k: `${o.s}:${o.n}`, u: `https://${o.s}.no/${encodeURIComponent(o.n)}`, c: 'vitaminer', sc: 'omega3', b: null, sd: 0, g: null, cnt: null, v: [v(100)], ...o });

test('antall: flerpakninger av kapsler ganges ut, og tallet i «Omega 3» er ikke et antall', () => {
  assert.equal(parseCount('3 x Ultimate Magnesium, 90 kapsler').count, 270);
  assert.equal(parseCount('Omega 3 Gummies (60 stk) - Lemon').count, 60);
  assert.equal(parseCount('Protein Pops Chocolate, 38g x12').count, 12);
  assert.equal(parseCount('12 x Proteinbarer, 50 g').count, 12);
});

test('merke leses fra navnet når butikken ikke oppgir det, og samme vare kobles', () => {
  const l = [
    prod({ s: 'a', n: 'Vitamin D 100 tabletter', b: 'Self Omninutrition', cnt: 100, sc: 'd' }),
    prod({ s: 'b', n: 'Zinc', b: 'Self Omninutrition', cnt: 50, sc: 'sink' }),
    prod({ s: 'c', n: 'Self Omninutrition Vitamin D 100 tabs', cnt: 100, sc: 'd' }),
    prod({ s: 'd', n: 'Self Omninutrition Vitamin D, 100 caps', b: 'Fitnessmarket', cnt: 100, sc: 'd' }),
  ];
  assert.equal(rekey(l), 2);
  assert.equal(l[2].mk, l[0].mk);
  assert.equal(l[3].mk, l[0].mk);
  assert.notEqual(l[1].mk, l[0].mk);
});

test('ulike vitaminer fra samme merke og varer uten størrelse kobles ikke', () => {
  const l = [prod({ s: 'a', n: 'Vitamin C 90 stk', b: 'Bodylab', cnt: 90 }), prod({ s: 'b', n: 'Vitamin B12 90 stk', b: 'Bodylab', cnt: 90 }), prod({ s: 'a', n: 'Whey', b: 'X', c: 'protein' }), prod({ s: 'b', n: 'Whey', b: 'X', c: 'protein' })];
  rekey(l);
  assert.equal(new Set(l.map((p) => p.mk)).size, 4);
  assert.equal(normBrand('Star Nutrition', ''), normBrand('STAR nutrition', ''));
});

test('innhold hentes fra andre butikker bare når de er enige', () => {
  const a = (s, o) => prod({ s, n: 'Omega', mk: 'vitaminer:x|omega|90stk', cnt: 90, ...o });
  const ok = [a('a', { upd: 2, dd: 45, at: { o3: 45000 } }), a('b')];
  fillFromOthers(ok);
  assert.deepEqual([ok[1].dd, ok[1].at.o3, ok[1].ad.o3, ok[1].atFrom], [45, 45000, 1000, 'match']);
  const uenig = [a('a', { at: { o3: 45000 } }), a('b', { at: { o3: 9000 } }), a('c')];
  fillFromOthers(uenig);
  assert.equal(uenig[2].at, undefined);
});

test('feilsjekk stopper umulige priser, men ikke ekte tilbud', () => {
  const p = (o) => prod({ c: 'protein', sc: 'whey', pp: 80, ...o });
  const l = [
    p({ s: 'bodylab', n: 'Feil vekt', g: 10000, mk: 'p:1', v: [v(200)] }),
    p({ s: 'bodylab', n: 'Vanlig', g: 1000, mk: 'p:2', v: [v(299)] }),
    p({ s: 'bodylab', n: 'Stort tilbud', g: 1000, mk: 'p:3', v: [v(110, { lp: 400 })] }),
    p({ s: 'apex', n: 'Stort tilbud', g: 1000, mk: 'p:3', v: [v(400)] }),
    p({ s: 'life', n: 'Stort tilbud', g: 1000, mk: 'p:3', v: [v(400)] }),
  ];
  assert.deepEqual(checkProducts(l, null).map((x) => x.n), ['Feil vekt']);
  const rows = rankRows(l, { cat: 'protein', unit: 'kgProtein' }, {}, {}, null);
  assert.equal(rows[rows.length - 1].prod.n, 'Feil vekt');
});

test('AI-svar godtas bare med sitat som står på siden', () => {
  const page = 'Innhold: 90 kapsler. Ta 2 kapsler daglig. EPA + DHA 600 mg per dagsdose. Virkningen oppnås ved et daglig inntak på 250 mg EPA og DHA.';
  const ans = { unitsPerDay: 2, quote: 'Ta 2 kapsler daglig', unitsInPack: 90, packQuote: '90 kapsler', amount: 600, amountPer: 'dag', amountQuote: 'EPA + DHA 600 mg per dagsdose' };
  assert.deepEqual(acceptAnswer('dose', ans, page, 'omega3'), { upd: 2, cnt: 90, am: 600, per: 'dag' });
  assert.equal(acceptAnswer('dose', { amount: 250, amountPer: 'dag', amountQuote: 'daglig inntak på 250 mg EPA og DHA' }, page, 'omega3'), null);
  assert.equal(acceptAnswer('dose', { amount: 700, amountPer: 'dag', amountQuote: 'EPA + DHA 700 mg' }, page, 'omega3'), null);
  const p = prod({ s: 'a', n: 'O' });
  assert.equal(needsEnrich(p), 'dose');
  applyEnrich([p], { [p.u]: { upd: 2, cnt: 90, am: 600, per: 'dag', v: VERSION } });
  assert.deepEqual([p.cnt, p.dd, p.at.o3, p.ad.o3], [90, 45, 27000, 600]);
});

test('AI-lest styrke: EPA alene, feil enhet og strid med navnet avvises', () => {
  const page = 'hvorav EPA | 160 mg | 480 mg | - hvorav DHA | 100 mg | 300 mg. Hver porsjon gir 100 µg (4000 IE) vitamin D3';
  const o = (x) => acceptAnswer('dose', { amountPer: 'enhet', ...x }, page, 'omega3');
  assert.equal(o({ amount: 160, amountQuote: 'EPA | 160 mg' }), null);
  assert.equal(o({ amount: 160, amountQuote: 'EPA | 160 mg | 480 mg | - hvorav DHA | 100 mg' }), null);
  assert.equal(o({ amount: 160, amountQuote: 'EPA | 160 mg', amountDha: 100, dhaQuote: 'DHA | 100 mg' }).am, 260);
  const d = (amount) => acceptAnswer('dose', { amount, amountPer: 'enhet', amountQuote: '100 µg (4000 IE)' }, page, 'd').am;
  assert.deepEqual([d(100), d(4000)], [100, 100]);
  const p = prod({ s: 'a', n: 'Omega 3 650mg (120 stk)', cnt: 120, dd: 120 });
  applyEnrich([p], { [p.u]: { am: 990, per: 'enhet', v: VERSION } });
  assert.equal(p.at, undefined);
});

test('rettet pakningsstørrelse gir ikke falskt prisfall-varsel', () => {
  const a = prod({ s: 'a', n: '2 x 90 kapsler', cnt: 90, v: [{ ...v(167), id: 'x' }] });
  assert.equal(findDrops([a], [{ ...a, cnt: 180 }], null).length, 0);
  assert.equal(findDrops([{ ...a, v: [{ ...v(400), id: 'x' }] }], [{ ...a, cnt: 180 }], null).length, 1);
});

test('styrke: enhet velges automatisk, og megadoser av D-vitamin rangeres ikke', () => {
  assert.equal(bestUnit('vitaminer', ['magnesium']), 'gMg');
  assert.equal(bestUnit('vitaminer', ['magnesium', 'd']), 'doser');
  assert.deepEqual(unitsFor('vitaminer', ['d']), ['mgD', 'doser', 'stk']);
  assert.deepEqual(unitsFor('vitaminer', []), ['doser', 'stk']);
  assert.equal(perUnit(90, prod({ s: 'a', n: 'O', at: { o3: 45000 } }), 'gO3'), 2);
  assert.equal(amountPerPackage(prod({ s: 'a', n: 'D', sc: 'd', cnt: 100, at: { d: 5000 } }), 'mgD'), 5);
  assert.equal(amountPerPackage(prod({ s: 'a', n: 'D', sc: 'd', cnt: 100, at: { d: 20000 } }), 'mgD'), null);
});

test('innhold som strider mot styrken i navnet, brukes ikke', () => {
  const d = dosing({ name: 'Magnesiumcitrat 125 mg 100 kapsler', text: 'Gir 250 mg elementært magnesium per kapsel' }, 100, 'magnesium');
  assert.equal(d.at?.mg, undefined);
});

test('kurven krever ekte dagsdose og hopper over varer for barn og eldre', () => {
  const [n] = needsFor(['omega3'], null);
  const o = (x) => prod({ s: 'a', n: 'O', cnt: 90, dd: 90, ...x });
  assert.equal(n.filter(o({ ad: { o3: 500 } })), true);
  assert.equal(n.filter(o({ ad: { o3: 100 } })), false);
  assert.equal(n.filter(o({})), false);
  assert.equal(n.filter(o({ ad: { o3: 500 }, q: 'feil' })), false);
  for (const [x, t] of [['Multivitamin 56+ D3++', '50+'], ['Life Multiman 55+', '50+'], ['Dunderpulver Barnevitamin 60 doser', 'barn'], ['Magnesium 90 kapsler', null]]) assert.equal(targetGroup(x), t);
});

test('alle butikker i bruk har leveringstid', () => {
  for (const id of SHOP_IDS.filter((x) => x !== 'xxl')) assert.ok(SHOPS[id].deliveryDays?.[0] <= SHOPS[id].deliveryDays?.[1], id);
});

test('ukesmelding: én gang per uke, fra mandag morgen', () => {
  assert.equal(weekId(new Date('2026-12-27T12:00:00Z')), '2026-12-21');
  assert.equal(isDue({}, new Date('2026-12-27T12:00:00Z')), false); // søndag
  assert.equal(isDue({}, new Date('2026-12-28T04:30:00Z')), false); // mandag 05:30 i Oslo
  assert.equal(isDue({}, new Date('2026-12-28T08:30:00Z')), true);
  assert.equal(isDue({ weekly: '2026-12-28' }, new Date('2026-12-28T12:30:00Z')), false);
  assert.equal(isDue({ weekly: '2026-12-21' }, new Date('2026-12-29T00:30:00Z')), true); // tirsdag
});

test('ukesmelding: råd ut fra prisloggen', () => {
  assert.equal(verdict({ days: 5, vsMean: -0.3, level: null }).act, 'ukjent');
  const p = prod({ s: 'bodylab', n: 'Kreatin', c: 'kreatin', sc: 'monohydrat', g: 1000, v: [v(200)] });
  const hist = (now) => ({ start: '2026-11-01', series: { [`${p.k}|200`]: { c: [[0, 300], [50, now]], l: 56 } } });
  const run = (now) => weeklyReport(needsFor(['kreatin'], null), [{ ...p, v: [{ ...v(now), id: '200' }] }], hist(now), {}, { today: '2026-12-27' });
  assert.equal(run(200).verdict.act, 'kjøp');
  assert.equal(run(400).verdict.act, 'vent');
  assert.equal(run(300).verdict.act, 'normal');
  assert.equal(run(200).chosen.best.orders[0].shop, 'bodylab');
});

test('B-kompleks, sportstape og homøopati er ikke multivitamin', () => {
  assert.equal(classify({ name: 'Daily Vitamin B Complex 100 kapsler', shopCategory: 'Vitaminer' }).sub, 'b');
  assert.equal(classify({ name: 'Daily Vitamin 90 kapsler', shopCategory: 'Vitaminer' }).sub, 'multi');
  for (const n of ['Coach Tape, allround, 38 mm', 'Helios økologisk allround 100 g']) assert.notEqual(classify({ name: n, shopCategory: 'Vitaminer' })?.sub, 'multi');
});

test('urimelig billig styrke fjernes', () => {
  const p = prod({ s: 'bodylab', n: 'Omega', cnt: 120, dd: 120, at: { o3: 118800 }, ad: { o3: 990 }, v: [v(169)] });
  checkProducts([p], null);
  assert.deepEqual([p.at.o3, p.ad.o3], [undefined, undefined]);
});

test('dose på flere kapsler forveksles ikke med én kapsel', () => {
  assert.equal(parseCount('Ultimate Omega-3, 90 kapsler, 35 % 1000mg').count, 90);
  assert.equal(parseCount('Omega 3-6-9 120 kapsler').count, 120);
  const self = '444 mg magnesium per kapsel for effektiv dekning. Ingredienser per 2 kapsler | Magnesium | 444 mg |';
  assert.equal(perUnitFrom(self, 'magnesium'), 222);
  assert.equal(perUnitFrom('Næringsinnhold Per servering (2 kapsler) | Magnesium | 444 mg | 118 %', 'magnesium'), 222);
  assert.equal(perUnitFrom('Innhold: | 1 kapsel | RI % * | Magnesium (citrat, oxid) | 803 mg | | - hvorav elementært magnesium | 250 mg | 67 |', 'magnesium'), 250);
  const table = 'Inneholder | 2 kapsler | 3 kapsler | Omega-3 fettsyrer | 800 mg | 1200 mg | hvorav EPA | 400 mg | 600 mg | hvorav DHA | 300 mg | 450 mg |';
  assert.equal(perUnitFrom(table, 'omega3'), 350);
  assert.equal(perUnitFrom(table.replaceAll(' | ', '\n|\n'), 'omega3'), 350);
  assert.equal(perUnitFrom('Innhold\n|\nper kapsel |\nper 3 kapsler |\n-hvorav EPA |\n160 mg |\n480 mg |\n-hvorav DHA |\n100 mg |\n300 mg |', 'omega3'), 260);
  assert.equal(acceptAnswer('dose', { amount: 700, amountPer: 'enhet', amountQuote: 'EPA | 400 mg | DHA 300 mg' }, table, 'omega3').am, 350);
});

test('ulik styrke for samme vare: siden går foran AI, og uenige AI-tall fjernes', () => {
  const o = (s, u, x = {}) => prod({ s, n: 'O', cnt: 90, dd: 45, mk: 'vitaminer:x|omega|90stk', at: { o3: u * 90 }, ad: { o3: u * 2 }, ...x });
  const a = [o('a', 350), o('b', 700), o('c', 525, { atFrom: 'ai' }), o('d', 700, { atFrom: 'ai' })];
  settleStrength(a);
  assert.deepEqual(a.map((p) => p.at.o3), [31500, 31500, undefined, 31500]);
  assert.equal(a[1].ad.o3, 700);
  const b = [o('a', 525, { atFrom: 'ai' }), o('b', 350, { atFrom: 'ai' })];
  settleStrength(b);
  assert.deepEqual(b.map((p) => p.at.o3), [undefined, undefined]);
});

test('omega-3: tabell hos én butikk går foran prosenten i navnet hos de andre', () => {
  const o = (s, n, cnt, u) => prod({ s, n, b: 'Star Nutrition', cnt, dd: cnt, at: { o3: u * cnt }, ad: { o3: u } });
  const l = [o('a', 'Ultimate Omega-3, 90 kapsler, 35 % 1000mg', 90, 260), o('b', 'Star Nutrition | Ultimate Omega-3 35% 1000mg | 90 kapsler', 90, 350), o('c', '3 x Ultimate Omega-3 35% 1000 mg, 90 kapsler', 270, 350)];
  rekey(l);
  fillFromOthers(l);
  assert.deepEqual(l.map((p) => [p.at.o3 / p.cnt, p.ad.o3, p.atFrom]), [[260, 260, undefined], [260, 260, 'match'], [260, 260, 'match']]);
  const alene = [o('b', 'Omega-3 35% 1000mg', 90, 350)];
  rekey(alene);
  fillFromOthers(alene);
  assert.deepEqual([alene[0].at.o3, alene[0].atFrom], [31500, 'navn']);
});

test('pulver: voksendosen går foran barnedosene', () => {
  const t = 'Anbefalt døgndose Småbarn 1-3 år: ¼ ts (<1 g) Barn 3-11 år: ½ ts (1,5 g) Ungdom 11-18 år: 1 strøken ts (3 g) Voksne fra 18 år: 1 toppet ts (4 g).';
  assert.equal(amountPerDay(t, 'g'), 4);
  assert.equal(amountPerDay('Dosering: 1 måleskje (ca. 5 g) daglig', 'g'), 5);
});
