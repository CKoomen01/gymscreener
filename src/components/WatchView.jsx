import React, { useMemo, useState } from 'react';
import { CATEGORIES, SUBCATEGORIES } from '../../core/normalize.js';
import { unitsFor, bestUnit, UNIT_LABEL, defaultUnit } from '../../core/pricing.js';
import { evaluate, MIN_DAYS_LOWEST } from '../../core/watch.js';
import { newId, useWatches, watchCode } from '../watches.js';
import { kr, krSmart, linkFor, shopName } from '../format.js';
import { isStock } from '../stock.js';

const SECRETS_URL = 'https://github.com/CKoomen01/gymscreener/settings/secrets/actions';
const unitText = (u) => (u === 'pakke' ? 'kr per pakke' : UNIT_LABEL[u]);
const amount = (u, x) => (u === 'pakke' ? kr(x) : `${krSmart(x)}${UNIT_LABEL[u].replace(/^kr/, '')}`);
const date = (d) => new Date(d).toLocaleDateString('nb-NO', { day: 'numeric', month: 'long' });

function describe(w, r) {
  if (w.t === 'maal') return `Under ${amount(w.u, w.max)}`;
  if (w.t === 'lavest') return 'Laveste pris hittil';
  return r.left < 0 ? `Tom siden ${date(w.end)}` : `Tom ${date(w.end)} (${r.left} ${r.left === 1 ? 'dag' : 'dager'} igjen)`;
}
function status(w, r) {
  if (r.stage === 'maal') return 'Målet er nådd';
  if (r.stage === 'lavest') return 'Lavere enn noen gang i prisloggen';
  if (r.stage === 'godpris') return 'Snart tom, og prisen er god nå';
  if (r.stage === 'snart') return 'På tide å kjøpe ny';
  if (!r.best) return 'Ingen på lager med fersk pris';
  if (w.t === 'lavest' && (r.stats?.days || 0) <= MIN_DAYS_LOWEST) return `Venter på ${MIN_DAYS_LOWEST} dager med prislogg`;
  return 'Venter';
}

export default function WatchView({ products, history, goTo }) {
  const { list, add, remove } = useWatches();
  const home = list.filter(isStock).length;
  const [cat, setCat] = useState('kreatin');
  const [sub, setSub] = useState('');
  const [unit, setUnit] = useState(defaultUnit('kreatin'));
  const [max, setMax] = useState('');
  const [copied, setCopied] = useState(false);
  const rows = useMemo(() => list.filter((w) => !isStock(w)).map((w) => ({ w, r: evaluate(w, products, history) })), [list, products, history]);
  const now = useMemo(() => evaluate({ t: 'maal', c: cat, sc: sub ? [sub] : [], u: unit, max: 0 }, products, null).best, [cat, sub, unit, products]);
  const val = Number(String(max).replace(',', '.'));
  const code = watchCode(list);
  const pickCat = (c) => {
    setCat(c);
    setSub('');
    setUnit(defaultUnit(c));
  };

  return (
    <div className="watches">
      <section className="panel">
        <h2>Nytt varsel med målpris</h2>
        <div className="watch-new">
          <select value={cat} onChange={(e) => pickCat(e.target.value)} aria-label="Kategori">
            {Object.entries(CATEGORIES).map(([id, c]) => (
              <option key={id} value={id}>
                {c.label}
              </option>
            ))}
          </select>
          <select value={sub} onChange={(e) => { setSub(e.target.value); setUnit(bestUnit(cat, e.target.value ? [e.target.value] : [])); }} aria-label="Type">
            <option value="">Alle typer</option>
            {Object.entries(SUBCATEGORIES[cat]).map(([id, l]) => (
              <option key={id} value={id}>
                {l}
              </option>
            ))}
          </select>
          <span>under</span>
          <input inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} placeholder="f.eks. 300" aria-label="Målpris" />
          <select value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Enhet">
            {unitsFor(cat, sub ? [sub] : []).map((u) => (
              <option key={u} value={u}>
                {UNIT_LABEL[u]}
              </option>
            ))}
          </select>
          <button
            className="primary"
            disabled={!(val > 0)}
            onClick={() => {
              add({ id: newId(), t: 'maal', n: sub ? SUBCATEGORIES[cat][sub] : CATEGORIES[cat].label, c: cat, sc: sub ? [sub] : [], u: unit, max: val });
              setMax('');
            }}
          >
            Lagre
          </button>
        </div>
        <p className="muted small">
          {now ? `Billigst nå: ${amount(unit, now.metric)} (${now.prod.n}, ${shopName(now.prod.s)}). ` : ''}
          Prisene er uten frakt og egne rabatter. Vil du følge én bestemt vare, trykk «Følg prisen» eller «Jeg kjøpte denne» på varen under{' '}
          <button className="link" onClick={() => goTo('rangering')}>
            Billigst per kategori
          </button>
          .
        </p>
      </section>

      <h2>Mine varsler ({rows.length})</h2>
      {!rows.length && <p className="notice">Du har ingen varsler ennå.</p>}
      {home > 0 && (
        <p className="small">
          I tillegg gir {home} {home === 1 ? 'vare' : 'varer'} under{' '}
          <button className="link" onClick={() => goTo('hjemme')}>
            Hjemme
          </button>{' '}
          varsel når de snart er tomme.
        </p>
      )}
      <ul className="watch-list">
        {rows.map(({ w, r }) => (
          <li key={w.id} className={r.hit ? 'hit' : ''}>
            <div>
              <strong>{w.n}</strong>
              <div className="small">
                {describe(w, r)} · <span className={r.hit ? 'good' : 'muted'}>{status(w, r)}</span>
              </div>
              {r.best && (
                <div className="small muted">
                  Billigst nå:{' '}
                  <a href={linkFor(r.best.prod, r.best.v)} target="_blank" rel="noopener noreferrer">
                    {r.best.prod.n}
                  </a>
                  , {shopName(r.best.prod.s)}, {amount(w.u, r.best.metric)}
                </div>
              )}
            </div>
            <div className="watch-actions">
              <button className="link danger" onClick={() => remove(w.id)}>
                Slett
              </button>
            </div>
          </li>
        ))}
      </ul>

      <section className="panel">
        <h2>Få varslene på e-post</h2>
        <p>Listen ligger bare i denne nettleseren. For å få e-post må du legge en kopi hos GitHub, der bare skannet kan lese den:</p>
        <ol className="steps">
          <li>
            Trykk her:{' '}
            <button
              className="ghost"
              disabled={!list.length}
              onClick={() => navigator.clipboard.writeText(code).then(() => setCopied(code), () => setCopied(false))}
            >
              {copied === code ? 'Kopiert' : 'Kopier koden'}
            </button>
          </li>
          <li>
            Åpne{' '}
            <a href={SECRETS_URL} target="_blank" rel="noopener noreferrer">
              hemmelighetene i GitHub ↗
            </a>{' '}
            og trykk «New repository secret».
          </li>
          <li>
            Skriv <code>WATCHLIST</code> som navn, lim inn koden og lagre.
          </li>
        </ol>
        <p className="muted small">Endrer du listen, må du kopiere på nytt og oppdatere WATCHLIST (blyanten ved siden av navnet). E-posten sendes etter skannene, og hvert varsel sendes én gang til prisen faller videre.</p>
        {list.length > 0 && (
          <details>
            <summary>Vis koden</summary>
            <textarea readOnly rows={4} value={code} onFocus={(e) => e.target.select()} aria-label="Kode for e-postvarsler" />
          </details>
        )}
      </section>
    </div>
  );
}
