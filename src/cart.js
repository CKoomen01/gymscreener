import { defaultUnit } from '../core/pricing.js';

const KEY = 'gymscreener-cart-v1';
const same = (n, prod) => n.k && (n.k === (prod.liveOf || prod.k) || (n.mk && n.mk === prod.mk));

// Legger én bestemt vare i handlekurven. Kurven leter etter samme vare i alle butikkene.
export function addToCart(prod) {
  let list = [];
  try {
    list = JSON.parse(localStorage.getItem(KEY)) || [];
  } catch {
    /* tom kurv */
  }
  // Den ferdig utfylte eksempelkurven (1 kg protein og 1 kg kreatin) erstattes
  const example = list.length === 2 && list.every((n) => !n.k && !n.q && !n.subs?.length && !n.groups?.length && Number(n.amount) === 1) && list[0].cat === 'protein' && list[1].cat === 'kreatin';
  if (example) list = [];
  const hit = list.find((n) => same(n, prod));
  if (hit) hit.amount = String((Number(hit.amount) || 0) + 1);
  else list.push({ id: Date.now(), k: prod.liveOf || prod.k, mk: prod.bd ? null : prod.mk, name: prod.n, cat: prod.c, subs: [], groups: [], q: '', amount: '1', unit: 'pk', base: defaultUnit(prod.c), allowShort: !!prod.sd });
  localStorage.setItem(KEY, JSON.stringify(list));
  localStorage.setItem('gymscreener-cart-mode', JSON.stringify('amount'));
}

export const isWanted = (n, p) => (p.liveOf || p.k) === n.k || (!!n.mk && !p.bd && p.mk === n.mk);
