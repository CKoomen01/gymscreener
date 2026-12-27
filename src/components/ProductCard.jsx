import React, { useState } from 'react';
import { UNIT_LABEL, overSafeD } from '../../core/pricing.js';
import { kr, krSmart, shopName, sizeLabel, linkFor, clock, shipText, totalText, deliveryText } from '../format.js';
import { cover } from '../../core/pwo.js';
import { HistoryBadge, HistoryDetails, SaleBadge } from './PriceHistory.jsx';
import WatchButtons from './WatchButtons.jsx';

export function Breakdown({ row, qtyMode }) {
  const { v, up, order, qty } = row;
  return (
    <dl className="breakdown">
      {v.lp && (
        <>
          <dt>Førpris</dt>
          <dd className="strike">{kr(v.lp)}</dd>
        </>
      )}
      <dt>{up.kind === 'medlemspris' ? 'Medlemspris' : up.kind === 'kampanje' ? 'Kampanjepris' : 'Pris'}</dt>
      <dd>
        {kr(up.price)}
        {qty > 1 ? ` × ${qty}` : ''}
      </dd>
      {order.discount && (
        <>
          <dt title={order.discount.source}>{order.discount.label}</dt>
          <dd className="good">−{kr(order.discount.amount)}</dd>
        </>
      )}
      {order.perks?.map((p) => (
        <React.Fragment key={p.label}>
          <dt title={p.source}>{p.label}</dt>
          <dd className="good">−{kr(p.amount)}</dd>
        </React.Fragment>
      ))}
      <dt>Frakt</dt>
      <dd>{shipText(order)}</dd>
      {order.importFee > 0 && (
        <>
          <dt title="Varen sendes fra utlandet. Mat og kosttilskudd fortolles.">Toll og mva. (anslag)</dt>
          <dd>{kr(order.importTax)}</dd>
          <dt title="Transportørens gebyr for fortolling, per sending">Fortollingsgebyr (anslag)</dt>
          <dd>{kr(order.importFee)}</dd>
        </>
      )}
      {order.points > 0 && (
        <>
          <dt>Bonuspoeng</dt>
          <dd className="good">−{kr(order.points)}</dd>
        </>
      )}
      {qtyMode && (
        <>
          <dt>
            <strong>Totalt</strong>
          </dt>
          <dd>
            <strong>{totalText(order)}</strong>
          </dd>
        </>
      )}
    </dl>
  );
}


// «150 mg koffein · 1,7 g citrullin · 1,6 g beta-alanin per porsjon, 52 % av en full dose»
function PwoLine({ prod }) {
  const { pw } = prod;
  const g = (mg) => `${fmtNum(mg / 1000)} g`;
  const parts = [
    pw.free ? 'koffeinfri' : pw.caf ? `${pw.caf} mg koffein` : null,
    pw.cit === undefined ? 'citrullin ikke oppgitt' : pw.cit ? `${g(pw.cit)} citrullin` : 'uten citrullin',
    pw.ba === undefined ? 'beta-alanin ikke oppgitt' : pw.ba ? `${g(pw.ba)} beta-alanin` : 'uten beta-alanin',
  ].filter(Boolean);
  const c = cover(pw);
  return (
    <>
      <span title={prod.pwFrom === 'ai' ? 'Lest av AI fra produktsiden' : prod.pwFrom ? 'Hentet fra samme vare i en annen butikk' : undefined}>
        {parts.join(', ')} per porsjon{prod.pwFrom === 'ai' ? ' (AI-lest)' : ''}
      </span>
      {pw.n && <span>{pw.n} porsjoner</span>}
      {c !== null && <span>{Math.round(c * 100)} % av en full dose</span>}
      {pw.caf > 300 && (
        <span className="warn-text" title="EFSA regner opptil 200 mg koffein i én dose som trygt for friske voksne">
          Mye koffein
        </span>
      )}
    </>
  );
}

const fmtNum = (n) => String(Math.round(n * 10) / 10).replace('.', ',');
// «2 kapsler», «1 tablett» ut fra pakningens enhet
function unitWord(prod, n) {
  const u = prod.cu || '';
  if (/tab/.test(u)) return n === 1 ? 'tablett' : 'tabletter';
  if (/gumm/.test(u)) return 'gummies';
  if (/softgel/.test(u)) return n === 1 ? 'softgel' : 'softgels';
  if (/kap/.test(u)) return n === 1 ? 'kapsel' : 'kapsler';
  return 'stk';
}

