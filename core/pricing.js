// Prisberegning: medlemspris, rabattkoder, førstekjøpsrabatt, frakt og handlekurv-optimalisering.
import { SHOPS, shippingCost } from './shops.js';
import { fullDoses } from './pwo.js';
import { usefulProtein } from './protein.js';

// settings: { members: {shop:true}, firstTime: {shop:true}, points: bool, codes: bool, delivery: 'cheapest'|'home', shipOverride: {shop:{cheapest,home}} }

export function unitPrice(variant, shopId, settings) {
  const member = settings?.members?.[shopId];
  let p = variant.p;
  let kind = variant.lp ? 'kampanje' : 'ordinær';
  if (member && variant.mp && variant.mp < p) {
    p = variant.mp;
    kind = 'medlemspris';
  }
  return { price: p, kind, onSale: !!variant.lp || kind === 'medlemspris' };
}

function codeApplies(code, cat) {
  if (code.scope === 'alle') return true;
  if (code.scope === 'protein') return cat === 'protein';
  return code.scope === cat;
}

// Mulige ordrerabatter for én butikk. Butikkene oppgir at koder/tilbud ikke kan kombineres,
// så bare den beste ene rabatten brukes, og bare på varer som ikke allerede er nedsatt.
function orderDiscounts(shopId, lines, settings, promos) {
  const shop = SHOPS[shopId];
  const out = [];
  const regular = lines.filter((l) => !l.onSale);
  const regSum = regular.reduce((s, l) => s + l.price * l.qty, 0);
  const fp = shop.firstPurchase;
  // Kontorabatter som IKKE kan kombineres, konkurrerer med kodene om å være den beste rabatten
  for (const p of shop.perks || []) {
    if (p.stack || !settings?.perks?.[`${shopId}:${p.id}`]) continue;
    // Unntak: merker i navnet (f.eks. Barebells) og outlet/kort dato
    const excl = p.exclude ? new RegExp(p.exclude, 'i') : null;
    const ok = lines.filter((l) => !(excl && excl.test(l.name || '')) && !(p.excludesOutlet && l.sd) && !(p.excludesSale && l.onSale));
    const base = ok.reduce((s, l) => s + l.price * l.qty, 0);
    if (base > 0) out.push({ label: `${p.name} ${p.pct} %`, amount: (base * p.pct) / 100, source: p.desc });
  }
  if (fp && settings?.firstTime?.[shopId]) {
    const base = fp.excludesSale ? regSum : lines.reduce((s, l) => s + l.price * l.qty, 0);
    if (base > 0) out.push({ label: `Førstekjøp ${fp.pct} %`, amount: (base * fp.pct) / 100, source: fp.desc });
  }
  if (settings?.codes !== false) {
    for (const c of promos?.codes || []) {
      if (c.type === 'unknown' || !c.value) continue;
      if (c.validUntil && Date.parse(c.validUntil) < Date.now()) continue;
      // Noen koder gjelder uttrykkelig også nedsatte varer; ellers bare ordinære varer
      const pool = c.appliesToSale ? lines : regular;
      const scoped = pool.filter((l) => codeApplies(c, l.cat) && !(c.excludesDrinks && l.cat === 'drikke'));
      const base = scoped.reduce((s, l) => s + l.price * l.qty, 0);
      if (base <= 0 || base < (c.minOrder || 0)) continue;
      const amount = c.type === 'percent' ? (base * c.value) / 100 : Math.min(c.value, base);
      out.push({ label: `Kode ${c.code}`, amount, source: c.text, code: c.code });
    }
  }
  out.sort((a, b) => b.amount - a.amount);
  return out;
}

// Faktor for rabatter som alltid gjelder i en butikk (f.eks. 5 % studentrabatt -> 0,95)
export function perkFactor(shopId, settings) {
  return (SHOPS[shopId]?.perks || []).filter((p) => p.stack && settings?.perks?.[`${shopId}:${p.id}`]).reduce((f, p) => f * (1 - p.pct / 100), 1);
}

// Anslått frakt når butikken bare viser prisen i kassen
export const UNKNOWN_SHIPPING = 79;

// Varepris med toll og mva. for butikker som sender fra utlandet (uten frakt og gebyr)
export function landedPrice(price, prod) {
  const imp = SHOPS[prod.s]?.importCost;
  return imp ? (price + ((prod.g || 0) / 1000) * imp.dutyPerKg) * (1 + imp.vatPct / 100) : price;
}

