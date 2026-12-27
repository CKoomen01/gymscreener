import React, { useState } from 'react';
import { DAILY } from '../../core/pricing.js';
import { refillEnd } from '../../core/watch.js';
import { osloDate } from '../../core/history.js';
import { newId, useWatches } from '../watches.js';
import { addDays, planIdFor } from '../stock.js';
import { addToCart } from '../cart.js';
import { kr, shopName } from '../format.js';

const DAY = 86400000;
const daysFor = (prod, qty) => {
  const end = refillEnd(prod, qty, DAILY[prod.c]?.perDay || 1);
  return end ? Math.max(1, Math.round((Date.parse(end) - Date.parse(osloDate())) / DAY)) : 30;
};

// Knappene «Følg prisen» og «Jeg kjøpte denne» på produktkortet
export default function WatchButtons({ prod, price }) {
  const w = useWatches();
  const [form, setForm] = useState(null); // 'folg' | 'kjopt'
  const [max, setMax] = useState('');
  const [qty, setQty] = useState('1');
  const [days, setDays] = useState('');
  const [inCart, setInCart] = useState(false);
  if (!w) return null;
  const k = prod.liveOf || prod.k;
  const mine = w.list.filter((x) => x.k === k);
  const base = { k, n: `${prod.n} (${shopName(prod.s)})`, c: prod.c, u: 'pakke' };
  const add = (x) => {
    w.add({ id: newId(), ...base, ...x });
    setForm(null);
  };
  const num = (s) => Number(String(s).replace(',', '.'));
  return (
    <div className="watch-line small">
      <button
        className="link"
        onClick={() => {
          addToCart(prod);
          setInCart(true);
        }}
      >
        {inCart ? 'Lagt i handlekurven ✓' : 'Legg i handlekurven'}
      </button>
      {!prod.bd && <>
      {' · '}
      <button className="link" onClick={() => setForm(form === 'folg' ? null : 'folg')} aria-expanded={form === 'folg'}>
        Følg prisen
      </button>
      {' · '}
      <button
        className="link"
        aria-expanded={form === 'kjopt'}
        onClick={() => {
          setDays(String(daysFor(prod, 1)));
          setQty('1');
          setForm(form === 'kjopt' ? null : 'kjopt');
        }}
      >
        Jeg kjøpte denne
      </button>
      </>}
      {mine.length > 0 && <span className="muted"> · {mine.some((x) => x.t === 'paafyll') ? 'i «Hjemme»' : 'i «Varsler»'}</span>}
      {form === 'folg' && (
        <div className="watch-form">
          <label>
            Si fra når prisen er under
            <input inputMode="decimal" value={max} placeholder={String(Math.floor(price * 0.85))} onChange={(e) => setMax(e.target.value)} /> kr
          </label>
          <button className="ghost" disabled={!(num(max) > 0)} onClick={() => add({ t: 'maal', max: num(max) })}>
            Lagre målpris
          </button>
          <button className="ghost" onClick={() => add({ t: 'lavest' })}>
            Si fra ved laveste pris hittil
          </button>
          <span className="muted">Prisen nå er {kr(price)}. Gjelder samme vare i alle butikkene.</span>
        </div>
      )}
      {form === 'kjopt' && (
        <div className="watch-form">
          <label>
            Antall
            <input
              inputMode="numeric"
              value={qty}
              onChange={(e) => {
                setQty(e.target.value);
                if (num(e.target.value) > 0) setDays(String(daysFor(prod, num(e.target.value))));
              }}
            />
          </label>
          <label>
            varer i
            <input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} /> dager
          </label>
          <button className="ghost" disabled={!(num(days) > 0)} onClick={() => add({ t: 'paafyll', sc: prod.sc ? [prod.sc] : [], p: planIdFor(prod) || undefined, qty: Math.max(1, Math.round(num(qty) || 1)), d: Math.round(num(days)), end: addDays(osloDate(), Math.round(num(days))) })}>
            Lagre kjøpet
          </button>
          <span className="muted">Antall dager er et forslag ut fra vanlig dagsbruk. Rett det hvis du bruker mer eller mindre. Varen legges i «Hjemme».</span>
        </div>
      )}
    </div>
  );
}
