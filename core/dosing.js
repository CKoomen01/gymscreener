// Døgndose og innhold per dag for vitaminer og helsekost, lest fra produktteksten.
// Gir antall enheter per dag (kapsler/tabletter), antall dagsdoser i pakken og innhold per dag:
//   o3: mg EPA+DHA, d: µg D-vitamin, mg: mg magnesium.
// `at` er det samme for hele pakken, og finnes også når døgndosen er ukjent (innhold per kapsel × antall).
// Ren tekstparsing uten avhengigheter, så den kjører både i Node og nettleseren.

const NUM_WORDS = { en: 1, ett: 1, 'én': 1, ei: 1, one: 1, to: 2, two: 2, tre: 3, three: 3, fire: 4, four: 4 };
const N = String.raw`(\d{1,2}(?:\s*[–-]\s*\d{1,2})?|en|ett|én|ei|one|to|two|tre|three|fire|four)`;
const UNIT = String.raw`(kapsl(?:er|ene)?|kapsel|kapsell|kaps\b|kap\b|tablett(?:er|en)?|tabl?\b|tabs?\b|softgels?|tyggetablett(?:er)?|brusetablett(?:er)?|gummies|gummy|gummier|vingummi(?:er)?|caps(?:ules?)?\b|capsules?|tablets?|pastill(?:er)?|sachets?\b|poser?\b|sticks?\b|shots?\b|stk\b)`;
const PER_DAY = String.raw`(?:(?:1|en|én) gang(?:er)? (?:daglig|dagligt|om dagen)|dagligt|daglig|dagleg|per dag|pr\.? dag|om dagen|hver dag|i døgnet|per døgn|a day|per day|daily|each day)`;
const DOSE_WORD = String.raw`(?:anbefalt\s+)?(?:døgndose|daglig dose|dagsdose|døgnsdose|dagleg dose|dosering|anbefalt dose|anbefalt inntak|anbefalt bruk|bruksanvisning|serving size|porsjonsstørrelse|recommended (?:daily )?(?:dose|intake|use)|suggested use|directions)`;

function toNum(s) {
  const t = String(s).trim().toLowerCase();
  if (t in NUM_WORDS) return NUM_WORDS[t];
  const m = t.match(/^(\d{1,2})/); // «1-2 kapsler» → 1 (laveste anbefalte dose)
  return m ? Number(m[1]) : null;
}

// Helsepåstander som «effekten oppnås ved et daglig inntak på 250 mg EPA og DHA» er ikke innholdet
const CLAIM = /[^.\n]*(?:daglig inntak (?:på|av)|inntak på (?:minst )?\d|oppnås ved|ved et inntak|daily intake of|intake of \d|referanseinntak for|henvisning inntak|anbefalte? (?:daglige? )?inntak(?:et)? av \S+ er)[^.\n]*[.\n]?/gi;

function clean(text) {
  return String(text || '')
    .replace(/\u00a0/g, ' ')
    .replace(CLAIM, ' ')
    // «Magnesium (mg) | 200» → «Magnesium | 200 mg»
    .replace(/\((mg|µg|μg|mcg)\)\s*\|\s*(\d+(?:[.,]\d+)?)(?=\s*(?:\||\n|$))/gi, '| $2 $1')
    .replace(/\s*\|\s*/g, ' | ') // tabellceller står ofte på hver sin linje
    .replace(/(\d)\.(\d{3})\b/g, '$1$2'); // «2.000 mg» → «2000 mg»
}

// Antall kapsler/tabletter per dag
// Aldersgrenser («barn over 11 år», «11-18 år») er ikke antall kapsler
const noAges = (t) => t.replace(/(?:(?:fra|over|under|mellom|fra og med)\s+)?\d{1,2}(?:\s*[–-]\s*\d{1,2})?\s*(?:års?\b|years?\b)(?:\s+og\s+(?:oppover|eldre))?/g, ' ');

