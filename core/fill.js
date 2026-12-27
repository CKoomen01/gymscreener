// Samme produkt har samme innhold i alle butikker: fyll inn det én butikk mangler, fra en annen.
// Strekkode/navn kobler hele varen (mk). Uten størrelsen kobles også ulike pakninger av samme vare.

const base = (p) => {
  const k = p.mk ? p.mk.split('|').slice(0, 2).join('|') : null;
  return k && !k.endsWith('|') ? k : null;
};
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
// Ulike tall for samme navn betyr trolig ulike varianter (20 og 80 µg): da fylles ingenting inn
const agreed = (a) => (a?.length && Math.max(...a) <= Math.min(...a) * 1.1 ? median(a) : null);
const STRENGTH = { omega3: 'o3', d: 'd', magnesium: 'mg' };

// ai: ta også med AI-leste tall som kilde. Det som fylles inn, merkes da som AI-lest.
export function fillFromOthers(products, { ai = false } = {}) {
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
