# ARCHITECTURE-REFERENCE.md

> Esempi di codice e configurazioni di riferimento.
> Le **decisioni** stanno in `ARCHITECTURE.md`.
> Questo file contiene il **come** — configurazioni complete, pattern, template.
> Caricarlo quando si implementa, non in ogni sessione.

---

## wrangler.jsonc — Configurazione completa

```jsonc
{
  "$schema": "./node_modules/wrangler/config-schema.json",
  "name": "nome-progetto",
  "main": "dist/server/index.js",
  "compatibility_date": "2026-01-01",       // aggiorna alla data odierna alla creazione
  "compatibility_flags": ["nodejs_compat"], // SEMPRE: abilita node:crypto, node:buffer ecc.

  "assets": { "directory": "./dist/client/" },

  "queues": {
    "producers": [
      { "binding": "EMAIL_QUEUE",      "queue": "email-queue" },
      { "binding": "PROCESSING_QUEUE", "queue": "processing-queue" }
    ],
    "consumers": [
      { "queue": "email-queue", "max_batch_size": 10, "max_batch_timeout": 5, "max_retries": 3 }
    ]
  },

  "send_email": [
    { "name": "EMAIL", "allowed_sender_addresses": ["noreply@dominio.eu"] }
  ],

  "d1_databases": [
    { "binding": "DB", "database_name": "main-db", "database_id": "PROD_ID" }
  ],

  "r2_buckets": [
    { "binding": "IMAGES", "bucket_name": "site-images" }
  ],

  "kv_namespaces": [
    { "binding": "SESSIONS", "id": "PROD_KV_ID" }
  ],

  "vars": { "ENVIRONMENT": "production", "SITE_URL": "https://dominio.eu" },

  "env": {
    "staging": {
      "name": "nome-progetto-staging",
      "vars": { "ENVIRONMENT": "staging", "SITE_URL": "https://staging.dominio.eu" },
      "d1_databases": [
        { "binding": "DB", "database_name": "main-db-staging", "database_id": "STAGING_ID" }
      ],
      "kv_namespaces": [
        { "binding": "SESSIONS", "id": "STAGING_KV_ID" }
      ],
      "queues": {
        "producers": [
          { "binding": "EMAIL_QUEUE", "queue": "email-queue-staging" }
        ]
      }
    }
  }
}
```

---

## astro.config.mjs

```js
import { defineConfig } from 'astro/config';
import cloudflare     from '@astrojs/cloudflare';
import react          from '@astrojs/react';
import tailwindcss    from '@tailwindcss/vite';
import { EU_LOCALES } from './src/i18n/locales';

export default defineConfig({
  output: 'server',
  adapter: cloudflare({
    // NON usare platformProxy — testare sempre con wrangler dev --remote
    imageService: 'cloudflare',
  }),
  integrations: [react()],
  vite: { plugins: [tailwindcss()] },
  site: 'https://dominio.eu',
  i18n: {
    defaultLocale: 'it',
    locales: EU_LOCALES.map(l => l.code),
    routing: { prefixDefaultLocale: true, strategy: 'pathname' },
  },
});
```

---

## GitHub Actions — deploy.yml completo

```yaml
name: Deploy
on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

jobs:
  deploy:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      deployments: write
      pull-requests: write
    steps:
      - uses: actions/checkout@v4

      - uses: pnpm/action-setup@v4
        with:
          run_install: false

      - uses: actions/setup-node@v4
        with:
          node-version: '22'
          cache: 'pnpm'

      - run: pnpm install --frozen-lockfile

      # Ordine CRITICO — non modificare
      - run: pnpm exec wrangler types          # 1. tipi CF dai binding
      - run: pnpm exec astro sync              # 2. tipi Astro (.astro/types.d.ts)
      - run: pnpm exec tsc --noEmit            # 3. type check
      - run: pnpm exec astro check             # 4. check Astro (se @astrojs/check installato)
      - run: pnpm build                        # 5. build finale

      - name: Deploy produzione
        if: github.ref == 'refs/heads/main'
        uses: cloudflare/wrangler-action@v3
        with:
          apiToken: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          accountId: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          command: deploy

      - name: Deploy staging (PR)
        if: github.event_name == 'pull_request'
        uses: cloudflare/wrangler-action@v3
        with:
          apiToken: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          accountId: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          command: deploy --env staging

      - name: Migrazioni D1 produzione
        if: github.ref == 'refs/heads/main'
        uses: cloudflare/wrangler-action@v3
        with:
          apiToken: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          accountId: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          command: d1 migrations apply main-db --remote

      - name: Comment PR URL
        if: github.event_name == 'pull_request'
        uses: actions/github-script@v7
        with:
          script: |
            github.rest.issues.createComment({
              issue_number: context.issue.number,
              owner: context.repo.owner,
              repo: context.repo.repo,
              body: `🚀 Staging: https://nome-progetto-staging.workers.dev · commit \`${{ github.sha }}\``,
            });
