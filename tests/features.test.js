import test from 'node:test';
import assert from 'node:assert/strict';
import { readPwo, cover, fullDoses, settlePwo, acceptPwo } from '../core/pwo.js';
import { proteinQuality, unclearProtein } from '../core/protein.js';
import { saleCalendar, saleTip } from '../core/calendar.js';
import { acceptAnswer, pickTodo } from '../core/enrich.js';
import { amountPerPackage } from '../core/pricing.js';
import { addDays, afterOrder, daysLeft, stockOrder } from '../src/stock.js';

test('PWO: porsjonskolonnen brukes, ikke per 100 g eller halv dose', () => {
  const a = readPwo({ name: 'Madness PWO 30 porsjoner', text: 'Innhold:\nPer 9 g | Per 100 g\nL-Citrullin | 1 500 mg | 17 g\nBeta-Alanin | 1 500 mg | 17 g\nKoffeinsitrat | 100 mg | 1,1 g' });
  assert.deepEqual([a.n, a.caf, a.cit, a.ba], [30, 50, 1500, 1500]);
  const b = readPwo({ name: 'Unchained PWO 500 g', nutritionText: 'Innhold: |\n0,5 skje (10 g) |\n1 måleskje (20 g) |\nDRI % |\nL-citrullin-malat |\n3500 mg |\n7000 mg |\n|\nBeta-alanin |\n2000 mg |\n4000 mg |\n|\nKoffein |\n150 mg |\n300 mg |' }, { g: 500 });
  assert.deepEqual([b.n, b.caf, b.cit, b.ba], [25, 300, 4690, 4000]);
});

test('PWO: løpende tekst, og svake varer rangeres ikke', () => {
  const a = readPwo({ name: 'Ghost Legend 20 porsjoner', text: 'Hver porsjon (21,5 g) inneholder 6000 mg vegansk fermentert L-citrullin, 3200 mg beta-alanin, 2500 mg vannfri betain og 200 mg naturlig koffein. Maks 400 mg koffein per dag.' });
  assert.deepEqual([a.n, a.caf, a.cit, a.ba, cover(a)], [20, 200, 6000, 3200, 1]);
  assert.equal(fullDoses({ n: 30, caf: 150, cit: 500, ba: 1000 }), null);
  assert.equal(fullDoses({ n: 100, caf: 200, cit: 0, ba: 0 }), null);
  assert.equal(fullDoses({ n: 20, caf: 200, cit: 3000 }), null);
  assert.equal(amountPerPackage({ c: 'pwo', pw: a }, 'fullDose'), 20);
});

test('PWO: tabell hos én butikk går foran tekst hos en annen, og AI-tall må stå på siden', () => {
  const l = [
    { c: 'pwo', mk: 'pwo:x|y|500', g: 500, pw: { n: 50, caf: 150, cit: 4690, ba: 4000 } },
    { c: 'pwo', mk: 'pwo:x|y|500', g: 500, pw: { n: 25, caf: 300, cit: 4690, ba: 4000, t: 1 } },
    { c: 'pwo', mk: 'pwo:x|y|250', g: 250 },
  ];
  settlePwo(l);
  assert.deepEqual([l[0].pw.n, l[0].pw.caf, l[2].pw.n], [25, 300, 12]);
  const page = 'Koffein 200 mg og L-citrullin 6 g per dose (10 g). Beta-alanin er med.';
  const r = acceptPwo({ caffeineMg: 200, citrullineMg: 6000, betaAlanineMg: 3200, servingGrams: 10 }, page, { g: 300 });
  assert.deepEqual(r, { caf: 200, cit: 6000, n: 30 });
});

test('protein: fyll trekkes fra når mengden er kjent, ellers merkes varen', () => {
  const egg = proteinQuality({ name: 'Egg White', text: 'Ingredienser\nEggehviteprotein (78,85 %), glysin, lysin og alanin (samlet 20%), aromaer, søtstoffer' }, 82, 'blandet');
  assert.equal(egg.eff, 62);
  assert.equal(Math.round(amountPerPackage({ g: 1000, pp: 82, pf: egg }, 'kgProtein') * 100), 62);
  const whey = proteinQuality({ name: 'Whey', text: 'Ingredienser: Myseproteinkonsentrat, taurin, aroma, sukralose' }, 73, 'whey');
  assert.ok(whey.big && unclearProtein({ c: 'protein', pf: whey }));
  assert.equal(proteinQuality({ name: 'Whey', text: 'Ingredienser: Myseproteinkonsentrat, kakaopulver, aroma, smaksforsterker (glycin), sukralose' }, 73, 'whey'), null);
  const beef = proteinQuality({ name: 'Beef Protein', text: 'Beskrivelse |\n25 g |\nGlycine |\n5000 (mg) |\nLysine |\n1000 (mg) |\nValine |\n500 (mg) |\nThreonine |\n400 (mg) |' }, 92, 'blandet');
  assert.equal(beef.k, 1);
  assert.equal(amountPerPackage({ g: 500, pp: 92, pf: beef }, 'kgProtein'), null);
});

