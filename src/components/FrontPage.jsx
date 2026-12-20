import React, { useMemo, useState } from 'react';
import { CATEGORIES } from '../../core/normalize.js';
import { planPeriods, UNIT_LABEL } from '../../core/pricing.js';
import { rankRows } from '../../core/rank.js';
import { kr, krSmart, shopName, linkFor, sizeLabel } from '../format.js';

const BASE = import.meta.env.BASE_URL;

// Enhet som forsiden rangerer hver kategori på
const CAT_UNIT = { protein: 'kgProtein', kreatin: 'kgActive', pwo: 'kg', aminosyrer: 'kg', gainer: 'kg', barer: 'stk', drikke: 'stk', vitaminer: 'doser' };
const CAT_KICKER = {
  protein: 'Grunnmuren',
  kreatin: 'Det eneste som virker',
  pwo: 'Før økta',
  aminosyrer: 'Under økta',
  gainer: 'For de som spiser for lite',
  barer: 'I sekken',
  drikke: 'Rett fra kjøleskapet',
  vitaminer: 'Hverdagsbasen',
};

// Varene i periodeplanleggeren: dagsbehov i behovets enhet
const PLAN_ITEMS = [
  { id: 'kreatin', label: 'Kreatin', sub: '5 g om dagen', cat: 'kreatin', subs: [], unit: 'kgActive', perDay: 0.005, show: '5' },
  { id: 'protein', label: 'Proteinpulver', sub: '30 g protein om dagen', cat: 'protein', subs: [], unit: 'kgProtein', perDay: 0.03, show: '30' },
  { id: 'multi', label: 'Multivitamin', sub: '1 dagsdose', cat: 'vitaminer', subs: ['multi'], unit: 'doser', perDay: 1, show: '1' },
  { id: 'omega3', label: 'Omega-3', sub: '1 dagsdose', cat: 'vitaminer', subs: ['omega3'], unit: 'doser', perDay: 1, show: '1' },
  { id: 'd', label: 'D-vitamin', sub: '1 dagsdose', cat: 'vitaminer', subs: ['d'], unit: 'doser', perDay: 1, show: '1' },
  { id: 'magnesium', label: 'Magnesium', sub: '1 dagsdose', cat: 'vitaminer', subs: ['magnesium'], unit: 'doser', perDay: 1, show: '1' },
];

// Bilde som skjules hvis filen ikke finnes ennå; da står typografien alene
function Photo({ name, className, alt = '' }) {
  const [ok, setOk] = useState(true);
  if (!ok) return null;
  return <img className={className} src={`${BASE}img/${name}`} alt={alt} loading="lazy" onError={() => setOk(false)} />;
}

const NOT_REAL = /sample|smaksprøve|prøvepose|\bmel\b|rismel|flour|havregryn/i;
const pct = (x) => `${Math.round(Math.abs(x) * 100)} %`;

