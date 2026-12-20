// Døgndose og innhold per dag for vitaminer og helsekost, lest fra produktteksten.
// Gir antall enheter per dag (kapsler/tabletter), antall dagsdoser i pakken og innhold per dag:
//   o3: mg EPA+DHA, d: µg D-vitamin, mg: mg magnesium.
// Ren tekstparsing uten avhengigheter, så den kjører både i Node og nettleseren.

const NUM_WORDS = { en: 1, ett: 1, 'én': 1, ei: 1, one: 1, to: 2, two: 2, tre: 3, three: 3, fire: 4, four: 4 };
const N = String.raw`(\d{1,2}(?:\s*[–-]\s*\d{1,2})?|en|ett|én|ei|one|to|two|tre|three|fire|four)`;
const UNIT = String.raw`(kapsl(?:er|ene)?|kapsel|kapsell|kaps\b|kap\b|tablett(?:er|en)?|tabl?\b|tabs?\b|softgels?|tyggetablett(?:er)?|brusetablett(?:er)?|gummies|gummy|gummier|vingummi(?:er)?|caps(?:ules?)?\b|capsules?|tablets?|pastill(?:er)?|stk\b)`;
const PER_DAY = String.raw`(?:(?:1|en|én) gang(?:er)? (?:daglig|dagligt|om dagen)|dagligt|daglig|dagleg|per dag|pr\.? dag|om dagen|hver dag|i døgnet|per døgn|a day|per day|daily|each day)`;
const DOSE_WORD = String.raw`(?:anbefalt\s+)?(?:døgndose|daglig dose|dagsdose|døgnsdose|dagleg dose|dosering|anbefalt dose|anbefalt inntak|anbefalt bruk|bruksanvisning|serving size|porsjonsstørrelse|recommended (?:daily )?(?:dose|intake|use)|suggested use|directions)`;

function toNum(s) {
  const t = String(s).trim().toLowerCase();
  if (t in NUM_WORDS) return NUM_WORDS[t];
  const m = t.match(/^(\d{1,2})/); // «1-2 kapsler» → 1 (laveste anbefalte dose)
  return m ? Number(m[1]) : null;
}

// Helsepåstander som «effekten oppnås ved et daglig inntak på 250 mg EPA og DHA» er ikke innholdet
const CLAIM = /[^.\n]*(?:daglig inntak (?:på|av)|inntak på (?:minst )?\d|oppnås ved|ved et inntak|daily intake of|intake of \d|referanseinntak for)[^.\n]*[.\n]?/gi;

function clean(text) {
  return String(text || '')
    .replace(CLAIM, ' ')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]*\|[ \t]*/g, ' | ')
    .replace(/(\d)\.(\d{3})\b/g, '$1$2'); // «2.000 mg» → «2000 mg»
}

// Antall kapsler/tabletter per dag
export function unitsPerDay(text) {
  const t = clean(text).toLowerCase();
  const tries = [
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
  const m = t.match(new RegExp(`(?:innhold|næringsinnhold|inneholder)\\s+(?:per|pr\\.?)\\s+${N}\\s*${UNIT}`, 'i'));
  if (m) {
    const n = toNum(m[1]);
    if (n >= 1 && n <= 6) return n;
  }
  return null;
}

// Hva et tall i teksten gjelder for: dagsdose, eller N kapsler/tabletter. Ser bakover fra posisjonen.
// Hva et tall gjelder for: «per dagsdose», «per kapsel», «per 2 kapsler», «hver kapsel», «To kapsler gir»,
// og tabelloverskrifter som «Innhold: | 1 kapsel | 2 kapsler» (første kolonne)
const BASIS_SRC = String.raw`(?:per|pr\.?|i hver|in each|each)\s+(?:(?:anbefalt\s+)?(?:daglig\s+anbefalt\s+)?(?<day>daglig(?:\s+anbefalt)? dose|døgndose|dagsdose|daily dose|serving|porsjon|dose)|(?<pn>${N})?\s*${UNIT})|(?<each>hver|each)\s+${UNIT}|(?<gn>${N})\s*${UNIT}\s+(?:gir|inneholder|contains?|provides?)|(?:innhold|næringsinnhold|inneholder)\s*(?:per|pr\.?)?\s*:?\s*\|?\s*(?<hn>${N})\s*${UNIT}|(?<day2>(?:anbefalt\s+)?(?:døgndose|daglig dose|dagsdose))\b[^.\d]{0,40}?\b(?:gir|inneholder|gives?)`;

function basisFrom(g, upd) {
  if (g.day || g.day2) return { units: upd || null, day: true, explicit: true };
  if (g.each) return { units: 1, day: false, explicit: true };
  const raw = g.gn || g.hn || g.pn;
  const n = raw ? toNum(raw) : 1;
  return { units: n, day: upd ? n === upd : false, explicit: true };
}

function basisAt(t, idx, upd, end) {
  // «250 mg magnesium per dose»: basis rett etter tallet går foran
  if (end != null) {
    const f = t.slice(end, end + 50).match(new RegExp(`^[^.\\n\\d]{0,25}?(?:${BASIS_SRC})`, 'i'));
    if (f) return basisFrom(f.groups, upd);
  }
  // Basis må stå i samme setning (tabeller har sjelden punktum, så de beholder overskriften sin)
  let before = t.slice(Math.max(0, idx - 700), idx);
  const stop = Math.max(before.lastIndexOf('. '), before.lastIndexOf('.\n'));
  if (stop >= 0) before = before.slice(stop + 2);
  let last = null;
  for (const m of before.matchAll(new RegExp(BASIS_SRC, 'gi'))) last = m;
  if (!last) return { units: upd || null, day: true, explicit: false };
  return basisFrom(last.groups, upd);
}

// Mengde per dag ut fra mengde oppgitt per «basis»
function perDay(value, basis, upd) {
  if (basis.day) return value;
  if (!upd || !basis.units) return null;
  return (value / basis.units) * upd;
}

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
  return vals.find((x) => x.basis.explicit) || vals[0] || null;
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
  const nm = String(name || '').match(/(\d{2})\s*%.{0,20}?(\d{3,4})\s*mg|(\d{3,4})\s*mg.{0,20}?(\d{2})\s*%/i);
  if (nm && upd) {
    const pct = Number(nm[1] || nm[4]);
    const mg = Number(nm[2] || nm[3]);
    if (pct >= 15 && pct <= 95) return ((mg * pct) / 100) * upd;
  }
  return null;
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
    return perDay(ug, m.basis, upd);
  }
  // Styrke i navnet («2000 IE», «90x40mcg») gjelder per kapsel/tablett
  const n = String(name || '').match(/(?:\d+\s*[x×]\s*)?(\d{1,4}(?:[.,]\d+)?)\s*(µg|μg|mcg|ug|ie|iu)\b/i);
  if (n && upd) {
    const v = Number(n[1].replace(',', '.'));
    return (/ie|iu/i.test(n[2]) ? v / 40 : v) * upd;
  }
  return null;
}

