import React, { useEffect, useMemo, useState } from 'react';
import { CATEGORIES, SUBCATEGORIES, FLAVOR_GROUPS } from '../../core/normalize.js';
import { SHOPS, SHOP_IDS } from '../../core/shops.js';
import { UNIT_LABEL, defaultUnit, bestUnit, unitsFor } from '../../core/pricing.js';
import { rankRows, flavorIndex } from '../../core/rank.js';
import { dayIndex, osloDate, MIN_DAYS_FOR_BADGE } from '../../core/history.js';
import { saleTip } from '../../core/calendar.js';
import { useStored } from '../settings.js';
import { LIVE_TOP_N } from '../config.js';
import ProductCard from './ProductCard.jsx';

const QTY_LABEL = { kg: 'kg', kgProtein: 'kg rent protein', kgActive: 'kg kreatin', stk: 'stk', gProtein: 'g protein', doser: 'dagsdoser', fullDose: 'fulle doser', gO3: 'g EPA+DHA', gMg: 'g magnesium', mgD: 'mg D-vitamin' };
const STRENGTH_NOTE = {
  fullDose: 'En full dose er her 200 mg koffein, 6 g ren citrullin og 3,2 g beta-alanin. Gir en porsjon bare halvparten, koster den i praksis det dobbelte. Mer enn full dose gir ingen fordel, og varer under halv dose rangeres ikke. Koffeinfrie måles bare på citrullin og beta-alanin.',
  kgProtein: 'Kjent fyll, som kollagen og glycin, er trukket fra. Pulver der mengden fyll er ukjent, står etter de andre.',
  gO3: 'Viser hva du betaler per gram EPA og DHA, som er det virksomme i omega-3. Svake kapsler ser billige ut per dag, men dyre her.',
  gMg: 'Viser hva du betaler per gram rent magnesium i pakken.',
  mgD: 'Viser hva du betaler per mg D-vitamin. Varer med mer enn 100 µg om dagen er over øvre trygge grense og står nederst.',
};
const GROUPS = [...FLAVOR_GROUPS.map(([n]) => n), 'Annen smak', 'Ikke oppgitt'];

const DEFAULT = { cat: 'protein', subs: [], groups: [], flavor: '', shops: [], hideShort: false, showOut: false, q: '', unit: 'kgProtein', qty: '', sort: 'price', onlyCheap: false, pure: false };