export function unitsPerDay(text) {
  const t = noAges(clean(text).toLowerCase());
  const tries = [
    // Dosen for voksne går foran dosen for barn
    new RegExp(`${DOSE_WORD}[^.\\d]{0,60}?voksne?\\b[^.\\d]{0,30}?${N}\\s*${UNIT}`, 'i'),
    new RegExp(`voksne?\\b[^.\\d]{0,25}?:\\s*${N}\\s*${UNIT}`, 'i'),
    // «Anbefalt døgndose voksen: 2 tabletter», «Anbefalt døgndose ⏎ 1 kapsel», «Dosering: Ta 2 kapsler daglig»
    new RegExp(`${DOSE_WORD}[^.\\d]{0,45}?${N}\\s*${UNIT}`, 'i'),
    // «2 kapsler daglig», «Ta 1 tablett om dagen», «3 capsules a day»
    new RegExp(`${N}\\s*${UNIT}[^.\\d]{0,20}?${PER_DAY}`, 'i'),
    // «per daglig dose (2 kapsler)»
    new RegExp(`(?:per|pr\\.?)\\s+(?:anbefalt\\s+)?(?:daglig dose|døgndose|dagsdose)\\s*[(:]?\\s*${N}\\s*${UNIT}`, 'i'),
  ];
  for (const re of tries) {
    const m = t.match(re);
    if (m) {
      const n = toNum(m[1]);
      if (n >= 1 && n <= 12) return n;
    }
  }
  // «1 porsjon = 3 tabletter»
  const por = t.match(new RegExp(`(?:1|en|én|one)\\s+(?:porsjon|dose|dagsdose|serving)\\s*(?:=|tilsvarer|er|equals)\\s*${N}\\s*${UNIT}`, 'i'));
  if (por) {
    const n = toNum(por[1]);
    if (n >= 1 && n <= 12) return n;
  }
  // Næringstabell «Innhold per 2 tabletter» er som regel døgndosen
  const m = t.match(new RegExp(`(?:innhold|næringsinnhold|inneholder|næringsverdi)[\\s:|]*(?:per|pr\\.?)?\\s*(?:anbefalte?\\s+)?(?:døgndose|dagsdose|daglig dose)?[\\s:|]*${N}\\s*${UNIT}`, 'i'));
  if (m) {
    const n = toNum(m[1]);
    if (n >= 1 && n <= 6) return n;
  }
  return null;
}

// Hva et tall i teksten gjelder for: dagsdose, eller N kapsler/tabletter. Ser bakover fra posisjonen.
// Hva et tall gjelder for: «per dagsdose», «per kapsel», «per 2 kapsler», «hver kapsel», «To kapsler gir»,
// og tabelloverskrifter som «Innhold: | 1 kapsel | 2 kapsler» (første kolonne)
const BASIS_SRC = String.raw`(?:per|pr\.?|i hver)\s+(?:anbefalt\s+)?(?:servering|serving|porsjon|dose|dagsdose|døgndose)\s*\(\s*(?<sn>${N})\s*${UNIT}\s*\)|(?:per|pr\.?|i hver|in each|each)\s+(?:(?:anbefalt\s+)?(?:daglig\s+anbefalt\s+)?(?<day>daglig(?:\s+anbefalt)? dose|døgndose|dagsdose|daily dose|serving|porsjon|dose)|(?<pn>${N})?\s*${UNIT})|(?<each>hver|each)\s+${UNIT}|(?<gn>${N})\s*${UNIT}\s+(?:gir|inneholder|contains?|provides?)|(?:innhold|næringsinnhold|inneholder)[\s:|]*(?:per|pr\.?)?\s*:?\s*\|?\s*(?<hn>${N})\s*${UNIT}|\|\s*(?<tn>${N})\s*${UNIT}\s*(?=\|)|(?<day2>(?:anbefalt\s+)?(?:døgndose|daglig dose|dagsdose))\b[^.\d]{0,40}?\b(?:gir|inneholder|gives?)`;

function basisFrom(g, upd) {
  if (g.day || g.day2) return { units: upd || null, day: true, explicit: true };
  if (g.each) return { units: 1, day: false, explicit: true };
  const raw = g.sn || g.gn || g.hn || g.pn || g.tn;
  const n = raw ? toNum(raw) : 1;
  return { units: n, day: upd ? n === upd : false, explicit: true };
}

