// Prisfall-varsel etter hvert skann.
// 1) Finner varianter som har falt minst 40 % siden forrige skann (gratis, core/alerts.js).
// 2) Bare ved treff: Gemini (Google AI Studio, gratisnivå) leser produktsiden og bekrefter at prisen er ekte.
// 3) Sender e-post via Gmail (app-passord) med lenke til varen.
//
// Miljøvariabler (GitHub-secrets): GEMINI_API_KEY, GMAIL_USER, GMAIL_APP_PASSWORD, ALERT_TO
// Bruk: node scripts/alerts.mjs [--test] [--dry-run]
//   --test     lager et kunstig prisfall på en ekte vare for å teste hele kjeden (e-posten merkes [TEST])
//   --dry-run  sender ingen e-post, skriver bare ut
import { readFile, appendFile } from 'node:fs/promises';
import { findDrops, groupByProduct, linkFor, unitText, DROP_THRESHOLD, basketDrops, BASKET_THRESHOLD } from '../core/alerts.js';
import { planPeriods } from '../core/pricing.js';
import { needsFor, DEFAULT_PICKS, PLAN_ITEMS } from '../src/components/planItems.js';
import { SHOPS } from '../core/shops.js';
import { stripHtml } from '../core/util.js';
import { staleShops } from '../core/health.js';

const PREV_FILE = process.env.PREV_FILE || '.alert/prev-products.json';
const CUR_FILE = process.env.CUR_FILE || 'public/data/products.json';
const HIST_FILE = process.env.HIST_FILE || 'public/data/history.json';
const SITE = 'https://ckoomen01.github.io/gymscreener/';
const MAX_VERIFY = Number(process.env.MAX_VERIFY || 20);
// Etter så lang tid sendes resten uten AI-sjekk, så e-posten alltid går ut før Actions avbryter steget
const VERIFY_BUDGET_MS = 5 * 60 * 1000;
const GEMINI_TIMEOUT_MS = 40000;
const FETCH_GAP_MS = 5000; // høflig mot butikkene (Mystore krever 5 s mellom forespørsler)
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 Gymscreener/1.0 (prissammenligning)';
const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta';
// Raske, rimelige modeller først. Første som finnes på nøkkelen brukes; ved kvotebrudd prøves neste.
const PREFERRED_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-flash-latest', 'gemini-3.5-flash-lite', 'gemini-3-flash-preview', 'gemini-2.5-flash', 'gemini-flash-lite-latest', 'gemini-2.5-flash-lite'];

const args = new Set(process.argv.slice(2));
const TEST = args.has('--test');
const DRY = args.has('--dry-run');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kr = (n) => `${Math.round(n).toLocaleString('nb-NO')} kr`;
const pct = (d) => `${Math.round(d * 100)} %`;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

const summaryLines = [];
function log(line = '') {
  console.log(line);
  summaryLines.push(line);
}

// ---------- Produktsiden ----------
async function pageText(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'nb-NO,nb;q=0.9' }, signal: ctrl.signal, redirect: 'follow' });
    if (!res.ok) return { error: `HTTP ${res.status}` };
    const html = await res.text();
    const ld = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1].trim()).join('\n').slice(0, 5000);
    const metas = [...html.matchAll(/<meta[^>]+(?:price|availability)[^>]*>/gi)].map((m) => m[0]).join('\n').slice(0, 1500);
    const body = html.replace(/<(header|nav|footer)[\s\S]*?<\/\1>/gi, ' ');
    const text = stripHtml(body).slice(0, 9000);
    return { text: [ld && `JSON-LD:\n${ld}`, metas && `META:\n${metas}`, `SIDETEKST:\n${text}`].filter(Boolean).join('\n\n') };
  } catch (e) {
    return { error: e.name === 'AbortError' ? 'tidsavbrudd' : e.message };
  } finally {
    clearTimeout(t);
  }
}

// ---------- Gemini ----------
let models = null;
async function geminiModels(key) {
  if (models) return models;
  try {
    const res = await fetch(`${GEMINI_API}/models?pageSize=1000`, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(20000) });
    if (res.ok) {
      const names = new Set(((await res.json()).models || []).map((m) => m.name.replace(/^models\//, '')));
      const avail = PREFERRED_MODELS.filter((m) => names.has(m));
      if (avail.length) return (models = avail);
    }
  } catch { /* faller tilbake til listen */ }
  return (models = PREFERRED_MODELS);
}

const VERDICT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    status: { type: 'STRING', enum: ['bekreftet', 'avvist', 'uklart'] },
    pagePrice: { type: 'NUMBER', nullable: true },
    reason: { type: 'STRING' },
  },
  required: ['status', 'reason'],
};

