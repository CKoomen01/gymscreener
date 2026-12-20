# Gymscreener

Sammenligner priser på kosttilskudd (proteinpulver, kreatin, pre-workout, aminosyrer, gainer, barer, drikke og vitaminer) i 13 norske nettbutikker. Prisene regnes per kg, per kg rent protein, per kg kreatin, per stk eller per dagsdose.

**Nettside:** https://ckoomen01.github.io/gymscreener/

## Hvordan det virker

- **Full skann** (`scripts/scan.mjs`) kjøres av GitHub Actions hver 4. time og ved hver kodeendring. Resultatet lagres i `public/data/products.json` og publiseres sammen med siden. Feiler en butikk, beholdes forrige skann for den.
- **Prishistorikk:** Hvert skann logger pris per produkt, butikk og smak i grenen `data` (`history.json`). Fanen «Prisutvikling» viser prisindeks og billigste enhetspris per kategori, og en graf per produkt med én linje per butikk (siste 30/90/180 dager), med filtre for kategori, type, smaksgruppe, butikk og prisnivå. Varer merkes «Billig nå» / «Dyr nå» når de har minst 14 dager med data.
- **Prisfall-varsel** (`scripts/alerts.mjs`, `core/alerts.js`): Etter hvert skann sammenlignes hver smak med forrige skann. Har en vare på lager falt 40 % eller mer, leser Gemini (gratisnivå i Google AI Studio) produktsiden og sjekker at prisen er ekte. Bekreftede og uavklarte treff sendes på e-post via Gmail, med lenke til varen. Treff der AI-en fant en annen pris på siden, sendes ikke. Det krever GitHub-secretene `GEMINI_API_KEY`, `GMAIL_USER`, `GMAIL_APP_PASSWORD` og `ALERT_TO`. Du kan teste med «Run workflow» og huke av for «Send en test-e-post» (og gjerne «Hopp over skann»).
- **Live-oppdatering:** Når siden brukes, henter den ferske priser og lagerstatus for de øverste treffene via en Cloudflare Worker (`worker/`). Den bruker de samme skraperne som full skann. Se [CLOUDFLARE-OPPSETT.md](CLOUDFLARE-OPPSETT.md).
- **Rabatter:** Medlemspriser og førstekjøpsrabatter tas bare med for butikkene du krysser av for. Rabattkoder hentes bare fra butikkenes egne sider (forside og egen kodeside), med vilkår som minstebeløp, gyldighet og om koden gjelder nedsatte varer.
- **Frakt:** Fraktpris og gratisgrense per butikk står i `core/shops.js`. Lavere grenser fra bannere på forsiden plukkes opp automatisk.
- **Smak:** Hver smak har egen pris og lagerstatus. Utsolgte smaker skjules som standard.
- **Handlekurv og periodeplan** (`optimizeCart`, `planPeriods` i `core/pricing.js`): Handlekurven blander pakningsstørrelser og kjøper én pakke ekstra når det gjør bestillingen billigere (f.eks. for å nå gratis frakt). I «Planlegg for 1–12 måneder» legger du inn hvor mye du bruker per dag (forslag: kreatin 5 g, protein 30 g, én dagsdose vitaminer). Siden viser beste bestilling for 1, 3, 6 og 12 måneder side om side, med totalpris, pris per måned og hvor lenge det rekker. Ukjent frakt regnes som ca. 79 kr i sammenligningen.
- **Vitaminer og dose** (`core/dosing.js`): Fra produktteksten leses døgndose (f.eks. «2 kapsler daglig»), antall dagsdoser og innhold per dag: EPA+DHA (omega-3), µg D-vitamin og mg magnesium. Helsepåstander som «effekten oppnås ved 250 mg EPA og DHA» regnes ikke som innhold. Omega-3 kan sorteres på kr per gram EPA+DHA. Produkter for barn, gravide, 50+, kvinner eller menn merkes. Handlekurven sier fra når en multivitamin allerede dekker magnesium eller D-vitamin.

## Mapper

| Mappe | Innhold |
|---|---|
| `core/` | Butikkvilkår, normalisering (kategori, vekt, protein, smak), prisberegning, rangering og handlekurv-optimalisering |
| `scrapers/` | Én skraper per plattform: WooCommerce, Shopify, Salesforce (Gymgrossisten/Proteinfabrikken), Shopware (Bodylab), Mystore, Sunkost (WooCommerce via produktsider), XXL og Life |
| `src/` | Nettsiden (React + Vite) |
| `worker/` | Cloudflare Worker-proxy for live-oppdatering |
| `tests/` | Enhetstester (`npm test`) |

## Lokalt

```
npm install
npm run scan     # full skann (tar 10–20 min)
npm run dev      # http://localhost:5173/gymscreener/
```