export default function ProductCard({ rank, row, unit, qtyMode, live, ship, tip }) {
  const [open, setOpen] = useState(false);
  const { prod, v, up, matching, metric, order, qty } = row;
  const orig = prod.liveOf || prod.k;
  const busy = live?.busy?.has(orig);
  const aiAt = prod.atFrom === 'ai' ? ' (AI-lest)' : prod.atFrom === 'navn' ? ' (anslått fra navnet)' : '';
  const others = matching.filter((x) => x !== v && x.f);
  return (
    <li className={`card ${v.st ? '' : 'out'}`}>
      <div className="rank">{rank}</div>
      <div className="main">
        <div className="title-row">
          <a className="title" href={linkFor(prod, v)} target="_blank" rel="noopener noreferrer">
            {prod.n}
          </a>
          <span className="shop">{shopName(prod.s)}</span>
        </div>
        <div className="meta">
          {prod.b && <span>{prod.b}</span>}
          {sizeLabel(prod) && <span>{sizeLabel(prod)}</span>}
          {prod.pp && (
            <span title={prod.ppFrom === 'ai' ? 'Lest av AI fra produktsiden. Sjekk hos butikken hvis tallet er viktig for deg.' : prod.ppFrom ? 'Butikken oppgir ikke næringsinnhold. Tallet er hentet fra samme produkt i en annen butikk.' : undefined}>
              {prod.ppFrom ? '≈ ' : ''}
              {String(prod.pp).replace('.', ',')} % protein{prod.ppFrom === 'ai' ? ' (AI-lest)' : ''}
            </span>
          )}
          {prod.pw && <PwoLine prod={prod} />}
          {prod.c === 'protein' && prod.pf?.leu && <span title="Aminosyren som starter muskelbyggingen. Myse har rundt 10 g, soya og ert rundt 8 g.">{fmtNum(prod.pf.leu)} g leucin per 100 g protein</span>}
          {prod.pu && (prod.c === 'barer' || prod.c === 'drikke') && <span>{String(prod.pu).replace('.', ',')} g protein/stk</span>}
          {prod.ag && prod.c === 'kreatin' && prod.sc !== 'monohydrat' && <span>{String(prod.ag).replace('.', ',')} g kreatin</span>}
          {prod.dd && <span>{prod.dd} dagsdoser{prod.ddFrom === 'ai' ? ' (AI-lest)' : ''}</span>}
          {prod.upd && <span>{prod.upd} {unitWord(prod, prod.upd)}/dag</span>}
          {prod.ad?.o3 ? <span>{fmtNum(prod.ad.o3)} mg EPA+DHA/dag{aiAt}</span> : prod.at?.o3 && prod.cnt ? <span>{fmtNum(prod.at.o3 / prod.cnt)} mg EPA+DHA/{unitWord(prod, 1)}{aiAt}</span> : null}
          {prod.ad?.d && (
            <span className={prod.ad.d > 100 ? 'warn-text' : undefined} title={prod.ad.d > 100 ? 'Over øvre trygge grense for voksne (100 µg per dag)' : undefined}>
              {fmtNum(prod.ad.d)} µg D-vitamin/dag
            </span>
          )}
          {prod.ad?.mg ? <span>{fmtNum(prod.ad.mg)} mg magnesium/dag{prod.sc === 'magnesium' ? aiAt : ''}</span> : prod.at?.mg && prod.cnt ? <span>{fmtNum(prod.at.mg / prod.cnt)} mg magnesium/{unitWord(prod, 1)}{aiAt}</span> : null}
          {!prod.ad?.d && prod.at?.d && prod.cnt ? <span className={overSafeD(prod) ? 'warn-text' : undefined} title={overSafeD(prod) ? 'Over øvre trygge grense for voksne (100 µg per dag)' : undefined}>{fmtNum(prod.at.d / prod.cnt)} µg D-vitamin/{unitWord(prod, 1)}{aiAt}</span> : null}
          {prod.tg && <span className="badge">For {prod.tg}</span>}
        </div>
        <div className="flavor">
          {v.f ? (
            <>
              <strong>{v.f}</strong> {v.st ? <span className="stock in">på lager</span> : <span className="stock outtxt">utsolgt</span>}
            </>
          ) : (
            <span className="muted">Smak ikke oppgitt</span>
          )}
          {others.length > 0 && (
            <span className="muted small">
              {' '}
              · også: {others.slice(0, 4).map((x) => `${x.f}${x.p !== v.p ? ` (${kr(x.p)})` : ''}`).join(', ')}
              {others.length > 4 ? ` +${others.length - 4}` : ''}
            </span>
          )}
        </div>
        <div className="badges">
          {prod.q && (
            <span className="badge warn" title={prod.q}>
              Sjekk prisen: {prod.q}
            </span>
          )}
          {prod.c === 'protein' && prod.pf?.k && <span className="badge warn" title="Kollagen mangler viktige aminosyrer og bygger lite muskler">Mest kollagen, regnes ikke som fullverdig protein</span>}
          {prod.c === 'protein' && prod.pf?.f && (
            <span className="badge warn" title={prod.pf.big ? 'Står tidlig i ingredienslisten, men butikken oppgir ikke hvor mye' : 'Trukket fra i prisen per kg protein'}>
              Tilsatt {prod.pf.f.join(', ')}
              {prod.pf.big ? ', mengde ukjent' : prod.pf.eff !== undefined ? `, ${fmtNum(prod.pf.eff)} % fullverdig protein` : ''}
            </span>
          )}
          {prod.c === 'protein' && prod.pf?.low && !prod.pf.k && <span className="badge warn">Lite leucin</span>}
          {prod.old && <span className="badge warn">Gammel pris</span>}
          {prod.bd && <span className="badge">Pakke med flere varer</span>}
          {order.importFee > 0 && <span className="badge short">Fra utlandet: toll og mva. er med i enhetsprisen</span>}
          <HistoryBadge stats={row.stats} />
          <SaleBadge stats={row.stats} v={v} />
          {up.kind === 'kampanje' && <span className="badge sale">Kampanje</span>}
          {up.kind === 'medlemspris' && <span className="badge member">Medlemspris</span>}
          {order.discount && <span className="badge code">{order.discount.label}</span>}
          {order.perks?.map((p) => (
            <span key={p.label} className="badge code">
              {p.label}
            </span>
          ))}
          {prod.sd ? <span className="badge short">Kort dato{v.x ? ` (${v.x.slice(0, 10)})` : ''}</span> : null}
          {prod.live && !prod.liveFailed && <span className="badge live">Live {clock(prod.live)}</span>}
          {prod.liveFailed && <span className="badge warn">Live-sjekk feilet, viser siste skann</span>}
          {busy && <span className="badge wait">Oppdaterer…</span>}
        </div>
        {open && (
          <>
            <Breakdown row={row} qtyMode={qtyMode} />
            <HistoryDetails stats={row.stats} current={v.p} listPrice={v.lp} />
          </>
        )}
        <div className="ship muted small">
          {order.freeShippingAt ? (order.missingForFree > 0 ? `Gratis frakt fra ${kr(order.freeShippingAt)} (mangler ${kr(order.missingForFree)})` : 'Gratis frakt') : 'Ingen gratisfraktgrense'}
          {deliveryText(prod.s) && ` · levering ${deliveryText(prod.s)}`}
          {' · '}
          <button className="link" onClick={() => setOpen((o) => !o)}>
            {open ? 'Skjul prisdetaljer' : 'Prisdetaljer'}
          </button>
        </div>
        {tip && <div className="small sale-tip">{shopName(prod.s)}: {tip}</div>}
        <WatchButtons prod={prod} price={v.p} />
      </div>
      <div className="price">
        <div className="metric">{metric !== null ? krSmart(metric) : '–'}</div>
        <div className="unit muted small">
          {metric !== null ? `${UNIT_LABEL[unit]}${ship && !qtyMode ? ' med frakt' : ''}` : prod.bd ? 'kan ikke sammenlignes' : unit === 'fullDose' && cover(prod.pw) !== null ? 'for svak til å rangeres' : unit === 'mgD' && overSafeD(prod) ? 'over trygg dagsdose (100 µg)' : `mangler data for ${UNIT_LABEL[unit]}`}
          {metric !== null && qtyMode && order.shippingEstimated && <div className="warn-text">frakt er anslått</div>}
        </div>
        <div className="pkg">
          {qtyMode ? (
            <>
              {qty} × {kr(up.price)}
              <div className="muted small">{totalText(order)} totalt</div>
            </>
          ) : (
            <>
              {kr(up.price)}
              {v.lp && <span className="strike small"> {kr(v.lp)}</span>}
              {ship && <div className="muted small">{order.shipping || order.importTax ? `${totalText(order)} med frakt` : 'fri frakt'}</div>}
            </>
          )}
        </div>
        <a className="buy" href={linkFor(prod, v)} target="_blank" rel="noopener noreferrer">
          Til butikken ↗
        </a>
      </div>
    </li>
  );
}
