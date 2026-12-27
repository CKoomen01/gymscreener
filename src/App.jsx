import React, { useCallback, useEffect, useDeferredValue, useMemo, useRef, useState } from 'react';
import { DATA_URL, HISTORY_URL, PROXY_URL, LIVE_TTL_MS } from './config.js';
import { useSettings, useStored } from './settings.js';
import { refreshProduct, proxyHealthy } from './live.js';
import { mapLimit } from '../core/util.js';
import { timeAgo } from './format.js';
import Onboarding from './components/Onboarding.jsx';
import RankingView from './components/RankingView.jsx';
import SameProductView from './components/SameProductView.jsx';
import AnalysisView from './components/AnalysisView.jsx';
import CartView from './components/CartView.jsx';
import ShopsView from './components/ShopsView.jsx';
import FrontPage from './components/FrontPage.jsx';
import PeriodView from './components/PeriodView.jsx';
import SearchView from './components/SearchView.jsx';
import StockView from './components/StockView.jsx';
import SaleCalendar from './components/SaleCalendar.jsx';
import { saleCalendar } from '../core/calendar.js';
import { isStock } from './stock.js';
import WatchView from './components/WatchView.jsx';
import { WatchContext } from './watches.js';
import { deadShops, staleShops } from '../core/health.js';
import { evaluate } from '../core/watch.js';
import { SHOPS, SHOP_IDS } from '../core/shops.js';

const TABS = [
  ['forside', 'Forside'],
  ['periode', 'Per periode'],
  ['rangering', 'Per kategori'],
  ['produkt', 'Samme produkt'],
  ['utvikling', 'Prisutvikling'],
  ['handlekurv', 'Handlekurv'],
  ['hjemme', 'Hjemme'],
  ['salg', 'Salg'],
  ['varsler', 'Varsler'],
  ['butikker', 'Butikker'],
];