```

---

## package.json — configurazione completa

```jsonc
{
  "packageManager": "pnpm@10.x.x",
  "scripts": {
    "dev":             "astro build --watch",
    "dev:worker":      "wrangler dev --remote --env staging",
    "build":           "astro build",
    "check":           "astro check && tsc --noEmit",
    "lint":            "pnpm exec biome check src/",
    "types":           "wrangler types",
    "migrate":         "wrangler d1 migrations apply main-db-staging --remote --env staging",
    "migrate:prod":    "wrangler d1 migrations apply main-db --remote",
    "test":            "vitest run",
    "test:e2e":        "playwright test",
    "sync-ai-context": "bash scripts/sync-ai-context.sh",
    "analyze-site":    "node scripts/analyze-existing-site.mjs",
    "generate-slugs":  "node scripts/generate-slugs.mjs"
  },
  "pnpm": {
    "onlyBuiltDependencies": ["esbuild", "sharp", "workerd"]
  }
}
```

```ini
# .npmrc
approve-builds[]=esbuild
approve-builds[]=sharp
approve-builds[]=workerd
```

---

## Design System — tokens.css completo

```css
/* src/design-system/tokens.css */
@layer base {
  /* Palette brand */
  --color-brand-50:  #fff4ed;
  --color-brand-500: #f95f00;  /* brand primario */
  --color-brand-600: #e04800;
  --color-brand-900: #661500;

  --color-neutral-50:  #f9fafb;
  --color-neutral-200: #e5e7eb;
  --color-neutral-500: #6b7280;
  --color-neutral-700: #374151;
  --color-neutral-900: #111827;

  /* Token semantici — usa light-dark() per dark mode automatico */
  --color-primary:        light-dark(var(--color-brand-500), var(--color-brand-400));
  --color-primary-hover:  light-dark(var(--color-brand-600), var(--color-brand-300));
  --color-surface:        light-dark(#ffffff, var(--color-neutral-900));
  --color-surface-raised: light-dark(var(--color-neutral-50), var(--color-neutral-800));
  --color-text-primary:   light-dark(var(--color-neutral-900), var(--color-neutral-50));
  --color-text-secondary: light-dark(var(--color-neutral-600), var(--color-neutral-400));
  --color-border:         light-dark(var(--color-neutral-200), var(--color-neutral-700));
  --color-success:        light-dark(#16a34a, #4ade80);
  --color-warning:        light-dark(#d97706, #fbbf24);
  --color-danger:         light-dark(#dc2626, #f87171);

  /* Tipografia — scala 1.25 (Major Third) */
  --font-family-base: 'Inter', system-ui, sans-serif;
  --font-family-mono: 'JetBrains Mono', ui-monospace, monospace;
  --font-size-xs:   0.75rem;
  --font-size-sm:   0.875rem;
  --font-size-base: 1rem;
  --font-size-lg:   1.25rem;
  --font-size-xl:   1.5rem;
  --font-size-2xl:  2rem;
  --font-size-3xl:  2.5rem;
  --font-size-4xl:  3rem;

  /* Spaziatura — multipli di 4px */
  --space-1: 0.25rem;   --space-2: 0.5rem;
  --space-3: 0.75rem;   --space-4: 1rem;
  --space-6: 1.5rem;    --space-8: 2rem;
  --space-12: 3rem;     --space-16: 4rem;

  /* Border radius */
  --radius-sm: 0.25rem;  --radius-md: 0.5rem;
  --radius-lg: 0.75rem;  --radius-full: 9999px;

  /* Ombre */
  --shadow-sm: 0 1px 2px 0 rgb(0 0 0 / 0.05);
  --shadow-md: 0 4px 6px -1px rgb(0 0 0 / 0.1);
  --shadow-lg: 0 10px 15px -3px rgb(0 0 0 / 0.1);

  /* Motion */
  --duration-fast: 150ms;  --duration-normal: 250ms;  --duration-slow: 400ms;
  --ease-default: cubic-bezier(0.4, 0, 0.2, 1);
}

@media (prefers-reduced-motion: reduce) {
  --duration-fast: 0ms;  --duration-normal: 0ms;  --duration-slow: 0ms;
}
```

```css
/* src/styles/global.css */
@import 'tailwindcss';
@import '@cloudflare/kumo/styles';
@import '../design-system/tokens.css';

@font-face {
  font-family: 'Inter';
  src: url('/fonts/inter-400.woff2') format('woff2');
  font-weight: 400; font-display: swap;
}

@theme {
  --color-primary:  var(--color-primary);
  --color-surface:  var(--color-surface);
  --color-text:     var(--color-text-primary);
  --color-border:   var(--color-border);
  --font-sans:      var(--font-family-base);
  --radius-md:      var(--radius-md);
}

body { font-family: var(--font-family-base); color: var(--color-text-primary); }
```

---

## Security Headers — middleware.ts

```typescript
// src/middleware.ts
import { defineMiddleware } from 'astro:middleware';

const SECURITY_HEADERS: Record<string, string> = {
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' 'strict-dynamic' https://challenges.cloudflare.com",
    "style-src 'self' 'unsafe-inline' https://fonts.bunny.net",
    "font-src 'self' https://fonts.bunny.net",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "frame-src https://challenges.cloudflare.com",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; '),
};

const CACHE_HEADERS: Record<string, string> = {
  '/_astro/': 'public, max-age=31536000, immutable',
  '/fonts/':  'public, max-age=31536000, immutable',
  '/images/': 'public, max-age=86400, stale-while-revalidate=3600',
};

export const onRequest = defineMiddleware(async ({ request, cookies }, next) => {
  const url  = new URL(request.url);
  const path = url.pathname;
  const response = await next();

  // Security headers su ogni risposta
  Object.entries(SECURITY_HEADERS).forEach(([k, v]) => response.headers.set(k, v));

  // Cache headers per tipo di risorsa
  for (const [prefix, value] of Object.entries(CACHE_HEADERS)) {
    if (path.startsWith(prefix)) {
      response.headers.set('Cache-Control', value);
      return response;
    }
  }

  if (path.startsWith('/api/')) {
    response.headers.set('Cache-Control', 'no-store');
  } else if (response.headers.get('content-type')?.includes('text/html')) {
    response.headers.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  }

  // Cookie lingua preferita
  const langMatch = path.match(/^\/([a-z]{2})\//);
  if (langMatch) {
    response.headers.append(
      'Set-Cookie',
      `preferred-lang=${langMatch[1]}; Path=/; Max-Age=31536000; SameSite=Lax; Secure`
    );
  }

  return response;
});
```

---

## Cloudflare Queues — Producer + Consumer

```typescript
// src/lib/queue.ts — producer
export interface EmailJob {
  type: 'contact-confirm' | 'welcome' | 'password-reset';
  to: string; lang: string; data: Record<string, string>;
}

export async function enqueueEmail(queue: Queue, job: EmailJob): Promise<void> {
  await queue.send(job, { contentType: 'json' });
}

// src/lib/queue-consumer.ts — consumer
export async function handleEmailQueue(
  batch: MessageBatch<EmailJob>, env: Env
): Promise<void> {
  for (const message of batch.messages) {
    try {
      await sendEmail(env.EMAIL, {
        to: message.body.to, template: message.body.type,
        lang: message.body.lang as any, data: message.body.data,
      });
      message.ack();
    } catch (err) {
      log('error', 'queue_email_failed', { error: String(err) });
      message.retry();
    }
  }
}
```

---

## Rate Limiting — KV

```typescript
// src/lib/rate-limit.ts
export async function checkRateLimit(
  kv: KVNamespace, key: string, limit: number, windowSeconds: number
): Promise<{ ok: boolean; remaining: number }> {
  const current = parseInt(await kv.get(key) ?? '0', 10);
  if (current >= limit) return { ok: false, remaining: 0 };
  await kv.put(key, String(current + 1), { expirationTtl: windowSeconds });
  return { ok: true, remaining: limit - current - 1 };
}

// Uso in Hono:
// const ip = c.req.header('CF-Connecting-IP') ?? 'unknown';
// const { ok } = await checkRateLimit(env.SESSIONS, `rl:contact:${ip}`, 5, 60);
// if (!ok) return c.json({ error: 'Too many requests' }, 429);
```

---

## Turnstile — verifica server-side

```typescript
// src/lib/turnstile.ts
export async function verifyTurnstile(
  token: string, ip: string, secretKey: string
): Promise<boolean> {
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ secret: secretKey, response: token, remoteip: ip }),
  });
  const data = await res.json<{ success: boolean }>();
  return data.success;
}
```

---

## env.ts — Zod validation binding CF

```typescript
// src/lib/env.ts
import { z } from 'zod';

const EnvSchema = z.object({
  EMAIL:    z.any().describe('CF Email Service binding'),
  DB:       z.any().describe('CF D1 binding'),
  IMAGES:   z.any().optional(),
  SESSIONS: z.any().optional(),
  EMAIL_QUEUE:      z.any().optional(),
  PROCESSING_QUEUE: z.any().optional(),
  ENVIRONMENT: z.enum(['development', 'production', 'staging']).default('production'),
  SITE_URL:    z.string().url(),
  TURNSTILE_SECRET_KEY: z.string().optional(),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export function validateEnv(raw: unknown): AppEnv {
  const result = EnvSchema.safeParse(raw);
  if (!result.success) {
    console.error(JSON.stringify({ event: 'env_invalid', errors: result.error.format() }));
    throw new Error('Configurazione ambiente non valida');
  }
  return result.data;
}
```

---

## logger.ts — structured logging

```typescript
// src/lib/logger.ts
type LogLevel = 'info' | 'warn' | 'error';

export function log(level: LogLevel, event: string, data?: Record<string, unknown>): void {
  console[level](JSON.stringify({ level, event, ts: new Date().toISOString(), ...data }));
}
```

---

## Vitest — configurazione

```typescript
// vitest.config.ts
import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: { reporter: ['text', 'lcov'], exclude: ['src/pages/**', 'src/components/**'] },
  },
});
```

---

## Renovate — renovate.json

```jsonc
{
  "$schema": "https://docs.renovatebot.com/renovate-schema.json",
  "extends": ["config:recommended"],
  "packageManager": "pnpm",
  "schedule": ["before 9am on Monday"],
  "grouping": [
    { "groupName": "Cloudflare", "matchPackagePrefixes": ["@cloudflare/", "@astrojs/cloudflare", "wrangler"] },
    { "groupName": "Astro",      "matchPackagePrefixes": ["astro", "@astrojs/"] }
  ],
  "major": { "automerge": false },
  "minor": { "automerge": true },
  "patch": { "automerge": true }
}
```

---

## Lighthouse CI — .lighthouserc.json

```json
{
  "ci": {
    "assert": {
      "assertions": {
        "categories:performance":   ["error", {"minScore": 0.9}],
        "categories:accessibility": ["error", {"minScore": 0.95}],
        "largest-contentful-paint": ["error", {"maxNumericValue": 2500}],
        "cumulative-layout-shift":  ["error", {"maxNumericValue": 0.1}]
      }
    }
  }
}
```

---

## Footer — componente Astro completo

```astro
<!-- src/components/Footer.astro -->
---
import { EU_LOCALES } from '../i18n/locales';
import type { LangCode } from '../i18n/locales';