function prompt(d, page) {
  const p = d.prod;
  const size = p.g ? `${p.g} g` : p.cnt ? `${p.cnt} ${p.cu || 'stk'}` : 'ukjent';
  return `Du kontrollerer et mulig prisfall for en norsk prissammenligningstjeneste for kosttilskudd.
Skanneren mener:
- Produkt: ${p.n}${p.b ? ` (merke: ${p.b})` : ''}
- Butikk: ${SHOPS[p.s]?.name || p.s}
- Smak/variant: ${d.variant.f || 'ingen/ukjent'}
- Pakningsstørrelse: ${size}
- Ny pris: ${d.price} kr (forrige pris: ${d.prevPrice} kr, fall ${pct(d.drop)})

Under er innhold fra produktsiden (${linkFor(d)}).
Avgjør om siden faktisk selger denne varen i samme pakningsstørrelse til omtrent ny pris (innenfor ±3 %).
- «bekreftet»: siden viser prisen for riktig vare og størrelse.
- «avvist»: siden viser en annen pris, eller prisen gjelder noe annet (per stk, per måned, medlemspris, abonnement, annen størrelse eller variant), eller varen er utsolgt.
- «uklart»: siden mangler prisinformasjon (f.eks. lastes med JavaScript), så du kan ikke avgjøre.
Sett pagePrice til prisen du fant på siden (null hvis ingen). Begrunn kort på norsk (maks 1 setning).

${page}`;
}

// Tallet AI-en fant på siden veier tyngst: stemmer det med ny pris (±3 %), er prisen bekreftet,
// selv om modellen ordla seg motsigende. Et klart annet tall betyr avvist.
function settle(v, price) {
  const pp = Number(v.pagePrice);
  if (pp > 0 && Math.abs(pp - price) / price <= 0.03) return { ...v, status: 'bekreftet' };
  if (pp > 0 && v.status === 'bekreftet') return { ...v, status: 'avvist', reason: `Siden viser ${pp} kr. ${v.reason}` };
  return v;
}

async function verify(d, key, deadline) {
  const page = await pageText(linkFor(d));
  if (page.error) return { status: 'uklart', reason: `Fikk ikke hentet produktsiden (${page.error}).` };
  for (const model of (await geminiModels(key)).slice(0, 4)) {
    // Google er ofte overbelastet et øyeblikk (503/nettverksfeil): prøv samme modell inntil 3 ganger
    for (let attempt = 1; attempt <= 3; attempt++) {
      if (Date.now() > deadline) return { status: 'uklart', reason: 'AI-sjekken svarte ikke i tide.' };
      let res;
      try {
        res = await fetch(`${GEMINI_API}/models/${model}:generateContent`, {
          method: 'POST',
          signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
          headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt(d, page.text) }] }],
            generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: VERDICT_SCHEMA },
          }),
        });
      } catch (e) {
        console.warn(`  ${model} (forsøk ${attempt}): ${e.message}`);
        if (e.name === 'TimeoutError') break; // modellen henger: prøv neste
        await sleep(4000 * attempt);
        continue;
      }
      if (res.status === 404) break; // modellen finnes ikke: neste modell
      if (res.status === 429 || res.status >= 500) {
        console.warn(`  ${model} (forsøk ${attempt}): HTTP ${res.status}`);
        await sleep(5000 * attempt);
        continue;
      }
      if (!res.ok) return { status: 'uklart', reason: `AI-feil (HTTP ${res.status}).` };
      try {
        const data = await res.json();
        const text = (data.candidates?.[0]?.content?.parts || []).filter((x) => x.text && !x.thought).map((x) => x.text).join('');
        const v = JSON.parse(text);
        if (!['bekreftet', 'avvist', 'uklart'].includes(v.status)) throw new Error('ugyldig svar');
        return { ...settle(v, d.price), model };
      } catch (e) {
        console.warn(`  ${model} (forsøk ${attempt}): ${e.message}`);
      }
    }
  }
  return { status: 'uklart', reason: 'AI-sjekken var ikke tilgjengelig (kvote eller feil).' };
}

