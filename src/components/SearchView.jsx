import React, { useEffect, useMemo, useState } from 'react';
import { CATEGORIES } from '../../core/normalize.js';
import { defaultUnit } from '../../core/pricing.js';
import { rankRows } from '../../core/rank.js';
import ProductCard from './ProductCard.jsx';

const FIRST = 5;

// Søk på tvers av alle kategorier og butikker. Hver kategori er sortert på enhetspris med frakt.
export default function SearchView({ q, products, settings, promos, history, live, goTo }) {
  const [open, setOpen] = useState({});
  useEffect(() => setOpen({}), [q]);
  const { groups, soldOut } = useMemo(() => {
    const find = (showOut) =>
      Object.keys(CATEGORIES)
        .map((cat) => ({ cat, unit: defaultUnit(cat), rows: rankRows(products, { cat, subs: [], groups: [], shops: [], q, unit: defaultUnit(cat), qty: 0, ship: true, showOut, sort: 'price' }, settings, promos, history) }))
        .filter((g) => g.rows.length)
        .sort((a, b) => b.rows.length - a.rows.length);
    const inStock = find(false);
    return inStock.length ? { groups: inStock, soldOut: false } : { groups: find(true), soldOut: true };
  }, [q, products, settings, promos, history]);
  const n = groups.reduce((s, g) => s + g.rows.length, 0);
  return (
    <section className="search-results" aria-live="polite">
      <h2>{n ? `${n} treff på «${q}»` : `Ingen treff på «${q}»`}</h2>
      {!n && <p className="muted">Prøv færre ord, eller bare merket.</p>}
      {n > 0 && soldOut && <p className="notice small">Alt som passer, er utsolgt akkurat nå.</p>}
      {groups.map((g) => (
        <div key={g.cat} className="search-group">
          <h3>
            {CATEGORIES[g.cat].label} <span className="muted">({g.rows.length})</span>
          </h3>
          <ol className="cards">
            {g.rows.slice(0, open[g.cat] || FIRST).map((r, i) => (
              <ProductCard key={r.prod.k} rank={i + 1} row={r} unit={g.unit} live={live} ship />
            ))}
          </ol>
          {g.rows.length > (open[g.cat] || FIRST) && (
            <button className="ghost wide" onClick={() => setOpen((o) => ({ ...o, [g.cat]: (o[g.cat] || FIRST) + 20 }))}>
              Vis flere ({g.rows.length - (open[g.cat] || FIRST)} igjen)
            </button>
          )}
        </div>
      ))}
      {n > 0 && (
        <button className="btn-ink" onClick={() => goTo('handlekurv')}>
          Til handlekurven →
        </button>
      )}
    </section>
  );
}
