// Egne varsler (målpris, laveste pris hittil, påfyll) og varsel når en butikk svikter. Kjøres etter hvert skann.
// Listen ligger i GitHub-secreten WATCHLIST (kopieres fra «Mine varsler» på siden).
// Loggene i Actions er offentlige, så produktnavn fra listen skrives aldri ut her.
//   node scripts/watch.mjs [--test] [--dry-run]
import { writeFile } from 'node:fs/promises';
import { SHOPS } from '../core/shops.js';
import { UNIT_LABEL } from '../core/pricing.js';
import { checkHealth, staleShops } from '../core/health.js';
import { dueAlerts, evaluate, parseWatches } from '../core/watch.js';
import { esc, kr, mailReady, readJson, sendMail, SITE } from './lib.mjs';

const TEST = process.argv.includes('--test');
const DRY = process.argv.includes('--dry-run');
const STATE = process.env.STATE_FILE || '.alert/state.json';
const wrap = (body) => `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:600px;color:#1f2328">${body}<p style="font-size:14px"><a href="${SITE}">Åpne Gymscreener</a></p></div>`;
const shopName = (id) => SHOPS[id]?.name || id;
const price = (w, m) => (w.u === 'pakke' ? kr(m) : `${m < 100 ? m.toFixed(2).replace('.', ',') : Math.round(m)} ${UNIT_LABEL[w.u] || 'kr'}`);

function why({ w, r }) {
  if (w.t === 'maal') return `Under målet ditt på ${price(w, w.max)}`;
  if (w.t === 'lavest') return `Laveste pris på ${r.stats.days} dager med prislogg`;
  if (r.left < 0) return 'Etter planen er du tom nå';
  return `${r.left === 0 ? 'Tomt i dag' : `Tomt om ${r.left} ${r.left === 1 ? 'dag' : 'dager'}`}${r.stage === 'godpris' ? ', og prisen er lavere enn vanlig' : ''}`;
}

async function run(subject, html, text) {
  if (DRY || !mailReady()) {
    console.log(DRY ? '(dry-run: ingen e-post sendt)' : 'E-post er ikke satt opp.');
    return false;
  }
  await sendMail(`${TEST ? '[TEST] ' : ''}Gymscreener: ${subject}`, html, text);
  return true;
}

async function main() {
  const data = await readJson('public/data/products.json');
  if (!data?.products?.length) return;
  const history = await readJson('public/data/history.json');
  const state = (await readJson(STATE)) || {};

  // Butikker som svikter
  const h = checkHealth(data.shops, state.shops || {});
  console.log(`Butikksjekk: ${h.problems.length} nye problemer, ${h.recovered.length} i orden igjen.`);
  let healthOk = true;
  if ((h.problems.length || h.recovered.length) && !TEST) {
    const lines = [...h.problems.map((p) => `${shopName(p.shop)}: ${p.text}`), ...h.recovered.map((id) => `${shopName(id)}: i orden igjen.`)];
    const names = [...h.problems.map((p) => p.shop), ...h.recovered].map(shopName).join(', ');
    healthOk = await run(
      `${h.problems.length ? 'butikk uten ferske priser' : 'butikk i orden igjen'} (${names})`,
      wrap(`<p>Status for butikkskannet har endret seg:</p><ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul><p>Gamle priser er merket på siden og holdes unna topplister og handlekurv.</p>`),
      `${lines.join('\n')}\n\n${SITE}`
    );
  }
  if (healthOk || DRY) state.shops = h.state;

  // Egne varsler
  const watches = parseWatches(process.env.WATCHLIST || '[]');
  const old = staleShops(data.shops);
  const products = data.products.filter((p) => !old.has(p.s));
  const { due, state: next } = dueAlerts(watches, products, history, state.watches || {});
  const list = TEST ? watches.map((w) => ({ w, r: evaluate(w, products, history) })) : due;
  console.log(`Egne varsler: ${watches.length} i listen, ${due.length} slår til nå.`);
  let watchOk = true;
  if (list.length || (TEST && !watches.length)) {
    const row = (x) => {
      const b = x.r.best;
      const reason = x.r.hit ? why(x) : 'Slår ikke til ennå';
      if (!b) return { html: `<li>${esc(x.w.n)}: ingen på lager nå</li>`, text: `${x.w.n}: ingen på lager nå` };
      const url = b.v.u || b.prod.u;
      return {
        html: `<div style="border:1px solid #d0d7de;border-radius:8px;padding:12px 14px;margin:0 0 12px"><div style="color:#57606a;font-size:13px">${esc(x.w.n)}: ${esc(reason)}</div><div style="font-size:16px;font-weight:600"><a href="${esc(url)}">${esc(b.prod.n)}</a></div><div>${esc(shopName(b.prod.s))}${b.v.f ? ` · ${esc(b.v.f)}` : ''} · <b>${kr(b.v.p)}</b>${x.w.u !== 'pakke' ? ` (${esc(price(x.w, b.metric))})` : ''}</div></div>`,
        text: `${x.w.n}: ${reason}\n  ${b.prod.n} – ${shopName(b.prod.s)} – ${kr(b.v.p)}\n  ${url}`,
      };
    };
    const rows = list.map(row);
    const intro = TEST ? `<p><b>Dette er en test.</b> Listen din har ${watches.length} ${watches.length === 1 ? 'varsel' : 'varsler'}.</p>` : '';
    watchOk = await run(TEST ? 'egne varsler' : `${list.length} av varslene dine slår til`, wrap(intro + rows.map((x) => x.html).join('') + '<p style="color:#57606a;font-size:13px">Prisene er uten frakt og egne rabatter.</p>'), rows.map((x) => x.text).join('\n\n') + `\n\n${SITE}`);
  }
  // Ble e-posten ikke sendt, prøves det på nytt etter neste skann
  if (!TEST && !DRY) {
    if (watchOk) state.watches = next;
    await writeFile(STATE, JSON.stringify(state));
  }
}

main().catch((e) => {
  console.error(`Varslene feilet: ${e.message}`);
  process.exit(1);
});
