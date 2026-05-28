# ARCHITECTURE.md

> **Per l'AI:** leggi questo file per intero prima di scrivere qualsiasi codice.
> Poi leggi `LEARNINGS.md` per le regole derivate da errori reali su progetti reali.
> Per esempi di codice e configurazioni complete: `ARCHITECTURE-REFERENCE.md`.
>
> Questo documento contiene le mie decisioni. Il tuo lavoro è eseguirle.
> Se una tecnologia non è elencata qui, chiedimi prima di usarla.
> Se vuoi proporre un cambiamento, spiegami perché e aspetta la mia risposta.

---

## Protocollo di avvio — Nuovo progetto

> Eseguire ogni volta che si inizia un sito. Non saltare. Non assumere risposte.
> Ogni fase sblocca la successiva.

### Fase 1 — Identità legale e punto di partenza

Chiedere in un unico messaggio:

1. **Codice ATECO** — dalla visura camerale o certificato P.IVA
2. **Oggetto sociale** — testo esatto dall'atto costitutivo
3. **Punto di partenza visivo:**
   - a) Sito da migrare → URL
   - b) Sito di riferimento/competitor → URL
   - c) Da zero

Se viene fornito un URL → eseguire `pnpm analyze-site --url URL` prima della Fase 2.
Il report immagini informa le domande successive.

### Mappa ATECO → Cluster

| ATECO | Settore | Cluster |
|-------|---------|---------|
| 47.x, 45.x | Commercio | `ecommerce` |
| 55.x, 56.x, 79.x, 93.x | Ospitalità, turismo | `hospitality` |
| 62.x, 63.x, 69-74.x | IT, servizi professionali | `professional` |
| 85.x | Istruzione | `education` |
| 86.x, 87.x, 88.x | Sanità | `health` |
| 90.x, 91.x | Arte, cultura | `creative` |
| 41-43.x | Costruzioni, immobiliare | `realestate` |
| 64-66.x | Finanza | `finance` |
| Altro | — | `generic` |

### Fase 2 — Domande per cluster

Fare in un messaggio unico: domande **comuni** + domande **specifiche del cluster**.

**Comuni (tutti):** nome attività, dominio esistente, scopo del sito, B2B/B2C, paesi EU target,
brand identity esistente, chi gestisce i contenuti, sezioni già chiare, data di lancio, budget.

**`ecommerce`:** numero prodotti, fisico o digitale, ERP da integrare, metodi pagamento, IVA OSS/IOSS.

**`hospitality`:** prenotazioni online, menù (con allergeni — Reg. UE 1169/2011), eventi, più location.

**`professional`:** generazione lead o vetrina, portfolio/case study, blog, area clienti riservata.

**`education`:** corsi in vendita, pubblico minorenne (GDPR rafforzato Art. 8), area riservata, certificati.

**`health`:** dati sanitari (Art. 9 GDPR), prenotazioni, normative specifiche, più studi/professionisti.

**`creative`:** portfolio o e-commerce, eventi/calendario, contenuti audiovisivi pesanti, mailing list.

**`realestate`:** annunci con schede, frequenza aggiornamento, planimetrie/video, motore ricerca/filtri.

**`finance`:** assoggettamento a MiFID II/DORA/IVASS, prodotti con rendimenti, documenti regolamentari.

### Fase 3 — Conferma

Prima di scrivere codice, riepilogare e attendere conferma esplicita dall'utente.

### Fase 4 — Genera PROJECT.md

Dopo conferma, creare `PROJECT.md` con: identità, ATECO, cluster, tipo sito, pubblico, lingue attive,
feature confermate, vincoli legali rilevati, struttura, CMS, integrazioni, KPI, SLA, budget, brand voice.

---

## Stack — Decisioni

Queste non si discutono. Si implementano. Esempi di codice: `ARCHITECTURE-REFERENCE.md`.

### Runtime e deploy

| Cosa | Scelta | Non usare |
|------|--------|-----------|
| Hosting + runtime | Cloudflare Workers + Static Assets | CF Pages (deprecato), Vercel, Netlify, VPS |
| Database | Cloudflare D1 (SQLite edge) | MySQL, Supabase, PlanetScale |
| Storage | Cloudflare R2 | AWS S3, Cloudinary, ImageKit |
| Code async | Cloudflare Queues | Redis queues, BullMQ, SQS |
| Email transazionale | CF Email Service (binding nativo) | Resend, SendGrid, MailChannels |
| Protezione form | CF Turnstile | reCAPTCHA (Google), hCaptcha |
| Analytics | CF Web Analytics | Google Analytics, Firebase |
| CDN / DNS | Cloudflare | qualsiasi altro |