// ---------- E-post ----------
function itemHtml(d) {
  const p = d.prod;
  const shop = SHOPS[p.s]?.name || p.s;
  const unit = unitText(d);
  const flavors = d.flavors?.length ? d.flavors.slice(0, 4).join(', ') + (d.flavors.length > 4 ? ` +${d.flavors.length - 4}` : '') : '';
  const ok = d.verdict.status === 'bekreftet';
  const badge = ok
    ? `<span style="color:#1a7f37">✅ Bekreftet på produktsiden</span>`
    : d.verdict.status === 'avvist'
      ? `<span style="color:#cf222e">❌ Avvist av AI: ${esc(d.verdict.reason)}</span>`
      : `<span style="color:#9a6700">⚠️ Ikke bekreftet: ${esc(d.verdict.reason)}</span>`;
  return `<div style="border:1px solid #d0d7de;border-radius:8px;padding:12px 14px;margin:0 0 12px">
  <div style="font-size:16px;font-weight:600"><a href="${esc(linkFor(d))}" style="color:#0969da;text-decoration:none">${esc(p.n)}</a></div>
  <div style="color:#57606a;margin:2px 0 8px">${esc(shop)}${flavors ? ` · ${esc(flavors)}` : ''}</div>
  <div style="font-size:18px"><b>${kr(d.price)}</b> <s style="color:#57606a">${kr(d.prevPrice)}</s> <b style="color:#cf222e">−${pct(d.drop)}</b>${unit ? ` <span style="color:#57606a;font-size:14px">(${esc(unit)})</span>` : ''}</div>
  ${p.sd ? '<div style="color:#9a6700;margin-top:4px">Merk: kort holdbarhet</div>' : ''}
  ${d.sizeChanged ? '<div style="color:#9a6700;margin-top:4px">Merk: pakningsstørrelsen er endret, fallet er regnet per gram/stk</div>' : ''}
  <div style="margin-top:6px;font-size:13px">${badge}</div>
  <div style="margin-top:8px"><a href="${esc(linkFor(d))}" style="background:#1f883d;color:#fff;padding:6px 12px;border-radius:6px;text-decoration:none;font-size:14px">Gå til varen</a></div>
</div>`;
}

function itemText(d) {
  const p = d.prod;
  return `${p.n} – ${SHOPS[p.s]?.name || p.s}${d.flavors?.length ? ` (${d.flavors.join(', ')})` : ''}
  ${kr(d.price)} (før ${kr(d.prevPrice)}, −${pct(d.drop)})${p.sd ? ' – kort holdbarhet' : ''}
  ${d.verdict.status === 'bekreftet' ? 'Bekreftet på produktsiden' : `Ikke bekreftet: ${d.verdict.reason}`}
  ${linkFor(d)}`;
}