export default function FrontPage({ products, settings, promos, history, goTo }) {
  const [picked, setPicked] = useState(['kreatin', 'multi', 'omega3', 'd']);
  const [months, setMonths] = useState(3);

  // Billigste per kategori + kupp (mest under egen snittpris)
  const { shelf, deals } = useMemo(() => {
    const shelf = [];
    const deals = [];
    for (const cat of Object.keys(CATEGORIES)) {
      const rows = rankRows(products, { cat, subs: [], groups: [], shops: [], hideShort: true, unit: CAT_UNIT[cat], qty: 0, sort: 'price' }, settings, promos, history);
      // Smaksprøver og feilkategoriserte varer (mel) hører ikke hjemme på forsiden
      const real = (r) => r.metric !== null && !NOT_REAL.test(r.prod.n) && (CAT_UNIT[cat].startsWith('kg') ? (r.prod.g || 0) >= 250 : true);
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
    const items = PLAN_ITEMS.filter((i) => picked.includes(i.id));
    if (!items.length) return null;
    const needs = items.map((i) => ({
      id: i.id,
      label: i.label,
      unit: i.unit,
      perDay: i.perDay,
      filter: (p) => p.c === i.cat && (!i.subs.length || i.subs.includes(p.sc)) && !p.sd && !(i.cat === 'vitaminer' && p.tg),
    }));
    return planPeriods(needs, products, settings, promos, { maxShops: 2 });
  }, [products, settings, promos, picked]);
  const chosen = plan?.find((p) => p.months === months);
  const maxMonth = plan ? Math.max(...plan.filter((p) => p.best).map((p) => p.perMonth)) : 0;

  const toCart = () => {
    const needs = PLAN_ITEMS.filter((i) => picked.includes(i.id)).map((i, n) => ({
      id: Date.now() + n,
      cat: i.cat,
      subs: i.subs,
      groups: [],
      q: '',
      amount: 1,
      unit: i.unit,
      perDay: i.show,
      allowShort: false,
    }));
    localStorage.setItem('gymscreener-cart-v1', JSON.stringify(needs));
    localStorage.setItem('gymscreener-cart-mode', JSON.stringify('period'));
    goTo('handlekurv');
  };
  const toCategory = (cat) => {
    let f = {};
    try {
      f = JSON.parse(localStorage.getItem('gymscreener-filters-v1')) || {};
    } catch {}
    localStorage.setItem('gymscreener-filters-v1', JSON.stringify({ ...f, cat, subs: [], groups: [], flavor: '', unit: CAT_UNIT[cat] }));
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
            <p className="kicker">Ukens kupp · {CATEGORIES[cover.cat].label}</p>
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

      {/* ── Periodeplanlegger ───────────────── */}
      <section className="planner" id="planlegg">
        <header className="section-head">
          <p className="kicker">Handleplanen</p>
          <h2 className="display">Hvor lenge skal lageret vare?</h2>
          <p className="standfirst">Velg det du bruker. Vi finner billigste bestilling for én, tre, seks og tolv måneder, med frakt.</p>
        </header>
        <Photo name="plan.jpg" className="planner-img" />
        <div className="planner-grid">
          <div className="planner-pick">
            <p className="label">1 · Dette bruker jeg</p>
            <div className="pick-list">
              {PLAN_ITEMS.map((i) => (
                <button
                  key={i.id}
                  className={`pick ${picked.includes(i.id) ? 'on' : ''}`}
                  aria-pressed={picked.includes(i.id)}
                  onClick={() => setPicked((p) => (p.includes(i.id) ? p.filter((x) => x !== i.id) : [...p, i.id]))}
                >
                  <strong>{i.label}</strong>
                  <small>{i.sub}</small>
                </button>
              ))}
            </div>
            <p className="label">2 · Så lenge skal det vare</p>
            <div className="months">
              {[1, 3, 6, 12].map((m) => (
                <button key={m} className={months === m ? 'on' : ''} aria-pressed={months === m} onClick={() => setMonths(m)}>
                  <b>{m}</b>
                  {m === 1 ? 'måned' : 'måneder'}
                </button>
              ))}
            </div>
            {plan && (
              <div className="permonth" aria-label="Pris per måned for hver periode">
                {plan.map((p) => (
                  <button key={p.months} className={`bar ${p.months === months ? 'on' : ''}`} onClick={() => setMonths(p.months)}>
                    <span className="bar-fill" style={{ height: p.best ? `${Math.max(12, (p.perMonth / maxMonth) * 100)}%` : '4%' }} />
                    <span className="bar-val">{p.best ? kr(p.perMonth) : '–'}</span>
                    <span className="bar-lbl">{p.months} mnd</span>
                  </button>
                ))}
              </div>
            )}
            {plan && <p className="fine">Pris per måned. Kort periode betyr som regel frakt og små pakker.</p>}
          </div>

          <div className="receipt">
            {!plan && <p className="fine">Velg minst én vare.</p>}
            {chosen && !chosen.best && <p className="fine">Fant ikke nok varer på lager med kjent dose for dette. Prøv å ta bort en vare.</p>}
            {chosen?.best && (
              <>
                <p className="receipt-head">
                  Kjøp for {months} {months === 1 ? 'måned' : 'måneder'}
                </p>
                <p className="receipt-total">
                  {kr(chosen.best.total)}
                  {chosen.best.unknownShipping && <small> + frakt</small>}
                </p>
                <p className="receipt-sub">
                  {kr(chosen.perMonth)} per måned · rekker {Math.round(chosen.lasts)} dager
                </p>
                {chosen.best.orders.map((o) => (
                  <div key={o.shop} className="receipt-shop">
                    <p className="receipt-shopname">
                      <span>{shopName(o.shop)}</span>
                      <span>{kr(o.total)}</span>
                    </p>
                    <ul>
                      {o.items.map((it) => (
                        <li key={it.prod.k + it.v.id}>
                          <a href={linkFor(it.prod, it.v)} target="_blank" rel="noopener noreferrer">
                            {it.qty} × {it.prod.n}
                          </a>
                          <span>{sizeLabel(it.prod)}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="receipt-ship">Frakt: {o.shippingUnknown ? 'vises i kassen' : o.shipping === 0 ? 'gratis' : kr(o.shipping)}</p>
                  </div>
                ))}
                <button className="btn-ink" onClick={toCart}>
                  Juster i handlekurven →
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {/* ── Kupp-lista ───────────────────────── */}
      {deals.length > 1 && (
        <section className="deals">
          <header className="section-head">
            <p className="kicker">Prisfall</p>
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
          <p className="kicker">Hylla</p>
          <h2 className="display">Billigst akkurat nå</h2>
        </header>
        <div className="shelf-grid">
          {shelf.map(({ cat, row, count }, i) => (
            <button key={cat} className={`tile tile-${cat} ${i === 0 ? 'wide' : ''}`} onClick={() => toCategory(cat)}>
              <Photo name={`cat-${cat}.jpg`} className="tile-img" />
              <span className="tile-body">
                <span className="kicker">{CAT_KICKER[cat]}</span>
                <span className="tile-title">{CATEGORIES[cat].label}</span>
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
