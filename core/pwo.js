// Pre-workout: innhold per porsjon, og hvor stor del av en full dose én porsjon gir.
// pw: { n: porsjoner i pakken, caf, cit, ba: mg per porsjon, free: 1 når den er koffeinfri }

// Full dose: 200 mg koffein, 6 g ren citrullin og 3,2 g beta-alanin
export const FULL = { caf: 200, cit: 6000, ba: 3200 };
export const MIN_COVER = 0.5; // under halv dose regnes varen som for svak til å rangeres
const SANE = { caf: [30, 600], cit: [300, 15000], ba: [300, 8000] };

const NUM = String.raw`(\d{1,5}(?:[.,]\d+)?)`;
const UNIT = String.raw`(mg|gram|g)\b`;
const NAMES = {
  caf: String.raw`(?:coffein|koffein|caffeine?)(?!fri|sens|[\s-]*free)[a-zæøå]*(?:[\s-](?:anhydrous|vannfri|innhold))?`,
  cit: String.raw`c[iy]trul+ine?[a-z]*(?:[\s-]*(?:dl[\s-]*)?mal(?:ate|at))?`,
  ba: String.raw`beta[\s-]?alanine?`,
};
const val = (n, u) => Number(n.replace(',', '.')) * (u === 'mg' ? 1 : 1000);

export function cleanPwo(text) {
  return String(text || '')
    .replace(/\u00a0/g, ' ')
    .replace(/&mu;/g, 'µ')
    .replace(/[™®©*]/g, '')
    .replace(/\s*\|\s*/g, ' | ')
    .replace(/(?<![\d.,])(\d{1,2})[ .](\d{3})(?=\s*mg\b)/g, '$1$2') // «1 500 mg», «3.200 mg»
    .toLowerCase();
}

// Citrullinmalat er delvis eplesyre, og koffeinsitrat er halvparten koffein
function pure(key, name, t, v) {
  if (key === 'cit' && /mal(ate|at)/.test(name)) return v * (/mal(?:ate|at)[^a-z\n]{0,4}1\s*:\s*1/.test(t) ? 0.55 : 0.67);
  if (key === 'caf' && /[sc]itrat/.test(name)) return v / 2;
  return v;
}

const inside = (key, v) => v >= SANE[key][0] && v <= SANE[key][1];
// «maks 400 mg koffein per dag» og «som i en kopp kaffe» er ikke innholdet
const NOISE = /kopp|maks|høyst|overskrid|under 1[58]|per dag(?!s)|om dagen|tilsvar|sammenlign/;

