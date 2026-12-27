import React, { useMemo, useState } from 'react';
import { planPeriods, PERIODS } from '../../core/pricing.js';
import { planOnDay, itemOnDay, basketDays, toIndex } from '../../core/basket.js';
import { osloDate, statsFromPrices } from '../../core/history.js';
import { kr, shopName, linkFor, sizeLabel, shipText, deliveryText } from '../format.js';
import { useStored } from '../settings.js';
import { PLAN_ITEMS, PLAN_GROUPS, DEFAULT_PICKS, DEFAULT_DOSES, PROTEIN_FLAVORS, doseOf, needsFor } from './planItems.js';
import LineChart from './LineChart.jsx';

const BASE = import.meta.env.BASE_URL;
// Samme fire farger i begge grafene, fast rekkefølge per periode
const COLORS = { 1: 'var(--series-1)', 3: 'var(--series-2)', 6: 'var(--series-3)', 12: 'var(--series-7)' };
const LABEL = (m) => (m === 1 ? '1 måned' : `${m} måneder`);
const dateOf = (start, day) => new Date(Date.parse(`${start}T00:00:00Z`) + day * 86400000);
const fmtDate = (d) => d.toLocaleDateString('nb-NO', { day: 'numeric', month: 'short' }).replace(/\.$/, '');

function Photo({ name, className }) {
  const [ok, setOk] = useState(true);
  if (!ok) return null;
  return <img className={className} src={`${BASE}img/${name}`} alt="" loading="lazy" onError={() => setOk(false)} />;
}

// «Billig nå», «Dyr nå» eller «Normal» mot varens egen pris de siste dagene, pluss andel av kurven
function ItemBadge({ b }) {
  const st = b.st;
  const pct = st ? Math.round(Math.abs(st.vsMean) * 100) : 0;
  // Små utslag (under 5 %) regnes som normal pris
  const level = st?.level && pct < 5 ? 'normal' : st?.level;
  return (
    <span className="item-badge">
      {level ? (
        <span className={`lvl ${level}`}>
          {level === 'billig' ? 'Billig nå' : level === 'dyr' ? 'Dyr nå' : 'Normal pris'}
          {pct >= 2 ? ` · ${st.vsMean < 0 ? '−' : '+'}${pct} %` : ''}
        </span>
      ) : (
        <span className="lvl">For lite historikk</span>
      )}
      {b.share ? <span className={`share ${b.heaviest ? 'heavy' : ''}`}>{Math.round(b.share * 100)} % av kurven</span> : null}
    </span>
  );
}

// Smaken optimeringen valgte, og hvor mange andre smaker på lager som koster det samme
function flavorText(it, flavors) {
  const same = it.prod.v.filter((v) => v.st && v.f && v.p === it.v.p && v.id !== it.v.id && (!flavors.length || v.fg?.some((g) => flavors.includes(g))));
  return `Smak: ${it.v.f}${same.length ? ` (eller ${same.length} ${same.length === 1 ? 'annen smak' : 'andre smaker'} til samme pris: ${same.slice(0, 3).map((v) => v.f).join(', ')}${same.length > 3 ? ' …' : ''})` : ''}`;
}

const pctSigned = (x) => `${x > 0.0005 ? '+' : x < -0.0005 ? '−' : '±'}${Math.abs(x * 100).toFixed(1).replace('.', ',')} %`;

