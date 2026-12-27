// Feilsjekk etter hvert skann: finner priser og mengder som ikke kan stemme, så de ikke havner øverst.
// Varen skjules ikke. Den får p.q (grunnen), står nederst i rangeringen og holdes utenfor kurver og forsiden.
import { perUnit, defaultUnit, isSample } from './pricing.js';
import { priceStats, seriesKey } from './history.js';

// Laveste pris per enhet som er troverdig i Norge. Satt godt under de billigste ekte tilbudene.
export const FLOOR = { protein: 110, kreatin: 110, pwo: 110, aminosyrer: 90, gainer: 45, karbo: 25, barer: 4, drikke: 6, vitaminer: 0.12 };
// Virkestoff billigere enn dette (kr per g EPA+DHA, g magnesium, mg D-vitamin) er feillest, ikke et kupp
const STRENGTH_FLOOR = { omega3: ['gO3', 2, 'o3'], magnesium: ['gMg', 3, 'mg'], d: ['mgD', 3, 'd'] };
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

export function checkProducts(products, history) {
  const groups = new Map();
  const price = (p) => {
    const l = p.v.filter((v) => v.st && v.p > 0).map((v) => v.p);
    return l.length ? Math.min(...l) : null;
  };
  for (const p of products) if (p.mk && !p.sd && !p.bd && price(p)) (groups.get(p.mk) || groups.set(p.mk, []).get(p.mk)).push(p);
  const out = [];
  for (const p of products) {
    delete p.q;
    const low = price(p);
    if (!low || isSample(p) || p.bd) continue;
    const [su, floor, key] = STRENGTH_FLOOR[p.sc] || [];
    const sm = su ? perUnit(low, p, su) : null;
    if (sm !== null && sm < floor) {
      if (p.at) delete p.at[key];
      if (p.ad) delete p.ad[key];
    }
    const unit = p.c === 'pwo' ? 'kg' : defaultUnit(p.c);
    // Under 3 kr per full dose er innholdet eller antall porsjoner lest feil
    if (p.pw && perUnit(low, p, 'fullDose') !== null && perUnit(low, p, 'fullDose') < 3) delete p.pw;
    const m = perUnit(low, p, unit);
    let why = null;
    if (m !== null && m < FLOOR[p.c]) why = 'Prisen per enhet er usannsynlig lav. Vekten eller antallet kan være lest feil.';
    // Protein over 97 % eller en gainer med mer protein enn isolat finnes ikke
    else if (p.pp && (p.pp > 97 || (p.c === 'gainer' && p.pp > 65))) why = 'Proteininnholdet ser feil ut.';
    else {
      const others = (groups.get(p.mk) || []).filter((x) => x.s !== p.s).map(price);
      if (others.length >= 2 && !p.sd && !p.v.some((v) => v.lp) && low < median(others) * 0.35) why = 'Prisen er under en tredel av prisen for samme vare i andre butikker.';
      else if (history && !p.v.some((v) => v.lp)) {
        // Stort fall uten at butikken melder om kampanje: ofte byttet pakningsstørrelse eller stykkpris
        const v = p.v.find((x) => x.st && x.p === low);
        const st = priceStats(history, seriesKey(p.k, v.id), v.p);
        if (st?.days >= 7 && st.vsMean <= -0.7) why = 'Prisen har falt over 70 % uten at butikken oppgir tilbud.';
      }
    }
    if (why) {
      p.q = why;
      out.push(p);
    }
  }
  return out;
}
