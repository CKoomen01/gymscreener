import React, { useMemo, useState } from 'react';
import { osloDate } from '../../core/history.js';
import { saleTip } from '../../core/calendar.js';
import { newId, useWatches } from '../watches.js';
import { useStored } from '../settings.js';
import { addDays, afterOrder, daysLeft, isStock, stockOrder } from '../stock.js';
import { deliveryText, kr, linkFor, shipText, shopName, sizeLabel, totalText } from '../format.js';
import { DEFAULT_DOSES, PLAN_GROUPS, PLAN_ITEMS } from './planItems.js';

const num = (s) => Number(String(s).replace(',', '.'));
const date = (d) => new Date(d).toLocaleDateString('nb-NO', { weekday: 'short', day: 'numeric', month: 'long' });
const dager = (n) => `${n} ${n === 1 ? 'dag' : 'dager'}`;
const inGrams = (i) => i.id in DEFAULT_DOSES;
const unitName = (i) => (i.id === 'protein' ? 'g protein' : inGrams(i) ? 'g' : i.unit === 'stk' ? 'stk' : i.unit === 'fullDose' ? 'porsjoner' : 'dagsdoser');

function AddForm({ add }) {
  const [id, setId] = useState('kreatin');
  const item = PLAN_ITEMS.find((i) => i.id === id);
  const usual = (i) => String(inGrams(i) ? DEFAULT_DOSES[i.id] : 1);
  const [perDay, setPerDay] = useState(usual(item));
  const [left, setLeft] = useState('');
  const days = num(left) > 0 && num(perDay) > 0 ? Math.floor(num(left) / num(perDay)) : null;
  return (
    <section className="panel">
      <h2>Legg inn noe du har hjemme</h2>
      <div className="watch-new">
        <select
          value={id}
          aria-label="Vare"
          onChange={(e) => {
            setId(e.target.value);
            setPerDay(usual(PLAN_ITEMS.find((i) => i.id === e.target.value)));
          }}
        >
          {PLAN_GROUPS.map((g) => (
            <optgroup key={g} label={g}>
              {PLAN_ITEMS.filter((i) => i.group === g).map((i) => (
                <option key={i.id} value={i.id}>
                  {i.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <label className="stock-field">
          Jeg har igjen <input inputMode="decimal" value={left} onChange={(e) => setLeft(e.target.value)} placeholder={inGrams(item) ? 'f.eks. 300' : 'f.eks. 40'} /> {unitName(item)}
        </label>
        <label className="stock-field">
          og bruker <input inputMode="decimal" value={perDay} onChange={(e) => setPerDay(e.target.value)} /> om dagen
        </label>
        <button
          className="primary"
          disabled={days === null}
          onClick={() => {
            add({ id: newId(), t: 'paafyll', n: item.label, c: item.cat, sc: item.subs, u: item.unit, p: item.id, pd: num(perDay), d: Math.max(1, days), end: addDays(osloDate(), days) });
            setLeft('');
          }}
        >
          Legg inn
        </button>
      </div>
      <p className="muted small">
        {days !== null ? `Det holder i ${dager(days)}, til ${date(addDays(osloDate(), days))}. ` : ''}
        {item.id === 'protein' ? 'Regn i gram protein: 1 kg pulver med 75 % protein er 750 g. ' : ''}
        Kjøper du en bestemt vare, kan du også trykke «Jeg kjøpte denne» på varen.
      </p>
    </section>
  );
}

function Item({ w, update, remove }) {
  const [edit, setEdit] = useState(null);
  const left = daysLeft(w);
  const level = left <= 7 ? 'low' : left <= 21 ? 'mid' : 'ok';
  return (
    <li className={`stock-item ${level}`}>
      <div className="stock-main">
        <strong>{w.n}</strong>
        <div className="small muted">{left < 0 ? `Tomt siden ${date(w.end)}` : left === 0 ? 'Tomt i dag' : `${dager(left)} igjen, tomt ${date(w.end)}`}</div>
        <div className="stock-bar" aria-hidden="true">
          <span style={{ width: `${Math.max(2, Math.min(100, (left / 90) * 100))}%` }} />
        </div>
      </div>
      <div className="watch-actions">
        {edit === null ? (
          <>
            <button className="ghost" onClick={() => update(w.id, { end: addDays(left > 0 ? w.end : osloDate(), w.d || 30) })}>
              Kjøpt ny
            </button>
            <button className="link" onClick={() => setEdit(String(Math.max(0, left)))}>
              Rett
            </button>
            <button className="link danger" onClick={() => remove(w.id)}>
              Slett
            </button>
          </>
        ) : (
          <label className="stock-field">
            Dager igjen <input inputMode="numeric" value={edit} onChange={(e) => setEdit(e.target.value)} />
            <button
              className="ghost"
              disabled={!(num(edit) >= 0) || edit === ''}
              onClick={() => {
                update(w.id, { end: addDays(osloDate(), Math.round(num(edit))) });
                setEdit(null);
              }}
            >
              Lagre
            </button>
          </label>
        )}
      </div>
    </li>
  );
}

export default function StockView({ products, settings, promos, calendar, goTo }) {
  const { list, add, remove, update } = useWatches();
  const [opt, setOpt] = useStored('stock-opt', { within: 30, days: 91, swap: true, maxShops: 2 });
  const stock = useMemo(() => list.filter(isStock).sort((a, b) => a.end.localeCompare(b.end)), [list]);
  const plan = useMemo(() => (stock.length ? stockOrder(stock, products, settings, promos, opt) : null), [stock, products, settings, promos, opt]);
  const [done, setDone] = useState(false);
  const set = (x) => {
    setDone(false);
    setOpt((o) => ({ ...o, ...x }));
  };
  const seg = (key, vals) => (
    <div className="seg">
      {vals.map(([v, l]) => (
        <button key={String(v)} className={opt[key] === v ? 'on' : ''} aria-pressed={opt[key] === v} onClick={() => set({ [key]: v })}>
          {l}
        </button>
      ))}
    </div>
  );
  const best = plan?.best;
  const tips = (best?.orders || [])
    .map((o) => ({ shop: o.shop, c: calendar?.shops.find((s) => s.shop === o.shop) }))
    .filter(({ c }) => c?.next && plan.orderBy && c.next <= plan.orderBy && saleTip(c));

  return (
    <div className="home-stock">
      <AddForm add={add} />
      <h2>Hjemme hos meg ({stock.length})</h2>
      {!stock.length && <p className="notice">Legg inn det du har, så ser du når det er tomt og får én samlet bestilling med minst mulig frakt.</p>}
      <ul className="watch-list">
        {stock.map((w) => (
          <Item key={w.id} w={w} update={update} remove={remove} />
        ))}
      </ul>

      {stock.length > 0 && (
        <section className="panel">
          <h2>Neste bestilling</h2>
          <div className="stock-opts">
            <div className="field">
              <label>Ta med det som er tomt innen</label>
              {seg('within', [[14, '2 uker'], [30, '1 måned'], [60, '2 måneder'], [9999, 'Alt']])}
            </div>
            <div className="field">
              <label>Kjøp nok til</label>
              {seg('days', [[30, '1 md.'], [91, '3 md.'], [182, '6 md.']])}
            </div>
            <div className="field">
              <label>Velg</label>
              {seg('swap', [[true, 'Billigste av samme type'], [false, 'Samme vare som før']])}
            </div>
            <div className="field">
              <label>Antall butikker</label>
              {seg('maxShops', [[1, 'Én'], [2, 'Inntil to'], [3, 'Inntil tre']])}
            </div>
          </div>
          {!plan.due.length && <p>Ingenting går tomt i denne perioden. Det første er {stock[0].n}, {date(stock[0].end)}.</p>}
          {plan.due.length > 0 && !best && <p className="notice">Fant ingen bestilling{opt.maxShops === 1 ? ' fra én butikk' : ''} med varene på lager. Prøv «Billigste av samme type» eller flere butikker.</p>}
          {plan.missing.length > 0 && best && <p className="warn-text">Ikke på lager nå: {plan.missing.join(', ')}.</p>}
          {best && (
            <>
              <p className="stock-sum">
                <strong>
                  {best.estimatedShipping ? 'ca. ' : ''}
                  {kr(best.total)} med frakt
                </strong>
                {plan.saved >= 1 && <span className="good"> · {kr(plan.saved)} billigere enn å bestille varene hver for seg</span>}
              </p>
              <p>
                {plan.late ? <span className="warn-text">Bestill i dag. Med lengste leveringstid kan {plan.first.n} bli tomt først.</span> : `Bestill ${plan.orderBy === osloDate() ? 'i dag' : `senest ${date(plan.orderBy)}`}, så kommer det før ${plan.first.n} er tomt.`}
                {tips.map(({ shop, c }) => (
                  <span key={shop}>
                    {' '}
                    {shopName(shop)}: {saleTip(c)} Neste er {date(c.next)}.
                  </span>
                ))}
              </p>
              {best.orders.map((o) => (
                <div key={o.shop} className="stock-order">
                  <strong>
                    {shopName(o.shop)}: {totalText(o)}
                  </strong>
                  <span className="muted small">
                    {' '}
                    frakt {shipText(o)}
                    {deliveryText(o.shop) && `, levering ${deliveryText(o.shop)}`}
                    {o.discount?.code && `, kode ${o.discount.code}`}
                  </span>
                  <ul>
                    {o.items.map((it) => (
                      <li key={it.prod.k + it.v.id}>
                        {it.qty} ×{' '}
                        <a href={linkFor(it.prod, it.v)} target="_blank" rel="noopener noreferrer">
                          {it.prod.n}
                        </a>{' '}
                        <span className="muted small">
                          {sizeLabel(it.prod)}
                          {it.v.f ? `, ${it.v.f}` : ''}, {kr(it.price)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              <button
                className="primary"
                disabled={done}
                onClick={() => {
                  for (const n of plan.needs) if (best.bought[n.id] != null) update(n.id, afterOrder(stock.find((w) => w.id === n.id), n, best.bought[n.id]));
                  setDone(true);
                }}
              >
                {done ? 'Lageret er oppdatert ✓' : 'Jeg har bestilt dette'}
              </button>
              <p className="muted small">Knappen fyller bare på lageret her på siden. Selve bestillingen gjør du hos butikken.</p>
            </>
          )}
        </section>
      )}
      <p className="muted small">
        Lageret ligger bare i denne nettleseren. Vil du ha e-post når noe snart er tomt, gjør du som under{' '}
        <button className="link" onClick={() => goTo('varsler')}>
          Varsler
        </button>
        .
      </p>
    </div>
  );
}