interface Props { lang: LangCode; legalData: LegalData; hasTerms?: boolean; isEcommerce?: boolean; }
const { lang, legalData, hasTerms = false, isEcommerce = false } = Astro.props;
const year = new Date().getFullYear();

const t: Record<string, Record<string, string>> = {
  it: { legalNav:'Link legali', privacy:'Privacy Policy', cookies:'Cookie Policy',
        terms:'Termini di Servizio', accessibility:'Accessibilità', rights:'Tutti i diritti riservati',
        odr:'Risoluzione controversie (ODR)' },
  en: { legalNav:'Legal', privacy:'Privacy Policy', cookies:'Cookie Policy',
        terms:'Terms of Service', accessibility:'Accessibility', rights:'All rights reserved',
        odr:'Online Dispute Resolution (ODR)' },
  // ... aggiungere tutte le 24 lingue
};
const copy = t[lang] ?? t['en'];
---

<footer role="contentinfo">
  <div class="legal-identity">
    <p>{legalData.companyName}</p>
    <p>P.IVA {legalData.vat} · REA {legalData.rea}</p>
    <p>{legalData.address}</p>
    <a href={`mailto:${legalData.email}`}>{legalData.email}</a>
  </div>

  <nav aria-label={copy.legalNav}>
    <a href={`/${lang}/privacy/`}>{copy.privacy}</a>
    <a href={`/${lang}/cookie/`}>{copy.cookies}</a>
    {hasTerms    && <a href={`/${lang}/termini/`}>{copy.terms}</a>}
    {isEcommerce && <a href="https://ec.europa.eu/consumers/odr" target="_blank" rel="noopener">{copy.odr}</a>}
    <a href={`/${lang}/accessibilita/`}>{copy.accessibility}</a>
  </nav>

  <p>© {year} {legalData.companyName} · {copy.rights}</p>