// Innholdstabellen: «innhold | 0,5 skje (10 g) | 1 måleskje (20 g) | … | l-citrullin | 3500 mg | 7000 mg»
const BASIS = /(?:per|pr\.?|skje\w*|måleskje\w*|porsjon\w*|scoops?|dose\w*|serving\w*)\s*\(?\s*(?:ca\.?\s*)?(\d{1,3}(?:[.,]\d+)?)\s*(?:g|gram)\b|^\s*(100)\s*g\s*$/g;
function readTable(t) {
  const cells = t.split(/[|\n]/).map((x) => x.trim());
  let cols = [];
  let at = -9;
  let best = null;
  const flush = (r) => {
    if (r && Object.keys(r.v).length > (best ? Object.keys(best.v).length : 0)) best = r;
  };
  let cur = null;
  cells.forEach((c, i) => {
    const bases = c.length < 70 ? [...c.matchAll(BASIS)].map((m) => Number((m[1] || m[2]).replace(',', '.'))) : [];
    if (bases.length) {
      if (i - at > 2) {
        flush(cur);
        cols = [];
        cur = null;
      }
      cols.push(...bases);
      at = i;
      return;
    }
    for (const key of Object.keys(NAMES)) {
      const m = c.match(new RegExp(`^(?:[^a-zæøå]*(?:l-|dl-|hvorav |naturlig |vannfri(?:tt)? )?)(${NAMES[key]})(?:\\s*\\([^)]*\\))?\\s*[:–-]?\\s*(.*)$`));
      if (!m) continue;
      // Tallene står i samme celle eller i cellene etter
      const nums = [];
      const add = (x) => {
        const l = [...x.matchAll(new RegExp(`${NUM}\\s*${UNIT}`, 'g'))].map((y) => val(y[1], y[2]));
        nums.push(...l);
        return l.length;
      };
      if (m[2]) add(m[2].slice(0, 40));
      else for (let k = i + 1; k < cells.length && k <= i + 4; k++) if (!/^[\d.,\s]+(?:mg|g|gram)\b/.test(cells[k]) || !add(cells[k])) break;
      if (!nums.length) continue;
      cur ||= { v: {}, cols: [...cols] };
      if (cur.v[key] === undefined) cur.v[key] = { nums, name: m[1] };
    }
  });
  flush(cur);
  if (!best) return null;
  // Største porsjonskolonne (full dose). Finnes bare «per 100 g», regnes det om med porsjonens vekt.
  const serv = best.cols.map((g, i) => [g, i]).filter(([g]) => g >= 3 && g <= 65).sort((a, b) => b[0] - a[0])[0];
  const out = { v: {}, basis: serv?.[0] || null, per100: !serv && best.cols.includes(100) };
  for (const [key, { nums, name }] of Object.entries(best.v)) out.v[key] = pure(key, name, t, nums[serv ? Math.min(serv[1], nums.length - 1) : 0]);
  return out;
}

// Mengden i løpende tekst: «6000 mg L-citrullin», «beta-alanin (3,2 g)», «koffein: 200 mg»
function amountInText(t, key) {
  const found = [];
  const ahead = new RegExp(`${NUM}\\s*${UNIT}\\s+(?:(?:av|of|ren|rent|naturlig|vannfri|vannfritt|vegansk|fermentert|ekstra|l|dl|ca)[\\s-]+){0,4}(?:l-)?(${NAMES[key]})([^,;.\\n]{0,40})`, 'g');
  for (const m of t.matchAll(ahead)) if (!NOISE.test(t.slice(Math.max(0, m.index - 25), m.index).split(/[.!\n] /).pop() + m[4]) && !/per 100/.test(m[4])) found.push([m.index, pure(key, m[3], t, val(m[1], m[2]))]);
  const after = new RegExp(`(${NAMES[key]})(?:\\s*\\((?:vannfri\\w*|\\d\\s*:\\s*\\d)\\))?(?:\\s*[:(=–-]\\s*|\\s)${NUM}\\s*${UNIT}([^,;.\\n]{0,30})`, 'g');
  for (const m of t.matchAll(after)) if (!NOISE.test(m[4]) && !/per 100/.test(m[4])) found.push([m.index, pure(key, m[1], t, val(m[2], m[3]))]);
  const ok = found.filter(([, v]) => inside(key, v)).sort((a, b) => a[0] - b[0]);
  return ok[0]?.[1] ?? null;
}

export function servingGrams(t) {
  const tries = [
    /(?:per|pr\.?|1|en|én)\s*(?:porsjon|dose|serving|servering|dosering|scoop|måleskje|skje)[a-zæøå]*\s*(?:\(|=|på|:|er|tilsvarer|à|a|\/)?\s*(?:ca\.?\s*)?(\d{1,2}(?:[.,]\d+)?)\s*(?:g|gram)\b/,
    /(?:porsjon|dose|serving|servering)[a-zæøå]*(?:størrelse)?\s*(?:\(|:|=|på)\s*(?:\d\s*[a-zæøå]+\s*[/(=]?\s*)?(?:ca\.?\s*)?(\d{1,2}(?:[.,]\d+)?)\s*(?:g|gram)\b/,
    /\d\s*(?:scoops?|skjeer|måleskjeer)\s*(?:\/|\(|=)\s*(?:ca\.?\s*)?(\d{1,2}(?:[.,]\d+)?)\s*(?:g|gram)\b/,
    /porsjoner\s*(?:à|a|av|på)\s*(\d{1,2}(?:[.,]\d+)?)\s*(?:g|gram)\b/,
    /(?:per|pr\.?)\s*(\d{1,2}(?:[.,]\d+)?)\s*(?:g|gram)\b/,
    /(?:bland|ta|tilsett)\s[^.\n]{0,30}?(\d{1,2}(?:[.,]\d+)?)\s*(?:g|gram)\b/,
  ];
  for (const re of tries) {
    const v = Number(t.match(re)?.[1]?.replace(',', '.'));
    if (v >= 3 && v <= 65) return v;
  }
  return null;
}

function statedServings(name, t) {
  const re = /(?<![\d–-])(\d{1,3})\s*(?:fulle\s*)?(?:porsjoner|servings|serveringer|serv\b|doser)/;
  const n = Number(name.match(re)?.[1] || t.match(re)?.[1] || t.match(/(?:antall )?(?:porsjoner|doser)[^\d\n]{0,25}(\d{2,3})\b(?!\s*[–-]\s*\d)/)?.[1]);
  return n >= 5 && n <= 120 ? n : null;
}

/** @returns { n, caf, cit, ba, free } eller null når innholdet ikke er godt nok kjent */
export function readPwo(raw, { g, cnt, unit } = {}) {
  const name = cleanPwo(raw.name);
  const t = cleanPwo(`${raw.text || ''}\n${raw.nutritionText || ''}`);
  let sg = servingGrams(t);
  const table = readTable(t);
  if (table?.basis) sg = table.basis;
  const free = /koffeinfri|uten koffein|caffeine[\s-]?free|stim(?:ulant)?[\s-]?(?:free|fri)|non[\s-]?stim|zero stim/.test(`${name}\n${t.slice(0, 1500)}`) && !/\d\s*mg\s*(?:naturlig\s*)?koffein/.test(t);
  const out = {};
  for (const k of ['caf', 'cit', 'ba']) {
    let v = table?.v[k] ?? null;
    if (v !== null && table.per100) v = sg ? (v * sg) / 100 : null;
    if (v === null || !inside(k, v)) v = amountInText(t, k);
    out[k] = k === 'caf' && free ? 0 : v;
  }
  // Et stoff som ikke er nevnt i en vare med ingrediensliste, er ikke med. Nevnt uten mengde = ukjent.
  const listed = /ingrediens|innhold[^\n]{0,20}[:|\n]/.test(t);
  for (const k of ['caf', 'cit', 'ba']) if (out[k] === null && listed && !new RegExp(NAMES[k]).test(`${name} ${t}`)) out[k] = 0;
  if ([out.caf, out.cit, out.ba].filter((x) => x > 0).length === 0) return null;
  if (sg && (out.caf || 0) + (out.cit || 0) + (out.ba || 0) > sg * 1000) return null;
  const n = servings(name, t, { sg, g, cnt, unit });
  return { ...(n ? { n } : {}), ...Object.fromEntries(['caf', 'cit', 'ba'].filter((k) => out[k] !== null).map((k) => [k, Math.round(out[k])])), ...(free ? { free: 1 } : {}), ...(table && Object.keys(table.v).length >= 2 ? { t: 1 } : {}) };
}

function servings(name, t, { sg, g, cnt, unit }) {
  // Ferdige flasker og bokser: én porsjon hver
  if (/\bshots?\b|\d\s*ml\b|\brtd\b/.test(name)) return cnt || 1;
  const said = statedServings(name, t);
  if (cnt && /kaps|tab|gumm/.test(unit || '')) {
    const per = Number(t.match(/(\d{1,2})\s*(?:kapsler|tabletter|tabs|caps)\s*(?:oppløses|per (?:porsjon|dose)|før trening|\d{2} min)/)?.[1]);
    return said || (per ? Math.floor(cnt / per) : null);
  }
  // «25–50 porsjoner» betyr hel eller halv dose: regn med hele
  const range = Number(t.match(/(\d{1,3})\s*[–-]\s*\d{1,3}\s*(?:porsjoner|servings|doser)/)?.[1]);
  if (range >= 5 && range <= 120) return range;
  const calc = sg && g ? Math.floor(g / sg + 0.05) : null;
  if (calc && said && Math.abs(calc / said - 1) <= 0.15) return said;
  return calc || said;
}

// AI-ens svar godtas bare når tallet står rett ved navnet på stoffet på siden
export function acceptPwo(answer, pageText, size) {
  if (!answer) return null;
  const t = cleanPwo(pageText);
  const near = (key, mg) => {
    const forms = [String(mg), String(mg / 1000).replace('.', '[.,]')].map((x) => `(?<![\\d.,])${x}(?:[.,]0+)?`);
    const n = `(?:${forms[0]}\\s*mg|${forms[1]}\\s*(?:g|gram)\\b)`;
    return new RegExp(`(?:${NAMES[key]})[^\\n]{0,40}(?:\\n?\\|?[^\\n|]{0,20}){0,4}?${n}|${n}[^\\n,;]{0,40}(?:${NAMES[key]})`).test(t);
  };
  const out = {};
  for (const [k, f] of [['caf', 'caffeineMg'], ['cit', 'citrullineMg'], ['ba', 'betaAlanineMg']]) {
    const v = Number(answer[f]);
    if (v > 0 && inside(k, v) && near(k, v)) out[k] = Math.round(k === 'cit' && answer.citrullineIsMalate ? v * 0.67 : v);
    else if (!new RegExp(NAMES[k]).test(t)) out[k] = 0;
  }
  const sg = Number(answer.servingGrams);
  const said = Number(answer.servingsInPack);
  const has = (x) => new RegExp(`(?<![\\d.,])${String(x).replace('.', '[.,]')}(?![\\d])`).test(t);
  if (size?.g && sg >= 3 && sg <= 65 && has(sg)) out.n = Math.floor(size.g / sg + 0.05);
  else if (said >= 5 && said <= 120 && has(said)) out.n = said;
  if (sg >= 3 && (out.caf || 0) + (out.cit || 0) + (out.ba || 0) > sg * 1000) return null;
  return out.caf > 0 || out.cit > 0 || out.ba > 0 ? out : null;
}

export const isKnown = (pw) => !!pw && pw.n > 0 && ['caf', 'cit', 'ba'].every((k) => pw[k] !== undefined);

// Andel av en full dose i én porsjon (0–1). Mer enn full dose gir ingen ekstra uttelling.
export function cover(pw) {
  if (!isKnown(pw)) return null;
  const keys = pw.free ? ['cit', 'ba'] : ['caf', 'cit', 'ba'];
  return keys.reduce((s, k) => s + Math.min(1, pw[k] / FULL[k]), 0) / keys.length;
}

// Fulle doser i pakken. Null når innholdet er ukjent, for svakt, eller når det bare er ett virkestoff (koffeintabletter o.l.).
export function fullDoses(pw) {
  const c = cover(pw);
  return c !== null && c >= MIN_COVER && ['caf', 'cit', 'ba'].filter((k) => pw[k] > 0).length >= 2 ? pw.n * c : null;
}

// Samme vare har samme innhold i alle butikker. Tall fra en innholdstabell går foran tall fra omtalen.
// Porsjoner regnes om etter vekten når pakkene er ulike.
// «the butcher pre pwo workout» og «butcher pwo» er samme vare: ordene for selve varetypen teller ikke
function family(p) {
  if (p.c !== 'pwo' || !p.mk || p.bd) return null;
  const [brand, words] = p.mk.split('|');
  const w = (words || '').split(' ').filter((x) => x && !/^(?:pwo|pre|workout|preworkout|powder|pulver|mr|\d+|servings?|serveringer|porsjoner)$/.test(x));
  return w.length ? `${brand.replace(/\s/g, '')}|${w.join(' ')}` : words ? `${brand.replace(/\s/g, '')}|${words}` : null;
}

export function settlePwo(products) {
  const groups = new Map();
  for (const p of products) {
    if (p.pwFrom === 'match') {
      delete p.pw;
      delete p.pwFrom;
    }
    const k = family(p);
    if (k) (groups.get(k) || groups.set(k, []).get(k)).push(p);
  }
  let n = 0;
  for (const l of groups.values()) {
    const known = l.filter((p) => isKnown(p.pw));
    // Er butikkene uenige, gjelder tallene flest har. Oppgir en butikk én liten skje i stedet for hel dose, gjelder den hele dosen.
    const votes = (p) => known.filter((q) => Math.abs(cover(q.pw) - cover(p.pw)) <= 0.1).length;
    known.sort((a, b) => votes(b) - votes(a) || (Math.abs(cover(a.pw) - cover(b.pw)) > 0.1 ? cover(b.pw) - cover(a.pw) : 0));
    const agree = known.filter((p) => Math.abs(cover(p.pw) - cover(known[0].pw)) <= 0.1);
    const src = agree.find((p) => p.pw.t && p.pwFrom !== 'ai') || agree.find((p) => p.pwFrom !== 'ai') || agree[0];
    if (!src) continue;
    // Oppgir én butikk at citrullinmalaten er 1:1, gjelder det for alle
    const low = Math.min(...known.map((p) => p.pw.cit));
    for (const p of known) if (p.pw.cit > low && Math.abs(low / p.pw.cit - 0.55 / 0.67) < 0.01) p.pw = { ...p.pw, cit: low };
    for (const p of l) {
      const off = isKnown(p.pw) && Math.abs(cover(p.pw) - cover(src.pw)) > 0.1;
      if (p === src || (!off && (p.pw?.t || (isKnown(p.pw) && !src.pw.t)))) continue;
      const size = p.mk === src.mk ? src.pw.n : p.g && src.g ? Math.floor((src.pw.n * p.g) / src.g + 0.05) : null;
      if (!size) continue;
      const { caf, cit, ba, free } = src.pw;
      p.pw = { n: size, caf, cit, ba, ...(free ? { free } : {}) };
      p.pwFrom = src.pwFrom === 'ai' ? 'ai' : 'match';
      n++;
    }
  }
  return n;
}
