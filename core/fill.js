// Samme produkt har samme innhold i alle butikker: fyll inn det én butikk mangler, fra en annen.
// Strekkode/navn kobler hele varen (mk). Uten størrelsen kobles også ulike pakninger av samme vare.

import { settlePwo } from './pwo.js';
import { multiple, strengthInName } from './dosing.js';

const base = (p) => {
  const k = p.mk ? p.mk.split('|').slice(0, 2).join('|') : null;
  return k && !k.endsWith('|') ? k : null;
};
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
// Ulike tall for samme navn betyr trolig ulike varianter (20 og 80 µg): da fylles ingenting inn
const agreed = (a) => (a?.length && Math.max(...a) <= Math.min(...a) * 1.1 ? median(a) : null);
const STRENGTH = { omega3: 'o3', d: 'd', magnesium: 'mg' };

// Ulik styrke for samme vare: siden går foran AI, og en dose forvekslet med én kapsel rettes til den laveste.
// Er kildene uenige på en annen måte, fjernes AI-tallene.
export function settleStrength(products) {
  const groups = new Map();
  for (const p of products) {
    const key = STRENGTH[p.sc];
    const k = base(p);
    if (p.c === 'vitaminer' && key && k && p.at?.[key] && p.cnt && !p.bd) (groups.get(k) || groups.set(k, []).get(k)).push({ p, key, u: p.at[key] / p.cnt });
  }
  let n = 0;
  const set = ({ p, key }, u) => {
    if (p.ad?.[key]) delete p.ad[key];
    if (u) {
      p.at[key] = Math.round(u * p.cnt);
      if (p.dd) p.ad = { ...(p.ad || {}), [key]: Math.round((p.at[key] / p.dd) * 10) / 10 };
    } else {
      delete p.at[key];
      delete p.atFrom;
    }
    n++;
  };
  for (const l of groups.values()) {
    // Tall regnet ut fra prosenten i navnet er anslag og må vike for tall fra en innholdstabell
    for (const x of l) if (!x.p.atFrom && x.key === 'o3' && Math.abs(x.u / (strengthInName(x.p.n) || Infinity) - 1) < 0.02) x.p.atFrom = 'navn';
    const page = l.filter((x) => x.p.atFrom !== 'ai' && x.p.atFrom !== 'navn');
    // Fasit: laveste sidetall. Bare mellom ulike butikker, for én butikk kan ha to varianter med nesten samme navn.
    const low = page.length ? page.reduce((a, b) => (b.u < a.u ? b : a)) : null;
    for (const x of page) if (x.p.s !== low.p.s && multiple(x.u, low.u)) set(x, low.u);
    if (low) {
      for (const x of l.filter((y) => y.p.atFrom === 'navn')) {
        set(x, low.u);
        x.p.atFrom = 'match';
      }
    }
    const ai = l.filter((x) => x.p.atFrom === 'ai');
    if (!ai.length) continue;
    const lo = Math.min(...ai.map((x) => x.u));
    const ref = low ? low.u : lo;
    const same = (u) => Math.abs(u / ref - 1) <= 0.1;
    if (low) ai.filter((x) => !same(x.u)).forEach((x) => set(x, multiple(x.u, ref) ? ref : null));
    else if (ai.some((x) => !same(x.u) && !multiple(x.u, ref))) ai.forEach((x) => set(x, null));
    else ai.filter((x) => !same(x.u)).forEach((x) => set(x, ref));
  }
  return n;
}

// Ingredienslisten er den samme i alle butikker: bruk den der en butikk ikke viser den
export function settleProtein(products) {
  const known = new Map();
  for (const p of products) {
    if (p.pf?.m) delete p.pf;
    const k = p.c === 'protein' && !p.bd && base(p);
    if (k && p.pf && !known.has(k)) known.set(k, p);
  }
  for (const p of products) {
    const src = p.c === 'protein' && !p.bd && !p.pf && known.get(base(p));
    // Fullverdig andel regnes i forhold til proteinprosenten, som kan være litt ulik
    if (src) p.pf = { ...src.pf, m: 1, ...(src.pf.eff !== undefined && src.pp && p.pp ? { eff: Math.round((src.pf.eff / src.pp) * p.pp * 10) / 10 } : {}) };
  }
}

// ai: ta også med AI-leste tall som kilde. Det som fylles inn, merkes da som AI-lest.
export function fillFromOthers(products, { ai = false } = {}) {
  settleStrength(products);
  settlePwo(products);
  settleProtein(products);
  const from = ai ? 'ai' : 'match';
  const ok = (f) => !f || (ai && f === 'ai');
  const byKey = new Map();
  const get = (k) => byKey.get(k) || byKey.set(k, { pp: [], pu: [], upd: [], per: [] }).get(k);
  const keys = (p) => [...new Set([p.mk, base(p)])].filter((k) => k && !p.bd);
  for (const p of products) {
    for (const k of keys(p)) {
      const e = get(k);
      if (p.pp && ok(p.ppFrom)) e.pp.push(p.pp);
      if (p.pu && ok(p.puFrom)) e.pu.push(p.pu);
      if (p.c === 'vitaminer') {
        if (p.upd && p.cnt && ok(p.ddFrom)) e.upd.push(p.upd);
        const s = STRENGTH[p.sc];
        if (s && p.at?.[s] && p.cnt && ok(p.atFrom)) e.per.push(p.at[s] / p.cnt);
      }
    }
  }
  const n = { protein: 0, dose: 0, styrke: 0 };
  for (const p of products) {
    for (const k of keys(p)) {
      const e = byKey.get(k);
      if (!p.pp && e.pp.length && ['protein', 'gainer', 'barer', 'drikke'].includes(p.c)) {
        p.pp = median(e.pp);
        p.ppFrom = from;
        n.protein++;
      }
      if (!p.pu && e.pu.length && (p.c === 'barer' || p.c === 'drikke')) {
        p.pu = median(e.pu);
        p.puFrom = from;
      }
      if (p.c !== 'vitaminer' || !p.cnt) continue;
      const upd = agreed(e.upd);
      if (!p.dd && upd && p.cnt >= upd) {
        p.upd = upd;
        p.dd = Math.floor(p.cnt / upd);
        p.ddFrom = from;
        n.dose++;
      }
      const s = STRENGTH[p.sc];
      const per = agreed(e.per);
      if (s && !p.at?.[s] && per) {
        p.at = { ...(p.at || {}), [s]: Math.round(per * p.cnt) };
        p.atFrom = from;
        if (p.dd && !p.ad?.[s]) p.ad = { ...(p.ad || {}), [s]: Math.round((p.at[s] / p.dd) * 10) / 10 };
        n.styrke++;
      }
    }
  }
  return n;
}
