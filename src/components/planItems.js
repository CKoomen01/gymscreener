import { flavorOk } from '../../core/rank.js';
import { unclearProtein } from '../../core/protein.js';
import { FLAVOR_GROUPS } from '../../core/normalize.js';

// Smaksgrupper som kan velges for proteinpulver
export const PROTEIN_FLAVORS = FLAVOR_GROUPS.map(([n]) => n).filter((n) => n !== 'Brus / godteri' && n !== 'Sitrus');

// Varene i handleplanen, gruppert: dagsbehov i behovets enhet (deles av forsiden og «Billigst per periode»)
const g = (id, label, cat, subs, unit, perDay, sub, show, group) => ({ id, label, cat, subs, unit, perDay, sub, show, group });
const dose = '1 dagsdose';
export const PLAN_GROUPS = ['Trening', 'Vitaminer og mineraler', 'Annet'];
export const PLAN_ITEMS = [
  g('kreatin', 'Kreatin', 'kreatin', [], 'kgActive', 0.005, '5 g om dagen', '5', 'Trening'),
  g('protein', 'Proteinpulver', 'protein', [], 'kgProtein', 0.03, '30 g protein om dagen', '30', 'Trening'),
  g('pwo', 'Pre-workout', 'pwo', [], 'fullDose', 1, '1 full dose om dagen', '1', 'Trening'),
  g('eaa', 'EAA', 'aminosyrer', ['eaa'], 'kg', 0.01, '10 g om dagen', '10', 'Trening'),
  g('bcaa', 'BCAA', 'aminosyrer', ['bcaa'], 'kg', 0.005, '5 g om dagen', '5', 'Trening'),
  g('betaalanin', 'Beta-alanin', 'aminosyrer', ['betaalanin'], 'kg', 0.003, '3 g om dagen', '3', 'Trening'),
  g('citrullin', 'Citrullin', 'aminosyrer', ['citrullin'], 'kg', 0.006, '6 g om dagen', '6', 'Trening'),
  g('glutamin', 'Glutamin', 'aminosyrer', ['glutamin'], 'kg', 0.005, '5 g om dagen', '5', 'Trening'),
  g('gainer', 'Gainer', 'gainer', ['gainer'], 'kg', 0.1, '100 g om dagen', '100', 'Trening'),
  g('elektrolytter', 'Elektrolytter', 'vitaminer', ['elektrolytter'], 'doser', 1, dose, '1', 'Trening'),
  g('multi', 'Multivitamin', 'vitaminer', ['multi'], 'doser', 1, dose, '1', 'Vitaminer og mineraler'),
  g('d', 'D-vitamin', 'vitaminer', ['d'], 'doser', 1, 'minst 10 µg om dagen', '1', 'Vitaminer og mineraler'),
  g('c', 'C-vitamin', 'vitaminer', ['c'], 'doser', 1, dose, '1', 'Vitaminer og mineraler'),
  g('b', 'B-vitamin', 'vitaminer', ['b'], 'doser', 1, dose, '1', 'Vitaminer og mineraler'),
  g('omega3', 'Omega-3', 'vitaminer', ['omega3'], 'doser', 1, 'minst 250 mg EPA+DHA om dagen', '1', 'Vitaminer og mineraler'),
  g('magnesium', 'Magnesium', 'vitaminer', ['magnesium'], 'doser', 1, 'minst 100 mg om dagen', '1', 'Vitaminer og mineraler'),
  g('sink', 'Sink / ZMA', 'vitaminer', ['sink'], 'doser', 1, dose, '1', 'Vitaminer og mineraler'),
  g('jern', 'Jern', 'vitaminer', ['jern'], 'doser', 1, dose, '1', 'Vitaminer og mineraler'),
  g('kalsium', 'Kalsium', 'vitaminer', ['kalsium'], 'doser', 1, dose, '1', 'Vitaminer og mineraler'),
  g('kollagen', 'Kollagen', 'vitaminer', ['kollagen'], 'doser', 1, dose, '1', 'Annet'),
  g('barer', 'Proteinbar', 'barer', [], 'stk', 1, '1 bar om dagen', '1', 'Annet'),
];
// Minste (og høyeste) innhold per dag for at varen skal telle som en ekte dagsdose.
// Uten dette vinner de svakeste kapslene, fordi de er billigst per dag. Varer med ukjent innhold er ikke med.
export const MIN_STRENGTH = { omega3: ['o3', 250, Infinity], d: ['d', 10, 100], magnesium: ['mg', 100, 400] };
export const strongEnough = (id, p) => {
  const [k, lo, hi] = MIN_STRENGTH[id] || [];
  return !k || (p.ad?.[k] >= lo && p.ad[k] <= hi);
};
export const DEFAULT_PICKS = ['kreatin', 'multi', 'omega3', 'd'];
// Dagsdose i gram som kan endres (kreatin og protein)
export const DEFAULT_DOSES = { kreatin: 5, protein: 30, eaa: 10, bcaa: 5, betaalanin: 3, citrullin: 6, glutamin: 5, gainer: 100 };
export const doseOf = (i, doses) => (i.id in DEFAULT_DOSES ? Number(doses?.[i.id]) || DEFAULT_DOSES[i.id] : null);

// flavors: smaksgrupper for proteinpulver (tom = alle smaker)
export function needsFor(picked, doses, flavors = []) {
  return PLAN_ITEMS.filter((i) => picked.includes(i.id)).map((i) => ({
    id: i.id,
    label: i.label,
    unit: i.unit,
    perDay: doseOf(i, doses) ? doseOf(i, doses) / 1000 : i.perDay,
    filter: (p, v) => p.c === i.cat && (!i.subs.length || i.subs.includes(p.sc)) && !p.sd && !p.q && !unclearProtein(p) && strongEnough(i.id, p) && !(i.cat === 'vitaminer' && p.tg) && (i.id !== 'protein' || !flavors.length || !v || flavorOk(v, { groups: flavors })),
  }));
}