// lines: [{price, onSale, qty, cat, kg}]

export function orderTotal(shopId, lines, settings, promos) {
  const shop = SHOPS[shopId];
  const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const discounts = orderDiscounts(shopId, lines, settings, promos);
  const best = discounts[0] || null;
  // Ekstra rabatter du har krysset av for (f.eks. studentrabatt) som kommer i tillegg til alt annet
  const stacked = (shop.perks || [])
    .filter((p) => p.stack && settings?.perks?.[`${shopId}:${p.id}`])
    .map((p) => ({ label: `${p.name} ${p.pct} %`, pct: p.pct, source: p.desc }));
  let afterDiscount = subtotal - (best?.amount || 0);
  for (const p of stacked) {
    p.amount = (afterDiscount * p.pct) / 100;
    afterDiscount -= p.amount;
  }
  const kg = lines.reduce((s, l) => s + (l.kg || 0) * l.qty, 0);
  const override = settings?.shipOverride?.[shopId];
  // Fraktgrense fra butikkens banner (f.eks. kampanje med lavere grense) brukes når den er lavere
  const banner = promos?.freeShippingBanner;
  const known = shippingCost(
    shop,
    afterDiscount,
    settings?.delivery || 'cheapest',
    kg,
    banner && shop.shipping.free && banner < shop.shipping.free ? { ...(override || {}), free: banner } : override
  );
  const freeAt = banner && shop.shipping.free ? Math.min(banner, shop.shipping.free) : shop.shipping.free;
  // Ukjent frakt regnes med som et anslag, så butikken ikke ser billigere ut enn den er
  const imp = shop.importCost;
  const shipping = (known ?? UNKNOWN_SHIPPING) + (imp ? imp.fee : 0);
  const freight = known ?? UNKNOWN_SHIPPING;
  const duty = imp ? kg * imp.dutyPerKg : 0;
  const importTax = imp ? duty + ((afterDiscount + freight + duty) * imp.vatPct) / 100 : 0;
  const pointsPct = settings?.points && settings?.members?.[shopId] ? shop.membership?.pointsPct || 0 : 0;
  const points = (afterDiscount * pointsPct) / 100;
  return {
    shop: shopId,
    subtotal,
    discount: best,
    perks: stacked,
    otherDiscounts: discounts.slice(1),
    shipping,
    importTax, // toll og mva. ved kjøp fra utlandet
    importFee: imp ? imp.fee : 0,
    shippingEstimated: known === null || !!imp,
    freeShippingAt: freeAt,
    missingForFree: freeAt && afterDiscount < freeAt ? freeAt - afterDiscount : 0,
    points,
    total: afterDiscount + shipping + importTax - points,
  };
}

// Virkestoff i hele pakken (mg EPA+DHA, mg magnesium, µg D-vitamin). 0 når det er ukjent.
const actives = (prod, k) => prod.at?.[k] || (prod.ad?.[k] && prod.dd ? prod.ad[k] * prod.dd : 0);

// D-vitamin per dag (eller per kapsel når dosen er ukjent) over øvre trygge grense for voksne
export const overSafeD = (prod) => (prod.ad?.d || (prod.cnt && prod.at?.d ? prod.at.d / prod.cnt : 0)) > 100;

// Typer der styrken avgjør hva du får for pengene
export const STRENGTH_UNIT = { omega3: 'gO3', magnesium: 'gMg', d: 'mgD' };
const STRENGTH_UNITS = new Set(Object.values(STRENGTH_UNIT));
// Enhetene som gir mening når akkurat disse typene er valgt
export const unitsFor = (cat, subs = []) => CAT_UNITS[cat].filter((u) => !STRENGTH_UNITS.has(u) || (subs.length === 1 && STRENGTH_UNIT[subs[0]] === u));
export const bestUnit = (cat, subs = []) => (cat === 'vitaminer' && subs.length === 1 && STRENGTH_UNIT[subs[0]]) || defaultUnit(cat);

