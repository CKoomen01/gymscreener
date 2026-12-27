// Proteinkvalitet: finner billig fyll (kollagen, glycin, taurin o.l.) i ingredienslisten, og leser leucin fra aminosyretabellen.
// pf: { f: ['kollagen'], big: 1, low: 1, leu: gram per 100 g protein, eff: fullverdig protein i %, k: 1 }
//   big = fyllet står så tidlig i listen at det betyr noe, k = selve proteinet er kollagen

export const MIN_LEUCINE = 7; // myse har rundt 10 g per 100 g protein, soya og ert rundt 8, kollagen rundt 3
const FILL = [
  ['kollagen', /kol+agen|col+agen|gelatin/],
  ['glycin', /gl[yi][cs]in(?!at|erol|erin)/],
  ['taurin', /taurin/],
  ['glutamin', /glutamin(?!syre|s[yä]ra|ic|ase|rik)/],
  ['kreatin', /kreatin|creatin/],
  ['alanin', /(?<!fenyl|phenyl|beta[\s-]?)\balanin/],
];
const num = (s) => Number(String(s).replace(',', '.'));
const clean = (t) => String(t || '').replace(/\u00a0/g, ' ').replace(/\*/g, '').replace(/\s*\|\s*/g, ' | ').toLowerCase();

// Hver ingrediensliste i teksten (ofte én per smak)
export function ingredientLists(text) {
  const t = clean(text);
  return [...t.matchAll(/(?:ingrediens(?:er|liste)?|ingredients)(?: og allergener| & allergener)?[^:\n]{0,30}[:\n]\s*([^\n]{15,900})/g)]
    .map((m) => m[1].split(/allergen|kan inneholde|oppbevar|aminosyre(?:profil|r)|næringsinn|essensielle/)[0])
    .filter((l) => (l.match(/,/g) || []).length >= 1 && !/\d\s*(?:m?g)\b.*\d\s*(?:m?g)\b.*\d\s*(?:m?g)\b/.test(l));
}

