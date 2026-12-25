// Full skann av alle butikker. Kjøres av GitHub Actions flere ganger daglig, eller lokalt:
//   node scripts/scan.mjs                 (alle butikker)
//   SHOPS=sportylab,apex node scripts/scan.mjs
// Skriver public/data/products.json. Feiler en butikk, beholdes forrige skann for den butikken.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { SHOP_IDS } from '../core/shops.js';
import { normalize } from '../core/normalize.js';
import { mapLimit, sleep } from '../core/util.js';
import { applyPrices, isFresh } from '../core/agentPrices.js';
import { unifyKeys } from '../core/match.js';
import { shopWithId, scraperFor, scanPromos } from '../scrapers/index.js';

const OUT = new URL('../public/data/products.json', import.meta.url);
const PREV_URL = process.env.PREV_DATA_URL; // forrige publiserte data (brukes i Actions)
// En butikk som henger, får ikke stoppe hele skannet: etter dette faller den tilbake til forrige skann
const SHOP_TIMEOUT_MS = 15 * 60 * 1000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 Gymscreener/1.0 (prissammenligning)';

function makeCtx(shopId, previous, crawl) {
  let requests = 0;
  let lastStatus = null;
  const statuses = {}; // HTTP-status → antall, så en blokkering kan skilles fra en endret side
  const deadline = Date.now() + SHOP_TIMEOUT_MS;
  async function req(url, opts = {}) {
    for (let attempt = 0; attempt < (opts.attempts || 3); attempt++) {
      if (Date.now() > deadline) return null; // tiden er ute: resten av kallene avsluttes raskt
      requests++;
      lastStatus = 0;
      try {
        const res = await fetch(url, {
          method: opts.method || 'GET',
          headers: { 'User-Agent': UA, 'Accept-Language': 'nb-NO,nb;q=0.9', ...(opts.headers || {}) },
          body: opts.body,
          redirect: 'follow',
          signal: AbortSignal.timeout(opts.timeoutMs || 45000),
        });
        lastStatus = res.status;
        statuses[res.status] = (statuses[res.status] || 0) + 1;
        if (res.status === 429 || res.status >= 500) {
          await sleep(4000 * (attempt + 1));
          continue;
        }
        if (!res.ok) return null;
        return await res.text();
      } catch {
        await sleep(2000 * (attempt + 1));
      }
    }
    return null;
  }
  return {
    log: (...a) => console.log(`[${shopId}]`, ...a),
    text: (url, opts) => req(url, opts),
    json: async (url, opts) => {
      const t = await req(url, { ...opts, headers: { Accept: 'application/json', ...(opts?.headers || {}) } });
      if (!t) return null;
      try {
        return JSON.parse(t);
      } catch {
        return null;
      }
    },
    get requests() {
      return requests;
    },
    // HTTP-status for siste kall (0 = ingen svar); skiller «finnes ikke» fra blokkering
    get lastStatus() {
      return lastStatus;
    },
    statuses,
    previous, // butikkens produkter fra forrige skann
    crawl, // skrapertilstand fra forrige skann (Mystore: hva som er hentet når)
  };
}

async function loadPrevious() {
  try {
    if (PREV_URL) {
      const r = await fetch(PREV_URL, { signal: AbortSignal.timeout(30000) });
      if (r.ok) return await r.json();
    }
  } catch {
    /* ingen forrige data */
  }
  try {
    return JSON.parse(await readFile(OUT, 'utf8'));
  } catch {
    return null;
  }
}

// Priser lest av agenten på brukerens PC, for butikker som avviser skannet herfra
const AGENT_URL = { tights: 'https://raw.githubusercontent.com/CKoomen01/gymscreener/tights/tights.json' };
async function agentPrices(id) {
  if (!AGENT_URL[id]) return null;
  try {
    const res = await fetch(AGENT_URL[id], { signal: AbortSignal.timeout(20000) });
    const data = res.ok ? await res.json() : null;
    return isFresh(data) ? data : null;
  } catch {
    return null;
  }
}