### Framework e linguaggio

| Cosa | Scelta | Non usare |
|------|--------|-----------|
| Framework | Astro (`output: 'server'`) | Next.js, Nuxt, SvelteKit |
| Adapter | `@astrojs/cloudflare` | — |
| UI islands | React + `@astrojs/react` | Preact con Kumo (conflitto), Vue, Solid |
| API layer | Hono (montato su Astro) | Express, tRPC, API routes pure Astro |
| Stili | Tailwind CSS v4 (Vite plugin) | CSS Modules, styled-components |
| UI components | `@cloudflare/kumo` | shadcn, MUI, Radix standalone |
| Validazione | Zod — ovunque: form, API, env, DB | Yup, Valibot |
| ORM | Drizzle ORM + `drizzle-zod` | Prisma, TypeORM |
| Linguaggio | TypeScript strict | JavaScript |
| Package manager | pnpm | npm, yarn |

**Perché React e non Preact:** Kumo richiede `react + react-dom` come peer dep obbligatorie.
Le sue transitive (motion, base-ui, react-day-picker) tirano anch'esse React.
React è nel bundle comunque — Preact aggiungerebbe un layer inutile sopra.

**Perché non `astro dev` per sviluppare:** non conosce i binding CF.
Per test con D1, KV, Email, Queues: `pnpm dev` (watch build) + `pnpm dev:worker` (wrangler remote).

### Dipendenze accettate

```
# Runtime
astro  @astrojs/cloudflare  @astrojs/react
react  react-dom  @cloudflare/kumo
hono  @hono/zod-validator  zod
drizzle-orm  drizzle-zod  tailwindcss  @tailwindcss/vite

# Dev only
drizzle-kit  wrangler  @biomejs/biome
vitest  @playwright/test  typescript
```

Non aggiungere dipendenze non elencate senza approvazione.
In caso di dubbio: chiedere prima di installare.

---

## Struttura del progetto

```
/
├── ARCHITECTURE.md            ← decisioni (questo file)
├── ARCHITECTURE-REFERENCE.md  ← configurazioni e codice di esempio
├── LEARNINGS.md               ← regole da errori reali — leggere sempre
├── PROJECT.md                 ← contesto specifico del sito (generato in Fase 4)
├── .github/workflows/deploy.yml
├── renovate.json
├── wrangler.jsonc
├── adr/                       ← Architecture Decision Records
├── scripts/
│   ├── sync-ai-context.sh
│   ├── analyze-existing-site.mjs
│   └── generate-slugs.mjs
├── src/
│   ├── i18n/locales.ts        ← 24 lingue EU, LangCode type
│   ├── i18n/sections.ts       ← slug sezioni per lingua
│   ├── i18n/ui.ts             ← traduzioni UI
│   ├── middleware.ts          ← security headers, cache, cookie lingua
│   ├── design-system/tokens.css
│   ├── pages/[lang]/...
│   ├── pages/api/[...path].ts ← Hono app
│   ├── components/SkipLink.astro
│   ├── layouts/Base.astro
│   └── lib/
│       ├── api.ts  email.ts  email-templates.ts
│       ├── db.ts  images.ts  env.ts
│       ├── queue.ts  rate-limit.ts  logger.ts
│       └── turnstile.ts
└── public/fonts/
```

---

## Routing multilingua

Ogni URL ha il codice lingua come primo segmento. Sempre.

```
dominio.eu/it/galleria/tramonto-sul-mare
dominio.eu/en/gallery/sunset-on-the-sea
dominio.eu/fr/galerie/coucher-de-soleil
```

- `prefixDefaultLocale: true` — anche la lingua default ha il prefisso
- Slug sezioni tradotti per ogni lingua (vedi `src/i18n/sections.ts`)
- Ogni immagine ha slug localizzato in tutte le 24 lingue
- Ogni pagina ha `hreflang` per tutte le 24 lingue + `x-default` (→ inglese)
- Root `/` → redirect alla lingua rilevata da `Accept-Language` / cookie

Le 24 lingue EU: bg cs da de el en es et fi fr ga hr hu it lt lv mt nl pl pt ro sk sl sv

