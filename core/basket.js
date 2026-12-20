// Kurvpris bakover i tid: hva den billigste bestillingen for en periode ville kostet en gitt dag,
// regnet ut fra prishistorikken (laveste pris per smak per dag).
import { seriesKey, dayIndex } from './history.js';
import { planPeriods } from './pricing.js';

// Produktene slik de så ut dag `day`: bare smaker med kjent pris den dagen.
// Medlemspriser logges ikke, så vanlig pris brukes. Utsolgte smaker tas bort der lagerstatus er logget.
export function productsOnDay(products, history, day) {
  const out = [];
  for (const prod of products) {
    const vs = [];
    for (const v of prod.v) {
      const s = history.series[seriesKey(prod.liveOf || prod.k, v.id)];
      if (!s || !s.c.length || day < s.c[0][0] || day > s.l) continue;
      // Lagerstatus logges fra 20.12.2026. Dager før loggen startet får den første kjente statusen,
      // så grafen ikke viser et falskt prishopp den dagen loggen begynte (utsolgte varer var med før).
      if (s.s?.length) {
        let k = 0;
        while (k + 1 < s.s.length && s.s[k + 1][0] <= day) k++;
        if (!s.s[k][1]) continue;
      }
      let j = 0;
      while (j + 1 < s.c.length && s.c[j + 1][0] <= day) j++;
      vs.push({ ...v, p: s.c[j][1], mp: null, lp: null, st: true });
    }
    if (vs.length) out.push({ ...prod, v: vs });
  }
  return out;
}

// Dagene som skal regnes ut (hver dag, eller annenhver når historikken er lang)
export function basketDays(history, today, maxDays = 365, points = 60) {
  const end = dayIndex(history.start, today);
  const start = Math.max(0, end - maxDays + 1);
  // Maks ca. 60 punkter, så utregningen holder seg rask når loggen blir et år lang
  const step = Math.max(1, Math.ceil((end - start + 1) / points));
  const days = [];
  for (let d = end; d >= start; d -= step) days.unshift(d);
  return days;
}

// Pris per måned for hver periode én dag. Rabattkoder tas ikke med bakover i tid (de logges ikke).
export function planOnDay(needs, products, history, day, settings, opts = {}) {
  const prods = productsOnDay(products, history, day);
  // Lettere søk bakover i tid (3 butikker per tilskudd, uten deling), så grafen regnes raskt i nettleseren
  const plan = planPeriods(needs, prods, settings, {}, { perNeed: 3, split: false, polish: 2, ...opts });
  return Object.fromEntries(plan.map((p) => [p.months, p.best ? p.perMonth : null]));
}

// Indeks der første dag med verdi = 100
export function toIndex(values) {
  const first = values.find((v) => v !== null && v > 0);
  return values.map((v) => (v === null || !first ? null : (v / first) * 100));
}

// Varekost per måned for ett tilskudd alene én dag (uten frakt, så frakttrinn ikke gir hopp).
// Opptil to butikker, som for kurven.
export function itemOnDay(need, products, history, day, settings) {
  const prods = productsOnDay(products, history, day);
  const plan = planPeriods([need], prods, settings, {}, { maxShops: 2 });
  return Object.fromEntries(
    plan.map((p) => [p.months, p.best ? p.best.orders.reduce((s, o) => s + o.items.reduce((t, it) => t + it.price * it.qty, 0), 0) / (p.days / 30.44) : null])
  );
}
