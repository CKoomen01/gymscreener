import React, { useMemo, useState } from 'react';
import { CATEGORIES, SUBCATEGORIES, FLAVOR_GROUPS } from '../../core/normalize.js';
import { unclearProtein } from '../../core/protein.js';
import { optimizeCart, defaultUnit, planPeriods, DAILY, UNKNOWN_SHIPPING } from '../../core/pricing.js';
import { flavorOk, textOk } from '../../core/rank.js';
import { isWanted } from '../cart.js';
import { useStored } from '../settings.js';
import { kr, shopName, sizeLabel, linkFor, shipText, totalText, deliveryText } from '../format.js';

const UNIT_OPTS = {
  protein: [['kgProtein', 'kg rent protein'], ['kg', 'kg pulver']],
  kreatin: [['kgActive', 'kg kreatin'], ['kg', 'kg produkt']],
  pwo: [['fullDose', 'fulle doser'], ['kg', 'kg']],
  aminosyrer: [['kg', 'kg']],
  gainer: [['kg', 'kg']],
  karbo: [['kg', 'kg']],
  barer: [['stk', 'stk']],
  drikke: [['stk', 'stk']],
  vitaminer: [['doser', 'dagsdoser'], ['stk', 'stk']],
};
const GROUPS = [...FLAVOR_GROUPS.map(([n]) => n), 'Annen smak', 'Ikke oppgitt'];
let nextId = Date.now();

// Dagsbehov vises i gram for kg-enheter, ellers som antall
const KG_UNITS = ['kg', 'kgProtein', 'kgActive'];
const PER_DAY_LABEL = { kg: 'g per dag', kgProtein: 'g protein per dag', kgActive: 'g kreatin per dag', stk: 'stk per dag', doser: 'dagsdoser per dag', fullDose: 'fulle doser per dag' };
function defaultPerDay(cat, unit) {
  const d = DAILY[cat];
  const v = d && d.unit === unit ? d.perDay : KG_UNITS.includes(unit) ? 0.01 : 1;
  return KG_UNITS.includes(unit) ? String(Math.round(v * 1000)) : String(v);
}
// Hele pakker kan ikke deles på dager, så periodeplanen bruker kategoriens vanlige enhet
const dayUnit = (n) => (n.unit === 'pk' ? DAILY[n.cat]?.unit || n.base : n.unit);
const toNum = (x) => Number(String(x).replace(',', '.'));
const perDayOf = (n) => {
  const v = toNum(n.perDay ?? defaultPerDay(n.cat, dayUnit(n)));
  return KG_UNITS.includes(dayUnit(n)) ? v / 1000 : v;
};
const days = (n) => `${Math.round(n)} dager`;

function newNeed(cat = 'protein') {
  return { id: nextId++, cat, subs: [], groups: [], q: '', amount: cat === 'barer' || cat === 'drikke' ? 12 : cat === 'vitaminer' ? 90 : cat === 'pwo' ? 30 : 1, unit: defaultUnit(cat), allowShort: false };
}


// Påpeker overlapp: en multivitamin som allerede gir mye magnesium eller D-vitamin
function overlapNote(sol) {
  const items = sol.orders.flatMap((o) => o.items);
  const multi = items.find((it) => it.prod.sc === 'multi' && it.prod.ad);
  if (!multi) return null;
  const notes = [];
  if (multi.prod.ad.mg >= 150 && items.some((it) => it.prod.sc === 'magnesium')) notes.push(`${Math.round(multi.prod.ad.mg)} mg magnesium`);
  if (multi.prod.ad.d >= 20 && items.some((it) => it.prod.sc === 'd')) notes.push(`${Math.round(multi.prod.ad.d)} µg D-vitamin`);
  if (!notes.length) return null;
  return `Multivitaminen gir allerede ${notes.join(' og ')} per dag. Du trenger kanskje ikke kjøpe dette i tillegg.`;
}