async function sendMail(items) {
  const { GMAIL_USER, GMAIL_APP_PASSWORD, ALERT_TO } = process.env;
  const n = items.length;
  const subject = `${TEST ? '[TEST] ' : ''}Gymscreener: ${n} ${n === 1 ? 'vare' : 'varer'} ned ${Math.round(DROP_THRESHOLD * 100)} % eller mer`;
  const intro = TEST
    ? '<p><b>Dette er en test.</b> Prisfallet under er kunstig laget for å sjekke at varselet virker. Prisen og lenken er ekte.</p>'
    : `<p>Disse varene har falt minst ${Math.round(DROP_THRESHOLD * 100)} % i pris siden forrige skann:</p>`;
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:600px;color:#1f2328">
${intro}
${items.map(itemHtml).join('\n')}
<p style="color:#57606a;font-size:13px">Sjekk gjerne frakt og rabattkoder i <a href="${SITE}">Gymscreener</a> før du kjøper.</p>
</div>`;
  const text = `${TEST ? 'TEST – kunstig prisfall.\n\n' : ''}${items.map(itemText).join('\n\n')}\n\n${SITE}`;
  if (DRY || !GMAIL_USER || !GMAIL_APP_PASSWORD || !ALERT_TO) {
    log(DRY ? '(dry-run: ingen e-post sendt)' : 'E-post er ikke satt opp (mangler GMAIL_USER, GMAIL_APP_PASSWORD eller ALERT_TO).');
    console.log(`\nEmne: ${subject}\n\n${text}`);
    return false;
  }
  const { default: nodemailer } = await import('nodemailer');
  const tx = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD } });
  await tx.sendMail({ from: `Gymscreener <${GMAIL_USER}>`, to: ALERT_TO, subject, text, html });
  log(`E-post sendt med ${n} ${n === 1 ? 'vare' : 'varer'}.`);
  return true;
}

// ---------- Kurvvarsel ----------
// Standardkurven fra «Billigst per periode» pluss protein (kan overstyres med BASKET_PICKS=kreatin,protein,...).
// Sjekker hver kombinasjon av varene (5 varer = 31 kombinasjoner) og hver periode (1, 3, 6, 12 mnd).
const subsets = (arr) => {
  const out = [];
  for (let m = 1; m < 1 << arr.length; m++) out.push(arr.filter((_, i) => m & (1 << i)));
  return out.sort((a, b) => b.length - a.length);
};
async function basketAlert(prevProducts, products) {
  const picks = process.env.BASKET_PICKS ? process.env.BASKET_PICKS.split(',').map((x) => x.trim()) : [...DEFAULT_PICKS, 'protein'];
  const label = (ids) => PLAN_ITEMS.filter((i) => ids.includes(i.id)).map((i) => i.label).join(' + ');
  const t0 = Date.now();
  const combos = [];
  for (const ids of subsets(picks)) {
    const hits = basketDrops(planPeriods, needsFor(ids, null), prevProducts, products);
    if (hits.length) combos.push({ ids, name: label(ids), hits, top: Math.max(...hits.map((h) => h.drop)) });
  }
  combos.sort((a, b) => b.top - a.top || b.ids.length - a.ids.length);
  log(`### Kurvvarsel`);
  log(`Sjekket ${subsets(picks).length} kombinasjoner av ${label(picks).toLowerCase()} på ${((Date.now() - t0) / 1000).toFixed(1)} s.`);
  log(combos.length
    ? combos.map((c) => `- ${c.name}: ${c.hits.map((h) => `${h.months} mnd ${kr(h.prev)} → ${kr(h.cur)} (−${pct(h.drop)})`).join(', ')}`).join('\n')
    : `Ingen kombinasjon har falt ${pct(BASKET_THRESHOLD)} siden forrige skann.`);
  if (!combos.length) return;
  const { GMAIL_USER, GMAIL_APP_PASSWORD, ALERT_TO } = process.env;
  const n = combos.length;
  const subject = `${TEST ? '[TEST] ' : ''}Gymscreener: ${n} ${n === 1 ? 'kombinasjon' : 'kombinasjoner'} ned opptil ${pct(combos[0].top)} siden forrige skann`;
  const orderLines = (h) => h.best.orders.map((o) => `${SHOPS[o.shop]?.name || o.shop} (${kr(o.total)}, frakt ${o.shipping ? kr(o.shipping) : 'gratis'}): ${o.items.map((it) => `${it.qty} × ${it.prod.n}`).join('; ')}`);
  // Bestillingen vises for perioden med størst fall i hver kombinasjon
  const bestHit = (c) => c.hits.reduce((a, b) => (b.drop > a.drop ? b : a));
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:600px;color:#1f2328">
<p>${TEST ? '<b>Dette er en test.</b> ' : ''}Disse kombinasjonene har falt minst ${pct(BASKET_THRESHOLD)} i pris per måned siden forrige skann:</p>
${combos.map((c) => { const b = bestHit(c); return `<div style="border:1px solid #d0d7de;border-radius:8px;padding:12px 14px;margin:0 0 12px">
  <div style="font-size:16px;font-weight:600;margin-bottom:4px">${esc(c.name)}</div>
  ${c.hits.map((h) => `<div>${h.months} ${h.months === 1 ? 'måned' : 'måneder'}: ${kr(h.cur)} per måned <s style="color:#57606a">${kr(h.prev)}</s> <b style="color:#cf222e">−${pct(h.drop)}</b></div>`).join('')}
  <div style="color:#57606a;margin:6px 0 4px">Kjøp for ${b.months} ${b.months === 1 ? 'måned' : 'måneder'}, totalt ${kr(b.total)} med frakt:</div>
  <ul style="margin:0;padding-left:18px;font-size:14px">${orderLines(b).map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
</div>`; }).join('\n')}
<p style="font-size:14px"><a href="${SITE}">Åpne «Billigst per periode»</a> for å se og justere kurven.</p>
</div>`;
  const text = combos.map((c) => { const b = bestHit(c); return `${c.name}\n${c.hits.map((h) => `  ${h.months} mnd: ${kr(h.cur)}/mnd (før ${kr(h.prev)}, −${pct(h.drop)})`).join('\n')}\n  Kjøp for ${b.months} mnd, totalt ${kr(b.total)}:\n  ${orderLines(b).join('\n  ')}`; }).join('\n\n') + `\n\n${SITE}`;
  if (DRY || !GMAIL_USER || !GMAIL_APP_PASSWORD || !ALERT_TO) {
    log(DRY ? '(dry-run: ingen kurv-e-post sendt)' : 'E-post er ikke satt opp.');
    console.log(`\nEmne: ${subject}\n\n${text}`);
    return;
  }
  const { default: nodemailer } = await import('nodemailer');
  const tx = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD } });
  await tx.sendMail({ from: `Gymscreener <${GMAIL_USER}>`, to: ALERT_TO, subject, text, html });
  log('Kurv-e-post sendt.');
}

// ---------- Hovedløp ----------
async function main() {
  if (!args.has('--basket-only')) await priceAlert();
  const cur = await readJson(CUR_FILE);
  const prev = (await readJson(PREV_FILE))?.products;
  if (!cur?.products?.length) return;
  if (TEST && args.has('--basket')) {
    // Test: lat som alt kostet dobbelt så mye ved forrige skann
    await basketAlert(cur.products.map((p) => ({ ...p, v: p.v.map((v) => ({ ...v, p: v.p * 2 })) })), cur.products);
  } else if (prev) {
    // Butikker med gamle priser holdes utenfor, som på siden
    const old = staleShops(cur.shops);
    await basketAlert(prev.filter((p) => !old.has(p.s)), cur.products.filter((p) => !old.has(p.s)));
  }
}

async function priceAlert() {
  const cur = await readJson(CUR_FILE);
  if (!cur?.products?.length) return log('Ingen nye produktdata, hopper over prisfall-sjekken.');
  const history = await readJson(HIST_FILE);
  let prevProducts = (await readJson(PREV_FILE))?.products || null;

  if (TEST) {
    // Velg en vanlig vare på lager fra en butikk med enkel side, og lat som den kostet det dobbelte før
    const pick = cur.products.find((p) => p.c === 'protein' && p.s === 'bodylab' && p.v?.some((v) => v.st && v.p > 200))
      || cur.products.find((p) => p.v?.some((v) => v.st && v.p > 100));
    const v = pick.v.find((x) => x.st && x.p > 100);
    prevProducts = [{ ...pick, v: [{ ...v, p: Math.round(v.p * 2) }] }];
    cur.products = [{ ...pick, v: [v] }];
  } else if (!prevProducts) {
    log('Fant ikke forrige skann, sammenligner bare med prishistorikken.');
  }

  const drops = groupByProduct(findDrops(prevProducts, cur.products, history));
  log(`### Prisfall-varsel${TEST ? ' (test)' : ''}`);
  log(`${drops.length} ${drops.length === 1 ? 'produkt' : 'produkter'} har falt minst ${Math.round(DROP_THRESHOLD * 100)} %.`);
  if (!drops.length) return;

  const key = process.env.GEMINI_API_KEY;
  if (!key) log('GEMINI_API_KEY mangler, så prisene sendes uten AI-sjekk.');
  const deadline = Date.now() + VERIFY_BUDGET_MS;
  for (const [i, d] of drops.entries()) {
    if (!key) d.verdict = { status: 'uklart', reason: 'AI-sjekk er ikke satt opp.' };
    else if (i >= MAX_VERIFY) d.verdict = { status: 'uklart', reason: 'For mange treff i dette skannet, ikke sjekket.' };
    else if (Date.now() > deadline) d.verdict = { status: 'uklart', reason: 'AI-sjekken svarte ikke i tide.' };
    else {
      if (i > 0) await sleep(FETCH_GAP_MS);
      d.verdict = await verify(d, key, deadline);
    }
    log(`- ${d.verdict.status.toUpperCase()}: ${d.prod.n} (${SHOPS[d.prod.s]?.name || d.prod.s}) ${kr(d.prevPrice)} → ${kr(d.price)} (−${pct(d.drop)}). ${d.verdict.reason}${d.verdict.model ? ` [${d.verdict.model}]` : ''}`);
  }

  // Avviste (AI fant en annen pris på siden) sendes ikke, så du slipper falske alarmer
  // I testmodus sendes e-posten uansett, så du ser at hele kjeden virker
  const mail = drops.filter((d) => TEST || d.verdict.status !== 'avvist').sort((a, b) => (a.verdict.status === 'bekreftet' ? 0 : 1) - (b.verdict.status === 'bekreftet' ? 0 : 1) || b.drop - a.drop);
  if (!mail.length) return log('Alle treff ble avvist av AI-sjekken, ingen e-post.');
  await sendMail(mail);
}

main()
  .catch((e) => {
    log(`Prisfall-varselet feilet: ${e.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summaryLines.join('\n') + '\n');
  });