// Også «per kapsel» uten tall er en kolonne
const isColumn = ({ groups: g }) => !(g.day || g.day2 || g.each || g.gn || g.sn);
function basisAt(t, idx, updIn, end) {
  const upd = updIn === PER_UNIT ? null : updIn;
  // «250 mg magnesium per dose»: basis rett etter tallet går foran
  if (end != null) {
    const f = t.slice(end, end + 50).match(new RegExp(`^[^.\\n\\d]{0,25}?(?:${BASIS_SRC})`, 'i'));
    if (f) return basisFrom(f.groups, upd);
  }
  // Basis må stå i samme setning (tabeller har sjelden punktum, så de beholder overskriften sin)
  let before = t.slice(Math.max(0, idx - 700), idx);
  const stop = Math.max(before.lastIndexOf('. '), before.lastIndexOf('.\n'));
  if (stop >= 0) before = before.slice(stop + 2);
  // Kolonner for halv måleskje, eller flere gramkolonner: uklart hvilken dose det første tallet gjelder
  if (/\|\s*(?:½|1\/2)\s*[a-zæøå]+\s*\|/i.test(before) || (before.match(/\|\s*\d+(?:[.,]\d+)?\s*(?:g|ml)\s*(?=\|)/gi) || []).length > 1) return { units: null, day: false, explicit: true };
  const all = [...before.matchAll(new RegExp(BASIS_SRC, 'gi'))];
  let last = all[all.length - 1] || null;
  // «| 1 kapsel | % av RI | 3 kapsler | % av RI |»: det første tallet i raden hører til den første kolonnen
  for (let i = all.length - 2; i >= 0 && isColumn(last) && isColumn(all[i]) && /^[\s|%()*.a-zæøå-]*$/i.test(before.slice(all[i].index + all[i][0].length, all[i + 1].index)) && before.slice(all[i].index, all[i + 1].index).includes('|'); i--) last = all[i];
  if (!last) return { units: upd || null, day: true, explicit: false };
  return basisFrom(last.groups, upd);
}

// Mengde per dag ut fra mengde oppgitt per «basis»
// upd = 'enhet': innhold per kapsel/tablett, bare når teksten sier tydelig hvor mange tallet gjelder for
const PER_UNIT = 'enhet';
function perDay(value, basis, upd) {
  if (upd === PER_UNIT) return basis.explicit && !basis.day && basis.units ? value / basis.units : null;
  if (basis.day) return value;
  if (!upd || !basis.units) return null;
  return (value / basis.units) * upd;
}

// Er a et helt antall ganger b (2–3)? Da er en dose på flere kapsler trolig forvekslet med én kapsel
export const multiple = (a, b) => {
  const r = a / b;
  const n = Math.round(r);
  return n >= 2 && n <= 3 && Math.abs(r - n) <= 0.05 * n;
};

// Treff av «<stoff> ... <tall> <enhet>» eller omvendt «<tall> <enhet> <stoff>».
// Det første treffet med tydelig basis («per kapsel», «per døgndose») vinner, ellers det første treffet.
function firstValue(t, re, upd, reverse) {
  const hits = [];
  const g = (r) => new RegExp(r.source, r.flags.includes('g') ? r.flags : `${r.flags}g`);
  for (const m of [...t.matchAll(g(re))].slice(0, 4)) hits.push({ i: m.index, v: m[1], unit: m[2], end: m.index + m[0].length });
  if (reverse) for (const m of [...t.matchAll(g(reverse))].slice(0, 4)) hits.push({ i: m.index, v: m[1], unit: m[2], end: m.index + m[0].length });
  if (!hits.length) return null;
  hits.sort((a, b) => a.i - b.i);
  const vals = hits
    .map((h) => ({ v: Number(String(h.v).replace(',', '.')), unit: (h.unit || '').toLowerCase(), basis: basisAt(t, h.i, upd, h.end) }))
    .filter((x) => x.v > 0);
  const sure = vals.filter((x) => x.basis.explicit);
  // Sier siden både «444 mg per kapsel» og «444 mg per 2 kapsler», er dosen forvekslet med én kapsel: laveste gjelder
  const per = sure.filter((x) => x.basis.units && x.unit === sure[0].unit).map((x) => ({ x, u: x.v / x.basis.units }));
  if (per.length > 1 && per[0].x === sure[0]) {
    const low = per.reduce((a, b) => (b.u < a.u ? b : a));
    if (multiple(per[0].u, low.u)) return low.x;
  }
  return sure[0] || vals[0] || null;
}

