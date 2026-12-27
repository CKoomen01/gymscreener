import React from 'react';
import { dayNames } from '../../core/calendar.js';
import { shopName } from '../format.js';

const short = (d) => new Date(d).toLocaleDateString('nb-NO', { day: 'numeric', month: 'short' }).replace(/\.$/, '');
const long = (d) => new Date(d).toLocaleDateString('nb-NO', { weekday: 'long', day: 'numeric', month: 'long' });
const pct = (x) => `${Math.round(x * 100)} %`;
const plus = (start, n) => new Date(Date.parse(start) + n * 86400000).toISOString().slice(0, 10);
const range = (r) => (r.from === r.to ? short(r.from) : `${short(r.from)}–${short(r.to)}`);
const STEPS = [0.1, 0.25, 0.5];
const level = (x, base) => (x === null ? 'none' : `l${STEPS.filter((s) => x - base >= s).length}`);

function advice(c) {
  if (c.now) return <strong className="good">Salg nå: {pct(c.now.peak)} av varene er satt ned</strong>;
  if (c.next) return <strong>Vent til {long(c.next)} hvis du kan</strong>;
  if (c.yearAgo) return <strong>I fjor var det salg fra {short(c.yearAgo.from)}</strong>;
  return <span className="muted">{c.list.length ? `Sist salg ${range(c.list[c.list.length - 1])}` : 'Ingen salg i loggen'}</span>;
}

// Når butikkene har salg: én rad per butikk, én rute per dag (eller per uke når loggen er lang)
export default function SaleCalendar({ calendar }) {
  if (!calendar) return null;
  const { start, days, shops } = calendar;
  const step = days > 120 ? 7 : 1;
  const n = Math.ceil(days / step);
  const ticks = Array.from({ length: 4 }, (_, i) => plus(start, Math.round((i * (days - 1)) / 3)));
  return (
    <section className="panel sale-cal">
      <h2>Når har butikkene salg?</h2>
      <p className="muted small">
        Hver rute er {step === 1 ? 'én dag' : 'én uke'}. Jo mørkere, jo flere varer var satt ned minst 10 % fra vanlig pris. Loggen har {days} dager, så foreløpig fanger den bare opp salg som kommer ofte. Etter et år kan den også vise faste salg fra året før.
      </p>
      <div className="cal-legend small muted" aria-hidden="true">
        <span className="cal-cell l0" /> vanlig <span className="cal-cell l1" /> noe salg <span className="cal-cell l2" /> mye <span className="cal-cell l3" /> svært mye
      </div>
      <ul className="cal-rows">
        {shops.map((c) => (
          <li key={c.shop}>
            <div className="cal-head">
              <strong>{shopName(c.shop)}</strong>
              <span className="small">{advice(c)}</span>
            </div>
            <div className="cal-strip" role="img" aria-label={`${shopName(c.shop)}: ${c.list.length ? `salg ${c.list.map(range).join(', ')}` : 'ingen salg i loggen'}`} style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
              {Array.from({ length: n }, (_, i) => {
                const part = c.share.slice(i * step, (i + 1) * step).filter((x) => x !== null);
                const x = part.length ? Math.max(...part) : null;
                return <span key={i} className={`cal-cell ${level(x, c.base ?? 0)}`} title={`${short(plus(start, i * step))}: ${x === null ? 'ingen data' : `${pct(x)} av varene satt ned`}`} />;
              })}
            </div>
            {(c.pattern || c.list.length > 0) && (
              <div className="small muted">
                {c.pattern && `Har ofte salg ${dayNames(c.pattern.days)} (${c.pattern.n} av de siste ${c.pattern.of} ukene). `}
                {c.list.length > 0 && `Salg i loggen: ${c.list.slice(-6).map(range).join(', ')}.`}
                {c.cut ? ` Vanlig avslag er ${pct(c.cut)}.` : ''}
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="cal-ticks small muted" aria-hidden="true">
        {ticks.map((t) => (
          <span key={t}>{short(t)}</span>
        ))}
      </div>
    </section>
  );
}