// Mengde én pakke leverer, i valgt enhet
export function amountPerPackage(prod, unit) {
  if (unit === 'pk') return 1; // hele pakker av en bestemt vare
  if (prod.bd) return null; // pakke med ulike produkter: enhetsprisen gir ikke mening
  switch (unit) {
    case 'kg':
      return prod.g ? prod.g / 1000 : null;
    case 'kgProtein':
      // Kjent fyll (kollagen, glycin o.l.) trekkes fra
      return prod.g && prod.pp ? (prod.g * usefulProtein(prod)) / 100 / 1000 || null : null;
    case 'kgActive':
      return prod.ag ? prod.ag / 1000 : prod.c === 'kreatin' && prod.sc === 'monohydrat' && prod.g ? prod.g / 1000 : null;
    case 'stk':
      return prod.cnt || (prod.c === 'barer' || prod.c === 'drikke' ? 1 : null);
    case 'gProtein':
      return prod.pu ? prod.pu * (prod.cnt || 1) : null;
    case 'doser':
      return prod.dd || null;
    case 'fullDose':
      return fullDoses(prod.pw);
    case 'gO3':
      // Gram EPA+DHA i hele pakken
      return actives(prod, 'o3') / 1000 || null;
    case 'gMg':
      return actives(prod, 'mg') / 1000 || null;
    case 'mgD':
      // Megadoser over trygg grense (100 µg per dag) rangeres ikke, selv om de er billige per mg
      return overSafeD(prod) ? null : actives(prod, 'd') / 1000 || null;
    default:
      return null;
  }
}

export const UNIT_LABEL = { kg: 'kr/kg', kgProtein: 'kr/kg protein', kgActive: 'kr/kg kreatin', stk: 'kr/stk', gProtein: 'kr/100 g protein', doser: 'kr/dagsdose', fullDose: 'kr/full dose', gO3: 'kr/g EPA+DHA', gMg: 'kr/g magnesium', mgD: 'kr/mg D-vitamin', pk: 'kr/pakke' };

// Enheter som gir mening per kategori (første = standard i rangeringen)
export const CAT_UNITS = {
  protein: ['kgProtein', 'kg'],
  kreatin: ['kgActive', 'kg'],
  pwo: ['fullDose', 'kg'],
  aminosyrer: ['kg'],
  gainer: ['kg'],
  karbo: ['kg'],
  barer: ['stk', 'gProtein'],
  drikke: ['stk', 'gProtein'],
  vitaminer: ['gO3', 'gMg', 'mgD', 'doser', 'stk'],
};

export function defaultUnit(cat) {
  return { protein: 'kgProtein', kreatin: 'kgActive', pwo: 'fullDose', barer: 'stk', drikke: 'stk', vitaminer: 'doser' }[cat] || 'kg';
}

export function perUnit(price, prod, unit) {
  const a = amountPerPackage(prod, unit);
  if (!a) return null;
  return unit === 'gProtein' ? (price / a) * 100 : price / a;
}

// Velg billigste antall pakker av ett produkt for å nå målmengden
export function packagesFor(prod, unit, target) {
  const a = amountPerPackage(prod, unit);
  if (!a || !target) return null;
  return Math.max(1, Math.ceil(target / a - 1e-9));
}

// Smaksprøver (f.eks. 30 g til 1 kr) gir urimelige kilopriser og skal ikke rangeres
const SAMPLE_RE = /sample|smaksprøve|prøvepose|prøvepakke|testpakke|\bprøve\b/i;
const POWDER = new Set(['protein', 'kreatin', 'pwo', 'aminosyrer', 'gainer', 'karbo']);
export function isSample(prod) {
  return SAMPLE_RE.test(prod.n || '') || (POWDER.has(prod.c) && prod.g > 0 && prod.g < 50);
}

// Billigste blanding av pakninger i én butikk som dekker minst `need` enheter.
// cands: [{ a: mengde per pakke, price, ... }]. Grener og avgrenser (få kandidater, få pakker).
export function cheapestCover(cands, need) {
  const list = cands.filter((c) => c.a > 0 && c.price > 0).sort((x, y) => x.price / x.a - y.price / y.a);
  let best = null;
  const qty = new Array(list.length).fill(0);
  let steps = 0;
  function go(i, left, cost) {
    if (++steps > 20000) return;
    if (left <= 1e-9) {
      if (!best || cost < best.cost - 1e-9) best = { cost, qty: [...qty] };
      return;
    }
    if (i >= list.length) return;
    // Nedre grense: resten kjøpt til beste gjenværende enhetspris
    if (best && cost + left * (list[i].price / list[i].a) >= best.cost - 1e-9) return;
    const max = Math.ceil(left / list[i].a - 1e-9);
    for (let q = max; q >= 0; q--) {
      qty[i] = q;
      go(i + 1, left - q * list[i].a, cost + q * list[i].price);
    }
    qty[i] = 0;
  }
  go(0, need, 0);
  if (!best) return null;
  return { cost: best.cost, items: list.map((c, i) => ({ ...c, qty: best.qty[i] })).filter((c) => c.qty > 0) };
}

