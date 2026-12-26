// Priser en agent har lest fra listesidene til en butikk som avviser skannet fra GitHub (Tights.no).
// Agenten blar i nettleseren på brukerens PC én gang om dagen. Se docs/tights-agent.md.

import { matchKey } from './normalize.js';

export const MAX_AGE_H = 36; // eldre avlesninger regnes ikke som ferske
export const START_PATHS = ['/kategori/kosttilskudd/', '/kategori/sunnhet-helse/', '/kategori/smartmat/proteinbarer/', '/kategori/drikkevarer/proteindrikke/'];

const parseRow = (s) => {
  const [id, p, lp] = s.trim().split(';');
  return { id, p: Number(p), lp: Number(lp) || null };
};

/**
 * Kontrollerer avlesningen. input: { pages: [{ path, n, sum, last, rows: 'id;pris;førpris|…' }], names: { id: navn } }
 * n, sum og last er regnet ut av siden selv, så feil i avskriften oppdages.
 */
export function checkInput(input) {
  const errors = [];
  const items = new Map();
  const done = new Map(); // startside → { sider, siste }
  for (const pg of input?.pages || []) {
    const rows = String(pg.rows || '').split('|').filter(Boolean).map(parseRow);
    const sum = rows.reduce((s, r) => s + r.p + (r.lp || 0), 0);
    if (rows.length !== pg.n) errors.push(`${pg.path}: ${rows.length} rader, siden har ${pg.n}`);
    if (Math.abs(sum - pg.sum) > 0.5) errors.push(`${pg.path}: summen er ${sum}, siden sier ${pg.sum}`);
    if (rows.some((r) => !/^\d+$/.test(r.id) || !(r.p > 0))) errors.push(`${pg.path}: ugyldig rad`);
    for (const r of rows) items.set(r.id, r);
    const m = String(pg.path).match(/^(.*?\/)(?:page\/(\d+)\/)?$/);
    if (m) (done.get(m[1]) || done.set(m[1], { nums: new Set(), last: pg.last }).get(m[1])).nums.add(Number(m[2] || 1));
  }
  for (const start of START_PATHS) {
    const d = done.get(start);
    if (!d) errors.push(`Mangler ${start}`);
    else for (let i = 1; i <= d.last; i++) if (!d.nums.has(i)) errors.push(`Mangler ${start} side ${i}`);
  }
  return { errors, items: [...items.values()].map((r) => ({ ...r, ...(input.names?.[r.id] ? { n: input.names[r.id] } : {}) })) };
}

export const isFresh = (data, now = Date.now()) => {
  const age = now - Date.parse(data?.at || '');
  return age >= -600000 && age < MAX_AGE_H * 3600000 && data.items?.length > 0;
};

// Legger prisene inn på de kjente produktene. Varer som ikke lenger står i listene, er utsolgt eller tatt ut.
export function applyPrices(shop, prev, data, normalize) {
  const byId = new Map(data.items.map((r) => [r.id, r]));
  const known = new Set();
  // Varer lagret før koblingsnøkkelen fikk kategori foran, må få ny nøkkel for å kobles med andre butikker
  const rekey = (p) => (/^[a-z]+:/.test(p.mk || '') ? p : { ...p, mk: `${p.c}:${matchKey(p.b, p.n, p.v.map((v) => v.f), p.g, p.g ? null : p.cnt)}${p.g || p.cnt ? '' : `?${p.k}`}` });
  const out = prev.map(rekey).map((p) => {
    const id = p.k.split(':')[1];
    known.add(id);
    const r = byId.get(id);
    if (!r) return { ...p, v: p.v.map((v) => ({ ...v, st: 0 })) };
    const anyIn = p.v.some((v) => v.st);
    const lp = r.lp > r.p ? r.lp : null;
    // Listene viser én pris per vare. Lager per smak er ukjent, så forrige status beholdes.
    return { ...p, v: p.v.map((v) => ({ ...v, p: r.p, lp, st: anyIn ? v.st : 1 })) };
  });
  for (const r of data.items) {
    if (known.has(r.id) || !r.n) continue;
    const url = `${shop.url}/?p=${r.id}`;
    out.push(...normalize({
      shop: shop.id, id: r.id, url, name: r.n, brand: null, shopCategory: '', image: null, text: '', nutritionText: '', shortDate: false,
      variants: [{ id: r.id, flavor: null, size: null, price: r.p, listPrice: r.lp > r.p ? r.lp : null, inStock: true, url }],
      refresh: { kind: 'woo', id: Number(r.id), variationIds: [] },
    }));
  }
  return out;
}
