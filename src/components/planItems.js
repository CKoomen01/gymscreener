import { flavorOk } from '../../core/rank.js';
import { FLAVOR_GROUPS } from '../../core/normalize.js';

// Smaksgrupper som kan velges for proteinpulver
export const PROTEIN_FLAVORS = FLAVOR_GROUPS.map(([n]) => n).filter((n) => n !== 'Brus / godteri' && n !== 'Sitrus');

// Varene i handleplanen: dagsbehov i behovets enhet (deles av forsiden og fanen «Billigst per periode»)
export const PLAN_ITEMS = [
  { id: 'kreatin', label: 'Kreatin', sub: '5 g om dagen', cat: 'kreatin', subs: [], unit: 'kgActive', perDay: 0.005, show: '5' },
  { id: 'protein', label: 'Proteinpulver', sub: '30 g protein om dagen', cat: 'protein', subs: [], unit: 'kgProtein', perDay: 0.03, show: '30' },
  { id: 'multi', label: 'Multivitamin', sub: '1 dagsdose', cat: 'vitaminer', subs: ['multi'], unit: 'doser', perDay: 1, show: '1' },
  { id: 'omega3', label: 'Omega-3', sub: '1 dagsdose', cat: 'vitaminer', subs: ['omega3'], unit: 'doser', perDay: 1, show: '1' },
  { id: 'd', label: 'D-vitamin', sub: '1 dagsdose', cat: 'vitaminer', subs: ['d'], unit: 'doser', perDay: 1, show: '1' },
  { id: 'magnesium', label: 'Magnesium', sub: '1 dagsdose', cat: 'vitaminer', subs: ['magnesium'], unit: 'doser', perDay: 1, show: '1' },
];
export const DEFAULT_PICKS = ['kreatin', 'multi', 'omega3', 'd'];
// Dagsdose i gram som kan endres (kreatin og protein)
export const DEFAULT_DOSES = { kreatin: 5, protein: 30 };
export const doseOf = (i, doses) => (i.id in DEFAULT_DOSES ? Number(doses?.[i.id]) || DEFAULT_DOSES[i.id] : null);

// flavors: smaksgrupper for proteinpulver (tom = alle smaker)
export function needsFor(picked, doses, flavors = []) {
  return PLAN_ITEMS.filter((i) => picked.includes(i.id)).map((i) => ({
    id: i.id,
    label: i.label,
    unit: i.unit,
    perDay: doseOf(i, doses) ? doseOf(i, doses) / 1000 : i.perDay,
    filter: (p, v) => p.c === i.cat && (!i.subs.length || i.subs.includes(p.sc)) && !p.sd && !(i.cat === 'vitaminer' && p.tg) && (i.id !== 'protein' || !flavors.length || !v || flavorOk(v, { groups: flavors })),
  }));
}