export default function CartView({ products, settings, promos, live }) {
  const [needs, setNeeds] = useStored('cart-v1', [newNeed('protein'), newNeed('kreatin')]);
  const [maxShops, setMaxShops] = useStored('cart-max', 2);
  // Bestemte varer lagt til fra listene regnes ut med en gang
  const [run, setRun] = useState(() => (needs.some((n) => n.k) ? 1 : 0));
  const [mode, setMode] = useStored('cart-mode', 'amount');
  const [period, setPeriod] = useState(1);
  const upd = (id, patch) => setNeeds((ns) => ns.map((n) => (n.id === id ? { ...n, ...patch } : n)));

  const label = (n) => n.name || `${CATEGORIES[n.cat].label}${n.q ? ` «${n.q}»` : ''}`;
  // Koblingsnøkkelen kan ha endret seg siden varen ble lagt i kurven
  const mkOf = useMemo(() => new Map(products.map((p) => [p.liveOf || p.k, p.mk])), [products]);
  const matches = (n) => (p, v) =>
    n.k
      ? isWanted({ ...n, mk: n.mk && (mkOf.get(n.k) || n.mk) }, p) && flavorOk(v, { groups: n.groups }) && (n.allowShort || !p.sd)
      : !p.q && !(n.unit === 'kgProtein' && unclearProtein(p)) && p.c === n.cat && (!n.subs.length || n.subs.includes(p.sc)) && textOk(p, n.q) && flavorOk(v, { groups: n.groups }) && (n.allowShort || !p.sd);
  const plan = useMemo(() => {
    if (!run || mode !== 'period') return null;
    const ns = needs
      .filter((n) => perDayOf(n) > 0)
      .map((n) => ({
        id: n.id,
        label: label(n),
        unit: dayUnit(n),
        perDay: perDayOf(n),
        filter: matches(n),
      }));
    return planPeriods(ns, products, settings, promos, { maxShops });
  }, [run, mode, products, settings, promos, maxShops]);

  const result = useMemo(() => {
    if (!run || mode !== 'amount') return null;
    const ns = needs
      .filter((n) => Number(n.amount) > 0)
      .map((n) => ({
        id: n.id,
        label: label(n),
        unit: n.unit,
        amount: Number(String(n.amount).replace(',', '.')),
        filter: matches(n),
      }));
    return optimizeCart(ns, products, settings, promos, { maxShops });
  }, [run, mode, products, settings, promos, maxShops]);
  const shown = mode === 'period' ? plan?.[period]?.result : result;

  return (
    <div className="cart">
      <div className="seg mode-switch">
        <button className={mode === 'amount' ? 'on' : ''} onClick={() => setMode('amount')}>
          Kjøp en mengde
        </button>
        <button className={mode === 'period' ? 'on' : ''} onClick={() => setMode('period')}>
          Planlegg for 1–12 måneder
        </button>
      </div>
      <p className="muted">
        {mode === 'period'
          ? 'Legg inn hvor mye du bruker per dag. Siden finner billigste bestilling for 1, 3, 6 og 12 måneder med frakt, gratisfraktgrenser og rabatter du har krysset av for, og kan blande pakningsstørrelser.'
          : 'Legg inn alt du vil kjøpe. Siden finner billigste fordeling mellom butikkene, inkludert frakt, gratisfraktgrenser, rabattkoder og førstekjøpsrabatter du har krysset av for.'}
      </p>
      <ol className="needs">
        {needs.map((n) => (
          <li key={n.id} className="need">
            {n.k ? (
              <div className="need-row fixed">
                <strong>{n.name}</strong>
                {mode === 'period' ? (
                  <label>
                    <input className="amount" inputMode="decimal" value={n.perDay ?? defaultPerDay(n.cat, dayUnit(n))} onChange={(e) => upd(n.id, { perDay: e.target.value })} aria-label={`Mengde per dag av ${n.name}`} /> {PER_DAY_LABEL[dayUnit(n)]}
                  </label>
                ) : (
                  <label>
                    <input className="amount" inputMode="numeric" value={n.amount} onChange={(e) => { upd(n.id, { amount: e.target.value }); setRun((r) => r + 1); }} aria-label={`Antall ${n.name}`} /> pakker
                  </label>
                )}
                <button className="link danger" onClick={() => { setNeeds((ns) => ns.filter((x) => x.id !== n.id)); setRun((r) => r + 1); }}>
                  Fjern
                </button>
              </div>
            ) : (
              <>
            <div className="need-row">
              <select value={n.cat} onChange={(e) => upd(n.id, { cat: e.target.value, subs: [], unit: DAILY[e.target.value]?.unit || defaultUnit(e.target.value), perDay: undefined })} aria-label="Kategori">
                {Object.entries(CATEGORIES).map(([id, c]) => (
                  <option key={id} value={id}>
                    {c.label}
                  </option>
                ))}
              </select>
              {mode === 'period' ? (
                <input className="amount" inputMode="decimal" value={n.perDay ?? defaultPerDay(n.cat, n.unit)} onChange={(e) => upd(n.id, { perDay: e.target.value })} aria-label="Mengde per dag" />
              ) : (
                <input className="amount" inputMode="decimal" value={n.amount} onChange={(e) => upd(n.id, { amount: e.target.value })} aria-label="Mengde" />
              )}
              <select value={n.unit} onChange={(e) => upd(n.id, { unit: e.target.value, perDay: undefined })} aria-label="Enhet">
                {UNIT_OPTS[n.cat].map(([u, l]) => (
                  <option key={u} value={u}>
                    {mode === 'period' ? PER_DAY_LABEL[u] || l : l}
                  </option>
                ))}
              </select>
              <input placeholder="Merke/produkt (valgfritt)" value={n.q} onChange={(e) => upd(n.id, { q: e.target.value })} />
              <button className="link danger" onClick={() => setNeeds((ns) => ns.filter((x) => x.id !== n.id))}>
                Fjern
              </button>
            </div>
            <div className="chips">
              {Object.entries(SUBCATEGORIES[n.cat]).map(([id, l]) => (
                <button key={id} className={`chip small ${n.subs.includes(id) ? 'on' : ''}`} onClick={() => upd(n.id, { subs: n.subs.includes(id) ? n.subs.filter((x) => x !== id) : [...n.subs, id] })}>
                  {l}
                </button>
              ))}
            </div>
            <details>
              <summary>Smak{n.groups.length ? `: ${n.groups.join(', ')}` : ' (alle)'}</summary>
              <div className="chips">
                {GROUPS.map((g) => (
                  <button key={g} className={`chip small ${n.groups.includes(g) ? 'on' : ''}`} onClick={() => upd(n.id, { groups: n.groups.includes(g) ? n.groups.filter((x) => x !== g) : [...n.groups, g] })}>
                    {g}
                  </button>
                ))}
              </div>
              <label className="row-check">
                <input type="checkbox" checked={n.allowShort} onChange={() => upd(n.id, { allowShort: !n.allowShort })} /> Tillat kort dato / outlet
              </label>
            </details>
              </>
            )}
          </li>
        ))}
      </ol>
      <div className="cart-actions">
        <button className="ghost" onClick={() => setNeeds((ns) => [...ns, newNeed()])}>
          + Legg til vare
        </button>
        <label>
          Maks antall butikker:{' '}
          <select value={maxShops} onChange={(e) => setMaxShops(Number(e.target.value))}>
            <option value={1}>1</option>
            <option value={2}>2</option>
            <option value={3}>3</option>
          </select>
        </label>
        <button className="primary" onClick={() => setRun((r) => r + 1)}>
          {mode === 'period' ? 'Sammenlign periodene' : 'Finn billigste kombinasjon'}
        </button>
      </div>

      {plan && (
        <table className="plan-table">
          <thead>
            <tr>
              <th>Kjøp for</th>
              <th>Totalt</th>
              <th>Per måned</th>
              <th>Rekker</th>
              <th>Butikker</th>
            </tr>
          </thead>
          <tbody>
            {plan.map((r, i) => {
              const bestMonth = Math.min(...plan.filter((x) => x.best).map((x) => x.perMonth));
              return (
                <tr key={r.months} className={`${i === period ? 'on' : ''}`} onClick={() => setPeriod(i)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setPeriod(i)}>
                  <td>
                    <strong>{r.months === 1 ? '1 måned' : `${r.months} måneder`}</strong>
                  </td>
                  <td>{r.best ? `${r.best.estimatedShipping ? 'ca. ' : ''}${kr(r.best.total)}` : '–'}</td>
                  <td className={r.best && r.perMonth === bestMonth ? 'good' : undefined}>
                    {r.best ? kr(r.perMonth) : '–'}
                    {r.best && r.perMonth === bestMonth ? ' (lavest)' : ''}
                  </td>
                  <td>{r.best ? days(r.lasts) : '–'}</td>
                  <td className="muted small">{r.best ? r.best.orders.map((o) => shopName(o.shop)).join(' + ') : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {plan && (
        <p className="muted small">
          Klikk en periode for å se bestillingen. «Per måned» deler totalen på perioden. «Rekker» er hvor lenge varen som går tom først, varer. Viser butikken frakten først i kassen, regnes den som {UNKNOWN_SHIPPING} kr, og summen merkes «ca.».
        </p>
      )}

      {shown && shown.missing.length > 0 && <div className="notice error">Fant ingen varer på lager for: {shown.missing.join(', ')}. Prøv å fjerne filtre.</div>}
      {shown &&
        shown.solutions.map((sol, i) => (
          <article key={i} className={`solution ${i === 0 ? 'best' : ''}`}>
            <header>
              <h3>
                {mode === 'period' ? `${plan[period].months} mnd · ` : ''}
                {i === 0 ? 'Billigst: ' : `Alternativ ${i}: `}
                {sol.estimatedShipping ? 'ca. ' : ''}
                {kr(sol.total)}
              </h3>
              <span className="muted small">{sol.orders.map((o) => shopName(o.shop)).join(' + ')}</span>
              {mode === 'period' && (
                <span className="muted small">
                  Rekker:{' '}
                  {needs
                    .filter((n) => sol.bought[n.id])
                    .map((n) => `${n.subs.length ? n.subs.map((x) => SUBCATEGORIES[n.cat][x]).join('/') : CATEGORIES[n.cat].label} ${days(sol.bought[n.id] / perDayOf(n))}`)
                    .join(' · ')}
                </span>
              )}
              {i === 0 && live.enabled && (
                <button className="link small" onClick={() => live.refresh(sol.orders.flatMap((o) => o.items.map((it) => it.prod)), true).then(() => setRun((r) => r + 1))}>
                  Sjekk prisene live og regn på nytt
                </button>
              )}
            </header>
            {sol.orders.map((o) => (
              <div key={o.shop} className="order">
                <h4>
                  {shopName(o.shop)} {deliveryText(o.shop) && <span className="muted small">levering {deliveryText(o.shop)}</span>}
                </h4>
                <ul>
                  {o.items.map((it) => (
                    <li key={it.prod.k + it.v.id}>
                      <a href={linkFor(it.prod, it.v)} target="_blank" rel="noopener noreferrer">
                        {it.qty} × {it.prod.n}
                      </a>{' '}
                      <span className="muted small">
                        {sizeLabel(it.prod)}
                        {it.v.f ? ` · ${it.v.f}` : ''} · {kr(it.price)}/stk{it.kind === 'medlemspris' ? ' (medlemspris)' : it.kind === 'kampanje' ? ' (kampanje)' : ''}
                      </span>
                    </li>
                  ))}
                </ul>
                <dl className="breakdown inline">
                  <dt>Varer</dt>
                  <dd>{kr(o.subtotal)}</dd>
                  {o.discount && (
                    <>
                      <dt title={o.discount.source}>{o.discount.label}</dt>
                      <dd className="good">−{kr(o.discount.amount)}</dd>
                    </>
                  )}
                  {o.perks?.map((p) => (
                    <React.Fragment key={p.label}>
                      <dt title={p.source}>{p.label}</dt>
                      <dd className="good">−{kr(p.amount)}</dd>
                    </React.Fragment>
                  ))}
                  <dt>Frakt</dt>
                  <dd>{shipText(o)}</dd>
                  {o.importFee > 0 && (
                    <>
                      <dt>Toll, mva. og gebyr (anslag)</dt>
                      <dd>{kr(o.importTax + o.importFee)}</dd>
                    </>
                  )}
                  {o.points > 0 && (
                    <>
                      <dt>Bonuspoeng</dt>
                      <dd className="good">−{kr(o.points)}</dd>
                    </>
                  )}
                  <dt>
                    <strong>Sum</strong>
                  </dt>
                  <dd>
                    <strong>{totalText(o)}</strong>
                  </dd>
                </dl>
                {overlapNote(sol) && o === sol.orders[sol.orders.length - 1] && <p className="notice small">{overlapNote(sol)}</p>}
                {o.missingForFree > 0 && o.shipping > 0 && (
                  <p className="muted small">
                    Du mangler {kr(o.missingForFree)} på gratis frakt ({kr(o.shipping)} i frakt nå).
                  </p>
                )}
              </div>
            ))}
          </article>
        ))}
    </div>
  );
}
