// Utfylling av innhold butikkens data mangler: protein per 100 g og dagsdose, lest av AI fra produktsiden.
// Verdiene godtas bare når sitatet AI-en viser til, faktisk står på siden og inneholder tallet.

// Butikker som i robots.txt sier nei til at innholdet brukes i AI, eller som sperrer AI-roboter
export const NO_AI = new Set(['xxl', 'sportylab']);
import { nameConflict, perUnitFrom } from './dosing.js';
import { acceptPwo, isKnown, readPwo } from './pwo.js';

const RETRY_DAYS = 30;
// Økes når AI-en spørres om mer enn før, så varer den ikke fant svar på, prøves på nytt
export const VERSION = 4;
export const STRENGTH = { omega3: 'o3', d: 'd', magnesium: 'mg' };
// Troverdig innhold: per dag og per kapsel (mg EPA+DHA, µg D-vitamin, mg magnesium)
const DAY = { o3: [40, 5000], d: [1, 250], mg: [20, 800] };
const UNIT = { o3: [20, 1500], d: [1, 500], mg: [5, 500] };
const inside = (v, [lo, hi]) => v >= lo && v <= hi;

export function needsEnrich(p) {
  if (p.bd || NO_AI.has(p.s) || !p.u) return null;
  if ((p.c === 'protein' || p.c === 'gainer') && !p.pp) return 'pp';
  // Koffeintabletter og enkeltstoffer i kapsler er ikke en PWO med dose å regne på
  if (p.c === 'pwo' && !isKnown(p.pw) && !(p.cnt && /kaps|tab/.test(p.cu || ''))) return 'pwo';
  if (p.c === 'vitaminer' && (!p.dd || (STRENGTH[p.sc] && !p.at?.[STRENGTH[p.sc]]))) return 'dose';
  return null;
}

// Hva som skal slås opp nå: ukjente først, protein før vitaminer, spredt på butikkene
export function pickTodo(products, cache, { max = 160, now = Date.now(), skipShops = new Set() } = {}) {
  const byShop = new Map();
  const seen = new Set();
  // Protein først, så varene som sammenlignes på styrke, så resten. Samme vare i to butikker leses én gang.
  const inStock = (p) => p.v?.some((v) => v.st) !== false;
  for (const want of ['pp', 'pwo', 'styrke', 'dose']) {
    for (const p of products) {
      const need = needsEnrich(p);
      const kind = need === 'dose' && STRENGTH[p.sc] ? 'styrke' : need;
      if (skipShops.has(p.s) || seen.has(p.u) || (p.mk && seen.has(p.mk)) || kind !== want || !inStock(p)) continue;
      const c = cache[p.u];
      if (c && now - Date.parse(c.at) < RETRY_DAYS * 86400000 && (need !== 'dose' || c.v === VERSION)) continue;
      seen.add(p.u);
      if (p.mk) seen.add(p.mk);
      (byShop.get(p.s) || byShop.set(p.s, []).get(p.s)).push({ p, want: need });
    }
  }
  const out = [];
  for (let i = 0; out.length < max; i++) {
    const row = [...byShop.values()].map((l) => l[i]).filter(Boolean);
    if (!row.length) break;
    out.push(...row);
  }
  return out.slice(0, max);
}

const norm = (s) => String(s || '').toLowerCase().replace(/[\s|]+/g, ' ').replace(/,/g, '.').trim();
const words = { 1: 'en|ett|én|one', 2: 'to|two', 3: 'tre|three', 4: 'fire|four' };
const hasNum = (q, n) => new RegExp(`(?<![\\d.])${String(n).replace('.', '\\.')}(?:\\.0+)?(?!\\d|\\.\\d)`).test(q) || (words[n] && new RegExp(`(?<![a-zæøå])(?:${words[n]})(?![a-zæøå])`).test(q));