</footer>
```

---

## SkipLink — componente accessibilità

```astro
<!-- src/components/SkipLink.astro -->
---
import type { LangCode } from '../i18n/locales';
const { lang } = Astro.props as { lang: LangCode };
const labels: Partial<Record<LangCode, string>> = {
  it:'Salta al contenuto principale', en:'Skip to main content',
  fr:'Aller au contenu principal',    de:'Zum Hauptinhalt springen',
  es:'Saltar al contenido principal', pt:'Ir para o conteúdo principal',
};
---
<a href="#main-content"
   class="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4
          focus:z-[9999] focus:px-4 focus:py-2 focus:bg-white focus:text-black
          focus:rounded-lg focus:shadow-lg focus:ring-2 focus:ring-kumo-brand">
  {labels[lang] ?? labels['en']}
</a>
```

---

## i18n — locales.ts e sections.ts

```typescript
// src/i18n/locales.ts
export const EU_LOCALES = [
  { code: 'bg', name: 'Български' }, { code: 'cs', name: 'Čeština' },
  { code: 'da', name: 'Dansk' },     { code: 'de', name: 'Deutsch' },
  { code: 'el', name: 'Ελληνικά' }, { code: 'en', name: 'English' },
  { code: 'es', name: 'Español' },   { code: 'et', name: 'Eesti' },
  { code: 'fi', name: 'Suomi' },     { code: 'fr', name: 'Français' },
  { code: 'ga', name: 'Gaeilge' },   { code: 'hr', name: 'Hrvatski' },
  { code: 'hu', name: 'Magyar' },    { code: 'it', name: 'Italiano' },
  { code: 'lt', name: 'Lietuvių' }, { code: 'lv', name: 'Latviešu' },
  { code: 'mt', name: 'Malti' },     { code: 'nl', name: 'Nederlands' },
  { code: 'pl', name: 'Polski' },    { code: 'pt', name: 'Português' },
  { code: 'ro', name: 'Română' },   { code: 'sk', name: 'Slovenčina' },
  { code: 'sl', name: 'Slovenščina' },{ code: 'sv', name: 'Svenska' },
] as const;
export type LangCode = typeof EU_LOCALES[number]['code'];
```

```typescript
// src/i18n/sections.ts (estratto — pattern per aggiungere nuove sezioni)
export const SECTIONS = {
  gallery: {
    bg:'galeria', cs:'galerie',  da:'galleri',   de:'galerie',
    el:'ekthesi', en:'gallery',  es:'galeria',   et:'galerii',
    fi:'galleria',fr:'galerie',  ga:'gailearai', hr:'galerija',
    hu:'galeria', it:'galleria', lt:'galerija',  lv:'galerija',
    mt:'gallerija',nl:'galerij',pl:'galeria',   pt:'galeria',
    ro:'galerie', sk:'galeria',  sl:'galerija',  sv:'galleri',
  },
  contact: {
    bg:'kontakti',cs:'kontakt',  da:'kontakt',   de:'kontakt',
    el:'epikoinonia',en:'contact',es:'contacto', et:'kontakt',
    fi:'yhteystiedot',fr:'contact',ga:'teagmhail',hr:'kontakt',
    hu:'kapcsolat',it:'contatti',lt:'kontaktai', lv:'kontakti',
    mt:'kuntatt',  nl:'contact', pl:'kontakt',   pt:'contato',
    ro:'contact',  sk:'kontakt', sl:'kontakt',   sv:'kontakt',
  },
} as const satisfies Record<string, Record<LangCode, string>>;
```

---

## LLM Email Router — Worker completo

```typescript
// src/workers/email-router.ts
// Riceve email in entrata via CF Email Routing, classifica con Workers AI,
// invia auto-reply immediato, smista al reparto corretto.
// Binding necessari in wrangler.jsonc:
//   email: [{ name: "EMAIL_ROUTER" }]
//   send_email: [{ name: "EMAIL", allowed_sender_addresses: [...] }]
//   ai: [{ binding: "AI" }]

