// Ukentlig e-post om den faste kurven: pris nå, kjøp eller vent, og hvor den kjøpes. Kjøres etter hvert skann, sendes mandag.
// Kurven er standardvarene på «Billigst per periode». Kan endres med variabelen WEEKLY_PICKS (f.eks. kreatin,protein,d).
//   node scripts/weekly.mjs [--test] [--dry-run]
import { writeFile } from 'node:fs/promises';
import { SHOPS } from '../core/shops.js';
import { staleShops } from '../core/health.js';
import { isDue, weeklyReport, weekId } from '../core/weekly.js';
import { needsFor, DEFAULT_PICKS, PLAN_ITEMS } from '../src/components/planItems.js';
import { saleCalendar, saleTip } from '../core/calendar.js';
import { esc, kr, mailReady, readJson, sendMail, SITE } from './lib.mjs';

const TEST = process.argv.includes('--test');
const DRY = process.argv.includes('--dry-run');
const STATE = process.env.STATE_FILE || '.alert/state.json';
const COLOR = { kjøp: '#1a7f37', vent: '#9a6700', normal: '#1f2328', ukjent: '#57606a' };
const mnd = (m) => (m === 1 ? '1 måned' : `${m} måneder`);
const days = (id) => (SHOPS[id]?.deliveryDays ? `levering ${SHOPS[id].deliveryDays.join('–')} virkedager` : '');

async function main() {
  const state = (await readJson(STATE)) || {};
  if (!TEST && !DRY && !isDue(state)) return console.log('Ukesmelding: ikke tid for den nå.');
  const data = await readJson('public/data/products.json');
  const history = await readJson('public/data/history.json');
  if (!data?.products?.length || !history?.series) return console.log('Ukesmelding: mangler data.');
  const known = new Set(PLAN_ITEMS.map((i) => i.id));
  const wanted = (process.env.WEEKLY_PICKS || '').split(',').map((x) => x.trim()).filter((x) => known.has(x));
  const old = staleShops(data.shops);
  const promos = Object.fromEntries(Object.entries(data.shops).map(([id, s]) => [id, s.promos]));
  const r = weeklyReport(needsFor(wanted.length ? wanted : DEFAULT_PICKS, null), data.products.filter((p) => !old.has(p.s)), history, promos);
  const best = r.chosen?.best;
  if (!best) return console.log('Ukesmelding: fant ingen komplett kurv.');

  const names = r.items.map((i) => i.label).join(', ');
  const head = { kjøp: 'kjøp nå', vent: 'vent hvis du kan', normal: 'normal pris', ukjent: 'ukens pris' }[r.verdict.act];
  const subject = `${TEST ? '[TEST] ' : ''}Gymscreener: kurven din, ${head} (${kr(r.chosen.perMonth)} per måned)`;
  // Pleier butikken å ha salg om noen dager, sies det fra
  const cal = saleCalendar(history);
  const orders = best.orders.map((o) => ({
    tip: saleTip(cal?.shops.find((s) => s.shop === o.shop)),
    title: `${SHOPS[o.shop].name}: ${o.shippingEstimated ? 'ca. ' : ''}${kr(o.total)}`,
    sub: [o.shipping ? `frakt ${o.shippingEstimated ? 'ca. ' : ''}${kr(o.shipping)}` : 'gratis frakt', days(o.shop), o.discount?.code && `med koden ${o.discount.code}`].filter(Boolean).join(', '),
    items: o.items.map((it) => ({ text: `${it.qty} × ${it.prod.b && !it.prod.n.toLowerCase().includes(it.prod.b.toLowerCase()) ? `${it.prod.b} ` : ''}${it.prod.n}`, url: it.v.u || it.prod.u })),
  }));
  const other = r.plans.filter((p) => p.best).map((p) => `${mnd(p.months)}: ${kr(p.perMonth)} per måned (${kr(p.best.total)} totalt)`);
  const missing = r.missing.length ? `Uten ${r.missing.join(', ')}: fant ingen på lager med kjent innhold.` : '';
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:600px;color:#1f2328">
${TEST ? '<p><b>Dette er en test av ukesmeldingen.</b> Tallene er ekte.</p>' : ''}
<p style="font-size:20px;font-weight:600;margin:0 0 4px;color:${COLOR[r.verdict.act]}">${esc(r.verdict.text)}</p>
<p style="margin:0 0 14px">${esc(names)} for ${mnd(r.months)} koster <b>${best.estimatedShipping ? 'ca. ' : ''}${kr(best.total)}</b> med frakt, altså ${kr(r.chosen.perMonth)} per måned.${r.basket?.days ? ` Snittet de siste ${r.basket.days} dagene er ${kr(r.basket.mean)} per måned uten rabattkoder.` : ''}</p>
${missing ? `<p style="color:#9a6700">${esc(missing)}</p>` : ''}
${orders.map((o) => `<div style="border:1px solid #d0d7de;border-radius:8px;padding:12px 14px;margin:0 0 12px"><div style="font-weight:600">${esc(o.title)}</div><div style="color:#57606a;font-size:13px;margin-bottom:6px">${esc(o.sub)}</div>${o.tip ? `<div style="color:#9a6700;font-size:13px;margin-bottom:6px">${esc(o.tip)}</div>` : ''}<ul style="margin:0;padding-left:18px">${o.items.map((i) => `<li><a href="${esc(i.url)}">${esc(i.text)}</a></li>`).join('')}</ul></div>`).join('')}
<p style="font-weight:600;margin:16px 0 4px">Vare for vare</p>
<ul style="margin:0;padding-left:18px">${r.items.map((i) => `<li><b>${esc(i.label)}:</b> <span style="color:${COLOR[i.verdict.act]}">${esc(i.verdict.text)}</span></li>`).join('')}</ul>
<p style="font-weight:600;margin:16px 0 4px">Hvis du kjøper for en annen periode</p>
<ul style="margin:0;padding-left:18px">${other.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
<p style="font-size:14px"><a href="${SITE}#periode">Åpne «Billigst per periode»</a></p></div>`;
  const text = [r.verdict.text, `${names} for ${mnd(r.months)}: ${kr(best.total)} med frakt (${kr(r.chosen.perMonth)} per måned).`, missing, ...orders.map((o) => `${o.title} (${o.sub})\n${o.tip ? `  ${o.tip}\n` : ''}${o.items.map((i) => `  ${i.text}\n  ${i.url}`).join('\n')}`), r.items.map((i) => `${i.label}: ${i.verdict.text}`).join('\n'), other.join('\n'), SITE].filter(Boolean).join('\n\n');
  if (DRY) return console.log(`Emne: ${subject}\n\n${text}`);
  if (!mailReady()) return console.log('Ukesmelding: e-post er ikke satt opp.');
  await sendMail(subject, html, text);
  console.log('Ukesmelding sendt.');
  if (!TEST) await writeFile(STATE, JSON.stringify({ ...state, weekly: weekId() }));
}

main().catch((e) => {
  console.error(`Ukesmeldingen feilet: ${e.message}`);
  process.exit(1);
});