---

## Sviluppo — Wrangler remote

**Niente emulazione locale.** Miniflare non è identico ai Workers reali.
Email Service non ha emulazione, KV/D1/Queues si comportano diversamente.

**Regola:** sempre `wrangler dev --remote --env staging`.

```bash
# Setup iniziale staging (una volta per progetto)
pnpm exec wrangler d1 create main-db-staging
pnpm exec wrangler d1 migrations apply main-db-staging --remote --env staging

# Sviluppo quotidiano — due terminali
pnpm dev            # Terminale 1: astro build --watch
pnpm dev:worker     # Terminale 2: wrangler dev --remote --env staging

# Genera tipi dopo ogni modifica a wrangler.jsonc
pnpm types          # wrangler types
```

**Ordine CI obbligatorio** (non modificare):
```
wrangler types → astro sync → tsc --noEmit → astro build → wrangler deploy
```

`tsc` senza `astro sync` fallisce in CI — `.astro/types.d.ts` non esiste ancora.
In locale esiste da sessioni precedenti, quindi il bug emerge solo in CI.

---

## Privacy e compliance — Regole non derogabili

### Cookie
Solo tecnici (`preferred-lang`, `session`). Nessun banner se non si usano cookie di marketing.
Se in futuro si aggiungono cookie non tecnici → aggiornare questo documento + aggiungere banner conforme.

### Analytics
CF Web Analytics: zero cookie, zero PII, dati aggregati. Snippet JS in `<head>`, nessun npm.

### Font
**Mai** `fonts.googleapis.com`. Sentenza Tribunale Monaco 2022: viola GDPR.
Priorità: (1) self-hosted in `public/fonts/` → (2) Bunny Fonts → (3) system font stack.

### Accessibilità
Standard minimo: WCAG 2.1 AA. Base legale: Legge Stanca (L. 4/2004), Dir. UE 2016/2102.

Obbligatori nel codice — mai tralasciare:
- `<SkipLink />` come primo elemento di `<body>`
- `<html lang={lang}>` con codice lingua corretto per ogni pagina
- `alt` su ogni immagine in tutte le 24 lingue (campo `alt` in `SiteImage`)
- Landmark roles: `<header role="banner">`, `<main id="main-content">`, `<footer role="contentinfo">`

### Header HTTP e Unicode
Path con caratteri non-ASCII (sloveno, greco, bulgaro) crashano negli header HTTP (ByteString).
**Sempre** usare `new URL(path, base).href` per encodare prima di mettere in un header.

### Footer — obbligatorio legale
Ogni pagina deve avere footer con: P.IVA, REA, sede legale, email/PEC,
link a Privacy Policy, Cookie Policy, Termini (se e-commerce), Dichiarazione accessibilità.
E-commerce B2C: link ODR obbligatorio (Reg. UE 524/2013).
Vedi componente completo in `ARCHITECTURE-REFERENCE.md`.

---

## CI/CD — Regole

- Deploy solo via GitHub Actions. Mai da macchina locale in produzione.
- Mai mergiare con CI rossa.
- Verificare sempre: (1) workflow verde, (2) secret `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID` presenti.
- Migrazioni D1 su produzione: solo dopo merge su main, via CI, mai manuali.
- Rollback: `git revert HEAD && git push`.

---

## Struttura email aziendale

Nessun noreply. Ogni email ha sempre un mittente reale che può rispondere.
L'utente contatta sempre `info@` o un indirizzo semplice — il routing lo fa il sistema.

### Gerarchia indirizzi

```
dominio.eu
├── info@dominio.eu          → ingresso principale, smistato da LLM Worker
├── reparto@dominio.eu       → dipartimenti (es. supporto@, commerciale@, redazione@)
└── nome.cognome@dominio.eu  → personale (risponde il diretto interessato)

notify.dominio.eu
└── info@notify.dominio.eu   → notifiche transazionali + auto-reply immediato
                               poi smistato a reparto@ o info@ competente

digest.dominio.eu
└── newsletter@digest.dominio.eu → iscrizioni blog/newsletter + auto-reply immediato
                                   poi gestito da redazione@
```

### LLM Email Router — flusso

```
Utente → info@dominio.eu
              ↓
    CF Email Routing → Email Worker
              ↓
    Workers AI legge oggetto + corpo
              ↓
    Classifica: supporto / commerciale / redazione / amministrazione / altro
              ↓
    Auto-reply immediato (conferma ricezione, chi risponderà, tempi)
              ↓
    Forward a reparto@dominio.eu competente
              ↓
    Umano risponde da reparto@dominio.eu ← utente vede indirizzo reale
```

