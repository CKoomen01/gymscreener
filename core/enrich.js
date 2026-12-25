// Utfylling av innhold butikkens data mangler: protein per 100 g og dagsdose, lest av AI fra produktsiden.
// Verdiene godtas bare når sitatet AI-en viser til, faktisk står på siden og inneholder tallet.

// Butikker som i robots.txt sier nei til at innholdet brukes i AI, eller som sperrer AI-roboter
export const NO_AI = new Set(['xxl', 'sportylab']);
const RETRY_DAYS = 30;

export function needsEnrich(p) {
  if (p.bd || NO_AI.has(p.s) || !p.u) return null;
  if ((p.c === 'protein' || p.c === 'gainer') && !p.pp) return 'pp';
  if (p.c === 'vitaminer' && !p.dd && p.cnt > 1) return 'dose';
  return null;
}

// Hva som skal slås opp nå: ukjente først, protein før vitaminer, spredt på butikkene
export function pickTodo(products, cache, { max = 48, now = Date.now(), skipShops = new Set() } = {}) {
  const byShop = new Map();
  const seen = new Set();
  for (const want of ['pp', 'dose']) {
    for (const p of products) {
      if (skipShops.has(p.s) || seen.has(p.u) || needsEnrich(p) !== want) continue;
      const c = cache[p.u];
      if (c && now - Date.parse(c.at) < RETRY_DAYS * 86400000) continue;
      seen.add(p.u);
      (byShop.get(p.s) || byShop.set(p.s, []).get(p.s)).push({ p, want });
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

// answer: { proteinPer100g, proteinPerServing, servingGrams, unitsPerDay, quote }
export function acceptAnswer(want, answer, pageText) {
  const q = norm(answer?.quote);
  if (q.length < 5 || !norm(pageText).includes(q)) return null;
  if (want === 'pp') {
    const a = Number(answer.proteinPer100g);
    if (a > 0) return a >= 15 && a <= 98 && hasNum(q, a) ? { pp: Math.round(a * 10) / 10 } : null;
    const s = Number(answer.proteinPerServing);
    const g = Number(answer.servingGrams);
    if (!(s > 0 && g > 0) || !hasNum(q, s) || !hasNum(q, g)) return null;
    const v = Math.round((s / g) * 1000) / 10;
    return v >= 15 && v <= 98 ? { pp: v } : null;
  }
  const u = Number(answer.unitsPerDay);
  return Number.isInteger(u) && u >= 1 && u <= 12 && hasNum(q, u) ? { upd: u } : null;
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
    } else if (want === 'dose' && c.upd) {
      p.upd = c.upd;
      p.dd = Math.floor(p.cnt / c.upd);
      p.ddFrom = 'ai';
      n++;
    }
  }
  return n;
}

// Bare delene av siden som handler om innhold og dosering, så spørsmålet til AI-en blir kort
export function relevantText(text, want) {
  const re = want === 'pp' ? /protein|næringsinn|per 100|pr\.? 100/gi : /dagsdose|døgndose|dosering|daglig|per dag|om dagen|anbefal|bruk:|serving/gi;
  const spans = [];
  for (const m of text.matchAll(re)) {
    const a = Math.max(0, m.index - 250);
    const b = Math.min(text.length, m.index + 450);
    const last = spans[spans.length - 1];
    if (last && a <= last[1]) last[1] = b;
    else spans.push([a, b]);
  }
  return spans.map(([a, b]) => text.slice(a, b)).join('\n…\n').slice(0, 6000);
}
