// Egne varsler: målpris, laveste pris hittil og påfyll. Brukes både på nettsiden («Mine varsler»)
// og i scripts/watch.mjs, som sender e-post etter hvert skann.
import { unclearProtein } from './protein.js';
import { perUnit, landedPrice, isSample, defaultUnit, DAILY, amountPerPackage } from './pricing.js';
import { priceStats, seriesKey, osloDate, dayIndex } from './history.js';

export const MIN_DAYS_LOWEST = 14; // «laveste pris hittil» krever minst så mange dager med historikk
export const REFILL_DAYS = 14; // begynn å se etter god pris så lenge før det er tomt
export const REFILL_LAST_CALL = 5; // varsle uansett pris når det er så få dager igjen

/**
 * Et varsel (lagres i nettleseren, og som GitHub-secret for e-post):
 * { id, t: 'maal'|'lavest'|'paafyll', n: visningsnavn, k?: produktnøkkel, c: kategori, sc?: [type],
 *   u: enhet, max?: målpris per enhet, end?: 'YYYY-MM-DD' (tomt) }
 */
export function matchesWatch(w, prod, mk) {
  if (isSample(prod) || prod.bd || prod.sd) return false;
  if (w.k) return prod.k === w.k || prod.liveOf === w.k || (mk && prod.mk === mk);
  return prod.c === w.c && (!w.sc?.length || w.sc.includes(prod.sc)) && !prod.tg;
}

const DAY = 86400000;
const daysTo = (end, today) => Math.round((Date.parse(end) - Date.parse(today)) / DAY);

// Billigste vare på lager som passer varselet, med pris per enhet (eller per pakke når enheten er ukjent)
export function bestFor(w, products) {
  const mk = w.k ? products.find((p) => p.k === w.k || p.liveOf === w.k)?.mk : null;
  let best = null;
  for (const prod of products) {
    if (!w.k && unclearProtein(prod)) continue;
    if (prod.old || prod.q || !matchesWatch(w, prod, mk)) continue;
    for (const v of prod.v) {
      if (!v.st || !(v.p > 0)) continue;
      const m = w.u === 'pakke' ? landedPrice(v.p, prod) : perUnit(landedPrice(v.p, prod), prod, w.u);
      if (m === null) continue;
      if (!best || m < best.metric) best = { prod, v, metric: m };
    }
  }
  return best;
}

// Om varselet slår til nå. stage skiller mellom ulike grunner, så hvert steg varsles én gang.
export function evaluate(w, products, history, today = osloDate()) {
  const best = bestFor(w, products);
  const left = w.t === 'paafyll' && w.end ? daysTo(w.end, today) : null;
  const out = { best, hit: false, stage: null, left, stats: null };
  if (!best) return out;
  const key = seriesKey(best.prod.liveOf || best.prod.k, best.v.id);
  out.stats = history ? priceStats(history, key, best.v.p, today) : null;
  if (w.t === 'maal') {
    if (w.max > 0 && best.metric <= w.max + 1e-9) Object.assign(out, { hit: true, stage: 'maal' });
  } else if (w.t === 'lavest') {
    // Laveste pris hittil: dagens pris må være lavere enn alle tidligere dager, ikke bare lik
    const t = history?.start ? dayIndex(history.start, today) : 0;
    const past = (out.stats?.points || []).filter((p) => p.day < t).map((p) => p.price);
    if (past.length >= MIN_DAYS_LOWEST && best.v.p < Math.min(...past) - 0.5) Object.assign(out, { hit: true, stage: 'lavest' });
  } else if (w.t === 'paafyll' && left !== null) {
    if (left <= REFILL_LAST_CALL) Object.assign(out, { hit: true, stage: 'snart' });
    else if (left <= REFILL_DAYS && out.stats && (out.stats.level === 'billig' || out.stats.vsMean <= -0.05)) Object.assign(out, { hit: true, stage: 'godpris' });
  }
  return out;
}

/**
 * Hvilke varsler som skal på e-post nå. state: { [id]: { stage, m } }.
 * Samme varsel sendes ikke på nytt før prisen har falt minst 3 % til, eller varselet har vært av imellom.
 */
export function dueAlerts(watches, products, history, state = {}, today = osloDate()) {
  const next = {};
  const due = [];
  for (const w of watches) {
    const r = evaluate(w, products, history, today);
    const old = state[w.id];
    if (!r.hit) {
      // Mangler varen midlertidig (utsolgt/butikksvikt), huskes forrige varsel så det ikke sendes på nytt
      if (!r.best && old) next[w.id] = old;
      continue;
    }
    const isNew = !old || old.stage !== r.stage || (w.t !== 'paafyll' && r.best.metric < old.m * 0.97);
    if (isNew) due.push({ w, r });
    next[w.id] = isNew ? { stage: r.stage, m: r.best.metric } : old;
  }
  return { due, state: next };
}

// Dagen pakken er tom, ut fra mengde og dagsforbruk (i kategoriens enhet, se DAILY)
export function refillEnd(prod, qty, perDay, from = osloDate()) {
  const unit = DAILY[prod.c]?.unit || defaultUnit(prod.c);
  // Én porsjon PWO om dagen når innholdet er for svakt eller ukjent til å regnes i fulle doser
  const a = prod.c === 'pwo' && prod.pw?.n ? prod.pw.n : amountPerPackage(prod, unit) ?? null;
  if (!a || !(perDay > 0) || !(qty > 0)) return null;
  return new Date(Date.parse(from) + Math.floor((a * qty) / perDay) * DAY).toISOString().slice(0, 10);
}

// Leser listen fra e-postkoden. Ugyldige rader hoppes over.
export function parseWatches(text) {
  try {
    const list = JSON.parse(text);
    return (Array.isArray(list) ? list : []).filter((w) => w && w.id && ['maal', 'lavest', 'paafyll'].includes(w.t) && (w.k || w.c)).slice(0, 100);
  } catch {
    return [];
  }
}