import { EmailMessage } from 'cloudflare:email';
import { createMimeMessage } from 'mimetext';

// Mappa categoria → indirizzo di destinazione
const ROUTING_MAP: Record<string, string> = {
  supporto:       'supporto@dominio.eu',
  commerciale:    'commerciale@dominio.eu',
  redazione:      'redazione@dominio.eu',
  amministrazione:'amministrazione@dominio.eu',
  default:        'info@dominio.eu',
};

// Auto-reply per lingua rilevata — estendere con tutte le 24 lingue EU
const AUTO_REPLY: Record<string, { subject: string; body: string }> = {
  it: {
    subject: 'Abbiamo ricevuto il tuo messaggio — {name}',
    body: `Grazie per averci scritto.

Abbiamo ricevuto il tuo messaggio e lo abbiamo inoltrato al reparto competente.
Ti risponderemo il prima possibile — di norma entro 1 giorno lavorativo.

Questa email proviene da un indirizzo reale: puoi rispondere direttamente.

— Il team di {company}`,
  },
  en: {
    subject: 'We received your message — {name}',
    body: `Thank you for writing to us.

We have received your message and forwarded it to the right team.
We will get back to you as soon as possible — usually within 1 business day.

This email comes from a real address: you can reply directly.

— The {company} team`,
  },
  // aggiungere fr, de, es, pt, nl, pl, ecc.
};

interface EmailEnv {
  EMAIL:        SendEmail;
  AI:           Ai;
  COMPANY_NAME: string;
}

export default {
  async email(message: ForwardableEmailMessage, env: EmailEnv): Promise<void> {
    // 1. Leggi email in arrivo
    const rawEmail = await streamToText(message.raw);
    const subject  = message.headers.get('subject') ?? '';
    const from     = message.from;
    const fromName = message.headers.get('from')?.match(/^([^<]+)/)?.[1]?.trim() ?? from;

    // 2. Rileva lingua dal contenuto (semplificato — primi 500 caratteri)
    const snippet = extractText(rawEmail).slice(0, 500);
    const lang    = detectLanguage(snippet); // vedi funzione sotto

    // 3. Classifica con Workers AI
    const category = await classifyEmail(subject, snippet, env.AI);

    // 4. Auto-reply immediato
    await sendAutoReply({
      to:          from,
      toName:      fromName,
      lang,
      category,
      companyName: env.COMPANY_NAME,
      emailBinding: env.EMAIL,
    });

    // 5. Forward al reparto corretto
    const destination = ROUTING_MAP[category] ?? ROUTING_MAP.default;
    await message.forward(destination);

    console.log(JSON.stringify({
      event: 'email_routed',
      from,
      category,
      destination,
      lang,
    }));
  },
};

async function classifyEmail(subject: string, body: string, ai: Ai): Promise<string> {
  const prompt = `Classifica questa email in UNA delle seguenti categorie:
supporto, commerciale, redazione, amministrazione, default

Oggetto: ${subject}
Corpo: ${body.slice(0, 300)}

Rispondi con SOLO la categoria, nessun altro testo.`;

  try {
    const result = await ai.run('@cf/meta/llama-3.1-8b-instruct', {
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 10,
    }) as { response: string };

    const category = result.response.trim().toLowerCase().split(/\s/)[0];
    return ROUTING_MAP[category] ? category : 'default';
  } catch {
    return 'default'; // mai bloccare su errore LLM
  }
}

async function sendAutoReply(opts: {
  to: string; toName: string; lang: string; category: string;
  companyName: string; emailBinding: SendEmail;
}): Promise<void> {
  const template = AUTO_REPLY[opts.lang] ?? AUTO_REPLY['en'];
  const subject  = template.subject.replace('{name}', opts.toName);
  const body     = template.body.replace(/{company}/g, opts.companyName);

  const msg = createMimeMessage();
  msg.setSender({ name: opts.companyName, addr: 'info@dominio.eu' });
  msg.setRecipient(opts.to);
  msg.setSubject(subject);
  msg.addMessage({ contentType: 'text/plain', data: body });

  await opts.emailBinding.send(new EmailMessage('info@dominio.eu', opts.to, msg.asRaw()));
}

// ── Utility ──────────────────────────────────────────────────────────────────

async function streamToText(stream: ReadableStream): Promise<string> {
  const reader  = stream.getReader();
  const decoder = new TextDecoder();
  let result    = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    result += decoder.decode(value, { stream: true });
  }
  return result;
}

function extractText(rawEmail: string): string {
  // Estrae il corpo testo dall'email raw (semplificato)
  const bodyStart = rawEmail.indexOf('\r\n\r\n');
  return bodyStart > -1 ? rawEmail.slice(bodyStart + 4) : rawEmail;
}

function detectLanguage(text: string): string {
  // Rilevamento lingua molto semplificato — sostituire con Workers AI se necessario
  const it = (text.match(/\b(ciao|grazie|saluti|gentile|buongiorno|problema)\b/gi) ?? []).length;
  const fr = (text.match(/\b(bonjour|merci|salut|madame|monsieur|problème)\b/gi) ?? []).length;
  const de = (text.match(/\b(hallo|danke|guten|sehr|geehrte|problem)\b/gi) ?? []).length;
  const es = (text.match(/\b(hola|gracias|buenos|estimado|problema)\b/gi) ?? []).length;
  const scores = { it, fr, de, es, en: 1 }; // en come default
  return Object.entries(scores).sort((a, b) => b[1] - a[1])[0][0];
}
```

---

## Mobile-first — Pattern CSS e componenti

```css
/* src/design-system/mobile.css */