export function magnesiumPerDay(text, upd) {
  const t = clean(text);
  const m = firstValue(
    t,
    /\bmagnesium\b(?!stearat|salt|\s*stearat)(?:\s*\([^)]{0,40}\))?[^0-9\n]{0,15}?(?:\|\s*)?(\d{2,4}(?:[.,]\d+)?)\s*(mg)\b/i,
    upd,
    /(\d{2,4}(?:[.,]\d+)?)\s*(mg)\s+(?:elementært\s+|rent\s+)?magnesium\b(?!stearat)(?!\s*[:|])/i
  );
  if (!m) return null;
  return perDay(m.v, m.basis, upd);
}

// «30 porsjoner», «50 dagers forbruk», «rekker i 40 dager»: antall dagsdoser direkte
export function dosesInPack(text) {
  const t = clean(text).toLowerCase();
  const m =
    t.match(/(\d{1,3})\s*(?:porsjoner|servings|dagsdoser|daglige doser)\b/) ||
    t.match(/(\d{2,3})(?:\s*[–-]\s*\d{2,3})?\s*dagers?\s*(?:forbruk|bruk|forsyning|supply)/) ||
    t.match(/(?:rekker|holder|varer)\s+(?:i\s+|til\s+|for\s+)?(?:hele\s+|ca\.?\s+|cirka\s+)?(\d{2,3})\s*dager/) ||
    t.match(/(\d{2,3})\s*days?\s*supply/);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 10 && n <= 800 ? n : null;
}

const SANE = { o3: [40, 5000], d: [1, 250], mg: [20, 1200] };

/**
 * @param raw  { name, text, nutritionText }
 * @param count antall kapsler/tabletter i pakken (eller null)
 * @param sub  underkategori (omega3, d, multi, magnesium, ...)
 * @returns { upd, dd, ad } – enheter per dag, dagsdoser i pakken, innhold per dag
 */
export function dosing(raw, count, sub) {
  const text = `${raw.text || ''}\n${raw.nutritionText || ''}`;
  let upd = unitsPerDay(text);
  let dd = count && upd ? Math.floor(count / upd) : null;
  if (!dd) {
    const pack = dosesInPack(text);
    if (pack && (!count || pack <= count)) {
      dd = pack;
      if (!upd && count && Number.isInteger(count / pack) && count / pack <= 6) upd = count / pack;
    }
  }
  const ad = {};
  const keep = (k, v) => {
    if (v != null && v >= SANE[k][0] && v <= SANE[k][1]) ad[k] = Math.round(v * 10) / 10;
  };
  if (sub === 'omega3') keep('o3', epaDhaPerDay(text, raw.name, upd));
  if (['d', 'multi', 'omega3'].includes(sub)) keep('d', vitaminDPerDay(text, upd, sub === 'd' ? raw.name : null));
  if (['magnesium', 'multi'].includes(sub)) keep('mg', magnesiumPerDay(text, upd));
  return { upd, dd, ad: Object.keys(ad).length ? ad : null };
}

// Målgruppe som bør vises (produkter for barn, gravide, eldre osv.)
export function targetGroup(name) {
  const n = String(name || '').toLowerCase();
  if (/\b(barn|kids|junior|child|children|baby)\b|for barn/.test(n)) return 'barn';
  if (/gravid|pregnan|prenatal|mamma|mor\b/.test(n)) return 'gravid';
  if (/50\s*\+|60\s*\+|65\s*\+|senior/.test(n)) return '50+';
  if (/\b(kvinne|kvinner|woman|women|female|her)\b/.test(n)) return 'kvinner';
  if (/\b(mann|menn|man|men|male|him)\b/.test(n)) return 'menn';
  return null;
}
