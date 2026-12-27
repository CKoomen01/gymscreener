// Kobler samme produkt på tvers av butikker med strekkoden (EAN), i tillegg til merke + navn + størrelse.
// To produkter med samme strekkode og omtrent samme størrelse får samme matchnøkkel.

import { targetGroup } from './dosing.js';
import { matchKey, noBrand, normBrand } from './normalize.js';

const plain = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9æøå]+/g, ' ').trim();

// Noen butikker oppgir ikke merke (Tights) eller bare forhandleren (Flexfit). Merket står da først i navnet,
// og kjennes igjen fra merkene de andre butikkene oppgir. Etterpå regnes koblingsnøkkelen ut på nytt.
export function rekey(products) {
  const count = new Map();
  for (const p of products) {
    if (noBrand(p.b)) continue;
    const k = plain(p.b);
    const e = count.get(k) || count.set(k, { b: p.b, n: 0 }).get(k);
    e.n++;
  }
  const known = [...count].filter(([k, e]) => e.n >= 2 && k.length >= 2).sort((a, b) => b[0].length - a[0].length);
  const short = new Map(); // «BodyFuel» for «Bodyfuel Nutrition» o.l.
  for (const [k, e] of known) {
    const s = normBrand(e.b, '');
    if (s && s.length >= 3 && !short.has(s)) short.set(s, e.b);
  }
  let found = 0;
  for (const p of products) {
    if (noBrand(p.b)) {
      const n = plain(p.n).replace(/^\d+ x /, '');
      const starts = (k) => n === k || n.startsWith(`${k} `);
      const hit = known.find(([k]) => starts(k))?.[1].b || [...short].find(([k]) => starts(k))?.[1] || null;
      if (hit) found++;
      if (hit || p.b) p.b = hit;
    }
    if (p.c === 'vitaminer') p.tg = targetGroup(p.n);
    const flavors = p.v.map((v) => v.f);
    p.mk = `${p.c}:${matchKey(p.b, p.n, flavors, p.g, p.g ? null : p.cnt)}${p.g || p.cnt ? '' : `?${p.k}`}`;
  }
  return found;
}

const size = (p) => p.g || p.cnt || null;
const near = (a, b) => !a || !b || Math.abs(a - b) / Math.max(a, b) <= 0.1;

export function unifyKeys(products) {
  const parent = new Map();
  const find = (k) => {
    while (parent.has(k) && parent.get(k) !== k) k = parent.get(k);
    return k;
  };
  const byEan = new Map();
  for (const p of products) {
    if (p.bd) continue;
    for (const v of p.v || []) if (v.e) (byEan.get(v.e) || byEan.set(v.e, []).get(v.e)).push(p);
  }
  // Nøkkelen som finnes i flest butikker, vinner
  const shops = new Map();
  for (const p of products) (shops.get(p.mk) || shops.set(p.mk, new Set()).get(p.mk)).add(p.s);
  let linked = 0;
  for (const list of byEan.values()) {
    // En kode som butikken bruker på mange ulike varer, er ikke til å stole på
    if (new Set(list.map((p) => p.s)).size < 2 || new Set(list.map((p) => p.mk)).size > 6) continue;
    const first = list[0];
    for (const p of list.slice(1)) {
      if (p.c !== first.c || !near(size(p), size(first))) continue;
      const a = find(first.mk);
      const b = find(p.mk);
      if (a === b) continue;
      const [keep, drop] = (shops.get(a)?.size || 0) >= (shops.get(b)?.size || 0) ? [a, b] : [b, a];
      parent.set(drop, keep);
      linked++;
    }
  }
  if (linked) for (const p of products) p.mk = find(p.mk);
  return linked;
}