/* Touch targets — WCAG 2.5.8 */
button, a, [role="button"], input, select, textarea {
  min-height: 44px;
  min-width:  44px;
}

/* Font size minimo — previene iOS auto-zoom */
input, select, textarea {
  font-size: max(16px, 1rem);
}

/* Nessuno scroll orizzontale */
html, body { max-width: 100%; overflow-x: clip; }

/* Immagini responsive con aspect-ratio */
img {
  max-width: 100%;
  height: auto;
  /* width e height SEMPRE nell'HTML — non qui */
}

/* Safe area per notch iPhone */
.container {
  padding-left:  max(var(--space-4), env(safe-area-inset-left));
  padding-right: max(var(--space-4), env(safe-area-inset-right));
}
```

```astro
<!-- Pattern immagine PageSpeed 100 — ogni immagine deve avere questo -->
---
// src/components/OptimizedImage.astro
interface Props {
  src: string;       // path in public/images/avif/
  alt: string;       // in lingua corrente
  width: number;     // dimensione naturale
  height: number;    // dimensione naturale
  priority?: boolean; // true solo per l'immagine hero (LCP)
}
const { src, alt, width, height, priority = false } = Astro.props;
const baseName = src.replace(/\.(avif|webp|jpg|png)$/, '');
---

<picture>
  <!-- AVIF: formato primario (50% più leggero di JPEG) -->
  <source
    srcset={`/images/avif/${baseName}.avif`}
    type="image/avif"
  />
  <!-- WebP: fallback universale -->
  <source
    srcset={`/images/webp/${baseName}.webp`}
    type="image/webp"
  />
  <!-- img: fallback finale + attributi SEO e performance -->
  <img
    src={`/images/webp/${baseName}.webp`}
    {alt}
    {width}
    {height}
    loading={priority ? 'eager' : 'lazy'}
    fetchpriority={priority ? 'high' : 'auto'}
    decoding={priority ? 'sync' : 'async'}
    style="aspect-ratio: {width}/{height}"
  />
</picture>
```

```astro
<!-- src/layouts/Base.astro — <head> ottimizzato per PageSpeed 100 -->
---
interface Props {
  title: string;
  description: string;
  canonicalUrl: string;
  ogImage?: string;
  heroImage?: string;    // path immagine LCP per preload
  alternates: Array<{ lang: string; url: string }>;
  schema?: object;
}
const {
  title, description, canonicalUrl,
  ogImage, heroImage, alternates, schema
} = Astro.props;
---
<head>
  <!-- Ordine CRITICO per performance — non modificare -->
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />

  <!-- Preload font critico: solo il peso regular sopra la piega -->
  <link rel="preload" href="/fonts/inter-400.woff2"
    as="font" type="font/woff2" crossorigin />

  <!-- Preload LCP: solo se l'immagine hero è nota a build time -->
  {heroImage && (
    <link rel="preload" as="image" href={`/images/avif/${heroImage}.avif`}
      type="image/avif" />
  )}

  <title>{title}</title>
  <meta name="description" content={description} />
  <link rel="canonical" href={canonicalUrl} />

  <!-- hreflang — tutte le 24 lingue EU -->
  {alternates.map(a => (
    <link rel="alternate" hreflang={a.lang} href={a.url} />
  ))}
  <link rel="alternate" hreflang="x-default"
    href={alternates.find(a => a.lang === 'en')?.url ?? canonicalUrl} />

  <!-- Open Graph -->
  <meta property="og:type"        content="website" />
  <meta property="og:title"       content={title} />
  <meta property="og:description" content={description} />
  <meta property="og:url"         content={canonicalUrl} />
  {ogImage && <meta property="og:image" content={ogImage} />}
  {ogImage && <meta property="og:image:width"  content="1200" />}
  {ogImage && <meta property="og:image:height" content="630" />}

  <!-- Schema.org JSON-LD -->
  {schema && (
    <script type="application/ld+json" set:html={JSON.stringify(schema)} />
  )}

  <!-- CF Web Analytics: ULTIMO e defer — non blocca il rendering -->
  <script defer
    src="https://static.cloudflareinsights.com/beacon.min.js"
    data-cf-beacon='{"token": "IL_TUO_TOKEN"}' />
</head>
```

---

## Schema.org — Markup per ATECO

```typescript
// src/lib/schema.ts — genera markup strutturato per tipo di business

export function organizationSchema(data: {
  name: string; url: string; logo: string;
  phone?: string; email: string; address: string;
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: data.name,
    url: data.url,
    logo: { '@type': 'ImageObject', url: data.logo },
    contactPoint: {
      '@type': 'ContactPoint',
      email: data.email,
      telephone: data.phone,
      contactType: 'customer service',
    },
    address: { '@type': 'PostalAddress', streetAddress: data.address },
  };
}

export function breadcrumbSchema(items: Array<{ name: string; url: string }>) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

// Aggiungere: LocalBusiness, Restaurant, Product, Article, Event
// secondo il cluster ATECO del progetto
```

---

## Sitemap — implementazione Astro

```typescript
// src/pages/sitemap-index.xml.ts
import type { APIRoute } from 'astro';