// Fyll før aroma og søtstoff er en hovedingrediens. Etter aroma er mengden så liten at den ikke betyr noe.
function fillIn(list) {
  const cut = list.search(/arom|smak|søt|sukralose|sucralose|acesulfam|fortykning|stabilisator|kakao/);
  const head = cut < 0 ? list : list.slice(0, cut);
  const out = [];
  for (const [name, re] of FILL) {
    const m = head.match(re);
    if (m) out.push({ name, pct: num(head.slice(m.index).match(/^[^,(]{0,30}\(\s*(\d{1,2}(?:[.,]\d+)?)\s*%/)?.[1] || 0) || null, first: head.slice(0, m.index).split(',').length === 1 });
  }
  return out;
}

// Gram av en aminosyre per 100 g protein. Bare når det står hva tallet gjelder for.
export function aminoPer100(text, re, pp) {
  const t = clean(text);
  const m = t.match(new RegExp(`(?<![a-zæøå])(?:l-)?(?:${re})[a-z/ ]{0,14}?\\s*[:|]?\\s*(\\d{1,5}(?:[.,]\\d+)?)\\s*\\)?\\s*(\\(?mg\\)?|\\(?g\\)?(?![a-z]))?`));
  if (!m) return null;
  // Uten en hel aminosyretabell er tallet ofte bare det som er tilsatt ekstra
  if (['lysin', 'valin', 'isoleu[cs]in', 'th?reonin', 'metionin|methionin'].filter((x) => new RegExp(`(?:${x})[a-z/ ]{0,14}\\s*[:|]?\\s*\\d`).test(t)).length < 3) return null;
  const head = t.slice(Math.max(0, m.index - 900), m.index);
  // Nærmeste «per 100 g protein», «per 100 g» eller «25 g |» før tallet
  const bases = [...head.matchAll(/(?:per|pr\.?|\/|\||\n)\s*(\d{1,3})\s*(?:g|gram)\s*(protein|whey protein)?\s*(?=[|)\n:,]|$)|(?:per|pr\.?)\s*(\d{1,3})\s*(?:g|gram)\s*(protein|whey protein)?/g)];
  const amino = Math.max(head.lastIndexOf('aminosyre'), head.lastIndexOf('amino'));
  // Radene over («protein | 77 g | 19 g») er ikke en overskrift, så en bar «25 g» teller bare når cellen foran er tekst
  const isHead = (x) => {
    const prev = head.slice(0, x.index).split(/[|\n]/).map((c) => c.trim()).filter(Boolean).pop() || '';
    return /^(?:per|pr)/.test(x[0]) || !/\d|protein|salt|fett|karbo|sukker|fiber|energi/.test(prev);
  };
  const b = bases.find((x) => amino >= 0 && x.index > amino) || bases.filter(isHead).pop();
  // «Aminosyreprofil % av proteinet»
  const share = amino >= 0 && /% (?:av|of) (?:total(?:t)? )?protein/.test(head.slice(amino, amino + 80));
  if (!b && !share) return null;
  const grams = share ? 100 : Number(b[1] || b[3]);
  const ofProtein = share || !!(b[2] || b[4]);
  let v = num(m[1]);
  if (/mg/.test(m[2] || '') || v > 100) v /= 1000;
  if (!ofProtein && !pp) return null;
  const per100 = (v / grams) * 100;
  return Math.round((ofProtein ? per100 : (per100 / pp) * 100) * 10) / 10;
}

// Kollagen har mange ganger mer glycin enn leucin, alt annet protein har mindre. Forholdet krever ikke at vi vet hva tabellen er per.
function collagenByRatio(text) {
  const t = clean(text);
  const read = (re) => {
    const m = t.match(new RegExp(`(?<![a-zæøå])(?:l-)?(?:${re})[a-z/ ]{0,14}?\\s*[:|]?\\s*\\|?\\s*(\\d{1,5}(?:[.,]\\d+)?)\\s*\\)?\\s*\\(?m?g\\b`));
    const before = t.match(new RegExp(`(\\d{1,5}(?:[.,]\\d+)?)\\s*g\\s+(?:l-)?(?:${re})\\b`));
    return num((before || m)?.[1] || 0);
  };
  const gly = read('gl[yi][cs]in');
  const leu = read('leu[cs]in');
  return gly > 0 && leu > 0 && gly > 2 * leu && /histidin/.test(t) && /arginin/.test(t);
}

/** @returns pf-feltet eller null når ingenting er kjent */
export function proteinQuality(raw, pp, sub) {
  const text = `${raw.text || ''}\n${raw.nutritionText || ''}`;
  const name = String(raw.name || '').toLowerCase();
  const out = {};
  const lists = ingredientLists(text);
  const fills = lists.map(fillIn);
  // Må stå i minst halvparten av listene (én smak kan skille seg ut)
  const count = new Map();
  for (const l of fills) for (const f of l) (count.get(f.name) || count.set(f.name, []).get(f.name)).push(f);
  const real = [...count].filter(([, l]) => l.length * 2 >= lists.length);
  const collagen = /kol+agen|kal+agen|col+agen|gelatin/.test(name) || real.some(([n, l]) => n === 'kollagen' && l.every((f) => f.first)) || collagenByRatio(text);
  const leu = aminoPer100(text, 'leu[cs]in', pp);
  const gly = aminoPer100(text, 'gl[yi][cs](?:in|iini)', pp);
  if (leu >= 1 && leu <= 16) out.leu = leu;
  if (collagen && !/whey|myse|kasein/.test(name)) return { ...out, k: 1, eff: 0, low: 1 };
  if (real.length) {
    out.f = real.map(([n]) => n);
    const pct = real.map(([, l]) => l[0].pct);
    // «glysin, lysin og alanin (samlet 20 %)»
    const together = num(lists.join(' ').match(/samlet\s*(\d{1,2}(?:[.,]\d+)?)\s*%/)?.[1] || 0);
    const sum = together || (pct.every((x) => x > 0) ? pct.reduce((a, b) => a + b, 0) : 0);
    if (pp && sum) out.eff = Math.max(0, Math.round((pp - sum) * 10) / 10);
    // Er aminosyrene som i ren myse, er tilsetningen for liten til å bety noe. Taurin og kreatin vises ikke i slike tabeller.
    else if (!(out.leu >= 9 && (gly === null || gly <= 3)) || out.f.some((x) => x === 'taurin' || x === 'kreatin')) out.big = 1;
    else delete out.f;
  }
  // Aminosyretabellen avslører fyll: myse har rundt 1,5–2 g glycin per 100 g protein, kollagen over 20
  if (gly > 6 && gly <= 40 && pp && sub !== 'vegan') {
    const share = Math.min(1, (gly - 2) / 20);
    out.eff = Math.round(pp * (1 - share) * 10) / 10;
    if (share > 0.7) out.k = 1;
    else out.f = out.f || ['glycin eller kollagen'];
    delete out.big;
  }
  if (out.leu && out.leu < MIN_LEUCINE) out.low = 1;
  return Object.keys(out).length ? out : null;
}

// Protein per 100 g som teller i prisen: uten kjent fyll. 0 når proteinet er kollagen.
export const usefulProtein = (p) => (p.pf?.k ? 0 : p.pf?.eff !== undefined ? p.pf.eff : p.pp);
// Fyll av ukjent mengde: kan ikke regnes om, så varen står etter de rene og er ikke med i planer
export const unclearProtein = (p) => p.c === 'protein' && (!!p.pf?.big || !!p.pf?.k);
