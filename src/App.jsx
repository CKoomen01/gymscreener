import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import WatchView from './components/WatchView.jsx';
import { WatchContext } from './watches.js';
import { staleShops } from '../core/health.js';
import { evaluate } from '../core/watch.js';
import { SHOPS, SHOP_IDS } from '../core/shops.js';

const TABS = [
  ['forside', 'Forside'],
  ['periode', 'Billigst per periode'],
  ['rangering', 'Billigst per kategori'],
  ['produkt', 'Samme produkt'],
  ['utvikling', 'Prisutvikling'],
  ['handlekurv', 'Handlekurv'],
  ['varsler', 'Mine varsler'],
  ['butikker', 'Butikker'],
];

export default function App() {
  const [data, setData] = useState(null);
  const [history, setHistory] = useState(null);
  const [error, setError] = useState(null);
  const [settings, setSettings] = useSettings();
  const [tab, setTab] = useStored('tab-v2', 'forside');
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

  const promos = useMemo(() => Object.fromEntries(Object.entries(data?.shops || {}).map(([id, s]) => [id, s.promos])), [data]);

  // Slår sammen full skann med live-oppdaterte produkter
  const stale = useMemo(() => staleShops(data?.shops), [data]);
  const products = useMemo(() => {
    if (!data) return [];
    const replaced = new Set(Object.keys(live));
    const out = data.products.filter((p) => !replaced.has(p.k));
    for (const k of replaced) out.push(...live[k].items);
    // Priser eldre enn to døgn merkes, og holdes utenfor forside, plan og handlekurv
    return stale.size ? out.map((p) => (stale.has(p.s) && !(p.live && !p.liveFailed) ? { ...p, old: 1 } : p)) : out;
  }, [data, live, stale]);
  const fresh = useMemo(() => products.filter((p) => !p.old), [products]);
  const hits = useMemo(() => (watchList.length ? watchList.filter((w) => evaluate(w, fresh, history).hit).length : 0), [watchList, fresh, history]);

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
      <header className="masthead">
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
          <span>Prisene på kosttilskudd i {SHOP_IDS.length} nettbutikker</span>
          {data && (
            <span title={new Date(data.generatedAt).toLocaleString('nb-NO')}>
              {data.products.length.toLocaleString('nb-NO')} priser · sjekket {timeAgo(data.generatedAt)}
            </span>
          )}
        </div>
      </header>

      <nav className="tabs" role="tablist">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {label}
            {id === 'varsler' && hits > 0 && <span className="tab-count">{hits}</span>}
          </button>
        ))}
      </nav>

      <main>
        {error && <div className="notice error">Klarte ikke å laste prisdata ({error}). Prøv å laste siden på nytt.</div>}
        {stale.size > 0 && (
          <div className="notice small">
            {new Intl.ListFormat('nb').format([...stale].map((id) => SHOPS[id]?.name || id))} har ikke gitt ferske priser på over to døgn. Prisene derfra er merket, og regnes ikke med i topplister, plan og handlekurv.
          </div>
        )}
        {!data && !error && <div className="notice">Laster priser…</div>}
        {data && tab === 'forside' && <FrontPage products={fresh} settings={settings} promos={promos} history={history} goTo={(t) => { setTab(t); window.scrollTo(0, 0); }} />}
        {data && tab === 'periode' && <PeriodView products={fresh} settings={settings} promos={promos} history={history} goTo={(t) => { setTab(t); window.scrollTo(0, 0); }} />}
        {data && tab === 'rangering' && <RankingView products={products} settings={settings} promos={promos} live={liveInfo} history={history} />}
        {data && tab === 'produkt' && <SameProductView products={products} settings={settings} promos={promos} live={liveInfo} history={history} />}
        {data && tab === 'utvikling' && <AnalysisView products={data.products} history={history} />}
        {data && tab === 'handlekurv' && <CartView products={fresh} settings={settings} promos={promos} live={liveInfo} />}
        {data && tab === 'varsler' && <WatchView products={fresh} history={history} goTo={(t) => { setTab(t); window.scrollTo(0, 0); }} />}
        {data && tab === 'butikker' && <ShopsView data={data} settings={settings} setSettings={setSettings} openSetup={() => setShowSetup(true)} />}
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