export function epaDhaPerDay(text, name, upd) {
  const t = clean(`${text || ''}`);
  // Kandidater i prioritert rekkefølge. Tall med tydelig basis («per kapsel», «per døgndose») vinner over løse tall.
  const cands = [];
  const add = (v, explicit) => v != null && cands.push({ v, explicit });
  // «EPA+DHA 600 mg», «EPA og DHA: 600 mg», «550 mg EPA og DHA»
  const both = firstValue(t, /EPA\s*(?:\+|og|and|&)\s*DHA\)?[^0-9\n]{0,25}?(\d{2,4}(?:[.,]\d+)?)\s*(mg)/i, upd, /(\d{2,4}(?:[.,]\d+)?)\s*(mg)\s+(?:av\s+)?EPA\s*(?:\+|og|and|&)\s*DHA\b(?!\s*[:|])/i);
  if (both) add(perDay(both.v, both.basis, upd), both.basis.explicit);
  const epa = firstValue(t, /\bEPA\b(?:\s*\([^)]{0,30}\))?[^0-9\n|]{0,15}(?:\|\s*)?(\d{1,4}(?:[.,]\d+)?)\s*(mg)/i, upd, /(\d{1,4}(?:[.,]\d+)?)\s*(mg)\s+EPA\b(?!\s*(?:og|and|&|\+)\s*DHA)(?!\s*[:|])/i);
  const dha = firstValue(t, /\bDHA\b(?:\s*\([^)]{0,30}\))?[^0-9\n|]{0,15}(?:\|\s*)?(\d{1,4}(?:[.,]\d+)?)\s*(mg)/i, upd, /(\d{1,4}(?:[.,]\d+)?)\s*(mg)\s+DHA\b(?!\s*[:|])/i);
  if (epa && dha) {
    const a = perDay(epa.v, epa.basis, upd);
    const b = perDay(dha.v, dha.basis, upd);
    if (a != null && b != null) add(a + b, epa.basis.explicit || dha.basis.explicit);
  }
  // «totalt 300 mg omega-3-fettsyrer (EPA og DHA)», «Totalt Omega 3 fettsyrer 300 mg», «Hver kapsel gir 600 mg omega-3, inkludert EPA og DHA»
  const tot = firstValue(
    t,
    /totalt?\s+omega-?\s?3(?:-?\s?fettsyrer)?[^0-9\n]{0,10}(\d{2,4})\s*(mg)/i,
    upd,
    /(\d{2,4})\s*(mg)\s+(?:omega-?\s?3)(?:-?\s?fettsyrer)?\s*(?:\(|,?\s*(?:inkludert|herav|hvorav|av dette|med))\s*EPA/i
  );
  if (tot) add(perDay(tot.v, tot.basis, upd), tot.basis.explicit);
  const pick = cands.find((c) => c.explicit) || cands[0];
  if (pick) return pick.v;
  // Navn som «Omega-3 35% 1000mg»: andel av fiskeoljen per kapsel
  const nm = upd ? strengthInName(name) : null;
  return nm ? nm * (upd === PER_UNIT ? 1 : upd) : null;
}

// «Omega-3 35% 1000mg» → 350. Prosenten gjelder all omega-3, så EPA+DHA er litt lavere: bare et anslag.
export function strengthInName(name) {
  const nm = String(name || '').match(/(\d{2})\s*%.{0,20}?(\d{3,4})\s*mg|(\d{3,4})\s*mg.{0,20}?(\d{2})\s*%/i);
  if (!nm) return null;
  const pct = Number(nm[1] || nm[4]);
  return pct >= 15 && pct <= 95 ? (Number(nm[2] || nm[3]) * pct) / 100 : null;
}