export const GET: APIRoute = ({ site }) => {
  const base = site ?? 'https://dominio.eu';
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap>
    <loc>${base}/sitemap.xml</loc>
    <lastmod>${new Date().toISOString().slice(0, 10)}</lastmod>
  </sitemap>
  <sitemap>
    <loc>${base}/sitemap-images.xml</loc>
    <lastmod>${new Date().toISOString().slice(0, 10)}</lastmod>
  </sitemap>
</sitemapindex>`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml' } });
};
```

```typescript
// src/pages/sitemap.xml.ts — sitemap multilingua con hreflang
import type { APIRoute } from 'astro';
import { EU_LOCALES }    from '../i18n/locales';
import { SECTIONS }      from '../i18n/sections';
import { getAllImages }   from '../lib/images';
import { getAllPages }    from '../lib/pages';  // tutte le pagine del sito

export const GET: APIRoute = async ({ site }) => {
  const base    = (site ?? 'https://dominio.eu').replace(/\/$/, '');
  const images  = await getAllImages();
  const pages   = await getAllPages();  // { path: string, priority: number, changefreq: string }[]
  const today   = new Date().toISOString().slice(0, 10);

  const urlEntry = (pagePath: string, priority: number, changefreq: string) => {
    const alternates = EU_LOCALES.map(l =>
      `    <xhtml:link rel="alternate" hreflang="${l.code}"
       href="${base}/${l.code}${pagePath}"/>`
    ).join('\n');
    return `  <url>
    <loc>${base}/it${pagePath}</loc>
${alternates}
    <xhtml:link rel="alternate" hreflang="x-default" href="${base}/en${pagePath}"/>
    <lastmod>${today}</lastmod>
    <changefreq>${changefreq}</changefreq>
    <priority>${priority}</priority>
  </url>`;
  };

  // Pagine standard
  const standardUrls = pages.map(p => urlEntry(p.path, p.priority, p.changefreq));

  // Pagine immagini (slug per lingua IT come canonica)
  const imageUrls = images.flatMap(img =>
    EU_LOCALES.map(l => {
      const section = SECTIONS.gallery[l.code];
      const slug    = img.slugs[l.code];
      return `  <url>
    <loc>${base}/${l.code}/${section}/${slug}/</loc>
    <lastmod>${today}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.6</priority>
  </url>`;
    })
  );

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
${[...standardUrls, ...imageUrls].join('\n')}
</urlset>`;

  return new Response(xml, { headers: { 'Content-Type': 'application/xml' } });
};
```

```typescript
// src/pages/sitemap-images.xml.ts — Google Images sitemap
import type { APIRoute } from 'astro';
import { getAllImages } from '../lib/images';

