// Rangering per kategori. Rent funksjonelt, slik at det kan testes uten nettleser.
import { unitPrice, orderTotal, amountPerPackage, packagesFor, isSample } from './pricing.js';
import { SHOPS } from './shops.js';
import { unclearProtein } from './protein.js';
import { priceStats, seriesKey } from './history.js';

export function flavorOk(v, f) {
  if (f.flavor) return v.f && v.f.toLowerCase() === f.flavor.toLowerCase();
  if (f.groups?.length) {
    if (!v.f) return f.groups.includes('Ikke oppgitt');
    return v.fg.some((g) => f.groups.includes(g));
  }
  return true;
}

export function textOk(prod, q) {
  if (!q) return true;
  // Bindestrek og mellomrom skal ikke avgjøre: «whey80», «whey 80» og «whey-80» gir samme treff
  const plain = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const hay = plain(`${prod.n} ${prod.b || ''} ${SHOPS[prod.s]?.name || ''}`);
  const tight = hay.replace(/ /g, '');
  return plain(q)
    .split(' ')
    .filter(Boolean)
    .every((w) => hay.includes(w) || tight.includes(w));
}

// f: { cat, subs[], groups[], flavor, shops[], hideShort, showOut, q, unit, qty, minG, maxG, onlyCheap, sort, ship }
// ship: ta med frakt og gebyrer i enhetsprisen også når det bare kjøpes én pakke
// history: prishistorikk (valgfri). Statistikken sammenligner butikkens hyllepris (v.p) med egen historikk.
export function rankRows(products, f, settings, promos, history) {
  const rows = [];
  for (const prod of products) {
    if (prod.c !== f.cat) continue;
    if (isSample(prod)) continue;
    if (f.subs?.length && !f.subs.includes(prod.sc)) continue;
    if (f.shops?.length && !f.shops.includes(prod.s)) continue;
    if (f.hideShort && prod.sd) continue;
    if (!textOk(prod, f.q)) continue;
    if (f.pure && unclearProtein(prod)) continue;
    if (f.minG && (!prod.g || prod.g < f.minG)) continue;
    if (f.maxG && (!prod.g || prod.g > f.maxG)) continue;
    const vs = prod.v.filter((v) => (f.showOut || v.st) && flavorOk(v, f));
    if (!vs.length) continue;
    let best = null;
    for (const v of vs) {
      const up = unitPrice(v, prod.s, settings);
      if (!best || up.price < best.up.price || (up.price === best.up.price && v.st && !best.v.st)) best = { v, up };
    }
    const per = amountPerPackage(prod, f.unit);
    const qty = f.qty > 0 ? packagesFor(prod, f.unit, f.qty) : 1;
    const line = { price: best.up.price, onSale: best.up.onSale, qty: qty || 1, cat: prod.c, kg: (prod.g || 0) / 1000, name: `${prod.b || ''} ${prod.n}`, sd: prod.sd };
    const order = orderTotal(prod.s, [line], settings, promos?.[prod.s]);
    let metric = null;
    if (per) {
      if (f.ship || (f.qty > 0 && qty)) metric = order.total / ((qty || 1) * per);
      // Uten mengde: én pakke med rabattene du har krysset av for, uten frakt
      else metric = (order.total - (order.shipping || 0)) / per;
      if (f.unit === 'gProtein' && metric !== null) metric *= 100;
    }
    const stats = history ? priceStats(history, seriesKey(prod.liveOf || prod.k, best.v.id), best.v.p) : null;
    if (f.onlyCheap && (stats?.level !== 'billig' || prod.q)) continue;
    rows.push({ prod, v: best.v, up: best.up, matching: vs, metric, per, qty, order, stats });
  }
  const out = mergeSame(rows);
  // Varer med gamle priser (butikken har ikke svart på over to døgn) står etter de ferske
  // Varer feilsjekken har stoppet (p.q), står helt nederst
  // Pulver med ukjent mengde fyll kan ikke regnes om, og står etter de rene når prisen gjelder protein
  const old = (r) => (r.prod.q ? 3 : r.prod.old ? 2 : f.unit === 'kgProtein' && unclearProtein(r.prod) ? 1 : 0);
  if (f.sort === 'hist') {
    // Mest under egen snittpris først; varer uten nok historikk sist
    const score = (r) => (r.stats && r.stats.days >= 2 ? r.stats.vsMean : Infinity);
    out.sort((a, b) => old(a) - old(b) || score(a) - score(b) || (a.metric ?? Infinity) - (b.metric ?? Infinity));
  } else {
    out.sort((a, b) => old(a) - old(b) || (a.metric ?? Infinity) - (b.metric ?? Infinity) || a.up.price - b.up.price);
  }
  return out;
}

// Noen butikker har én side per smak. Samme vare til samme pris vises som én rad, med alle smakene.
function mergeSame(rows) {
  const m = new Map();
  for (const r of rows) {
    const p = r.prod;
    const key = [p.s, p.n, p.g, p.cnt, p.sd, r.up.price, r.metric].join('|');
    const first = m.get(key);
    if (first) first.matching = [...first.matching, ...r.matching];
    else m.set(key, r);
  }
  return [...m.values()];
}

// Alle smaker som finnes i en kategori, med antall produkter
export function flavorIndex(products, cat) {
  const m = new Map();
  for (const p of products) {
    if (p.c !== cat) continue;
    for (const v of p.v) if (v.f) m.set(v.f, (m.get(v.f) || 0) + 1);
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}