export function vitaminDPerDay(text, upd, name) {
  const t = clean(text);
  const m = firstValue(
    t,
    /(?:vitamin\s*d3?|d3?-vitamin|vitamin d\b|\bd3\b|kolekalsiferol|cholecalciferol)(?:\s*\([^)]{0,30}\))?[^0-9\n]{0,20}?(?:\|\s*)?(\d{1,4}(?:[.,]\d+)?)\s*(µg|μg|mcg|mikrogram|ug|ie|iu)\b/i,
    upd,
    /(\d{1,4}(?:[.,]\d+)?)\s*(µg|μg|mcg|mikrogram|ug|ie|iu)\s+(?:vitamin\s*d3?|d3?-vitamin|\bd3\b)(?!\s*[:|])/i
  );
  if (m) {
    const ug = /ie|iu/.test(m.unit) ? m.v / 40 : m.v;
    const v = perDay(ug, m.basis, upd);
    if (v !== null || upd !== PER_UNIT) return v;
  }
  // Styrke i navnet («2000 IE», «90x40mcg») gjelder per kapsel/tablett
  const n = String(name || '').match(/(?:\d+\s*[x×]\s*)?(\d{1,4}(?:[.,]\d+)?)\s*(µg|μg|mcg|ug|ie|iu)\b/i);
  if (n && upd) {
    const v = Number(n[1].replace(',', '.'));
    return (/ie|iu/i.test(n[2]) ? v / 40 : v) * (upd === PER_UNIT ? 1 : upd);
  }
  return null;
}

// «Magnesium bisglycinate 1000 mg» er vekten av hele forbindelsen, ikke magnesiumet i den
const SALT = String.raw`(?!\s*-?\s*(?:l-)?(?:bis|di|gly|[sc]itr|mal|taur|o[xk]|[kc]h?lor|thre|treon|stear|[kc]arb|salt|asp|or[ot]|pid|gluc|glu[ck]|sul|lact|la[ck]t))`;
export function magnesiumPerDay(text, upd) {
  const t = clean(text);
  // «Magnesium (citrat) | 803 mg | hvorav elementært magnesium | 250 mg»: det rene magnesiumet gjelder
  const pure = firstValue(t, /(?:elementært|elementär\w*|elemental|rent)\s+magnesium[^0-9\n]{0,15}?(\d{2,3}(?:[.,]\d+)?)\s*(mg)\b/i, upd);
  const pv = pure && perDay(pure.v, pure.basis, upd);
  if (pv) return pv;
  const m = firstValue(
    t,
    new RegExp(String.raw`\bmagnesium\b${SALT}(?:\s*\([^)]{0,40}\))?[^0-9\n]{0,15}?(?:\|\s*)?(\d{2,4}(?:[.,]\d+)?)\s*(mg)\b`, 'i'),
    upd,
    new RegExp(String.raw`(\d{2,4}(?:[.,]\d+)?)\s*(mg)\s+(?:elementært\s+|rent\s+)?magnesium\b${SALT}(?!\s*[:|])`, 'i')
  );
  if (!m) return null;
  return perDay(m.v, m.basis, upd);
}

// «30 porsjoner», «50 dagers forbruk», «rekker i 40 dager»: antall dagsdoser direkte
export function dosesInPack(text) {
  const t = clean(text).toLowerCase();
  const m =
    t.match(/(\d{1,3})\s*(?:porsjoner|serveringer|servings|dagsdoser|døgndoser|daglige doser)\b/) ||
    t.match(/(?:antall )?(?:doser|porsjoner)(?: per| i)? (?:pakning|pakke|boks|pose)(?:n|en)?\s*[:=]?\s*(?:ca\.?\s*)?(\d{1,3})\b/) ||
    t.match(/(\d{2,3})(?:\s*[–-]\s*\d{2,3})?\s*dagers?\s*(?:forbruk|bruk|forsyning|supply)/) ||
    t.match(/(?:rekker|holder|varer)\s+(?:i\s+|til\s+|for\s+)?(?:hele\s+|ca\.?\s+|cirka\s+)?(\d{2,3})\s*dager/) ||
    t.match(/(\d{2,3})\s*days?\s*supply/);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 10 && n <= 800 ? n : null;
}