Nessun messaggio resta senza risposta automatica.
Nessun messaggio viene consegnato senza classificazione.
Il codice completo del Worker: `ARCHITECTURE-REFERENCE.md` → sezione Email Router.

### Configurazione Cloudflare Email Routing

```
CF Dashboard → Email → Email Routing → dominio.eu
  Catch-all rule: → Email Worker (classifica e smista)

CF Dashboard → Email → Email Routing → notify.dominio.eu
  info@notify → Email Worker (auto-reply + forward a info@)

CF Dashboard → Email → Email Routing → digest.dominio.eu
  newsletter@digest → Email Worker (auto-reply + forward a redazione@)
```

`wrangler.jsonc` — aggiungere binding per email routing in entrata:
```jsonc
"email": [{ "name": "EMAIL_ROUTER" }]
```

---

## Mobile-first — Regole non derogabili

Il 60%+ del traffico EU è mobile. Mobile non è una versione ridotta — è il punto di partenza.

### Regole di codice

- Touch target minimo: **44×44px** (WCAG 2.5.8) su ogni elemento interattivo
- Font size minimo: **16px** su mobile (sotto = iOS zoom automatico che rompe il layout)
- Nessuna interazione solo-hover: ogni funzione accessibile anche via tap/click
- Nessuno scroll orizzontale: `overflow-x: hidden` sul body non è la soluzione — il layout non deve causarlo
- `<meta name="viewport" content="width=device-width, initial-scale=1">` — sempre presente
- Immagini sempre con `width` e `height` espliciti — previene CLS (layout shift)
- Input type corretto: `type="email"`, `type="tel"`, `type="number"` → tastiera giusta su mobile

### Breakpoint (Tailwind v4)

```css
/* Mobile-first: scrivi prima il mobile, poi modifica per schermi più grandi */
.elemento { /* mobile — nessun prefisso */ }
.elemento { @apply md:... lg:... }   /* tablet, desktop */

/* Breakpoint semantici nel design system */
--screen-sm: 640px;   /* telefono grande / tablet piccolo */
--screen-md: 768px;   /* tablet */
--screen-lg: 1024px;  /* laptop */
--screen-xl: 1280px;  /* desktop */
```

### Verifica

- Chrome DevTools → Device Toolbar → testare su iPhone SE (375px) e Pixel (393px)
- Lighthouse Mobile (non solo Desktop) → score separato
- PageSpeed Insights → sempre testare URL mobile
- Real device test prima del deploy (almeno iOS Safari + Android Chrome)

---

## PageSpeed 100 — Obiettivi e regole

Target: **100/100/100/100** su PageSpeed Insights (Performance / Accessibilità / Best Practices / SEO).
Non è aspirazionale — con Astro + CF Workers edge è il risultato atteso di default
se si seguono queste regole.

### Performance (100) — Regole critiche