// Handlekurv-optimalisering.
// needs: [{ id, label, filter(prod, variant) -> bool, unit, amount }]
// products: normaliserte produkter. Returnerer de beste løsningene (butikkfordeling).
// Per behov og butikk velges billigste blanding av pakningsstørrelser. Deretter prøves det å kjøpe
// én pakke ekstra der det gjør bestillingen billigere totalt (f.eks. for å nå gratis frakt).
export function optimizeCart(needs, products, settings, promosByShop, opts = {}) {
  const maxShops = opts.maxShops || 3;
  // Antall butikker per behov i det fulle søket: færre jo flere behov, så det holder seg under ca. 20 000
  // kombinasjoner. Forbedringssøket og «alt fra én butikk» dekker resten.
  const K = Math.max(1, Math.min(opts.perNeed || 5, Math.floor(Math.pow(20000, 1 / Math.max(1, needs.length)))));
  const allowSplit = opts.split !== false && needs.length <= 6;
  // Alle butikkers beste dekning per behov (brukes til «alt fra én butikk» og forbedringssøket)
  const allOpts = [];
  const perNeed = needs.map((need, ni) => {
    const byShop = new Map();
    for (const prod of products) {
      if (isSample(prod)) continue;
      const a = amountPerPackage(prod, need.unit);
      if (!a) continue;
      // Billigste smak/variant per produkt
      let pick = null;
      for (const v of prod.v) {
        if (!v.st || !need.filter(prod, v)) continue;
        const up = unitPrice(v, prod.s, settings);
        if (!pick || up.price < pick.price) pick = { prod, v, a, price: up.price, onSale: up.onSale, kind: up.kind };
      }
      if (!pick) continue;
      if (!byShop.has(prod.s)) byShop.set(prod.s, []);
      byShop.get(prod.s).push(pick);
    }
    const options = [];
    for (const [shop, all] of byShop) {
      // Kandidater: de 6 beste på enhetspris + de 3 billigste pakkene (for små behov)
      const byUnit = [...all].sort((x, y) => x.price / x.a - y.price / y.a).slice(0, 6);
      const byPrice = [...all].sort((x, y) => x.price - y.price).slice(0, 3);
      const cands = [...new Set([...byUnit, ...byPrice])];
      const cover = cheapestCover(cands, need.amount);
      if (cover) options.push({ need: need.id, shops: [shop], cost: cover.cost, items: cover.items.map((it) => ({ ...it, need: need.id })), cands });
    }
    options.sort((a, b) => a.cost - b.cost);
    allOpts[ni] = options;
    // De 5 billigste butikkene per behov er nok kandidater
    const singles = options.slice(0, K);
    // Delt på to butikker: f.eks. en stor pakke ett sted og en liten et annet. Frakten avgjøres når
    // hele kurven regnes sammen, så her beholdes bare delinger som gir lavere varekost enn begge alene.
    const splits = [];
    if (allowSplit) {
      const top = options.slice(0, 4);
      for (let i = 0; i < top.length; i++) {
        for (let j = i + 1; j < top.length; j++) {
          const cover = cheapestCover([...top[i].cands, ...top[j].cands], need.amount);
          if (!cover) continue;
          const used = new Set(cover.items.map((it) => it.prod.s));
          if (used.size < 2 || cover.cost >= Math.min(top[i].cost, top[j].cost) - 1) continue;
          splits.push({ need: need.id, shops: [...used], cost: cover.cost, items: cover.items.map((it) => ({ ...it, need: need.id })), cands: [...top[i].cands, ...top[j].cands] });
        }
      }
      splits.sort((a, b) => a.cost - b.cost);
    }
    allOpts[ni] = [...options, ...splits.slice(0, 2)];
    return [...singles, ...splits.slice(0, 2)];
  });
  if (perNeed.some((c) => !c.length)) {
    // Regn ut resten, og si fra hvilke varer som ikke finnes på lager med kjent mengde
    const missing = needs.filter((_, i) => !perNeed[i].length).map((n) => n.label);
    const rest = needs.filter((_, i) => perNeed[i].length);
    if (!rest.length) return { solutions: [], missing };
    return { ...optimizeCart(rest, products, settings, promosByShop, opts), missing };
  }
  const lineOf = (p) => ({ price: p.price, onSale: p.onSale, qty: p.qty, cat: p.prod.c, kg: (p.prod.g || 0) / 1000, name: `${p.prod.b || ''} ${p.prod.n}`, sd: p.prod.sd });
  const totalOf = (s, items) => orderTotal(s, items.map(lineOf), settings, promosByShop?.[s]);
  const orderCache = new Map();
  function bestOrder(s, picks) {
    const mine = picks.flatMap((p) => p.items.filter((it) => it.prod.s === s));
    const key = s + '|' + mine.map((it) => it.need + it.prod.k + it.v.id + 'x' + it.qty).join(',');
    if (orderCache.has(key)) return orderCache.get(key);
    let items = mine.map((it) => ({ ...it }));
    let res = totalOf(s, items);
    // Fyll opp: én pakke til av en kandidat, så lenge totalen faller (maks 4 runder)
    const extras = picks.flatMap((p) => p.cands.filter((c) => c.prod.s === s).map((c) => ({ ...c, need: p.need })));
    for (let round = 0; round < 4 && res.shipping > 0; round++) {
      let better = null;
      for (const c of extras) {
        const idx = items.findIndex((it) => it.prod.k === c.prod.k && it.v.id === c.v.id);
        const next = idx >= 0 ? items.map((it, j) => (j === idx ? { ...it, qty: it.qty + 1 } : it)) : [...items, { ...c, qty: 1 }];
        const r = totalOf(s, next);
        if (r.total < (better ? better.res.total : res.total) - 0.5) better = { items: next, res: r };
      }
      if (!better) break;
      items = better.items.map((it) => ({ ...it, extra: it.extra || false }));
      res = better.res;
    }
    const out = { ...res, shop: s, items };
    orderCache.set(key, out);
    return out;
  }
  const solutions = [];
  // Regner ut en fordeling (ett valg per behov). Null hvis den bruker for mange butikker.
  function evaluate(pick) {
    const shops = new Set(pick.flatMap((p) => p.shops));
    if (shops.size > maxShops) return null;
    const orders = [...shops].map((s) => bestOrder(s, pick.filter((p) => p.shops.includes(s))));
    const total = orders.reduce((s, o) => s + o.total, 0);
    // Mengde kjøpt per behov (for «rekker til»)
    const bought = {};
    for (const o of orders) for (const it of o.items) bought[it.need] = (bought[it.need] || 0) + it.a * it.qty;
    return { total, rankTotal: total, orders, bought, estimatedShipping: orders.some((o) => o.shippingEstimated), pick };
  }
  const idx = new Array(needs.length).fill(0);
  const limit = 200000;
  let evaluated = 0;
  // 1) Alle kombinasjoner av de billigste butikkene per behov (maks 7^N, N er antall behov)
  while (evaluated++ < limit) {
    const sol = evaluate(idx.map((k, i) => perNeed[i][k]));
    if (sol) solutions.push(sol);
    let i = 0;
    while (i < idx.length) {
      idx[i]++;
      if (idx[i] < perNeed[i].length) break;
      idx[i] = 0;
      i++;
    }
    if (i === idx.length) break;
  }
  // 2) Alt fra én butikk, for hver butikk som har alt. Én bestilling kan slå en billigere fordeling
  //    fordi den bare har én frakt, også når butikken ikke er blant de billigste på hver enkelt vare.
  for (const [shop] of new Map(allOpts[0].filter((o) => o.shops.length === 1).map((o) => [o.shops[0], o]))) {
    const pick = allOpts.map((list) => list.find((o) => o.shops.length === 1 && o.shops[0] === shop));
    if (pick.every(Boolean)) {
      const sol = evaluate(pick);
      if (sol) solutions.push(sol);
    }
  }
  // 2b) Mange varer: prøv hver kombinasjon av opptil maxShops butikker, med billigste valg per vare
  //     innenfor kombinasjonen. Gir gode startpunkter når det fulle søket må begrenses.
  const phase1 = solutions.length;
  if (needs.length > 6 || !solutions.length) {
    const shopIds = [...new Set(allOpts.flatMap((list) => list.filter((o) => o.shops.length === 1).map((o) => o.shops[0])))];
    const sets = [];
    const rec = (start, cur) => {
      if (cur.length) sets.push(cur);
      if (cur.length === maxShops) return;
      for (let i = start; i < shopIds.length; i++) rec(i + 1, [...cur, shopIds[i]]);
    };
    rec(0, []);
    for (const set of sets) {
      const pick = allOpts.map((list) => list.find((o) => o.shops.length === 1 && set.includes(o.shops[0])));
      if (!pick.every(Boolean)) continue;
      const sol = evaluate(pick);
      if (sol) solutions.push(sol);
    }
  }
  // 3) Forbedringssøk: flytt ett behov om gangen til en hvilken som helst butikk (også utenfor de
  //    billigste per vare) så lenge totalen med frakt faller. Starter fra de beste løsningene så langt.
  // Startpunkter: de beste fra hvert av søkene over, så ingen av dem fortrenger den andre
  const nStart = opts.polish ?? 6;
  const byRank = (a, b) => a.rankTotal - b.rankTotal;
  const starts = [...solutions.slice(0, phase1).sort(byRank).slice(0, nStart), ...solutions.slice(phase1).sort(byRank).slice(0, nStart)];
  for (const start of starts) {
    let cur = start;
    for (let round = 0; round < 6; round++) {
      let better = null;
      for (let i = 0; i < needs.length; i++) {
        for (const o of allOpts[i]) {
          if (o === cur.pick[i]) continue;
          const sol = evaluate(cur.pick.map((p, j) => (j === i ? o : p)));
          if (sol && sol.rankTotal < (better || cur).rankTotal - 0.5) better = sol;
        }
      }
      if (!better) break;
      cur = better;
      solutions.push(cur);
    }
  }
  solutions.sort((a, b) => a.rankTotal - b.rankTotal);
  const seen = new Set();
  const uniq = solutions.filter((s) => {
    const k = s.orders.map((o) => o.shop + ':' + o.items.map((it) => it.prod.k + it.v.id + 'x' + it.qty).join(',')).sort().join('|');
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { solutions: uniq.slice(0, opts.top || 5), missing: [] };
}

// Standard dagsbehov per kategori (kan endres per vare i handlekurven)
export const DAILY = {
  protein: { unit: 'kgProtein', perDay: 0.03 },
  kreatin: { unit: 'kgActive', perDay: 0.005 },
  pwo: { unit: 'fullDose', perDay: 1 },
  aminosyrer: { unit: 'kg', perDay: 0.01 },
  gainer: { unit: 'kg', perDay: 0.1 },
  karbo: { unit: 'kg', perDay: 0.05 },
  barer: { unit: 'stk', perDay: 1 },
  drikke: { unit: 'stk', perDay: 1 },
  vitaminer: { unit: 'doser', perDay: 1 },
};

export const PERIODS = [
  { months: 1, days: 30 },
  { months: 3, days: 91 },
  { months: 6, days: 182 },
  { months: 12, days: 365 },
];

// Beste bestilling for hver periode. needs har perDay (i behovets enhet) i stedet for amount.
// Hver periode regnes som ett kjøp som dekker hele perioden.
export function planPeriods(needs, products, settings, promosByShop, opts = {}) {
  return (opts.periods || PERIODS).map((per) => {
    const ns = needs.map((n) => ({ ...n, amount: n.perDay * per.days }));
    const res = optimizeCart(ns, products, settings, promosByShop, { ...opts, top: 3 });
    const best = res.solutions[0] || null;
    const lasts = best ? Math.min(...needs.filter((n) => best.bought[n.id] != null).map((n) => best.bought[n.id] / n.perDay)) : null;
    return { ...per, result: res, best, lasts, perMonth: best ? best.rankTotal / (per.days / 30.44) : null };
  });
}