// Pulver og flytende: gram eller ml per dag
const AMOUNT = String.raw`(\d{1,3}(?:[.,]\d+)?)(?:\s*[–-]\s*\d{1,3}(?:[.,]\d+)?)?\s*`;
export function amountPerDay(text, unit) {
  const t = noAges(clean(text).toLowerCase());
  const U = unit === 'ml' ? String.raw`ml\b` : String.raw`(?:g|gr|gram)\b`;
  const tries = [
    // «Småbarn: ¼ ts (<1 g) … Voksne fra 18 år: 1 toppet ts (4 g)»: voksendosen går foran barnedosene
    new RegExp(`voksne?\\b[^.\\d|]{0,25}?:\\s*(?:\\d{1,2}\\s*[^.\\d|]{0,25}?\\(\\s*(?:ca\\.?\\s*)?)?${AMOUNT}${U}`),
    new RegExp(`${DOSE_WORD}[^.\\d]{0,60}?voksne?\\b[^.\\d]{0,30}?${AMOUNT}${U}`),
    new RegExp(`${DOSE_WORD}[^.\\d]{0,45}?${AMOUNT}${U}`),
    // «1 måleskje (ca. 5 g)», «1 porsjon = 10 g», «en teskje (5 ml)»
    new RegExp(`${DOSE_WORD}[^.]{0,60}?(?:måleskje|skje|scoop|ts|ss|porsjon|dose|teskje|spiseskje|stick|pose)[a-zæøå]*\\s*(?:\\(|=|på|tilsvarer)\\s*(?:ca\\.?\\s*)?${AMOUNT}${U}`),
    new RegExp(`${AMOUNT}${U}[^.\\d|]{0,25}?${PER_DAY}`),
  ];
  for (const re of tries) {
    const m = t.match(re);
    const v = m && Number(m[1].replace(',', '.'));
    if (v > 0 && v <= 60) return v;
  }
  return null;
}

// Grenser per kapsel/tablett for innhold i hele pakken
const UNIT_SANE = { o3: [20, 1500], d: [1, 500], mg: [5, 500] };
const SANE = { o3: [40, 5000], d: [1, 250], mg: [20, 1200] };

/**
 * @param raw  { name, text, nutritionText }
 * @param count antall kapsler/tabletter i pakken (eller null)
 * @param sub  underkategori (omega3, d, multi, magnesium, ...)
 * @param size  { g, ml } nettovekt eller volum, for pulver og flytende
 * @returns { upd, dd, ad, at } – enheter per dag, dagsdoser i pakken, innhold per dag og i hele pakken
 */