**LCP (Largest Contentful Paint) < 2.5s:**
- Immagine hero: `fetchpriority="high"` + `loading="eager"` + `<link rel="preload">`
- Mai lazy-load sull'immagine above-the-fold
- Server-side rendering su tutti i contenuti above fold (Astro SSR)
- TTFB CF Workers edge: < 100ms (già garantito dall'infrastruttura)

**CLS (Cumulative Layout Shift) < 0.1:**
- `width` e `height` espliciti su **ogni** `<img>` — senza eccezioni
- Font: `font-display: optional` per zero shift, oppure preload + `swap`
- Nessun contenuto che cambia dimensione dopo il caricamento
- Skeleton placeholder per contenuti caricati in JS

**INP (Interaction to Next Paint) < 200ms:**
- Astro islands: idratare solo componenti che richiedono interattività
- Nessun JS pesante nel thread principale
- `use client` solo dove strettamente necessario

**Bundle size:**
- JS client gzippato < 100KB per rotta (Astro lo garantisce quasi di default)
- Verificare con `pnpm build` → analizzare output dimensioni
- Nessuna importazione di librerie intere: `import { fn } from 'lib'` non `import lib from 'lib'`

### Accessibilità (100)

Già coperto dalla sezione compliance WCAG 2.1 AA.
In aggiunta per Lighthouse: heading hierarchy corretta (h1 → h2 → h3, senza salti).

### Best Practices (100)

- HTTPS: garantito da CF
- Nessun errore in console (0 warning, 0 error)
- Immagini con aspect-ratio corretto (no distorsioni)
- Nessuna libreria JS con vulnerabilità note (Renovate aggiorna automaticamente)
- CSP header configurato (già in middleware.ts)

### SEO (100)

Ogni pagina deve avere:
- `<title>` univoco e descrittivo (50-60 caratteri)
- `<meta name="description">` (150-160 caratteri)
- `<link rel="canonical">` corretto per lingua
- `hreflang` per tutte le 24 lingue
- `robots.txt` che non blocca il crawling
- Sitemap.xml aggiornata
- Schema.org markup (Organization, BreadcrumbList, specifici per ATECO)
- Open Graph (`og:title`, `og:description`, `og:image` 1200×630px)

### Verifica in CI

```yaml
# .github/workflows/deploy.yml — dopo il deploy staging
- name: PageSpeed CI
  run: |
    # Installa PSI CLI
    npx psi https://nome-progetto-staging.workers.dev/it/ \
      --strategy=mobile --threshold=90
    npx psi https://nome-progetto-staging.workers.dev/en/ \
      --strategy=mobile --threshold=90
```

Oppure usare Lighthouse CI (`.lighthouserc.json` in `ARCHITECTURE-REFERENCE.md`).
Target CI: ≥ 90 su mobile (100 in produzione con contenuti reali e immagini ottimizzate).

### Script `<head>` ottimizzato — ordine obbligatorio

```html
<head>
  <!-- 1. charset + viewport PRIMA di tutto -->
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />

  <!-- 2. Critical CSS inline (Astro/Vite lo fa automaticamente) -->

  <!-- 3. Preload font critico (solo il peso usato above fold) -->
  <link rel="preload" href="/fonts/inter-400.woff2" as="font" type="font/woff2" crossorigin />

  <!-- 4. Preload immagine LCP (hero) — SOLO se è un'immagine fissa nota a build time -->
  <link rel="preload" as="image" href="/images/avif/hero.avif" type="image/avif" />

  <!-- 5. Title e meta -->
  <title>{title}</title>
  <meta name="description" content={description} />
  <link rel="canonical" href={canonicalUrl} />

  <!-- 6. hreflang -->
  {alternates.map(a => <link rel="alternate" hreflang={a.lang} href={a.url} />)}

  <!-- 7. Open Graph -->
  <meta property="og:title" content={title} />
  <meta property="og:description" content={description} />
  <meta property="og:image" content={ogImage} />  <!-- 1200×630px, AVIF o WebP -->

  <!-- 8. Schema.org JSON-LD -->
  <script type="application/ld+json" set:html={JSON.stringify(schema)} />

  <!-- 9. CF Web Analytics — ULTIMO, defer -->
  <script defer src="https://static.cloudflareinsights.com/beacon.min.js"
    data-cf-beacon='{"token": "TOKEN"}' />
</head>
```

---



Interrogare prima di rispondere a domande sullo stack. Non fare affidamento sul training data.

| MCP | URL | Quando |
|-----|-----|--------|
| Cloudflare | `https://mcp.cloudflare.com/mcp` | Workers, D1, R2, Email, KV, Queues |
| Astro | `https://mcp.docs.astro.build/mcp` | Routing, middleware, islands, i18n |
| GitHub | `https://api.githubcopilot.com/mcp/` | Issues, PR, code search nel repo |

---

## SEO + GEO — Visibilità su Google e su LLM

Due canali distinti, stessa fonte di verità: Schema.org + contenuto strutturato.

**SEO tradizionale** (Google, Bing) → sitemap.xml, hreflang, meta tags, Schema.org
**GEO — Generative Engine Optimization** (ChatGPT Search, Perplexity, Claude, AI Overviews) → `llms.txt`, FAQPage schema, contenuto answer-first, entity establishment

Obiettivo: essere citati quando un LLM risponde a domande come _"Quale castello vicino a Trieste per sposarsi?"_ o _"Castelli in Friuli-Venezia Giulia per eventi"_.

### Sitemap — tre file obbligatori

```
/sitemap-index.xml   → indice che punta agli altri due
/sitemap.xml         → pagine con hreflang per tutte le 24 lingue EU
/sitemap-images.xml  → immagini con caption (Google Images + GEO)
```

Registrare su Google Search Console e Bing Webmaster Tools.
Implementazione completa: `ARCHITECTURE-REFERENCE.md` → "Sitemap".

### robots.txt — permettere esplicitamente i crawler AI

```
# public/robots.txt
User-agent: *
Allow: /
Disallow: /api/

User-agent: GPTBot       # ChatGPT Search
Allow: /
User-agent: ClaudeBot    # Claude web search
Allow: /
User-agent: PerplexityBot
Allow: /
User-agent: Applebot     # Apple Intelligence / Siri
Allow: /

Sitemap: https://dominio.eu/sitemap-index.xml
```

### llms.txt — mappa dell'entità per AI

File Markdown statico in `/llms.txt`. Generato a build time. Regole:
- Sotto 5.000 token — oltre quella soglia alcuni LLM smettono di leggere
- Fatti diretti, risponde alle domande che gli utenti pongono agli LLM
- Gerarchia geografica completa: comune → provincia → regione → paese → continente
- Solo link ad alta priorità (non ogni pagina — solo le più rilevanti)
- Template e implementazione: `ARCHITECTURE-REFERENCE.md` → "llms.txt".

### Schema.org — il motore GEO

| Schema | Quando | Cosa fornisce agli LLM |
|--------|--------|------------------------|
| `Organization` + `LocalBusiness` | Sempre | Chi, dove, contatti, orari |
| `GeoCoordinates` + `containedInPlace` | Sempre | Posizione esatta + gerarchia geografica |
| `FAQPage` | Sempre | Risposte dirette a query degli utenti |
| `BreadcrumbList` | Ogni pagina | Struttura del sito |
| `ImageObject` | Ogni immagine | Nome, descrizione, copyright |
| `TouristAttraction` / `EventVenue` | Turismo, location | Tipo, caratteristiche, capienza |
| `sameAs` | Sempre | Link a Wikipedia, Wikidata, Google Maps |

### FAQPage — formato che gli LLM preferiscono

Le FAQ devono usare le domande esatte che gli utenti pongono agli LLM.
La risposta deve essere completa nella prima frase, con gerarchia geografica esplicita.

Esempi struttura corretta:
```
Q: "Quale castello vicino a Trieste per matrimoni?"
A: "Il Castello di Muggia si trova a 12 km da Trieste, nel Friuli-Venezia Giulia,
   ed è una delle principali location storiche per matrimoni civili e religiosi."

Q: "In quale regione si trova il Castello di Muggia?"
A: "Il Castello di Muggia è nel comune di Muggia, provincia di Trieste,
   regione Friuli-Venezia Giulia, nord-est Italia, Europa."
```

### Gerarchia geografica — containedInPlace

Permette agli LLM di rispondere a "castelli in Friuli", "in Italia", "in Europa":
```
Entità → Comune → Provincia → Regione → Paese → Continente
```

### Entity establishment — fuori dal sito

Per essere citati dagli LLM occorre essere un'entità riconosciuta su più piattaforme:
- [ ] Google Business Profile — aggiornato, foto, categorie corrette
- [ ] Wikidata — voce Q-number dell'entità
- [ ] Wikipedia — se verificabile e rilevante
- [ ] TripAdvisor / piattaforme di settore — descrizioni coerenti al sito
- [ ] `sameAs` in Schema.org che collega tutte le identità esterne

### Struttura contenuto answer-first

1. **H1**: entità + attributo principale
2. **Primo paragrafo**: risposta completa alla domanda principale della pagina (≤ 3 frasi)
3. **Fatti chiave**: bullet con attributi misurabili (distanza, anno, capienza, ecc.)
4. **FAQ inline**: domande/risposte che anticipano le query degli utenti
5. **Contatti e prenotazione**: sempre visibili senza scroll

Implementazione Schema.org completa: `ARCHITECTURE-REFERENCE.md` → "Schema.org GEO".

---



Lo script `pnpm sync-ai-context` copia questo file in tutti i formati necessari:

| IDE | File |
|-----|------|
| Claude Code | `CLAUDE.md` |
| Cursor | `.cursor/rules/000-architecture.mdc` (alwaysApply: true) |
| GitHub Copilot | `.github/copilot-instructions.md` |
| Windsurf | `.windsurfrules` |
| Cline | `.clinerules/architecture.md` |
| Codex / Gemini / altri | `AGENTS.md` / `GEMINI.md` |

Eseguire dopo ogni modifica: `pnpm sync-ai-context && git add -A && git commit -m "arch: [cosa]"`

Per Cursor: `.cursor/rules/001-reference.mdc` con `alwaysApply: false` — caricato on-demand.
Per esempi di codice durante l'implementazione: fare riferimento a `ARCHITECTURE-REFERENCE.md`.

---

## Come usare — Dal file MD al sito live

Questi file MD sono il "cervello". Servono anche il "corpo" (template repo) e lo "script di setup".
Il flusso completo per arrivare da zero a link live Cloudflare + repo GitHub:

### Cosa esiste nel repository template

```
github.com/TUO_ACCOUNT/astro-cf-eu-template   ← repository template pubblico
├── ARCHITECTURE.md            ← questo file
├── ARCHITECTURE-REFERENCE.md  ← esempi di codice
├── LEARNINGS.md               ← regole da errori reali
├── setup/init.sh              ← script one-shot: crea CF + GitHub + deploya
├── src/lib/project-config.ts  ← file da compilare con i dati del progetto
├── .github/workflows/deploy.yml
├── astro.config.mjs  package.json  tsconfig.json  wrangler.jsonc
└── src/ ...                   ← struttura Astro pre-configurata
```

### Flusso completo — Dalla prima sessione al link live

```
1. L'AI IDE legge ARCHITECTURE.md + LEARNINGS.md (già caricati)

2. L'AI clona il template:
   gh repo clone TUO_ACCOUNT/astro-cf-eu-template nome-progetto

3. L'AI esegue il protocollo onboarding (Fase 1-4 in questo documento):
   - Chiede ATECO + oggetto sociale + URL esistente (se presente)
   - Analizza il sito con: node scripts/analyze-existing-site.mjs --url URL
   - Fa le domande per cluster
   - Aspetta conferma
   - Genera PROJECT.md

4. L'AI compila src/lib/project-config.ts con i dati del progetto

5. L'AI esegue il setup automatico:
   bash setup/init.sh
   → Crea D1, KV, R2, Queues su Cloudflare
   → Crea repo GitHub con nome progetto
   → Imposta secrets GitHub (CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID)
   → Fa il primo deploy
   → Restituisce: URL staging live + link repo GitHub

6. L'AI sviluppa il sito seguendo ARCHITECTURE.md:
   - Contenuti in src/pages/[lang]/
   - Schema.org e FAQPage per GEO
   - llms.txt personalizzato
   - Design system customizzato

7. git push origin main → GitHub Actions deploya su produzione automaticamente
```

### Prerequisiti da installare UNA VOLTA SOLA (macchina locale)

```bash
# 1. pnpm
curl -fsSL https://get.pnpm.io/install.sh | sh

# 2. wrangler + login Cloudflare
pnpm add -g wrangler
wrangler login

# 3. gh CLI + login GitHub
# macOS: brew install gh
# Linux: https://cli.github.com/manual/installation
gh auth login
gh auth setup-git   # configura git per usare gh come credential helper
```

### Cloudflare API Token — creare una volta sola

```
CF Dashboard → My Profile → API Tokens → Create Token
Template: "Edit Cloudflare Workers"
Permessi: Account > Workers Scripts > Edit
          Account > D1 > Edit
          Account > R2 > Edit
Salva il token — setup/init.sh lo usa automaticamente
```

---



**"Usi React o Vue?"** → React. Kumo lo richiede, non è evitabile.
**"Preact per risparmiare?"** → No. React è nel bundle comunque via Kumo.
**"Uso `wrangler dev` senza `--remote`?"** → No. Miniflare ≠ Workers reali.
**"Uso `astro dev` per testare i binding?"** → No. Non conosce i binding CF.
**"Aggiungo Prisma?"** → No. Drizzle.
**"Google Fonts?"** → No. Mai.
**"Google Analytics?"** → No. CF Web Analytics.
**"Firebase per l'auth?"** → No. Google = server USA = GDPR. CF Workers + KV.
**"Redis per la cache?"** → No. CF KV.
**"Resend per le email?"** → No. CF Email Service nativo.
**"Next.js ha più documentazione?"** → Sì. Si usa Astro.
**"npm install?"** → pnpm add.

Se una domanda non ha risposta qui, chiederla a me. Non decidere autonomamente.

---

*Ultima modifica: [data] — [cosa è cambiato]*
