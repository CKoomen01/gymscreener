// Kurvpris bakover i tid: hva den billigste bestillingen for en periode ville kostet en gitt dag,
// regnet ut fra prishistorikken (laveste pris per smak per dag).
import { seriesKey, dayIndex } from './history.js';
import { planPeriods } from './pricing.js';

// Produktene slik de så ut dag `day`: bare smaker med kjent pris den dagen.
// Lagerstatus og medlemspriser logges ikke, så alle smaker med pris regnes som på lager, til vanlig pris.
export function productsOnDay(products, history, day) {
  const out = [];
  for (const prod of products) {
    const vs = [];
    for (const v of prod.v) {
      const s = history.series[seriesKey(prod.liveOf || prod.k, v.id)];
      if (!s || !s.c.length || day < s.c[0][0] || day > s.l) continue;
      let j = 0;
      while (j + 1 < s.c.length && s.c[j + 1][0] <= day) j++;
      vs.push({ ...v, p: s.c[j][1], mp: null, lp: null, st: true });
    }
    if (vs.length) out.push({ ...prod, v: vs });
  }
  return out;
}

// Dagene som skal regnes ut (hver dag, eller annenhver når historikken er lang)
export function basketDays(history, today, maxDays = 365) {
  const end = dayIndex(history.start, today);
  const start = Math.max(0, end - maxDays + 1);
  const step = end - start > 180 ? 3 : end - start > 90 ? 2 : 1;
  const days = [];
  for (let d = end; d >= start; d -= step) days.unshift(d);
  return days;
}

// Pris per måned for hver periode én dag. Rabattkoder tas ikke med bakover i tid (de logges ikke).
export function planOnDay(needs, products, history, day, settings, opts = {}) {
  const prods = productsOnDay(products, history, day);
  const plan = planPeriods(needs, prods, settings, {}, opts);
  return Object.fromEntries(plan.map((p) => [p.months, p.best ? p.perMonth : null]));
}

// Indeks der første dag med verdi = 100
export function toIndex(values) {
  const first = values.find((v) => v !== null && v > 0);
  return values.map((v) => (v === null || !first ? null : (v / first) * 100));
}

// Varekost per måned for ett tilskudd alene én dag (uten frakt, så frakttrinn ikke gir hopp)
export function itemOnDay(need, products, history, day, settings) {
  const prods = productsOnDay(products, history, day);
  const plan = planPeriods([need], prods, settings, {}, { maxShops: 1 });
  return Object.fromEntries(
    plan.map((p) => [p.months, p.best ? p.best.orders.reduce((s, o) => s + o.items.reduce((t, it) => t + it.price * it.qty, 0), 0) / (p.days / 30.44) : null])
  );
}