test('salgskalender finner helgesalg og sier vent, men gjetter ikke uten mønster', () => {
  const series = {};
  for (let i = 0; i < 20; i++) {
    const c = [[0, 100]];
    // 2026-11-02 er en mandag. Salg lørdag og søndag i seks uker på halvparten av varene.
    if (i % 2) for (let w = 0; w < 6; w++) c.push([w * 7 + 5, 70], [w * 7 + 7, 100]);
    series[`helsekost:${i}|1`] = { c, l: 44 };
    series[`flexfit:${i}|1`] = { c: [[0, 100]], l: 44 };
  }
  const cal = saleCalendar({ start: '2026-11-02', series }, '2026-12-16');
  const h = cal.shops.find((s) => s.shop === 'helsekost');
  assert.deepEqual(h.pattern.days, [5, 6]);
  assert.equal(h.next, '2026-12-19');
  assert.match(saleTip(h), /lørdag og søndag/);
  const f = cal.shops.find((s) => s.shop === 'flexfit');
  assert.deepEqual([f.pattern, f.next, f.list.length, saleTip(f)], [null, null, 0, null]);
});

test('hjemmelager: samler det som snart er tomt og viser hva frakten sparer', () => {
  const p = (s, id, c, x) => ({ k: `${s}:${id}`, s, n: id, c, sc: null, sd: 0, mk: `${c}:${id}|a|1`, v: [{ id: '1', f: null, fg: [], p: 200, lp: null, mp: null, st: 1 }], ...x });
  const products = [p('gymgrossisten', 'kre', 'kreatin', { sc: 'monohydrat', g: 500, ag: 500 }), p('gymgrossisten', 'pro', 'protein', { sc: 'whey', g: 1000, pp: 80 })];
  const today = '2026-12-01';
  const list = [
    { id: 'a', t: 'paafyll', n: 'Kreatin', c: 'kreatin', sc: [], u: 'kgActive', p: 'kreatin', pd: 5, d: 60, end: '2026-12-11' },
    { id: 'b', t: 'paafyll', n: 'Protein', c: 'protein', k: 'gymgrossisten:pro', mk: 'protein:pro|a|1', sc: ['whey'], u: 'pakke', d: 27, qty: 1, end: '2026-12-20' },
    { id: 'c', t: 'paafyll', n: 'Senere', c: 'kreatin', sc: [], u: 'kgActive', p: 'kreatin', pd: 5, d: 60, end: '2027-06-01' },
  ];
  const r = stockOrder(list, products, {}, {}, { within: 30, days: 30, today });
  assert.deepEqual(r.due.map((w) => w.id), ['a', 'b']);
  assert.equal(r.best.orders.length, 1);
  assert.ok(r.saved > 0);
  assert.ok(r.orderBy < '2026-12-11' && r.orderBy >= today);
  const kre = r.needs.find((n) => n.id === 'a');
  const next = afterOrder(list[0], kre, r.best.bought.a, today);
  assert.equal(next.end, addDays('2026-12-11', 100));
  assert.equal(daysLeft({ end: next.end }, today), 110);
  const same = stockOrder(list, products, {}, {}, { within: 30, days: 30, swap: false, today });
  assert.equal(same.needs.find((n) => n.id === 'b').unit, 'pk');
});

test('AI-lest PWO: fyller hull, men blander ikke ulike porsjonsstørrelser', () => {
  const p = { n: 'Test PWO 300 g', c: 'pwo', g: 300 };
  const page = 'Per dose (10 g): koffein 200 mg. Innholdet av citrullin i hver dose er hele 6000 mg, og beta-alanin er med på 3200 mg.';
  const full = acceptAnswer('pwo', { caffeineMg: 200, citrullineMg: 6000, betaAlanineMg: 3200, servingGrams: 10 }, page, null, p);
  assert.deepEqual([full.pw.n, full.pw.caf, full.pw.cit, full.pw.ba], [30, 200, 6000, 3200]);
  assert.equal(acceptAnswer('pwo', { caffeineMg: 400, citrullineMg: 9000, betaAlanineMg: 3200, servingGrams: 20 }, page + ' Maks 400 mg koffein per dag.', null, p), null);
  const l = [{ ...p, k: 'apex:1', s: 'apex', u: 'https://x', v: [{ id: '1', st: 1, p: 1 }] }, { ...p, k: 'apex:2', s: 'apex', u: 'https://x', cnt: 100, cu: 'kapsler', v: [{ id: '1', st: 1, p: 1 }] }];
  assert.deepEqual(pickTodo(l, {}, 10).map((x) => [x.p.k, x.want]), [['apex:1', 'pwo']]);
});

test('PWO: én butikk oppgir liten skje, de andre hel dose', () => {
  const full = { n: 25, caf: 300, cit: 2010, ba: 4000, t: 1 };
  const l = [
    { c: 'pwo', mk: 'pwo:swedish|butcher pre pwo workout|450', g: 425, pw: { n: 98, caf: 100, cit: 503, ba: 1000, t: 1 } },
    { c: 'pwo', mk: 'pwo:swedish|butcher pwo|450', g: 425, pw: full },
    { c: 'pwo', mk: 'pwo:swedish|grinder pwo|450', g: 425, pw: { n: 98, caf: 100, cit: 503, ba: 1000, t: 1 } },
  ];
  settlePwo(l);
  assert.deepEqual([l[0].pw.n, l[0].pw.ba, l[0].pwFrom, l[2].pw.n], [25, 4000, 'match', 98]);
  // Tabell uten citrullin fylles fra en butikk som oppgir alt
  const s = [{ c: 'pwo', mk: 'pwo:elit|savage pwo|300', g: 300, pw: { n: 25, caf: 300, ba: 3500, t: 1 } }, { c: 'pwo', mk: 'pwo:elit|savage pwo|300', g: 300, pw: { n: 25, caf: 300, cit: 2680, ba: 3500 } }];
  settlePwo(s);
  assert.equal(s[0].pw.cit, 2680);
});