export default function PeriodView({ products, settings, promos, history, goTo }) {
  const [picked, setPicked] = useStored('plan-picks', DEFAULT_PICKS);
  const [months, setMonths] = useState(3);
  const [doses, setDoses] = useStored('plan-doses', DEFAULT_DOSES);
  const [maxShops, setMaxShops] = useStored('plan-shops', 3);
  const [flavors, setFlavors] = useStored('plan-flavors', []);
  const needs = useMemo(() => needsFor(picked, doses, flavors), [picked, doses, flavors]);

  const plan = useMemo(() => (needs.length ? planPeriods(needs, products, settings, promos, { maxShops }) : null), [needs, products, settings, promos, maxShops]);
  // Samme kurv med én, to og tre butikker, så det er lett å se om en ekstra pakke er verdt bryet
  const byShops = useMemo(
    () => (needs.length ? [1, 2, 3].map((n) => planPeriods(needs, products, settings, promos, { maxShops: n, periods: PERIODS.filter((p) => p.months === months) })[0]?.best?.total ?? null) : [null, null, null]),
    [needs, products, settings, promos, months]
  );
  const cheapest = Math.min(...byShops.filter((x) => x !== null));
  const extraOne = byShops[0] !== null ? byShops[0] - cheapest : null;
  const chosen = plan?.find((p) => p.months === months);
  const maxMonth = plan ? Math.max(...plan.filter((p) => p.best).map((p) => p.perMonth)) : 0;

  // Hvert tilskudd alene bakover i tid: varekost per måned for hver periode
  const itemPast = useMemo(() => {
    if (!history || !needs.length) return {};
    const days = basketDays(history, osloDate());
    const out = {};
    for (const n of needs) {
      const pre = products.filter((p) => n.filter(p));
      out[n.id] = days.map((d) => itemOnDay(n, pre, history, d, settings));
    }
    return out;
  }, [history, needs, products, settings]);
  // Merke per vare for valgt periode: billig/normal/dyr mot egen snitt, og andel av kurven nå
  const itemBadge = useMemo(() => {
    const out = {};
    const goods = {};
    for (const o of chosen?.best?.orders || []) for (const it of o.items) goods[it.need] = (goods[it.need] || 0) + it.price * it.qty;
    const sum = Object.values(goods).reduce((a, b) => a + b, 0);
    for (const [id, rows] of Object.entries(itemPast)) {
      const vals = rows.map((r) => r[months]).filter((v) => v !== null);
      const st = vals.length ? statsFromPrices(vals, vals[vals.length - 1]) : null;
      out[id] = { st, share: sum ? goods[id] / sum : null };
    }
    const top = Object.entries(out).filter(([, b]) => b.share).sort((a, b) => b[1].share - a[1].share)[0];
    if (top && Object.keys(out).length > 1) out[top[0]].heaviest = true;
    return out;
  }, [itemPast, chosen, months]);

  // Hva kurven ville kostet hver dag bakover i tid (pris per måned for hver periode)
  const past = useMemo(() => {
    if (!history || !needs.length) return null;
    const pre = products.filter((p) => needs.some((n) => n.filter(p)));
    const days = basketDays(history, osloDate(), 365, needs.length > 6 ? 30 : 60);
    const rows = days.map((d) => planOnDay(needs, pre, history, d, settings, { maxShops }));
    const span = days[days.length - 1] - days[0] + 1;
    const byMonth = {};
    for (const m of [1, 3, 6, 12]) {
      // Fyll hver kalenderdag, også hoppede dager (annenhver dag ved lang historikk)
      const vals = new Array(span).fill(null);
      days.forEach((d, i) => {
        vals[d - days[0]] = rows[i][m];
        if (i > 0) for (let g = days[i - 1] + 1; g < d; g++) vals[g - days[0]] = rows[i][m];
      });
      byMonth[m] = vals;
    }
    return { start: dateOf(history.start, days[0]).toISOString().slice(0, 10), firstDay: days[0], byMonth };
  }, [history, needs, products, settings, maxShops]);

  // Valgt tidsrom for grafene (måneder bakover, 0 = hele loggen)
  const [span, setSpan] = useStored('plan-range', 0);
  const spanDays = past ? past.byMonth[1].length : 0;
  const view = useMemo(() => {
    if (!past) return null;
    const len = past.byMonth[1].length;
    const want = span ? Math.round(span * 30.44) : len;
    const cut = Math.max(0, len - want);
    const byMonth = Object.fromEntries(Object.entries(past.byMonth).map(([m, v]) => [m, v.slice(cut)]));
    return { byMonth, firstDay: past.firstDay + cut, start: dateOf(history.start, past.firstDay + cut).toISOString().slice(0, 10), days: len - cut };
  }, [past, span, history]);

  // Nøkkeltall per periode i valgt tidsrom: nå, start, endring, laveste og høyeste
  const kpis = useMemo(() => {
    if (!view) return [];
    return [1, 3, 6, 12].map((m) => {
      const vals = view.byMonth[m];
      const known = vals.map((v, i) => [v, i]).filter(([v]) => v !== null);
      if (!known.length) return { m, now: null };
      const [low, lowAt] = known.reduce((a, b) => (b[0] < a[0] ? b : a));
      const [high, highAt] = known.reduce((a, b) => (b[0] > a[0] ? b : a));
      const first = known[0][0];
      const now = known[known.length - 1][0];
      const mean = known.reduce((a, [v]) => a + v, 0) / known.length;
      const at = (i) => dateOf(history.start, view.firstDay + i);
      return { m, now, first, change: now / first - 1, low, lowAt: at(lowAt), high, highAt: at(highAt), vsMean: (now - mean) / mean };
    });
  }, [view, history]);

  const toCart = () => {
    const ns = PLAN_ITEMS.filter((i) => picked.includes(i.id)).map((i, n) => ({ id: Date.now() + n, cat: i.cat, subs: i.subs, groups: i.id === 'protein' ? flavors : [], q: '', amount: 1, unit: i.unit, perDay: doseOf(i, doses) ? String(doseOf(i, doses)) : i.show, allowShort: false }));
    localStorage.setItem('gymscreener-cart-v1', JSON.stringify(ns));
    localStorage.setItem('gymscreener-cart-mode', JSON.stringify('period'));
    goTo('handlekurv');
  };

  return (
    <div className="front period">
      <section className="planner" id="planlegg">
        <div className="planner-grid">
          <div className="planner-pick">
            {PLAN_GROUPS.map((grp) => (
              <React.Fragment key={grp}>
            <p className="label">{grp}</p>
            <div className="pick-list compact">
              {PLAN_ITEMS.filter((i) => i.group === grp).map((i) => (
                <button
                  key={i.id}
                  className={`pick ${picked.includes(i.id) ? 'on' : ''}`}
                  aria-pressed={picked.includes(i.id)}
                  onClick={() => setPicked((p) => (p.includes(i.id) ? p.filter((x) => x !== i.id) : [...p, i.id]))}
                >
                  <strong>{i.label}</strong>
                  <small>{doseOf(i, doses) ? `${doseOf(i, doses)} g${i.id === 'protein' ? ' protein' : ''} om dagen` : i.sub}</small>
                  {picked.includes(i.id) && itemBadge[i.id] && <ItemBadge b={itemBadge[i.id]} />}
                </button>
              ))}
            </div>
              </React.Fragment>
            ))}
            {PLAN_ITEMS.some((i) => i.id in DEFAULT_DOSES && picked.includes(i.id)) && (
              <div className="doses">
                {PLAN_ITEMS.filter((i) => i.id in DEFAULT_DOSES && picked.includes(i.id)).map((i) => (
                  <label key={i.id}>
                    <span>{i.label} per dag</span>
                    <input
                      type="number"
                      min="1"
                      max={i.id === 'protein' || i.id === 'gainer' ? 300 : 50}
                      step="1"
                      value={doses[i.id] ?? DEFAULT_DOSES[i.id]}
                      onChange={(e) => setDoses((d) => ({ ...d, [i.id]: e.target.value }))}
                    />
                    <span>{i.id === 'protein' ? 'g protein' : 'g'}</span>
                  </label>
                ))}
              </div>
            )}
            {picked.includes('protein') && (
              <>
                <p className="label">Smak på proteinpulver{flavors.length ? '' : ' (alle)'}</p>
                <div className="chips flavor-chips">
                  {PROTEIN_FLAVORS.map((g) => (
                    <button key={g} className={`chip small ${flavors.includes(g) ? 'on' : ''}`} aria-pressed={flavors.includes(g)} onClick={() => setFlavors((f) => (f.includes(g) ? f.filter((x) => x !== g) : [...f, g]))}>
                      {g}
                    </button>
                  ))}
                  {flavors.length > 0 && (
                    <button className="link" onClick={() => setFlavors([])}>
                      Alle smaker
                    </button>
                  )}
                </div>
              </>
            )}
            <p className="label">Maks antall butikker</p>
            <div className="months shops-max">
              {[1, 2, 3].map((n) => (
                <button key={n} className={maxShops === n ? 'on' : ''} aria-pressed={maxShops === n} onClick={() => setMaxShops(n)}>
                  <b>{n}</b>
                  {n === 1 ? 'butikk' : 'butikker'}
                  <span className="shops-price">{byShops[n - 1] === null ? 'har ikke alt' : kr(byShops[n - 1])}</span>
                </button>
              ))}
            </div>
            {extraOne !== null && (
              <p className="fine">
                {extraOne < 1 ? 'Det lønner seg ikke å dele på flere butikker for denne kurven. Da får du alt i én pakke.' : `Alt i én pakke fra én butikk koster ${kr(extraOne)} mer enn den billigste fordelingen.`}
              </p>
            )}
            <p className="label">Periode</p>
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
            {plan && <p className="fine">Søylene viser pris per måned. Korte perioder blir dyrere fordi frakten fordeles på færre dager og pakkene er mindre.</p>}
          </div>

          {plan?.[0]?.result?.missing?.length > 0 && (
            <p className="notice">Fant ingen varer på lager med kjent mengde for: {plan[0].result.missing.join(', ')}. Resten er regnet ut uten dem.</p>
          )}
          <div className="receipt">
            {!plan && <p className="fine">Velg minst én vare.</p>}
            {chosen && !chosen.best && <p className="fine">Fant ikke nok varer på lager med kjent dose for dette. Prøv å ta bort en vare.</p>}
            {chosen?.best && (
              <>
                <p className="receipt-head">
                  Kjøp for {months} {months === 1 ? 'måned' : 'måneder'}
                </p>
                <p className="receipt-total">
                  {chosen.best.estimatedShipping && <small>ca. </small>}
                  {kr(chosen.best.total)}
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
                          {it.prod.c === 'protein' && it.v.f && <small className="receipt-flavor">{flavorText(it, flavors)}</small>}
                        </li>
                      ))}
                    </ul>
                    <p className="receipt-ship">Frakt: {shipText(o)}{o.importFee > 0 ? `. Toll, mva. og gebyr: ca. ${kr(o.importTax + o.importFee)}` : ''}{deliveryText(o.shop) ? `. Levering ${deliveryText(o.shop)}` : ''}</p>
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

      {past && (
        <section className="history">
          <header className="section-head">
            <p className="kicker">Prisutvikling</p>
            <h2 className="display">Når var det billigst å kjøpe?</h2>
            <p className="standfirst">
              Den billigste bestillingen regnet ut med prisene som gjaldt hver dag siden {fmtDate(dateOf(history.start, past.firstDay))}. Grafene følger varene du har valgt over.
            </p>
          </header>

          <div className="range-pick" role="group" aria-label="Tidsrom">
            <span className="label">Tidsrom</span>
            {[1, 3, 6, 9, 12, 0].map((m) => {
              const short = m && spanDays < Math.round(m * 30.44) * 0.9;
              return (
                <button key={m} className={span === m ? 'on' : ''} aria-pressed={span === m} disabled={short} title={short ? `Loggen har bare ${spanDays} dager ennå` : undefined} onClick={() => setSpan(m)}>
                  {m ? `${m} mnd` : 'Alt'}
                </button>
              );
            })}
          </div>

          <div className="kpi-row">
            {kpis.map((k) => (
              <div key={k.m} className="kpi" style={{ '--c': COLORS[k.m] }}>
                <p className="kpi-label">{LABEL(k.m)}</p>
                {k.now === null ? (
                  <p className="kpi-val">–</p>
                ) : (
                  <>
                    <p className="kpi-val">
                      {kr(k.now)}
                      <small>/mnd</small>
                    </p>
                    <p className={`kpi-idx ${k.change < -0.005 ? 'down' : k.change > 0.005 ? 'up' : ''}`}>
                      <b>{pctSigned(k.change)}</b> {view.days >= spanDays ? 'siden start' : `siste ${span} mnd`}
                    </p>
                    <p className="kpi-note">
                      {Math.abs(k.vsMean) < 0.02 ? 'Omtrent som snittet' : k.vsMean < 0 ? `${Math.round(-k.vsMean * 100)} % under snittet` : `${Math.round(k.vsMean * 100)} % over snittet`}
                      <br />
                      Lavest: {kr(k.low)} ({fmtDate(k.lowAt)})
                    </p>
                  </>
                )}
              </div>
            ))}
          </div>

          <div className="chart-block">
            <h3>Pris per måned</h3>
            <LineChart
              series={[1, 3, 6, 12].map((m) => ({ id: `m${m}`, label: LABEL(m), color: COLORS[m], values: view.byMonth[m] }))}
              startDate={view.start}
              height={260}
              format={(v) => kr(v)}
              ariaLabel="Pris per måned for kurven ved kjøp for 1, 3, 6 og 12 måneder"
            />
          </div>
          <div className="chart-block">
            <h3>Prisindeks</h3>
            <p className="fine">100 = prisen {fmtDate(dateOf(history.start, view.firstDay))}, første dag i valgt tidsrom. Under 100 betyr billigere enn da.</p>
            <LineChart
              series={[1, 3, 6, 12].map((m) => ({ id: `i${m}`, label: LABEL(m), color: COLORS[m], values: toIndex(view.byMonth[m]) }))}
              startDate={view.start}
              height={220}
              format={(v) => v.toFixed(1).replace('.', ',')}
              refLine={100}
              refLabel="Start = 100"
              ariaLabel="Prisindeks for kurven ved kjøp for 1, 3, 6 og 12 måneder"
            />
          </div>
          <div className="table-scroll">
            <table className="change-table">
              <caption>
                Endring fra {fmtDate(dateOf(history.start, view.firstDay))} til i dag
              </caption>
              <thead>
                <tr>
                  <th>Kjøp for</th>
                  <th className="num">Start</th>
                  <th className="num">Nå</th>
                  <th className="num">Endring</th>
                  <th className="num">Lavest</th>
                  <th className="num">Høyest</th>
                </tr>
              </thead>
              <tbody>
                {kpis.filter((k) => k.now !== null).map((k) => (
                  <tr key={k.m}>
                    <td>
                      <span className="key" style={{ background: COLORS[k.m] }} /> {LABEL(k.m).toLowerCase()}
                    </td>
                    <td className="num">{kr(k.first)}/mnd</td>
                    <td className="num">{kr(k.now)}/mnd</td>
                    <td className={`num ${k.change < -0.005 ? 'down' : k.change > 0.005 ? 'up' : ''}`}>
                      <b>{pctSigned(k.change)}</b>
                    </td>
                    <td className="num">
                      {kr(k.low)} <span className="muted">({fmtDate(k.lowAt)})</span>
                    </td>
                    <td className="num">
                      {kr(k.high)} <span className="muted">({fmtDate(k.highAt)})</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="fine">
            Bakover i tid regnes vanlig pris uten rabattkoder og medlemspriser. Utsolgte varer er ikke med fra lagerloggen startet 20. desember. Varer som ikke lenger selges, er ikke med.
          </p>
        </section>
      )}
    </div>
  );
}
