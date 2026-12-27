// Ukentlig råd om den faste kurven: hva den koster nå mot tidligere, og om det lønner seg å vente.
import { basketDays, itemOnDay, planOnDay } from './basket.js';
import { osloDate, statsFromPrices } from './history.js';
import { planPeriods } from './pricing.js';

export const MIN_DAYS = 14;

// Mandagen i uken (YYYY-MM-DD, norsk tid). Brukes til å sende én gang per uke.
export function weekId(now = new Date()) {
  const d = new Date(`${osloDate(now)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

// Sendes med første skann mandag etter kl. 6. Svikter det, prøves det igjen tirsdag og onsdag.
export function isDue(state, now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Oslo', hour: '2-digit', hourCycle: 'h23' }).format(now));
  const day = new Date(`${osloDate(now)}T00:00:00Z`).getUTCDay();
  return [1, 2, 3].includes(day) && (day > 1 || hour >= 6) && state?.weekly !== weekId(now);
}

// st: statistikk der `vsMean` er avstand til snittet (negativ = billigere)
export function verdict(st) {
  if (!st || st.days < MIN_DAYS) return { act: 'ukjent', text: 'For lite prishistorikk til å gi et råd ennå.' };
  const pct = Math.round(Math.abs(st.vsMean) * 100);
  if (st.vsMean <= -0.03 && st.level === 'billig') return { act: 'kjøp', text: `Kjøp nå. Prisen er ${pct} % under snittet${st.isLowest ? ' og den laveste i loggen' : ''}.` };
  if (st.vsMean >= 0.05) return { act: 'vent', text: `Vent hvis du kan. Prisen er ${pct} % over snittet.` };
  return { act: 'normal', text: 'Normal pris. Kjøp når du trenger det, det er lite å spare på å vente.' };
}

const stats = (vals) => {
  const v = vals.filter((x) => x !== null);
  return v.length ? statsFromPrices(v, v[v.length - 1]) : null;
};

// Rådet bygger på kjøp for `months` måneder. Tidligere dager regnes likt som i dag (uten koder), så tallene kan sammenlignes.
export function weeklyReport(needs, products, history, promos, { months = 3, settings = {}, today = osloDate() } = {}) {
  const plans = planPeriods(needs, products, settings, promos, { maxShops: 3 });
  const pre = products.filter((p) => needs.some((n) => n.filter(p)));
  const days = basketDays(history, today, 180, 400);
  const basket = stats(days.map((d) => planOnDay(needs, pre, history, d, settings, { maxShops: 3 })[months]));
  const items = needs.map((n) => {
    const own = pre.filter((p) => n.filter(p));
    const st = stats(days.map((d) => itemOnDay(n, own, history, d, settings)[months]));
    return { id: n.id, label: n.label, st, verdict: verdict(st) };
  });
  return { months, plans, chosen: plans.find((p) => p.months === months), basket, verdict: verdict(basket), items, missing: plans[0]?.result.missing || [] };
}