async function main() {
  const only = process.env.SHOPS ? process.env.SHOPS.split(',') : SHOP_IDS;
  const prev = await loadPrevious();
  const started = Date.now();
  const shops = {};
  const products = [];

  await mapLimit(only, 5, async (id) => {
    const shop = shopWithId(id);
    const prevItems = prev?.products?.filter((p) => p.s === id) || [];
    const ctx = makeCtx(id, prevItems, prev?.shops?.[id]?.crawl || null);
    const t0 = Date.now();
    let items = [];
    let error = null;
    let crawl = null;
    let kept = 0;
    try {
      let timer;
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Tidsgrense på ${SHOP_TIMEOUT_MS / 60000} min nådd`)), SHOP_TIMEOUT_MS);
      });
      const res = await Promise.race([scraperFor(id).scan(shop, ctx), timeout]).finally(() => clearTimeout(timer));
      // Skrapere kan returnere { raws, keep, crawl } når de bare rekker deler av butikken per skann
      const raws = Array.isArray(res) ? res : res.raws;
      for (const r of raws) items.push(...normalize(r));
      if (!Array.isArray(res)) {
        items.push(...res.keep);
        kept = res.keep.length;
        crawl = res.crawl;
      }
    } catch (e) {
      error = String(e?.stack || e);
    }
    let promos = null;
    try {
      promos = await scanPromos(shop, ctx);
    } catch {
      promos = null;
    }
    let status = 'ok';
    // Faller tilbake til forrige skann hvis noe gikk galt eller resultatet ser ufullstendig ut.
    // Har butikken gitt for få varer i over 3 døgn, er utvalget trolig endret: da godtas det nye resultatet.
    const prevAge = Date.now() - (Date.parse(prev?.shops?.[id]?.scannedAt) || 0);
    const tooFew = prevItems.length > 20 && items.length < prevItems.length * 0.4 && prevAge < 3 * 86400000;
    const found = items.length;
    let reason = null;
    if (error || items.length === 0 || tooFew) {
      status = prevItems.length ? 'stale' : 'error';
      const st = ctx.statuses;
      reason = error ? 'feil i skannet' : st[403] && !st[200] ? 'butikken blokkerer skannet (HTTP 403)' : found === 0 ? 'fant ingen varer' : `fant bare ${found} varer`;
      items = prevItems;
    }
    const agent = status === 'stale' ? await agentPrices(id) : null;
    if (agent) {
      items = applyPrices(shop, prevItems, agent, normalize);
      status = 'ok';
      reason = null;
      error = null;
    }
    products.push(...items);
    shops[id] = {
      status,
      count: items.length,
      error: error ? error.slice(0, 400) : null,
      reason,
      http: ctx.statuses,
      via: agent ? 'agent' : undefined,
      scannedAt: agent ? agent.at : status === 'ok' ? new Date().toISOString() : prev?.shops?.[id]?.scannedAt || null,
      promos: promos || prev?.shops?.[id]?.promos || null,
      requests: ctx.requests,
      kept,
      crawl: crawl || prev?.shops?.[id]?.crawl || null,
      seconds: Math.round((Date.now() - t0) / 1000),
    };
    console.log(`[${id}] ${status}: ${items.length} produkter, ${ctx.requests} kall, ${shops[id].seconds}s${error ? ' FEIL: ' + error.split('\n')[0] : ''}`);
  });

  // Behold butikker som ikke ble skannet denne gangen (ved SHOPS=...)
  if (prev && process.env.SHOPS) {
    for (const id of SHOP_IDS) {
      if (only.includes(id)) continue;
      products.push(...(prev.products || []).filter((p) => p.s === id));
      if (prev.shops?.[id]) shops[id] = prev.shops[id];
    }
  }

  console.log(`Koblet med strekkode: ${unifyKeys(products)} nøkler`);

  // Samme produkt har samme næringsinnhold i alle butikker: fyll inn manglende protein fra en annen butikk
  const nutrition = new Map();
  const baseKey = (p) => (p.mk ? p.mk.split('|').slice(0, 2).join('|') : null);
  for (const p of products) {
    const k = baseKey(p);
    if (!k || k.endsWith('|')) continue;
    if (p.pp && !p.ppFrom) (nutrition.get(k) || nutrition.set(k, { pp: [], pu: [] }).get(k)).pp.push(p.pp);
    if (p.pu && !p.puFrom) (nutrition.get(k) || nutrition.set(k, { pp: [], pu: [] }).get(k)).pu.push(p.pu);
  }
  const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  let filled = 0;
  for (const p of products) {
    const n = nutrition.get(baseKey(p));
    if (!n) continue;
    if (!p.pp && n.pp.length && !p.bd && ['protein', 'gainer', 'barer', 'drikke'].includes(p.c)) {
      p.pp = median(n.pp);
      p.ppFrom = 'match';
      filled++;
    }
    if (!p.pu && n.pu.length && (p.c === 'barer' || p.c === 'drikke')) {
      p.pu = median(n.pu);
      p.puFrom = 'match';
    }
  }
  console.log(`Proteininnhold fylt inn fra samme produkt i annen butikk: ${filled}`);

  await mkdir(new URL('../public/data/', import.meta.url), { recursive: true });
  const data = { generatedAt: new Date().toISOString(), seconds: Math.round((Date.now() - started) / 1000), shops, products };
  await writeFile(OUT, JSON.stringify(data));
  console.log(`Ferdig: ${products.length} produkter fra ${Object.keys(shops).length} butikker på ${data.seconds}s`);
}

main().then(() => process.exit(0)).catch((e) => {
  console.error(e);
  process.exit(1);
});