export function dosing(raw, count, sub, size = {}) {
  const text = `${raw.text || ''}\n${raw.nutritionText || ''}`;
  // Innholdstabellen er sikrere enn omtalen
  const first = (fn) => (raw.nutritionText ? fn(raw.nutritionText) : null) ?? fn(text);
  let upd = unitsPerDay(text);
  // «50 dagers forbruk» på 100 kapsler betyr 2 om dagen, også når tabellen bare viser innholdet i én
  const packDays = count ? dosesInPack(text) : null;
  if (upd === 1 && packDays && count / packDays >= 2 && Number.isInteger(count / packDays) && count / packDays <= 6 && !/(?:1|en|én|ett) (?:kapsel|tablett)[^.]{0,20}(?:daglig|om dagen|per dag)/i.test(text)) upd = count / packDays;
  let dd = count && upd ? Math.floor(count / upd) : null;
  if (!dd) {
    const pack = dosesInPack(text);
    if (pack && (!count || pack <= count)) {
      dd = pack;
      if (!upd && count && Number.isInteger(count / pack) && count / pack <= 6) upd = count / pack;
    }
  }
  if (!dd && !count) {
    for (const [unit, total] of [['g', size.g], ['ml', size.ml]]) {
      const v = total && amountPerDay(text, unit);
      const n = v ? Math.floor(total / v) : 0;
      if (n >= 3 && n <= 400) dd = n;
      if (dd) break;
    }
  }
  const ad = {};
  const keep = (k, v) => {
    if (v != null && v >= SANE[k][0] && v <= SANE[k][1]) ad[k] = Math.round(v * 10) / 10;
  };
  if (sub === 'omega3') keep('o3', first((t) => epaDhaPerDay(t, t === text ? raw.name : '', upd)));
  if (['d', 'multi', 'omega3'].includes(sub)) keep('d', first((t) => vitaminDPerDay(t, upd, sub === 'd' && t === text ? raw.name : null)));
  if (['magnesium', 'multi'].includes(sub)) keep('mg', first((t) => magnesiumPerDay(t, upd)));
  const at = {};
  for (const k of ['o3', 'd', 'mg']) if (ad[k] && dd) at[k] = Math.round(ad[k] * dd);
  if (count) {
    const unit = (k, v) => {
      if (!at[k] && v != null && v >= UNIT_SANE[k][0] && v <= UNIT_SANE[k][1]) at[k] = Math.round(v * count);
    };
    if (sub === 'omega3') unit('o3', first((t) => epaDhaPerDay(t, t === text ? raw.name : '', PER_UNIT)));
    if (sub === 'd') unit('d', first((t) => vitaminDPerDay(t, PER_UNIT, t === text ? raw.name : null)));
    if (sub === 'magnesium') unit('mg', first((t) => magnesiumPerDay(t, PER_UNIT)));
  }
  // Stemmer ikke innholdet med styrken i navnet, vises ingen av dem
  if (count) {
    for (const k of ['mg', 'o3', 'd']) {
      if (at[k] && nameConflict(raw.name, sub, k, at[k] / count)) {
        delete at[k];
        delete ad[k];
      }
    }
  }
  return { upd, dd, ad: Object.keys(ad).length ? ad : null, at: Object.keys(at).length ? at : null };
}

// Innhold per kapsel/tablett lest direkte fra en tekst, bare når det står tydelig hvor mange tallet gjelder for
export function perUnitFrom(text, sub) {
  const v = sub === 'omega3' ? epaDhaPerDay(text, '', PER_UNIT) : sub === 'd' ? vitaminDPerDay(text, PER_UNIT, null) : sub === 'magnesium' ? magnesiumPerDay(text, PER_UNIT) : null;
  const [lo, hi] = UNIT_SANE[{ omega3: 'o3', d: 'd', magnesium: 'mg' }[sub]] || [];
  return v >= lo && v <= hi ? Math.round(v * 10) / 10 : null;
}

// Målgruppe som bør vises (produkter for barn, gravide, eldre osv.)
// Strider innholdet per kapsel mot styrken i navnet? «Omega 3 650mg» kan ikke gi 990 mg EPA+DHA.
const NAME_STRENGTH = { mg: [/(\d{2,4})\s*(mg)\b/i, 0.4, 1.15, 'magnesium'], o3: [/(\d{3,4})\s*(mg)\b/i, 0, 1.05, 'omega3'], d: [/(\d{1,5}(?:[.,]\d+)?)\s*(µg|μg|mcg|ug|ie|iu)\b/i, 0.4, 1.15, 'd'] };
export function nameConflict(name, sub, key, per) {
  const [re, lo, hi, type] = NAME_STRENGTH[key];
  const m = sub === type && String(name || '').match(re);
  if (!m) return false;
  const v = Number(m[1].replace(',', '.')) / (/i[eu]/i.test(m[2]) ? 40 : 1);
  return per > v * hi || per < v * lo;
}

export function targetGroup(name) {
  const n = String(name || '').toLowerCase();
  if (/\bbarn(?:e\s?vit\w*|s|et)?\b|\b(?:kids|junior|child|children|baby)\b/.test(n)) return 'barn';
  if (/gravid|pregnan|prenatal|mamma|mor\b/.test(n)) return 'gravid';
  if (/\b[5-7]\d\s*(?:\+|pluss)|\bsenior/.test(n)) return '50+';
  if (/\b(kvinne|kvinner|woman|women|female|her)\b|multiwoman/.test(n)) return 'kvinner';
  if (/\b(mann|menn|man|men|male|him)\b|multiman/.test(n)) return 'menn';
  return null;
}
