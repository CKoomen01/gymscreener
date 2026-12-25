// Prishistorikk: egen logg per produkt + smak, lagret som prisendringer per dag.
// Format: { start: 'YYYY-MM-DD', series: { '<produktnøkkel>|<variant-id>': { c: [[dag, pris], ...], l: sisteDag } } }
// dag = antall dager siden `start`. En pris gjelder fra sin dag til neste endring (eller til sisteDag).

export const WINDOW_DAYS = 180; // «siste 6 måneder»
export const MIN_DAYS_FOR_BADGE = 14;

const DAY = 86400000;

// Dato i norsk tid, slik at «dagen» følger kalenderen i Norge
export function osloDate(d = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo' }).format(d);
}

export function dayIndex(start, date) {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY);
}

export function seriesKey(prodKey, variantId) {
  return `${prodKey}|${variantId}`;
}

// Legger dagens priser inn i historikken. Laveste pris samme dag vinner.
export function addSnapshot(history, products, date = osloDate()) {
  const h = history && history.series ? history : { start: date, series: {} };
  const d = dayIndex(h.start, date);
  for (const p of products) {
    for (const v of p.v || []) {
      if (!(v.p > 0)) continue;
      const key = seriesKey(p.liveOf || p.k, v.id);
      const s = (h.series[key] ||= { c: [], l: d });
      const last = s.c[s.c.length - 1];
      if (last && last[0] === d) last[1] = Math.min(last[1], v.p);
      else if (!last || last[1] !== v.p) s.c.push([d, v.p]);
      s.l = d;
      // Lagerstatus som endringsliste: [[dag, 1 = på lager / 0 = utsolgt], ...]
      const st = v.st ? 1 : 0;
      const ls = (s.s ||= [])[s.s.length - 1];
      if (ls && ls[0] === d) ls[1] = Math.max(ls[1], st);
      else if (!ls || ls[1] !== st) s.s.push([d, st]);
    }
  }
  return h;
}

// Fjerner punkter eldre enn vinduet (beholder siste punkt før grensen, siden det gjelder inn i vinduet)
// og serier som ikke er sett på lenge.
// Loggen beholdes i 12 måneder (kurvprisen per periode bruker hele året), selv om merkene bruker 6.
export function prune(history, date = osloDate(), keepDays = 385) {
  const today = dayIndex(history.start, date);
  const cutoff = today - keepDays;
  for (const [k, s] of Object.entries(history.series)) {
    if (s.l < cutoff) {
      delete history.series[k];
      continue;
    }
    let i = 0;
    while (i + 1 < s.c.length && s.c[i + 1][0] <= cutoff) i++;
    if (i > 0) s.c = s.c.slice(i);
    if (s.s?.length) {
      let j = 0;
      while (j + 1 < s.s.length && s.s[j + 1][0] <= cutoff) j++;
      if (j > 0) s.s = s.s.slice(j);
    }
  }
  return history;
}

// Daglige priser i vinduet: [{ day, price }]
export function dailyPrices(history, key, date = osloDate(), windowDays = WINDOW_DAYS) {
  const s = history?.series?.[key];
  if (!s || !s.c.length) return [];
  const today = dayIndex(history.start, date);
  const from = Math.max(today - windowDays + 1, s.c[0][0]);
  const to = Math.min(s.l, today);
  const out = [];
  let j = 0;
  for (let d = from; d <= to; d++) {
    while (j + 1 < s.c.length && s.c[j + 1][0] <= d) j++;
    if (s.c[j][0] <= d) out.push({ day: d, price: s.c[j][1] });
  }
  return out;
}

// Snitt, spenn, kvartiler og nivå (billig/normal/dyr) for daglige priser mot en nåpris
export function statsFromPrices(prices, current) {
  const n = prices.length;
  if (!n || !(current > 0)) return null;
  const mean = prices.reduce((a, b) => a + b, 0) / n;
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const sorted = [...prices].sort((a, b) => a - b);
  const q = (f) => sorted[Math.min(n - 1, Math.floor(f * (n - 1)))];
  const p25 = q(0.25);
  const p75 = q(0.75);
  let level = null;
  if (n >= MIN_DAYS_FOR_BADGE && max > min) {
    if (current <= p25 && current < mean) level = 'billig';
    else if (current >= p75 && current > mean) level = 'dyr';
    else level = 'normal';
  }
  return {
    days: n,
    mean,
    min,
    max,
    p25,
    p75,
    level,
    vsMean: (current - mean) / mean, // negativ = under snittet
    isLowest: current <= min,
  };
}

// Statistikk for en nåpris mot historikken. Nåprisen telles med som dagens verdi.
export function priceStats(history, key, current, date = osloDate()) {
  const pts = dailyPrices(history, key, date);
  const st = statsFromPrices(pts.map((p) => p.price), current);
  if (!st) return null;
  return {
    ...st,
    points: pts,
    startDate: dateOf(history, pts[0].day),
  };
}

// Dato (YYYY-MM-DD) for en dagindeks i historikken
export function dateOf(history, day) {
  return new Date(Date.parse(`${history.start}T00:00:00Z`) + day * DAY).toISOString().slice(0, 10);
}

// Er tilbudet ekte? Sammenligner butikkens oppgitte førpris med prisen varen faktisk har hatt i loggen.
//   'ekte'  = varen kostet vanligvis klart mer enn nå
//   'falsk' = varen koster omtrent det den pleier, tross «førprisen»
//   null    = for lite historikk til å si noe
export function saleCheck(stats, price, listPrice) {
  if (!stats?.points || !(listPrice > price) || stats.days < MIN_DAYS_FOR_BADGE) return null;
  const sorted = stats.points.map((p) => p.price).sort((a, b) => a - b);
  const usual = sorted[Math.floor(sorted.length / 2)];
  const claimed = 1 - price / listPrice;
  const real = 1 - price / usual;
  const seen = stats.max >= listPrice * 0.97; // har førprisen vært brukt i perioden?
  if (real >= 0.05) return { kind: 'ekte', usual, real, claimed, seen };
  return { kind: 'falsk', usual, real: Math.max(0, real), claimed, seen };
}
