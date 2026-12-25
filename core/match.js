// Kobler samme produkt på tvers av butikker med strekkoden (EAN), i tillegg til merke + navn + størrelse.
// To produkter med samme strekkode og omtrent samme størrelse får samme matchnøkkel.

const size = (p) => p.g || p.cnt || null;
const near = (a, b) => !a || !b || Math.abs(a - b) / Math.max(a, b) <= 0.1;

export function unifyKeys(products) {
  const parent = new Map();
  const find = (k) => {
    while (parent.has(k) && parent.get(k) !== k) k = parent.get(k);
    return k;
  };
  const byEan = new Map();
  for (const p of products) {
    if (p.bd) continue;
    for (const v of p.v || []) if (v.e) (byEan.get(v.e) || byEan.set(v.e, []).get(v.e)).push(p);
  }
  // Nøkkelen som finnes i flest butikker, vinner
  const shops = new Map();
  for (const p of products) (shops.get(p.mk) || shops.set(p.mk, new Set()).get(p.mk)).add(p.s);
  let linked = 0;
  for (const list of byEan.values()) {
    // En kode som butikken bruker på mange ulike varer, er ikke til å stole på
    if (new Set(list.map((p) => p.s)).size < 2 || new Set(list.map((p) => p.mk)).size > 6) continue;
    const first = list[0];
    for (const p of list.slice(1)) {
      if (p.c !== first.c || !near(size(p), size(first))) continue;
      const a = find(first.mk);
      const b = find(p.mk);
      if (a === b) continue;
      const [keep, drop] = (shops.get(a)?.size || 0) >= (shops.get(b)?.size || 0) ? [a, b] : [b, a];
      parent.set(drop, keep);
      linked++;
    }
  }
  if (linked) for (const p of products) p.mk = find(p.mk);
  return linked;
}
