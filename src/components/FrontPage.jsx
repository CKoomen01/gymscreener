import React, { useMemo, useState } from 'react';
import { CATEGORIES } from '../../core/normalize.js';
import { planPeriods, UNIT_LABEL } from '../../core/pricing.js';
import { rankRows } from '../../core/rank.js';
import { kr, krSmart, shopName, linkFor } from '../format.js';
import { useStored } from '../settings.js';
import { PLAN_ITEMS, DEFAULT_PICKS, DEFAULT_DOSES, needsFor } from './planItems.js';

const BASE = import.meta.env.BASE_URL;

// Enhet som forsiden rangerer hver kategori på
const CAT_UNIT = { protein: 'kgProtein', kreatin: 'kgActive', pwo: 'fullDose', aminosyrer: 'kg', gainer: 'kg', karbo: 'kg', barer: 'stk', drikke: 'stk', vitaminer: 'doser' };




// Bilde som skjules hvis filen ikke finnes ennå; da står typografien alene
function Photo({ name, className, alt = '' }) {
  const [ok, setOk] = useState(true);
  if (!ok) return null;
  return <img className={className} src={`${BASE}img/${name}`} alt={alt} loading="lazy" onError={() => setOk(false)} />;
}

// Aminosyrer og vitaminer er mange ulike stoffer; forsiden sammenligner bare EAA/BCAA og multivitamin
const CAT_SUBS = { aminosyrer: ['eaa', 'bcaa'], vitaminer: ['multi'] };
const CAT_TITLE = { aminosyrer: 'EAA og BCAA', vitaminer: 'Multivitamin' };

const NOT_REAL = /sample|smaksprøve|prøvepose|\bmel\b|rismel|flour|havregryn/i;
const pct = (x) => `${Math.round(Math.abs(x) * 100)} %`;

