// Butikkhelse: finner butikker som har sluttet å gi ferske priser, eller som plutselig gir langt færre varer.
// Ren logikk uten nettverk. E-posten sendes fra scripts/watch.mjs.

const HOUR = 3600000;
export const STALE_HOURS = 48; // eldre priser enn dette merkes på siden og holdes unna topplistene
export const DROP_SHARE = 0.6; // varsle når antall varer er under 60 % av det vanlige

export function ageHours(shopState, now = Date.now()) {
  const t = Date.parse(shopState?.scannedAt || '');
  return Number.isFinite(t) ? (now - t) / HOUR : Infinity;
}

export const isStale = (shopState, now) => ageHours(shopState, now) > STALE_HOURS;

// Butikker med for gamle priser
export function staleShops(shops, now = Date.now()) {
  return new Set(Object.entries(shops || {}).filter(([, s]) => isStale(s, now)).map(([id]) => id));
}

// Butikker uten nye priser på to uker holdes helt utenfor siden
export const DEAD_DAYS = 14;
export function deadShops(shops, now = Date.now()) {
  return new Set(Object.entries(shops || {}).filter(([, s]) => ageHours(s, now) > DEAD_DAYS * 24).map(([id]) => id));
}

const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

/**
 * @param state { [shop]: { counts: number[], alerted: null|'gammel'|'faa' } } fra forrige kjøring
 * @returns { problems: [{shop, kind, text}], recovered: [shop], state }
 * Hvert problem meldes én gang, og én gang når det er løst.
 */
export function checkHealth(shops, state = {}, now = Date.now()) {
  const next = {};
  const problems = [];
  const recovered = [];
  for (const [id, s] of Object.entries(shops || {})) {
    const old = state[id] || { counts: [], alerted: null };
    const counts = [...(old.counts || [])];
    const usual = counts.length >= 3 ? median(counts) : null;
    let kind = null;
    let text = '';
    if (isStale(s, now)) {
      const days = Math.floor(ageHours(s, now) / 24);
      kind = 'gammel';
      text = `${Number.isFinite(days) ? `Ingen nye priser på ${days} døgn` : 'Ingen vellykkede skann ennå'}${s.reason ? `: ${s.reason}` : ''}.`;
    } else if (usual >= 20 && s.status === 'ok' && s.count < usual * DROP_SHARE) {
      kind = 'faa';
      text = `Fant bare ${s.count} varer, mot vanligvis rundt ${usual}.`;
    }
    if (kind && kind !== old.alerted) problems.push({ shop: id, kind, text });
    if (!kind && old.alerted) recovered.push(id);
    // Tell bare vellykkede skann, maks fem døgn (30 skann), så et varig nytt nivå etter hvert blir det vanlige
    if (s.status === 'ok') counts.push(s.count);
    next[id] = { counts: counts.slice(-30), alerted: kind };
  }
  return { problems, recovered, state: next };
}