export default function RankingView({ products, settings, promos, live, history, calendar }) {
  const [f, setF] = useStored('filters-v1', DEFAULT);
  const [shown, setShown] = useState(40);
  const [openFilters, setOpenFilters] = useState(false); // bare på mobil
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const toggleIn = (key, val) => setF((x) => ({ ...x, [key]: x[key].includes(val) ? x[key].filter((y) => y !== val) : [...x[key], val] }));

  // Omega-3, magnesium og D-vitamin sammenlignes på innhold når bare den typen er valgt
  const units = unitsFor(f.cat, f.subs);
  const toggleSub = (id) =>
    setF((x) => {
      const subs = x.subs.includes(id) ? x.subs.filter((y) => y !== id) : [...x.subs, id];
      return x.cat === 'vitaminer' ? { ...x, subs, unit: bestUnit(x.cat, subs), qty: '' } : { ...x, subs };
    });
  const unit = units.includes(f.unit) ? f.unit : defaultUnit(f.cat);
  const filters = { ...f, unit, ship: f.ship !== false, qty: Number(String(f.qty).replace(',', '.')) || 0 };
  const rows = useMemo(() => rankRows(products, filters, settings, promos, history), [products, JSON.stringify(filters), settings, promos, history]);
  const histDays = useMemo(() => (history ? dayIndex(history.start, osloDate()) + 1 : 0), [history]);
  const flavors = useMemo(() => flavorIndex(products, f.cat), [products, f.cat]);
  const withMetric = rows.filter((r) => r.metric !== null);
  const active = [f.groups.length || f.flavor, f.qty, f.shops.length, f.subs.length, f.q, f.onlyCheap, f.hideShort, f.showOut, f.cat === 'protein' && f.pure].filter(Boolean).length;
  const without = rows.length - withMetric.length;

  // Oppdater de øverste treffene live når filteret endres
  const top = rows.slice(0, LIVE_TOP_N).map((r) => r.prod);
  const topKey = top.map((p) => p.liveOf || p.k).join('|');
  useEffect(() => {
    if (!live.enabled) return;
    const t = setTimeout(() => live.refresh(top), 900);
    return () => clearTimeout(t);
  }, [topKey, live.enabled]);

  useEffect(() => setShown(40), [JSON.stringify(filters)]);

  return (
    <div className="ranking">
      <aside className="filters" aria-label="Filtre">
        <div className="field">
          <label>Kategori</label>
          <div className="chips cat-chips">
            {Object.entries(CATEGORIES).map(([id, c]) => (
              <button key={id} className={`chip ${f.cat === id ? 'on' : ''}`} onClick={() => set({ cat: id, subs: [], flavor: '', unit: defaultUnit(id) })}>
                {c.label}
              </button>
            ))}
          </div>
        </div>
        {Object.keys(SUBCATEGORIES[f.cat]).length > 1 && (
        <div className="field">
          <label>Type</label>
          <div className="chips cat-chips">
            {Object.entries(SUBCATEGORIES[f.cat]).map(([id, l]) => (
              <button key={id} className={`chip small ${f.subs.includes(id) ? 'on' : ''}`} onClick={() => toggleSub(id)}>
                {l}
              </button>
            ))}
          </div>
        </div>
        )}
        <button className="ghost wide filter-toggle" onClick={() => setOpenFilters((o) => !o)} aria-expanded={openFilters}>
          {openFilters ? 'Skjul filtre' : `Filtre og sortering${active ? ` (${active})` : ''}`}
        </button>
        <div className={`filter-body ${openFilters ? 'open' : ''}`}>
        <div className="field">
          <label>Sorter etter</label>
          <div className="seg">
            {units.map((u) => (
              <button key={u} className={unit === u ? 'on' : ''} onClick={() => set({ unit: u })}>
                {UNIT_LABEL[u]}
              </button>
            ))}
          </div>
        </div>
        {STRENGTH_NOTE[unit] && <p className="muted small strength-note">{STRENGTH_NOTE[unit]}</p>}
        <div className="field">
          <label>Pris</label>
          <div className="seg">
            <button className={f.ship !== false ? 'on' : ''} aria-pressed={f.ship !== false} onClick={() => set({ ship: true })}>
              Med frakt
            </button>
            <button className={f.ship === false ? 'on' : ''} aria-pressed={f.ship === false} onClick={() => set({ ship: false })}>
              Uten frakt
            </button>
          </div>
          <p className="muted small">«Med frakt» viser hva én pakke koster deg totalt. Kjøper du flere varer samtidig, deles frakten. Det regner handlekurven ut.</p>
        </div>
        <div className="field">
          <label>Rekkefølge</label>
          <div className="seg">
            <button className={f.sort !== 'hist' ? 'on' : ''} onClick={() => set({ sort: 'price' })}>
              Billigst per enhet
            </button>
            <button className={f.sort === 'hist' ? 'on' : ''} onClick={() => set({ sort: 'hist' })}>
              Mest under egen snittpris
            </button>
          </div>
          <label className="row-check">
            <input type="checkbox" checked={!!f.onlyCheap} onChange={() => set({ onlyCheap: !f.onlyCheap })} /> Bare varer som er billige nå (mot egen prishistorikk)
          </label>
          <p className="muted small">
            {history
              ? `Prishistorikk siden ${new Date(history.start).toLocaleDateString('nb-NO')} (${histDays} ${histDays === 1 ? 'dag' : 'dager'}). Den bygges opp mot 6 måneder. «Billig nå» og «Dyr nå» vises når en vare har minst ${MIN_DAYS_FOR_BADGE} dager med data.`
              : 'Prishistorikk lastes …'}
          </p>
        </div>
        <div className="field">
          <label htmlFor="qty">Mengde jeg vil kjøpe (gir pris inkl. frakt og rabatt)</label>
          <div className="qty">
            <input id="qty" inputMode="decimal" placeholder="f.eks. 2" value={f.qty} onChange={(e) => set({ qty: e.target.value })} />
            <span>{QTY_LABEL[unit]}</span>
            {f.qty && (
              <button className="link" onClick={() => set({ qty: '' })}>
                Nullstill
              </button>
            )}
          </div>
          <p className="muted small">Tomt felt gir prisen for én pakke, med rabattene du har krysset av for. Fyller du inn mengde, regnes antall pakker, rabattkoder, førstekjøpsrabatt og frakt (med gratisgrensen) inn.</p>
        </div>
        <div className="field">
          <label>Smak</label>
          <div className="chips">
            {GROUPS.map((g) => (
              <button key={g} className={`chip small ${f.groups.includes(g) ? 'on' : ''}`} onClick={() => setF((x) => ({ ...x, flavor: '', groups: x.groups.includes(g) ? x.groups.filter((y) => y !== g) : [...x.groups, g] }))}>
                {g}
              </button>
            ))}
          </div>
          <input list="flavor-list" placeholder="… eller skriv eksakt smak" value={f.flavor} onChange={(e) => set({ flavor: e.target.value, groups: [] })} />
          <datalist id="flavor-list">
            {flavors.slice(0, 400).map(([fl]) => (
              <option key={fl} value={fl} />
            ))}
          </datalist>
          <p className="muted small">Bare smaker butikken viser som på lager, regnes med. Prisen er prisen for akkurat den smaken.</p>
        </div>
        <div className="field">
          <label htmlFor="q">Søk i navn/merke</label>
          <input id="q" placeholder="f.eks. star nutrition, creapure" value={f.q} onChange={(e) => set({ q: e.target.value })} />
        </div>
        <div className="field">
          <label>Butikker</label>
          <div className="chips">
            {SHOP_IDS.filter((id) => products.some((p) => p.s === id)).map((id) => (
              <button key={id} className={`chip small ${f.shops.includes(id) ? 'on' : ''}`} onClick={() => toggleIn('shops', id)}>
                {SHOPS[id].name}
              </button>
            ))}
          </div>
          <p className="muted small">Ingen valgt = alle butikker.</p>
        </div>
        <div className="field toggles">
          <label className="row-check">
            <input type="checkbox" checked={f.hideShort} onChange={() => set({ hideShort: !f.hideShort })} /> Skjul kort dato / outlet
          </label>
          {f.cat === 'protein' && (
            <label className="row-check">
              <input type="checkbox" checked={!!f.pure} onChange={() => set({ pure: !f.pure })} /> Skjul pulver med fyll
            </label>
          )}
          <label className="row-check">
            <input type="checkbox" checked={f.showOut} onChange={() => set({ showOut: !f.showOut })} /> Vis også utsolgte smaker
          </label>
          <button className="link" onClick={() => setF({ ...DEFAULT, cat: f.cat, unit: defaultUnit(f.cat) })}>
            Nullstill filtre
          </button>
        </div>
        </div>
      </aside>

      <section className="results" aria-live="polite">
        <div className="results-head">
          <h2>
            {CATEGORIES[f.cat].label}: {withMetric.length} treff {f.sort === 'hist' ? 'sortert på hvor langt under egen snittpris de er' : `sortert på ${UNIT_LABEL[unit]}`}
            {f.onlyCheap ? ', bare billige nå' : ''}
            {filters.qty ? ` for ${f.qty} ${QTY_LABEL[unit]} inkl. frakt` : filters.ship && f.sort !== 'hist' ? ' med frakt' : ''}
          </h2>
          {live.enabled && (
            <button className="ghost" onClick={() => live.refresh(rows.slice(0, LIVE_TOP_N).map((r) => r.prod), true)} disabled={live.busy.size > 0}>
              {live.busy.size ? `Oppdaterer ${live.busy.size}…` : 'Oppdater topp 15 live'}
            </button>
          )}
        </div>
        {without > 0 && (
          <p className="muted small">
            {without} produkter mangler data for {UNIT_LABEL[unit]} ({f.cat === 'pwo' ? 'ukjent innhold, under halv dose eller bare ett virkestoff' : f.cat === 'vitaminer' ? 'f.eks. ukjent døgndose eller innhold' : 'f.eks. ukjent proteininnhold eller vekt'}) og vises nederst.
          </p>
        )}
        {rows.length === 0 && (
          <div className="notice">
            {f.onlyCheap
              ? `Ingen varer er merket «Billig nå» ennå. Merket krever minst ${MIN_DAYS_FOR_BADGE} dager med prishistorikk, og historikken har ${histDays} ${histDays === 1 ? 'dag' : 'dager'} så langt.`
              : 'Ingen treff. Prøv å fjerne noen filtre.'}
          </div>
        )}
        <ol className="cards">
          {rows.slice(0, shown).map((r, i) => (
            <ProductCard key={r.prod.k} rank={i + 1} row={r} unit={unit} qtyMode={!!filters.qty} live={live} ship={filters.ship} tip={i < 10 && !r.up.onSale ? saleTip(calendar?.shops.find((s) => s.shop === r.prod.s)) : null} />
          ))}
        </ol>
        {rows.length > shown && (
          <button className="ghost wide" onClick={() => setShown((n) => n + 40)}>
            Vis flere ({rows.length - shown} igjen)
          </button>
        )}
      </section>
    </div>
  );
}