export default function FrontPage({ products, settings, promos, history, goTo }) {
  const [picked] = useStored('plan-picks', DEFAULT_PICKS);
  const [doses] = useStored('plan-doses', DEFAULT_DOSES);

  // Billigste per kategori + kupp (mest under egen snittpris)
  const { shelf, deals } = useMemo(() => {
    const shelf = [];
    const deals = [];
    for (const cat of Object.keys(CATEGORIES)) {
      const rows = rankRows(products, { cat, subs: CAT_SUBS[cat] || [], groups: [], shops: [], hideShort: true, unit: CAT_UNIT[cat], qty: 0, sort: 'price', ship: true }, settings, promos, history);
      // Smaksprøver og feilkategoriserte varer (mel) hører ikke hjemme på forsiden
      const real = (r) => r.metric !== null && !r.prod.q && !NOT_REAL.test(r.prod.n) && (CAT_UNIT[cat].startsWith('kg') ? (r.prod.g || 0) >= 250 : true);
      const top = rows.find(real);
      if (top) shelf.push({ cat, row: top, count: rows.length });
      for (const r of rows) if (real(r) && r.stats?.days >= 7 && r.stats.vsMean <= -0.15 && r.stats.vsMean >= -0.7 && r.v.st) deals.push({ cat, row: r });
    }
    deals.sort((a, b) => a.row.stats.vsMean - b.row.stats.vsMean);
    // Én per produktnavn, så samme vare i flere butikker ikke fyller lista
    const seen = new Set();
    return { shelf, deals: deals.filter((d) => (seen.has(d.row.prod.n) ? false : seen.add(d.row.prod.n))).slice(0, 7) };
  }, [products, settings, promos, history]);

  const plan = useMemo(() => {
    const needs = needsFor(picked, doses);
    return needs.length ? planPeriods(needs, products, settings, promos, { maxShops: 3 }) : null;
  }, [products, settings, promos, picked, doses]);
  const teaser = useMemo(() => {
    const m1 = plan?.find((p) => p.months === 1);
    const m12 = plan?.find((p) => p.months === 12);
    if (!m1?.best || !m12?.best) return null;
    const names = PLAN_ITEMS.filter((i) => picked.includes(i.id)).map((i) => (i.label.startsWith('D-') ? i.label : i.label.toLowerCase()));
    const items = names.length > 1 ? `${names.slice(0, -1).join(', ')} og ${names[names.length - 1]}` : names[0];
    return { month: m1.perMonth, year: m12.perMonth, items };
  }, [plan, picked]);

  const toCategory = (cat) => {
    let f = {};
    try {
      f = JSON.parse(localStorage.getItem('gymscreener-filters-v1')) || {};
    } catch {}
    localStorage.setItem('gymscreener-filters-v1', JSON.stringify({ ...f, cat, subs: CAT_SUBS[cat] || [], groups: [], flavor: '', unit: CAT_UNIT[cat] }));
    goTo('rangering');
  };

  const cover = deals[0];
  return (
    <div className="front">
      {/* ── Forsidesak ───────────────────────── */}
      {cover && (
        <section className="cover">
          <Photo name="cover.jpg" className="cover-img" />
          <div className="cover-text">
            <p className="kicker">Størst prisfall nå · {CATEGORIES[cover.cat].label}</p>
            <h2 className="display">
              {pct(cover.row.stats.vsMean)} <span>under snittet</span>
            </h2>
            <p className="standfirst">
              {cover.row.prod.b ? `${cover.row.prod.b} ` : ''}
              {cover.row.prod.n} koster nå <mark>{kr(cover.row.up.price)}</mark> hos {shopName(cover.row.prod.s)}. Snittet de siste {cover.row.stats.days} dagene var {kr(cover.row.stats.mean)}.
            </p>
            <a className="btn-ink" href={linkFor(cover.row.prod, cover.row.v)} target="_blank" rel="noopener noreferrer">
              Til butikken ↗
            </a>
          </div>
        </section>
      )}

      {/* ── Smakebit fra handleplanen ─────────── */}
      {teaser && (
        <section className="teaser">
          <div>
            <p className="kicker">Billigst per periode</p>
            <h2 className="display">Kjøper du for et år, koster det {kr(teaser.year)} i måneden</h2>
            <p className="standfirst">
              For {teaser.items}. Handler du én måned av gangen, blir det {kr(teaser.month)} i måneden, fordi frakten og de små pakkene koster mer per dag.
            </p>
          </div>
          <button className="btn-ink" onClick={() => goTo('periode')}>
            Regn på din kurv →
          </button>
        </section>
      )}

      {/* ── Kupp-lista ───────────────────────── */}
      {deals.length > 1 && (
        <section className="deals">
          <header className="section-head">
            <p className="kicker">Mot butikkens egen snittpris</p>
            <h2 className="display">Billigere enn vanlig</h2>
          </header>
          <ol className="deal-list">
            {deals.slice(1).map((d, i) => (
              <li key={d.row.prod.k}>
                <span className="deal-no">{i + 2}</span>
                <span className="deal-pct">−{pct(d.row.stats.vsMean)}</span>
                <a className="deal-name" href={linkFor(d.row.prod, d.row.v)} target="_blank" rel="noopener noreferrer">
                  {d.row.prod.n}
                </a>
                <span className="deal-meta">
                  {shopName(d.row.prod.s)} · {kr(d.row.up.price)} <s>{kr(d.row.stats.mean)}</s>
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* ── Hylla: billigst per kategori ─────── */}
      <section className="shelf">
        <header className="section-head">
          <p className="kicker">Laveste pris per kg, stk eller dagsdose, med frakt for én bestilling</p>
          <h2 className="display">Billigst akkurat nå</h2>
        </header>
        <div className="shelf-grid">
          {shelf.map(({ cat, row, count }, i) => (
            <button key={cat} className={`tile tile-${cat} ${i === 0 ? 'wide' : ''}`} onClick={() => toCategory(cat)}>
              <Photo name={`cat-${cat}.jpg`} className="tile-img" />
              <span className="tile-body">
                <span className="kicker">{count} varer</span>
                <span className="tile-title">{CAT_TITLE[cat] || CATEGORIES[cat].label}</span>
                <span className="tile-price">
                  <mark>{krSmart(row.metric)}</mark> {UNIT_LABEL[CAT_UNIT[cat]].replace('kr', '')}
                </span>
                <span className="tile-prod">
                  {row.prod.n} · {shopName(row.prod.s)}
                </span>
                <span className="tile-more">Se alle {count} →</span>
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
