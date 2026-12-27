# Gymscreener

Sammenligner priser på kosttilskudd (proteinpulver, kreatin, pre-workout, aminosyrer, gainer, karbohydrater, barer, drikke og vitaminer) i 14 norske nettbutikker og Myprotein.no. Prisene regnes per kg, per kg rent protein, per kg kreatin, per stk eller per dagsdose.

**Nettside:** https://ckoomen01.github.io/gymscreener/

## Hvordan det virker

- **Full skann** (`scripts/scan.mjs`) kjøres av GitHub Actions hver 4. time og ved hver kodeendring. Resultatet lagres i `public/data/products.json` og publiseres sammen med siden. Feiler en butikk, beholdes forrige skann for den. Priser eldre enn 48 timer merkes «Gammel pris» og holdes utenfor forside, plan, handlekurv og varsler.
- **Prishistorikk:** Hvert skann logger pris per produkt, butikk og smak i grenen `data` (`history.json`). Fanen «Prisutvikling» viser prisindeks og billigste enhetspris per kategori, og en graf per produkt med én linje per butikk (siste 30/90/180 dager), med filtre for kategori, type, smaksgruppe, butikk og prisnivå. Varer merkes «Billig nå» / «Dyr nå» når de har minst 14 dager med data.
- **Prisfall-varsel** (`scripts/alerts.mjs`, `core/alerts.js`): Etter hvert skann sammenlignes hver smak med forrige skann. Har en vare på lager falt 40 % eller mer, leser Gemini (gratisnivå i Google AI Studio) produktsiden og sjekker at prisen er ekte. Bekreftede og uavklarte treff sendes på e-post via Gmail, med lenke til varen. Treff der AI-en fant en annen pris på siden, sendes ikke. Det krever GitHub-secretene `GEMINI_API_KEY`, `GMAIL_USER`, `GMAIL_APP_PASSWORD` og `ALERT_TO`. Du kan teste med «Run workflow» og huke av for «Send en test-e-post» (og gjerne «Hopp over skann»).
- **Mine varsler** (`core/watch.js`, `scripts/watch.mjs`): Målpris (f.eks. kreatin under 300 kr/kg), laveste pris hittil for en vare du følger, og påfyll når et kjøp snart er brukt opp. Listen ligger bare i nettleseren. For e-post kopieres koden fra fanen til GitHub-secreten `WATCHLIST`. Loggene er offentlige, så skriptet skriver bare antall. Test med «Run workflow» og «Mine varsler».
- **Butikksjekk** (`core/health.js`): Sender e-post én gang når en butikk ikke har gitt nye priser på to døgn, eller når antall varer faller brått, og én gang når den er i orden igjen.
- **Ekte tilbud:** Butikkens førpris sammenlignes med medianprisen i egen prislogg (minst 14 dager).
- **Samme produkt** (`core/match.js`): Kobles på strekkode der butikken oppgir den, ellers på merke, navn og størrelse.
- **AI-lest innhold** (`scripts/enrich.mjs`, `core/enrich.js`): Mangler proteinprosent, dagsdose, antall eller innhold av EPA+DHA, magnesium eller D-vitamin, leser Gemini produktsiden (maks 160 per skann). Hvert tall godtas bare når sitatet står på siden, og merkes «AI-lest». XXL og Sportylab er utelatt fordi robots.txt sier nei til AI-bruk.
- **Samme vare i flere butikker** (`core/match.js`, `core/fill.js`): Merket leses fra navnet når butikken ikke oppgir det. Manglende innhold hentes fra samme vare i en annen butikk, men bare når butikkene er enige.
- **Styrke** (`core/dosing.js`, `core/pricing.js`): Omega-3, magnesium og D-vitamin rangeres på pris per mengde virkestoff. Kurven krever en ekte dagsdose (`MIN_STRENGTH` i `planItems.js`).
- **PWO etter innhold** (`core/pwo.js`): Koffein, citrullin og beta-alanin per porsjon leses fra produktsiden. Rangeres på kr per full dose (200 mg koffein, 6 g ren citrullin og 3,2 g beta-alanin). Varer under halv dose, med ukjent innhold eller bare ett virkestoff rangeres ikke.
- **Proteinkvalitet** (`core/protein.js`): Kjent fyll (kollagen, glycin, taurin o.l.) trekkes fra i kr/kg protein. Er mengden ukjent, står varen etter de andre og er ikke med i planer. Leucin vises når butikken har en aminosyretabell. Mange butikker viser ikke ingrediensene, og varer uten merke er derfor ikke nødvendigvis uten fyll.
- **Salg** (`core/calendar.js`): Finner når hver butikk har salg, ut fra prisloggen: andel varer minst 10 % under vanlig pris per dag, og ukedager som går igjen (minst 3 av de siste 5 ukene).
- **Hjemme** (`src/stock.js`): Det du har igjen, når det er tomt, og én samlet bestilling med siste bestillingsdag. Ligger bare i nettleseren.
- **Feilsjekk** (`core/sanity.js`): Varer med umulig pris eller mengde merkes «Sjekk prisen», står nederst og holdes utenfor kurver og varsler.
- **Ukesmelding** (`scripts/weekly.mjs`, `core/weekly.js`): E-post hver mandag om den faste kurven, med pris nå, kjøp eller vent og hvor den kjøpes. Varene kan endres med GitHub-variabelen `WEEKLY_PICKS`. Test med «Run workflow» og «Send ukesmeldingen».
- **Pakker med flere varer** får ikke enhetspris og er ikke med i rangeringene.
- **Myprotein** sender fra utlandet. Toll, 15 % mva. og fortollingsgebyr er lagt til som anslag (`importCost` i `core/shops.js`). iHerb er ikke med, fordi siden blokkerer automatiske oppslag.
- **Live-oppdatering:** Når siden brukes, henter den ferske priser og lagerstatus for de øverste treffene via en Cloudflare Worker (`worker/`). Den bruker de samme skraperne som full skann. Se [CLOUDFLARE-OPPSETT.md](CLOUDFLARE-OPPSETT.md).
- **Rabatter:** Medlemspriser og førstekjøpsrabatter tas bare med for butikkene du krysser av for. Rabattkoder hentes bare fra butikkenes egne sider (forside og egen kodeside), med vilkår som minstebeløp, gyldighet og om koden gjelder nedsatte varer.
- **Frakt:** Fraktpris og gratisgrense per butikk står i `core/shops.js`. Lavere grenser fra bannere på forsiden plukkes opp automatisk.
- **Smak:** Hver smak har egen pris og lagerstatus. Utsolgte smaker skjules som standard.
- **Handlekurv og periodeplan** (`optimizeCart`, `planPeriods` i `core/pricing.js`): Handlekurven blander pakningsstørrelser og kjøper én pakke ekstra når det gjør bestillingen billigere (f.eks. for å nå gratis frakt). I «Planlegg for 1–12 måneder» legger du inn hvor mye du bruker per dag (forslag: kreatin 5 g, protein 30 g, én dagsdose vitaminer). Siden viser beste bestilling for 1, 3, 6 og 12 måneder side om side, med totalpris, pris per måned og hvor lenge det rekker. Ukjent frakt regnes som 79 kr, og summen merkes «ca.».
- **Vitaminer og dose** (`core/dosing.js`): Fra produktteksten leses døgndose (f.eks. «2 kapsler daglig»), antall dagsdoser og innhold per dag: EPA+DHA (omega-3), µg D-vitamin og mg magnesium. Helsepåstander som «effekten oppnås ved 250 mg EPA og DHA» regnes ikke som innhold. Omega-3 kan sorteres på kr per gram EPA+DHA. Produkter for barn, gravide, 50+, kvinner eller menn merkes. Handlekurven sier fra når en multivitamin allerede dekker magnesium eller D-vitamin.

## Mapper

| Mappe | Innhold |
|---|---|
| `core/` | Butikkvilkår, normalisering (kategori, vekt, protein, smak), prisberegning, rangering og handlekurv-optimalisering |
| `scrapers/` | Én skraper per plattform: WooCommerce, Shopify, Salesforce (Gymgrossisten/Proteinfabrikken), Shopware (Bodylab), Mystore, Sunkost (WooCommerce via produktsider), XXL, Life og Myprotein |
| `src/` | Nettsiden (React + Vite) |
| `worker/` | Cloudflare Worker-proxy for live-oppdatering |
| `tests/` | Enhetstester (`npm test`) |

## Lokalt

```
npm install
npm run scan     # full skann (tar 10–20 min)
npm run dev      # http://localhost:5173/gymscreener/
```

## Tights.no

Tights.no avviser skannet fra GitHub. Prisene leses derfor én gang om dagen av en agent i nettleseren på eierens PC, se [docs/tights-agent.md](docs/tights-agent.md).