// answer: { proteinPer100g, proteinPerServing, servingGrams, unitsPerDay, quote, unitsInPack, packQuote, amount, amountPer, amountQuote }
export function acceptAnswer(want, answer, pageText, sub, p) {
  if (want === 'pwo') {
    // Siden leses med de samme reglene som skannet først. AI-en fyller bare hullene.
    const own = readPwo({ name: p?.n, text: pageText }, { g: p?.g, cnt: p?.cnt, unit: p?.cu });
    if (isKnown(own)) return { pw: own };
    const ai = acceptPwo(answer, pageText, p);
    if (!ai) return null;
    // Er de uenige om et tall, gjelder de trolig ulike porsjonsstørrelser. Da kan de ikke slås sammen.
    if (own && ['n', 'caf', 'cit', 'ba'].some((k) => own[k] !== undefined && ai[k] !== undefined && Math.abs(own[k] - ai[k]) > 0.1 * Math.max(own[k], ai[k]))) return null;
    const pw = { ...ai, ...(own || {}) };
    return isKnown(pw) ? { pw } : null;
  }
  if (!answer) return null;
  if (want === 'pp') {
    const q = norm(answer.quote);
    if (q.length < 5 || !norm(pageText).includes(q)) return null;
    const a = Number(answer.proteinPer100g);
    if (a > 0) return a >= 15 && a <= 98 && hasNum(q, a) ? { pp: Math.round(a * 10) / 10 } : null;
    const s = Number(answer.proteinPerServing);
    const g = Number(answer.servingGrams);
    if (!(s > 0 && g > 0) || !hasNum(q, s) || !hasNum(q, g)) return null;
    const v = Math.round((s / g) * 1000) / 10;
    return v >= 15 && v <= 98 ? { pp: v } : null;
  }
  // Hvert tall må stå i sitt eget sitat, og sitatet må finnes på siden
  const page = norm(pageText);
  const quoted = (text, n) => {
    const x = norm(text);
    return x.length >= 3 && page.includes(x) && hasNum(x, n);
  };
  const out = {};
  const u = Number(answer.unitsPerDay);
  if (Number.isInteger(u) && u >= 1 && u <= 12 && quoted(answer.quote, u)) out.upd = u;
  const n = Number(answer.unitsInPack);
  if (Number.isInteger(n) && n >= 10 && n <= 1000 && quoted(answer.packQuote, n)) out.cnt = n;
  const a = Number(answer.amount);
  const key = STRENGTH[sub];
  if (key && a > 0 && ['dag', 'enhet'].includes(answer.amountPer) && quoted(answer.amountQuote, a)) {
    const q = norm(answer.amountQuote);
    // «100 µg (4000 IE)»: enheten som står rett etter tallet, gjelder
    const ie = key === 'd' && (a > 500 || new RegExp(`(?<!\\d)${a}\\s*(?:ie|iu)\\b`).test(q));
    let v = ie ? a / 40 : a;
    if (key === 'o3') {
      // EPA alene er ikke nok: enten summen av begge, eller begge tallene hver for seg
      const dha = Number(answer.amountDha);
      const both = /epa/.test(q) && /dha/.test(q);
      if (dha > 0 && /epa/.test(q) && quoted(answer.dhaQuote, dha) && /dha/.test(norm(answer.dhaQuote))) v = a + dha;
      else if (!both || /epa\D{0,45}\d+.*dha\D{0,45}\d/.test(q)) v = 0;
    }
    // Helsepåstanden «ved et daglig inntak på 250 mg EPA og DHA» er ikke innholdet
    if (inside(v, answer.amountPer === 'dag' ? DAY[key] : UNIT[key]) && !/inntak|oppnås/.test(norm(answer.amountQuote))) Object.assign(out, { am: v, per: answer.amountPer });
  }
  // Står innholdet i en tydelig tabell («| 2 kapsler | 3 kapsler |»), er det sikrere enn AI-ens tolkning
  const direct = key ? perUnitFrom(pageText, sub) : null;
  if (direct) Object.assign(out, { am: direct, per: 'enhet' });
  return Object.keys(out).length ? out : null;
}

export function applyEnrich(products, cache) {
  let n = 0;
  for (const p of products) {
    const c = cache[p.u];
    const want = c && needsEnrich(p);
    if (want === 'pp' && c.pp) {
      p.pp = c.pp;
      p.ppFrom = 'ai';
      n++;
    } else if (want === 'pwo' && c.pw) {
      p.pw = c.pw;
      p.pwFrom = 'ai';
      n++;
    } else if (want === 'dose') {
      let hit = false;
      if (!p.cnt && !p.g && c.cnt) {
        p.cnt = c.cnt;
        p.cu = p.cu || 'kapsler';
        p.cntFrom = 'ai';
        hit = true;
      }
      const upd = p.upd || c.upd;
      if (!p.dd && upd && p.cnt >= upd) {
        p.upd = upd;
        p.dd = Math.floor(p.cnt / upd);
        p.ddFrom = 'ai';
        hit = true;
      }
      const key = STRENGTH[p.sc];
      if (key && c.am && c.v === VERSION && !p.at?.[key]) {
        const total = c.per === 'dag' ? p.dd && c.am * p.dd : p.cnt && c.am * p.cnt;
        if (total && !(p.cnt && nameConflict(p.n, p.sc, key, total / p.cnt))) {
          p.at = { ...(p.at || {}), [key]: Math.round(total) };
          p.atFrom = 'ai';
          if (p.dd && !p.ad?.[key]) p.ad = { ...(p.ad || {}), [key]: Math.round((total / p.dd) * 10) / 10 };
          hit = true;
        }
      }
      if (hit) n++;
    }
  }
  return n;
}

// Bare delene av siden som handler om innhold og dosering, så spørsmålet til AI-en blir kort
export function relevantText(text, want) {
  const re = want === 'pp' ? /protein|næringsinn|per 100|pr\.? 100/gi : /dagsdose|døgndose|dosering|daglig|per dag|om dagen|anbefal|bruk:|serving|innhold|\bEPA\b|\bDHA\b|\d+ ?(?:kapsler|tabletter|caps|tabs|stk)/gi;
  const pwo = /[ck]offein|caffeine|c[iy]trul|beta[\s-]?alanin|porsjon|serving|scoop|måleskje|innhold/gi;
  const spans = [];
  for (const m of text.matchAll(want === 'pwo' ? pwo : re)) {
    const a = Math.max(0, m.index - 250);
    const b = Math.min(text.length, m.index + 450);
    const last = spans[spans.length - 1];
    if (last && a <= last[1]) last[1] = b;
    else spans.push([a, b]);
  }
  return spans.map(([a, b]) => text.slice(a, b)).join('\n…\n').slice(0, 5000);
}
