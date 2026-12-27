// Hjemmelager: hva du har igjen, når det er tomt, og én samlet bestilling av det som snart går ut.
// Lagres som «påfyll» i Mine varsler, så e-posten om påfyll virker som før.
//   { id, t: 'paafyll', n, k?, mk?, c, sc?, u, end, d: dager én påfylling varer, qty?: pakker per påfylling, p?: vare i handleplanen, pd?: dagsbruk }
import { optimizeCart } from '../core/pricing.js';
import { SHOPS } from '../core/shops.js';
import { osloDate } from '../core/history.js';
import { isWanted } from './cart.js';
import { PLAN_ITEMS, needsFor, DEFAULT_DOSES } from './components/planItems.js';

const DAY = 86400000;
export const daysLeft = (w, today = osloDate()) => Math.round((Date.parse(w.end) - Date.parse(today)) / DAY);
export const addDays = (date, n) => new Date(Date.parse(date) + n * DAY).toISOString().slice(0, 10);
export const isStock = (w) => w.t === 'paafyll' && !!w.end;

// Hvilken vare i handleplanen en bestemt vare tilsvarer («Whey 80» → proteinpulver)
export const planIdFor = (p) => PLAN_ITEMS.find((i) => i.cat === p.c && (!i.subs.length || i.subs.includes(p.sc)))?.id || null;

// Virkedager til kalenderdager, pluss én dags slingringsmonn
const shipDays = (shop) => Math.ceil(((SHOPS[shop]?.deliveryDays?.[1] || 7) * 7) / 5) + 1;

// Behovet for én vare i lageret: samme vare, eller den billigste av samme type
export function needFor(w, products, days, swap) {
  const own = w.k ? products.find((p) => (p.liveOf || p.k) === w.k) : null;
  const plan = w.p || (own ? planIdFor(own) : null);
  if (plan && (swap || !w.k)) {
    const [n] = needsFor([plan], w.pd ? { [plan]: w.pd } : null);
    // Vitaminer og annet regnes i dagsdoser
    const perDay = w.pd && !(plan in DEFAULT_DOSES) ? w.pd : n.perDay;
    return { ...n, id: w.id, label: w.n, perDay, amount: perDay * days };
  }
  if (!w.k) return null;
  const perPack = Math.max(1, (w.d || 30) / (w.qty || 1));
  const want = { k: w.k, mk: own?.mk || w.mk };
  return { id: w.id, label: w.n, unit: 'pk', perDay: 1 / perPack, amount: Math.max(1, Math.ceil(days / perPack - 0.15)), filter: (p) => isWanted(want, p) && !p.sd && !p.q };
}

/**
 * Samlet bestilling av alt som går tomt innen `within` dager, nok til `days` dager.
 * Sammenlignes med å bestille hver vare for seg, for å vise hva samlingen sparer.
 */
export function stockOrder(list, products, settings, promos, { within = 30, days = 91, swap = true, maxShops = 2, today = osloDate() } = {}) {
  const due = list.filter(isStock).filter((w) => daysLeft(w, today) <= within).sort((a, b) => a.end.localeCompare(b.end));
  const needs = due.map((w) => needFor(w, products, days, swap)).filter(Boolean);
  if (!needs.length) return { due, needs, best: null, missing: [] };
  const res = optimizeCart(needs, products, settings, promos, { maxShops, top: 1 });
  const best = res.solutions[0] || null;
  let apart = null;
  if (best) {
    const got = needs.filter((n) => best.bought[n.id] != null);
    const each = got.map((n) => optimizeCart([n], products, settings, promos, { maxShops: 1, top: 1 }).solutions[0]?.total ?? null);
    if (got.length > 1 && each.every((x) => x !== null)) apart = each.reduce((a, b) => a + b, 0);
  }
  // Siste dag å bestille: før den første varen er tom, med lengste leveringstid i bestillingen
  const slow = best ? Math.max(...best.orders.map((o) => shipDays(o.shop))) : 0;
  const first = best ? due.find((w) => best.bought[w.id] != null) : null;
  const by = first ? addDays(first.end, -slow) : null;
  return { due, needs, best, missing: res.missing, apart, saved: apart !== null ? Math.max(0, apart - best.total) : 0, orderBy: by && by < today ? today : by, late: !!by && by < today, first };
}

// Når bestillingen er gjort: hvor lenge lageret nå varer
export function afterOrder(w, need, bought, today = osloDate()) {
  const more = Math.floor(bought / need.perDay);
  return { end: addDays(daysLeft(w, today) > 0 ? w.end : today, more), d: more, ...(need.unit === 'pk' ? { qty: Math.round(bought) } : {}) };
}
