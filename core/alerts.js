// Prisfall-varsel: finner varianter som har falt minst `threshold` (0.4 = 40 %) i pris siden forrige skann.
// Ren logikk uten nettverk, så den kan testes. Sjekk med AI og e-post ligger i scripts/alerts.mjs.
import { seriesKey, dayIndex, osloDate } from './history.js';

export const DROP_THRESHOLD = 0.4;
const HISTORY_FALLBACK_DAYS = 7;

// Pris per pakke justert til samme pakningsstørrelse som før (i tilfelle butikken endret størrelsen)
function sizeOf(p) {
  return p.g || p.cnt || null;
}

// Noen butikker gjenbruker varenummer på flere produkter, så produktlenken tas med i nøkkelen
const matchKey = (p, v) => `${seriesKey(p.liveOf || p.k, v.id)}|${p.u}`;

function prevIndex(products) {
  const m = new Map();
  for (const p of products || []) {
    for (const v of p.v || []) {
      if (v.p > 0) m.set(matchKey(p, v), { price: v.p, size: sizeOf(p), inStock: !!v.st });
    }
  }
  return m;
}

// Historikk-nøkler som deles av flere produkter kan ikke brukes som sammenligningsgrunnlag
function sharedKeys(products) {
  const seen = new Map();
  const shared = new Set();
  for (const p of products || []) {
    for (const v of p.v || []) {
      const k = seriesKey(p.liveOf || p.k, v.id);
      if (seen.has(k) && seen.get(k) !== p.u) shared.add(k);
      else seen.set(k, p.u);
    }
  }
  return shared;
}

// Siste kjente pris i historikken (brukes når varianten ikke fantes i forrige skann, f.eks. var utsolgt)
function lastHistoryPrice(history, key, today) {
  const s = history?.series?.[key];
  if (!s || !s.c.length || !history.start) return null;
  const t = dayIndex(history.start, today);
  if (t - s.l > HISTORY_FALLBACK_DAYS) return null;
  return s.c[s.c.length - 1][1];
}

/**
 * @returns [{ key, prod, variant, prevPrice, price, drop, source: 'skann'|'historikk', sizeChanged }]
 * sortert med største fall først. Bare varianter på lager.
 */
export function findDrops(prevProducts, products, history, { threshold = DROP_THRESHOLD, today = osloDate() } = {}) {
  const prev = prevIndex(prevProducts);
  const shared = sharedKeys(products);
  const out = [];
  for (const p of products || []) {
    for (const v of p.v || []) {
      if (!v.st || !(v.p > 0)) continue;
      const key = seriesKey(p.liveOf || p.k, v.id);
      const before = prev.get(matchKey(p, v));
      let prevPrice = null;
      let source = 'skann';
      let sizeChanged = false;
      if (before) {
        prevPrice = before.price;
        const sz = sizeOf(p);
        if (before.size && sz && before.size !== sz) {
          prevPrice = (before.price / before.size) * sz; // sammenlign per gram / per stk
          sizeChanged = true;
        }
      } else if (!shared.has(key)) {
        prevPrice = lastHistoryPrice(history, key, today);
        source = 'historikk';
      }
      if (!(prevPrice > 0)) continue;
      // Endret størrelse: både pakkeprisen og prisen per enhet må ha falt. Ellers gir en rettet eller endret
      // pakningsstørrelse («2 x 90» lest som 180 i stedet for 90) et prisfall som aldri skjedde.
      const drop = Math.min(1 - v.p / prevPrice, sizeChanged ? 1 - v.p / before.price : 1);
      if (drop + 1e-9 >= threshold) {
        out.push({ key, prod: p, variant: v, prevPrice: Math.round(prevPrice * 100) / 100, price: v.p, drop, source, sizeChanged });
      }
    }
  }
  out.sort((a, b) => b.drop - a.drop);
  return out;
}

// Ett varsel per produkt: hvis flere smaker falt likt, slås de sammen (største fall vises)
export function groupByProduct(drops) {
  const m = new Map();
  for (const d of drops) {
    const k = d.prod.liveOf || d.prod.k;
    const g = m.get(k);
    if (!g) m.set(k, { ...d, flavors: [d.variant.f].filter(Boolean) });
    else if (d.variant.f && !g.flavors.includes(d.variant.f)) g.flavors.push(d.variant.f);
  }
  return [...m.values()];
}

export function linkFor(d) {
  return d.variant.u || d.prod.u;
}

// Enhetspris til e-posten (kr/kg eller kr/stk)
export function unitText(d) {
  const p = d.prod;
  if (p.g) return `${Math.round(d.price / (p.g / 1000))} kr/kg`;
  if (p.cnt) return `${(d.price / p.cnt).toFixed(2).replace('.', ',')} kr/${p.cu || 'stk'}`;
  return null;
}

// Kurvvarsel: pris per måned for hver periode, nå mot forrige skann.
// Gir et treff for hver periode der kurven er minst `threshold` billigere enn ved forrige måling.
export const BASKET_THRESHOLD = 0.4;
export function basketDrops(planPeriods, needs, prevProducts, products, { threshold = BASKET_THRESHOLD, maxShops = 3 } = {}) {
  if (!prevProducts?.length || !needs.length) return [];
  // Bare butikker som er med i begge skannene, så en butikk som falt ut forrige gang ikke gir et falskt fall
  const inPrev = new Set(prevProducts.map((p) => p.s));
  const inCur = new Set(products.map((p) => p.s));
  const both = (list) => list.filter((p) => inPrev.has(p.s) && inCur.has(p.s));
  const prev = planPeriods(needs, both(prevProducts), {}, {}, { maxShops });
  const cur = planPeriods(needs, both(products), {}, {}, { maxShops });
  const out = [];
  for (const c of cur) {
    const p = prev.find((x) => x.months === c.months);
    if (!c.best || !p?.best) continue;
    const drop = 1 - c.perMonth / p.perMonth;
    if (drop >= threshold) out.push({ months: c.months, prev: p.perMonth, cur: c.perMonth, total: c.best.total, drop, best: c.best });
  }
  return out;
}
