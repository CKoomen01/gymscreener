// Tilbudskalender: finner når hver butikk har salg, ut fra prisloggen.
// En vare er på salg en dag når prisen er minst 10 % under det den vanligvis koster i butikken.
import { dateOf, dayIndex, osloDate } from './history.js';

const DROP = 0.9;
const MIN_SERIES = 15; // så mange varer må butikken ha i loggen for at andelen skal bety noe
const MIN_DAYS = 14;
const LIFT = 0.1; // salg = minst 10 prosentpoeng flere nedsatte varer enn vanlig
const DAYS = ['mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag', 'søndag'];
const sorted = (a) => [...a].sort((x, y) => x - y);
const quant = (a, q) => sorted(a)[Math.floor(q * (a.length - 1))];
const weekday = (date) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

// Andel nedsatte varer per dag og butikk: { butikk: { share: [andel|null per dag], cut: typisk avslag } }
export function saleShares(history, today = osloDate(), windowDays = 365) {
  const end = dayIndex(history.start, today);
  const from = Math.max(0, end - windowDays + 1);
  const shops = {};
  for (const [key, s] of Object.entries(history.series)) {
    if (!s.c.length) continue;
    const shop = key.slice(0, key.indexOf(':'));
    const a = Math.max(from, s.c[0][0]);
    const b = Math.min(s.l, end);
    if (b - a + 1 < MIN_DAYS) continue;
    const prices = [];
    let j = 0;
    for (let d = a; d <= b; d++) {
      while (j + 1 < s.c.length && s.c[j + 1][0] <= d) j++;
      prices.push(s.c[j][1]);
    }
    // Vanlig pris: nivået varen har ligget på eller over minst en femdel av dagene
    const usual = quant(prices, 0.8);
    const o = (shops[shop] ||= { on: new Array(end - from + 1).fill(0), all: new Array(end - from + 1).fill(0), cuts: [], n: 0 });
    o.n++;
    prices.forEach((p, i) => {
      o.all[a - from + i]++;
      if (p <= usual * DROP) {
        o.on[a - from + i]++;
        if (i === 0 || prices[i - 1] !== p) o.cuts.push(1 - p / usual);
      }
    });
  }
  return {
    from,
    end,
    shops: Object.fromEntries(
      Object.entries(shops)
        .filter(([, o]) => o.n >= MIN_SERIES)
        .map(([id, o]) => [id, { n: o.n, cut: o.cuts.length ? quant(o.cuts, 0.5) : null, share: o.all.map((n, i) => (n >= MIN_SERIES ? o.on[i] / n : null)) }])
    ),
  };
}

// Sammenhengende perioder der klart flere varer enn vanlig er nedsatt
export function campaigns(share) {
  const known = share.filter((x) => x !== null);
  if (known.length < MIN_DAYS) return { base: null, list: [] };
  const base = quant(known, 0.25);
  const list = [];
  let cur = null;
  share.forEach((x, i) => {
    const on = x !== null && x - base >= LIFT;
    if (on && !cur) cur = { a: i, b: i, peak: x };
    else if (on) Object.assign(cur, { b: i, peak: Math.max(cur.peak, x) });
    else if (cur && (x !== null || i - cur.b > 2)) {
      list.push(cur);
      cur = null;
    }
  });
  if (cur) list.push(cur);
  return { base, list };
}

// Ukedager med salg som kommer igjen: andelen hopper opp mot dagene rundt i minst 3 av de siste 5 ukene
export function weekPattern(share, startDate) {
  const first = weekday(startDate);
  const hits = [];
  for (let w = 0; w < 7; w++) {
    const occ = [];
    for (let i = share.length - 1; i >= 0 && occ.length < 5; i--) {
      if ((first + i) % 7 !== w || share[i] === null) continue;
      const around = share.slice(Math.max(0, i - 3), i + 4).filter((x) => x !== null);
      // De siste dagene mangler dagene etter, og kan ikke vurderes ennå
      if (i + 2 > share.length - 1 || around.length < 5) continue;
      occ.push(share[i] - quant(around, 0.5) >= LIFT);
    }
    const n = occ.filter(Boolean).length;
    if (occ.length >= 4 && n >= 3) hits.push({ w, n, of: occ.length });
  }
  return hits.length && hits.length <= 3 ? { days: hits.map((h) => h.w), n: Math.min(...hits.map((h) => h.n)), of: Math.min(...hits.map((h) => h.of)) } : null;
}

const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
export const dayNames = (ds) => {
  const n = ds.map((d) => DAYS[d]);
  return n.length < 2 ? n[0] : `${n.slice(0, -1).join(', ')} og ${n[n.length - 1]}`;
};

/**
 * Alt siden trenger per butikk:
 * { shop, share, cut, base, list: [{ from, to, peak, days }], now, pattern, next, yearAgo }
 * next: neste dag salget ventes, bare når loggen viser et mønster.
 */
export function saleCalendar(history, today = osloDate()) {
  if (!history?.series) return null;
  const s = saleShares(history, today);
  const start = dateOf(history, s.from);
  const out = Object.entries(s.shops).map(([shop, o]) => {
    const { base, list } = campaigns(o.share);
    const last = o.share.length - 1;
    const runs = list.map((c) => ({ from: addDays(start, c.a), to: addDays(start, c.b), peak: c.peak, days: c.b - c.a + 1, open: c.b >= last - 1 }));
    const now = runs.find((r) => r.open) || null;
    const pattern = weekPattern(o.share, start);
    let next = null;
    if (pattern) {
      const wd = weekday(today);
      const ahead = Math.min(...pattern.days.map((d) => (d - wd + 7) % 7 || 7));
      if (!pattern.days.includes(wd)) next = addDays(today, ahead);
    }
    // Salg på samme tid i fjor (de neste 30 dagene), når loggen er gammel nok
    const y0 = addDays(today, -365);
    const yearAgo = runs.find((r) => r.from >= y0 && r.from <= addDays(y0, 30)) || null;
    return { shop, ...o, base, list: runs, now, pattern, next, yearAgo };
  });
  return { start, today, days: s.end - s.from + 1, shops: out.sort((a, b) => !!b.now - !!a.now || !!b.pattern - !!a.pattern || b.list.length - a.list.length) };
}

// Kort råd for én butikk, eller null når det ikke er noe å si
export function saleTip(c) {
  if (!c) return null;
  if (c.next) {
    const d = c.pattern.days;
    return `Har ofte salg ${dayNames(d)} (${c.pattern.n} av de siste ${c.pattern.of} ukene). Kan lønne seg å vente.`;
  }
  return null;
}
