import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dosing, unitsPerDay, targetGroup } from '../core/dosing.js';
import { classify, parseCount } from '../core/normalize.js';

const d = (text, count, sub, name = '') => dosing({ name, text }, count, sub);

test('døgndose i ulike formuleringer', () => {
  assert.equal(unitsPerDay('Anbefalt døgndose voksen: 2 tabletter'), 2);
  assert.equal(unitsPerDay('Anbefalt døgndose\n1 kapsel\nInnhold per anbefalt døgndose'), 1);
  assert.equal(unitsPerDay('Ta 1 kapsel daglig sammen med vann.'), 1);
  assert.equal(unitsPerDay('3 kapsler daglig gir deg full døgndose.'), 3);
  assert.equal(unitsPerDay('Innhold per daglig dose (2 kapsler): Fiskeolje 2000 mg'), 2);
  assert.equal(unitsPerDay('Kilde til tre ingredienser 1 porsjon = 3 tabletter.'), 3);
  assert.equal(unitsPerDay('velge å ta 1 – 3 kapsler per dag'), 1);
  assert.equal(unitsPerDay('Anbefalt døgndose bør ikke overskrides.'), null);
});

test('dagsdoser fra «porsjoner» og «dagers forbruk» når døgndose mangler', () => {
  assert.equal(d('60 kapsler | 30 porsjoner', 60, 'd').dd, 30);
  assert.equal(d('Pakningen holder i hele 110 dager og gir 50 µg vitamin D per kapsel.', 110, 'd').dd, 110);
});

test('EPA+DHA per dag: tabell per døgndose, per kapsel og andel i navnet', () => {
  const helsekost = 'Anbefalt døgndose\n2 kapsler\nInnhold per daglig dose (2 kapsler):\nFiskeolje – 2000 mg\n– herav EPA (eikosapentaensyre) 360 mg\n– herav DHA (dokosaheksaensyre) 240 mg';
  assert.deepEqual(d(helsekost, 120, 'omega3').ad, { o3: 600 });
  assert.equal(d(helsekost, 120, 'omega3').dd, 60);
  // Helsepåstand («inntak på 250 mg EPA og DHA») skal ikke leses som innhold
  const delta = 'Effekten oppnås med et daglig inntak på minst 250 mg EPA og DHA. Hver kapsel inneholder 300 mg EPA og 200 mg DHA. Du kan ta 1 – 3 kapsler per dag.';
  assert.equal(d(delta, 80, 'omega3').ad.o3, 500);
  assert.equal(d('Ta 2 kapsler daglig.', 90, 'omega3', 'Ultimate Omega-3 35% 1000mg').ad.o3, 700);
});

test('D-vitamin og magnesium per dag, også tall foran stoffet og IE', () => {
  assert.equal(d('Anbefalt døgndose: 1 kapsel daglig. Næringsinnhold per kapsel: Vitamin D3: 40 µg', 90, 'd').ad.d, 40);
  assert.equal(d('Ta 1 kapsel daglig.', 110, 'd', 'Vitamin D3 Vegan 2000 IE 110 kapsler').ad.d, 50);
  assert.equal(d('Med Magnesium Duo får du 125 mg magnesium per kapsel. Ta 2 kapsler daglig.', 100, 'magnesium').ad.mg, 250);
  // Tallet foran «Vitamin D» hører til vitamin A i tabellen
  const tbl = 'Per 2 kapsler / 4 kapsler Vitamin A: 125 µg / 250 µg Vitamin D: 8 µg / 16 µg. Ta 2 kapsler daglig.';
  assert.equal(d(tbl, 120, 'omega3').ad.d, 8);
  // Magnesiumstearat (tilsetning) er ikke magnesiuminnhold
  assert.equal(d('Ingredienser: magnesiumstearat 5 mg. Ta 1 tablett daglig.', 60, 'magnesium').ad, null);
});

test('antall i pakken og klassifisering av vitaminer', () => {
  assert.equal(parseCount('Omega 3 650mg (120 stk)').count, 120);
  assert.equal(parseCount('BodyFuel Vitamin D3 90x40mcg').count, 90);
  assert.equal(parseCount('Balance Magnesium og Vitamin B6 Gummies 60 stk').count, 60);
  assert.equal(parseCount('MgZB Ultra I ZMA I 120 Tablets').count, 120);
  assert.equal(classify({ name: 'Now folsyre med vitamin B12 800 mcg 250 tabs', shopCategory: '' })?.sub, 'b');
  assert.equal(classify({ name: 'Vitamin D3 90 kapsler', shopCategory: '' })?.sub, 'd');
  assert.equal(classify({ name: 'Multi Zink 25 mg 110 kapsler', shopCategory: '' })?.sub, 'sink');
  assert.equal(targetGroup('Mezina multivitamin 50+ 180 tabletter'), '50+');
  assert.equal(targetGroup('Opti-Women Multivitamin 60 kapsler'), 'kvinner');
  assert.equal(targetGroup('Viterna Basic Multivitamin 60 kapsler'), null);
});