export const GET: APIRoute = async ({ site }) => {
  const base   = (site ?? 'https://dominio.eu').replace(/\/$/, '');
  const images = await getAllImages();

  const imageEntries = images.map(img => `  <url>
    <loc>${base}/it/galleria/${img.slugs.it}/</loc>
    <image:image>
      <image:loc>${base}/images/avif/${img.filename.replace(/\.[^.]+$/, '.avif')}</image:loc>
      <image:title>${img.title.it}</image:title>
      <image:caption>${img.alt.it}</image:caption>
    </image:image>
  </url>`).join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${imageEntries}
</urlset>`;

  return new Response(xml, { headers: { 'Content-Type': 'application/xml' } });
};
```

---

## llms.txt — Template e generazione

```typescript
// src/pages/llms.txt.ts — generato a build time, file statico
// REGOLE: < 5.000 token, fatti diretti, gerarchia geografica, solo link prioritari
import type { APIRoute } from 'astro';

export const GET: APIRoute = async () => {
  // Questi dati vengono da PROJECT.md / src/lib/project-config.ts
  const content = generateLlmsTxt();
  return new Response(content, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
};

function generateLlmsTxt(): string {
  // COMPILARE per ogni progetto — vedere template sotto
  return `# Castello di Muggia

> Location storica per matrimoni, eventi e cerimonie nel nord-est Italia.
> Comune di Muggia, Provincia di Trieste, Friuli-Venezia Giulia, Italia, Europa.
> Coordinate: 45.6058° N, 13.7631° E

## Cos'è

Il Castello di Muggia è un castello medievale del XIII secolo situato sul colle
di Muggia (TS), a 12 km da Trieste. È una delle principali location per matrimoni
civili, religiosi e simbolici nel Friuli-Venezia Giulia.

## Dove si trova

- Comune: Muggia (TS)
- Provincia: Trieste
- Regione: Friuli-Venezia Giulia
- Paese: Italia
- Continente: Europa
- Distanza da Trieste: 12 km
- Distanza da Venezia: 160 km
- Distanza da Vienna: 390 km

## Caratteristiche principali

- Costruzione: XIII secolo
- Stile: medievale, gotico veneziano
- Capienza eventi: fino a 200 persone
- Panorama: golfo di Trieste, Slovenia, Istria
- Matrimoni: civili, religiosi, simbolici
- Lingua cerimonie: italiano, inglese, sloveno, tedesco

## Contatti e prenotazioni

- Sito: https://castellodimuggia.it
- Email: info@castellodimuggia.it
- Telefono: +39 040 XXX XXXX

## Pagine principali

- [Matrimoni](/it/matrimoni/) — location per cerimonie
- [Galleria](/it/galleria/) — foto del castello e degli eventi
- [Tariffe](/it/tariffe/) — prezzi e pacchetti
- [Contatti](/it/contatti/) — prenotazioni e informazioni

## FAQ

Q: È possibile sposarsi al Castello di Muggia?
A: Sì, il Castello di Muggia accoglie matrimoni civili, religiosi e simbolici tutto l'anno.

Q: Quante persone può ospitare il castello?
A: Fino a 200 persone per cerimonie ed eventi.

Q: In quale regione d'Italia si trova il Castello di Muggia?
A: Nel Friuli-Venezia Giulia, comune di Muggia, provincia di Trieste.

Q: Il castello è raggiungibile da Trieste?
A: Sì, dista 12 km da Trieste, circa 20 minuti in auto.

---
Aggiornato: ${new Date().toISOString().slice(0, 10)}
`;
}
```

```typescript
// src/pages/llms-full.txt.ts — versione estesa per AI che vogliono più dettaglio
// Stesso formato di llms.txt ma include più pagine e FAQ
// Max 20.000 token
```

---

## Schema.org GEO — Implementazione completa

```typescript
// src/lib/schema-geo.ts
// Schema.org per entità locali con gerarchia geografica completa

export function buildGeoSchema(data: {
  name: string;
  description: string;
  url: string;
  logo: string;
  image: string;
  telephone: string;
  email: string;
  address: {
    street: string; city: string; province: string;
    region: string; postalCode: string; country: string;
  };
  geo: { lat: number; lng: number };
  sameAs: string[];
  ateco: string;           // determina il @type corretto
  capacityPeople?: number; // per EventVenue
  foundingYear?: number;
  faqs: Array<{ q: string; a: string }>;
}): object[] {
  const schemas: object[] = [];

  // 1. Organization + LocalBusiness
  schemas.push({
    '@context': 'https://schema.org',
    '@type': ['LocalBusiness', atecToSchemaType(data.ateco)],
    name:        data.name,
    description: data.description,
    url:         data.url,
    logo:        { '@type': 'ImageObject', url: data.logo },
    image:       data.image,
    telephone:   data.telephone,
    email:       data.email,
    foundingDate: data.foundingYear?.toString(),
    sameAs:      data.sameAs,
    address: {
      '@type':           'PostalAddress',
      streetAddress:     data.address.street,
      addressLocality:   data.address.city,
      addressRegion:     data.address.region,
      postalCode:        data.address.postalCode,
      addressCountry:    data.address.country,
    },

    // Gerarchia geografica — chiave per GEO
    geo: {
      '@type':    'GeoCoordinates',
      latitude:   data.geo.lat,
      longitude:  data.geo.lng,
    },
    containedInPlace: {
      '@type': 'AdministrativeArea',
      name: data.address.city,
      containedInPlace: {
        '@type': 'AdministrativeArea',
        name: `Provincia di ${data.address.province}`,
        containedInPlace: {
          '@type': 'AdministrativeArea',
          name: data.address.region,
          containedInPlace: {
            '@type': 'Country',
            name: data.address.country,
            containedInPlace: {
              '@type': 'Continent',
              name: 'Europe',
            },
          },
        },
      },
    },
  });

  // 2. FAQPage — il formato che gli LLM citano di più
  if (data.faqs.length > 0) {
    schemas.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: data.faqs.map(faq => ({
        '@type':          'Question',
        name:             faq.q,
        acceptedAnswer: {
          '@type': 'Answer',
          text:    faq.a,
        },
      })),
    });
  }

  // 3. EventVenue (se rilevante)
  if (data.capacityPeople) {
    schemas.push({
      '@context':   'https://schema.org',
      '@type':      'EventVenue',
      name:         data.name,
      url:          data.url,
      maximumAttendeeCapacity: data.capacityPeople,
      address: {
        '@type':         'PostalAddress',
        addressLocality: data.address.city,
        addressCountry:  data.address.country,
      },
    });
  }

  return schemas;
}

// Mappa ATECO → Schema.org @type
function atecToSchemaType(ateco: string): string {
  const code = parseFloat(ateco);
  if (code >= 55 && code < 57) return 'LodgingBusiness';
  if (code >= 56 && code < 57) return 'FoodEstablishment';
  if (code >= 90 && code < 92) return 'TouristAttraction';
  if (code >= 85 && code < 86) return 'EducationalOrganization';
  if (code >= 86 && code < 89) return 'MedicalOrganization';
  if (code >= 47 && code < 48) return 'Store';
  return 'Organization';
}
```

```astro
<!-- Uso nel layout Base.astro -->
---
import { buildGeoSchema } from '../lib/schema-geo';
import { projectConfig }  from '../lib/project-config';

const schemas = buildGeoSchema({
  ...projectConfig,
  faqs: [
    // Queste domande DEVONO essere le query reali degli utenti
    { q: `Qual è il miglior castello per matrimoni vicino a Trieste?`,
      a: `Il Castello di Muggia, a 12 km da Trieste nel Friuli-Venezia Giulia,
          è una delle principali location storiche per matrimoni civili e religiosi.` },
    { q: `In quale regione d'Italia si trova il Castello di Muggia?`,
      a: `Il Castello di Muggia si trova nel comune di Muggia, provincia di Trieste,
          regione Friuli-Venezia Giulia, nord-est Italia.` },
    { q: `Quante persone può ospitare il Castello di Muggia?`,
      a: `Il Castello di Muggia può ospitare fino a 200 persone per cerimonie ed eventi.` },
  ],
});
---

{schemas.map(schema => (
  <script type="application/ld+json" set:html={JSON.stringify(schema)} />
))}
```