export default function App() {
  const [data, setData] = useState(null);
  const [history, setHistory] = useState(null);
  const [error, setError] = useState(null);
  const [settings, setSettings] = useSettings();
  const [tab, setTabRaw] = useStored('tab-v2', 'forside');
  const [query, setQuery] = useState('');
  const q = useDeferredValue(query.trim());
  // Fanen ligger i adressen, så tilbakeknappen virker og en fane kan lagres som bokmerke
  const setTab = useCallback((t) => {
    setQuery('');
    setTabRaw(t);
    if (window.location.hash !== `#${t}`) window.history.pushState(null, '', `#${t}`);
  }, []);
  useEffect(() => {
    const read = () => {
      const t = window.location.hash.slice(1);
      if (TABS.some(([id]) => id === t)) setTabRaw(t);
      return t;
    };
    if (!read()) window.history.replaceState(null, '', `#${tab}`);
    const onPop = () => {
      setQuery('');
      read();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const [showSetup, setShowSetup] = useState(false);
  const [live, setLive] = useState({}); // k -> { at, items }
  const [liveBusy, setLiveBusy] = useState(new Set());
  const [proxyOk, setProxyOk] = useState(null);
  const [watchList, setWatchList] = useStored('watches-v1', []);
  const watches = useMemo(
    () => ({
      list: watchList,
      add: (w) => setWatchList((l) => [...l, w]),
      remove: (id) => setWatchList((l) => l.filter((x) => x.id !== id)),
      update: (id, patch) => setWatchList((l) => l.map((x) => (x.id === id ? { ...x, ...patch } : x))),
    }),
    [watchList]
  );
  const proxy = (settings.proxy || PROXY_URL || '').trim();

  useEffect(() => {
    fetch(DATA_URL, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setData)
      .catch((e) => setError(String(e)));
    // Prishistorikken lastes etter prisene, og siden virker også uten den
    fetch(HISTORY_URL, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((h) => h?.series && setHistory(h))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!proxy) return setProxyOk(null);
    proxyHealthy(proxy).then(setProxyOk);
  }, [proxy]);

  // På mobil ruller fanelinjen sidelengs: hold den valgte fanen synlig
  useEffect(() => {
    const el = document.querySelector('.tabs button.active');
    if (el) el.parentElement.scrollLeft = el.offsetLeft - (el.parentElement.clientWidth - el.offsetWidth) / 2;
  }, [tab]);

  const promos = useMemo(() => Object.fromEntries(Object.entries(data?.shops || {}).map(([id, s]) => [id, s.promos])), [data]);

  // Slår sammen full skann med live-oppdaterte produkter
  const dead = useMemo(() => deadShops(data?.shops), [data]);
  const all = useMemo(() => (data ? data.products.filter((p) => !dead.has(p.s)) : []), [data, dead]);
  const stale = useMemo(() => new Set([...staleShops(data?.shops)].filter((id) => !dead.has(id))), [data, dead]);
  const products = useMemo(() => {
    if (!data) return [];
    const replaced = new Set(Object.keys(live));
    const out = all.filter((p) => !replaced.has(p.k));
    for (const k of replaced) out.push(...live[k].items);
    // Priser eldre enn to døgn merkes, og holdes utenfor forside, plan og handlekurv
    return stale.size ? out.map((p) => (stale.has(p.s) && !(p.live && !p.liveFailed) ? { ...p, old: 1 } : p)) : out;
  }, [all, live, stale]);
  const fresh = useMemo(() => products.filter((p) => !p.old), [products]);
  const hits = useMemo(() => {
    const on = watchList.filter((w) => evaluate(w, fresh, history).hit);
    const hjemme = on.filter(isStock).length;
    return { hjemme, varsler: on.length - hjemme };
  }, [watchList, fresh, history]);
  // Når butikkene pleier å ha salg, ut fra prisloggen
  const calendar = useMemo(() => {
    const c = saleCalendar(history);
    return c && { ...c, shops: c.shops.filter((s) => SHOPS[s.shop] && !dead.has(s.shop)) };
  }, [history, dead]);

  const liveRef = useRef(live);
  liveRef.current = live;
  const refreshMany = useCallback(
    async (prods, force = false) => {
      if (!proxy || proxyOk === false) return;
      const todo = prods.filter((p) => {
        if (SHOPS[p.s]?.noLive) return false;
        const orig = p.liveOf || p.k;
        const l = liveRef.current[orig];
        return force || !l || Date.now() - l.at > LIVE_TTL_MS;
      });
      if (!todo.length) return;
      setLiveBusy((b) => new Set([...b, ...todo.map((p) => p.liveOf || p.k)]));
      await mapLimit(todo, 4, async (p) => {
        const orig = p.liveOf || p.k;
        try {
          const fresh = await refreshProduct(p, proxy);
          if (fresh?.length) setLive((m) => ({ ...m, [orig]: { at: Date.now(), items: fresh.map((x) => ({ ...x, liveOf: orig })) } }));
          else setLive((m) => ({ ...m, [orig]: { at: Date.now(), items: [{ ...p, liveOf: orig, liveFailed: true }] } }));
        } finally {
          setLiveBusy((b) => {
            const n = new Set(b);
            n.delete(orig);
            return n;
          });
        }
      });
    },
    [proxy, proxyOk]
  );

  const liveInfo = { enabled: !!proxy && proxyOk !== false, busy: liveBusy, refresh: refreshMany, proxyOk };

  return (
    <WatchContext.Provider value={watches}>
    <div className="app">
      <header className={`masthead ${tab === 'forside' && q.length < 2 ? '' : 'compact'}`}>
        <div className="mast-top">
          <span>{new Date().toLocaleDateString('nb-NO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
          <span className="mast-right">
            <span className={`pill ${liveInfo.enabled ? (proxyOk ? 'ok' : 'wait') : 'off'}`}>
              {!proxy ? 'Live: av' : proxyOk === null ? 'Live: kobler til…' : proxyOk ? 'Live-priser på' : 'Live: svarer ikke'}
            </span>
            <button className="link" onClick={() => setShowSetup(true)}>
              Mine rabatter
            </button>
          </span>
        </div>
        <h1 className="mast-title" onClick={() => setTab('forside')}>
          Gym<span>screener</span>
        </h1>
        <div className="mast-bottom">
          <span>Prisene på kosttilskudd i {SHOP_IDS.length - dead.size} nettbutikker</span>
          {data && (
            <span title={new Date(data.generatedAt).toLocaleString('nb-NO')}>
              {all.length.toLocaleString('nb-NO')} priser · sjekket {timeAgo(data.generatedAt)}
            </span>
          )}
        </div>
      </header>

      <nav className="tabs" role="tablist">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {label}
            {hits[id] > 0 && <span className="tab-count">{hits[id]}</span>}
          </button>
        ))}
      </nav>

      <div className="site-search" role="search">
        <input type="search" aria-label="Søk i alle varer" placeholder="Søk i alle varer: whey 80, creapure, omega-3 …" value={query} onChange={(e) => setQuery(e.target.value)} />
        {query && (
          <button className="link" onClick={() => setQuery('')}>
            Lukk søket
          </button>
        )}
      </div>

      <main>
        {data && q.length > 1 && <SearchView q={q} products={products} settings={settings} promos={promos} history={history} live={liveInfo} goTo={(t) => { setTab(t); window.scrollTo(0, 0); }} />}
        {error && <div className="notice error">Klarte ikke å laste prisdata ({error}). Prøv å laste siden på nytt.</div>}
        {stale.size > 0 && (
          <div className="notice small">
            {new Intl.ListFormat('nb').format([...stale].map((id) => SHOPS[id]?.name || id))} har ikke gitt ferske priser på over to døgn. Prisene derfra er merket, og regnes ikke med i topplister, plan og handlekurv.
          </div>
        )}
        {!data && !error && <div className="notice">Laster priser…</div>}
        {data && !(q.length > 1) && tab === 'forside' && <FrontPage products={fresh} settings={settings} promos={promos} history={history} goTo={(t) => { setTab(t); window.scrollTo(0, 0); }} />}
        {data && !(q.length > 1) && tab === 'periode' && <PeriodView products={fresh} settings={settings} promos={promos} history={history} goTo={(t) => { setTab(t); window.scrollTo(0, 0); }} />}
        {data && !(q.length > 1) && tab === 'rangering' && <RankingView calendar={calendar} products={products} settings={settings} promos={promos} live={liveInfo} history={history} />}
        {data && !(q.length > 1) && tab === 'produkt' && <SameProductView products={products} settings={settings} promos={promos} live={liveInfo} history={history} />}
        {data && !(q.length > 1) && tab === 'utvikling' && <AnalysisView products={all} history={history} />}
        {data && !(q.length > 1) && tab === 'handlekurv' && <CartView products={fresh} settings={settings} promos={promos} live={liveInfo} />}
        {data && !(q.length > 1) && tab === 'hjemme' && <StockView products={fresh} settings={settings} promos={promos} calendar={calendar} goTo={(t) => { setTab(t); window.scrollTo(0, 0); }} />}
        {data && !(q.length > 1) && tab === 'salg' && (calendar ? <SaleCalendar calendar={calendar} /> : <div className="notice">Laster prishistorikk …</div>)}
        {data && !(q.length > 1) && tab === 'varsler' && <WatchView products={fresh} history={history} goTo={(t) => { setTab(t); window.scrollTo(0, 0); }} />}
        {data && !(q.length > 1) && tab === 'butikker' && <ShopsView data={data} settings={settings} setSettings={setSettings} openSetup={() => setShowSetup(true)} />}
      </main>

      <footer className="foot">
        Prisene hentes fra butikkenes egne nettsider. Rabattkoder tas bare med når butikken selv viser dem. Sjekk alltid prisen i kassen før du kjøper.
      </footer>

      {(showSetup || (data && !settings.onboarded)) && (
        <Onboarding
          data={data}
          settings={settings}
          onSave={(s) => {
            setSettings({ ...s, onboarded: true });
            setShowSetup(false);
          }}
          onClose={settings.onboarded ? () => setShowSetup(false) : null}
        />
      )}
    </div>
    </WatchContext.Provider>
  );
}
