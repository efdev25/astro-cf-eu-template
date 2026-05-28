#!/usr/bin/env bash
# setup/init.sh
#
# Script di inizializzazione ONE-SHOT.
# Crea tutte le risorse Cloudflare, il repo GitHub, imposta i secrets e deploya.
# Output: link live Cloudflare Workers + link repo GitHub.
#
# PREREQUISITI (installare prima di eseguire):
#   - pnpm         → https://pnpm.io/installation
#   - wrangler     → pnpm add -g wrangler && wrangler login
#   - gh           → https://cli.github.com && gh auth login
#
# USO:
#   bash setup/init.sh

set -euo pipefail

BOLD='\033[1m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'
RED='\033[0;31m'; CYAN='\033[0;36m'; RESET='\033[0m'

step()  { echo -e "\n${BOLD}${CYAN}▶ $1${RESET}"; }
ok()    { echo -e "  ${GREEN}✓${RESET} $1"; }
warn()  { echo -e "  ${YELLOW}⚠${RESET}  $1"; }
error() { echo -e "  ${RED}❌ $1${RESET}"; exit 1; }
ask()   { echo -e "\n${BOLD}$1${RESET}"; read -r -p "  → " "$2"; }

# ─── Verifica prerequisiti ───────────────────────────────────────────────────

step "Verifica prerequisiti"
command -v pnpm    >/dev/null 2>&1 || error "pnpm non trovato. Installa: curl -fsSL https://get.pnpm.io/install.sh | sh"
command -v wrangler>/dev/null 2>&1 || error "wrangler non trovato. Installa: pnpm add -g wrangler"
command -v gh      >/dev/null 2>&1 || error "gh CLI non trovato. Installa: https://cli.github.com"

gh auth status    >/dev/null 2>&1 || error "gh non autenticato. Esegui: gh auth login"
wrangler whoami   >/dev/null 2>&1 || error "wrangler non autenticato. Esegui: wrangler login"
ok "Tutti i prerequisiti presenti"

# ─── Raccolta informazioni progetto ─────────────────────────────────────────

echo -e "\n${BOLD}━━━ Configurazione progetto ━━━${RESET}"
echo "Rispondi alle domande seguenti. Potrai modificare tutto dopo."

ask "Nome progetto (slug, es: castello-di-muggia):" PROJECT_SLUG
ask "Dominio (es: castellodimuggia.it o dominio.eu):" DOMAIN
ask "Nome display (es: Castello di Muggia):" PROJECT_NAME
ask "GitHub org/username (es: mio-username o mia-org):" GH_OWNER
ask "Visibilità repo GitHub [public/private] (default: private):" GH_VISIBILITY
GH_VISIBILITY="${GH_VISIBILITY:-private}"

# Account ID Cloudflare (auto-detect)
CF_ACCOUNT_ID=$(wrangler whoami 2>/dev/null | grep -oP '(?<=Account ID: )\S+' || true)
if [ -z "$CF_ACCOUNT_ID" ]; then
  ask "Cloudflare Account ID (da dash.cloudflare.com → profilo):" CF_ACCOUNT_ID
else
  echo -e "\n  ${BOLD}Cloudflare Account ID rilevato:${RESET} $CF_ACCOUNT_ID"
fi

echo -e "\n${BOLD}━━━ Riepilogo ━━━${RESET}"
echo "  Progetto:    $PROJECT_NAME"
echo "  Slug:        $PROJECT_SLUG"
echo "  Dominio:     $DOMAIN"
echo "  GitHub:      github.com/$GH_OWNER/$PROJECT_SLUG"
echo "  Visibilità:  $GH_VISIBILITY"
echo "  CF Account:  $CF_ACCOUNT_ID"
echo ""
read -r -p "Confermi? [Y/n] " CONFIRM
[[ "${CONFIRM:-Y}" =~ ^[Yy]$ ]] || { echo "Annullato."; exit 0; }

# ─── Cloudflare — Risorse ────────────────────────────────────────────────────

step "Creazione risorse Cloudflare"

# D1 — produzione
echo "  Creando D1 database produzione..."
D1_PROD_OUTPUT=$(wrangler d1 create "${PROJECT_SLUG}-db" 2>&1)
D1_PROD_ID=$(echo "$D1_PROD_OUTPUT" | grep -oP '(?<=database_id = ")[^"]+' || \
             echo "$D1_PROD_OUTPUT" | grep -oP '(?<="database_id": ")[^"]+' || true)
[ -n "$D1_PROD_ID" ] && ok "D1 produzione: $D1_PROD_ID" || warn "D1 produzione già esistente o errore — verificare manualmente"

# D1 — staging
echo "  Creando D1 database staging..."
D1_STAGING_OUTPUT=$(wrangler d1 create "${PROJECT_SLUG}-db-staging" 2>&1)
D1_STAGING_ID=$(echo "$D1_STAGING_OUTPUT" | grep -oP '(?<=database_id = ")[^"]+' || \
                echo "$D1_STAGING_OUTPUT" | grep -oP '(?<="database_id": ")[^"]+' || true)
[ -n "$D1_STAGING_ID" ] && ok "D1 staging: $D1_STAGING_ID" || warn "D1 staging già esistente o errore"

# KV — produzione
echo "  Creando KV namespace..."
KV_OUTPUT=$(wrangler kv namespace create SESSIONS 2>&1)
KV_ID=$(echo "$KV_OUTPUT" | grep -oP '(?<=id = ")[^"]+' || echo "$KV_OUTPUT" | grep -oP '"id": "[^"]+"' | head -1 | grep -oP '(?<="id": ")[^"]+' || true)
[ -n "$KV_ID" ] && ok "KV: $KV_ID" || warn "KV già esistente o errore"

# KV — staging
KV_STAGING_OUTPUT=$(wrangler kv namespace create SESSIONS --env staging 2>&1)
KV_STAGING_ID=$(echo "$KV_STAGING_OUTPUT" | grep -oP '(?<=id = ")[^"]+' || true)
[ -n "$KV_STAGING_ID" ] && ok "KV staging: $KV_STAGING_ID" || warn "KV staging già esistente o errore"

# R2
echo "  Creando R2 bucket..."
wrangler r2 bucket create "${PROJECT_SLUG}-images" >/dev/null 2>&1 && ok "R2 bucket: ${PROJECT_SLUG}-images" || warn "R2 già esistente o errore"
wrangler r2 bucket create "${PROJECT_SLUG}-images-staging" >/dev/null 2>&1 && ok "R2 bucket staging" || warn "R2 staging già esistente"

# Queues
echo "  Creando Cloudflare Queues..."
wrangler queues create "${PROJECT_SLUG}-email-queue" >/dev/null 2>&1 && ok "Queue: email" || warn "Queue email già esistente"
wrangler queues create "${PROJECT_SLUG}-email-queue-staging" >/dev/null 2>&1 && ok "Queue: email staging" || warn "Queue email staging già esistente"

# ─── Aggiornamento wrangler.jsonc ────────────────────────────────────────────

step "Aggiornamento wrangler.jsonc"
TODAY=$(date +%Y-%m-%d)

cat > wrangler.jsonc << WRANGLER
{
  "\$schema": "./node_modules/wrangler/config-schema.json",
  "name": "${PROJECT_SLUG}",
  "main": "dist/server/index.js",
  "compatibility_date": "${TODAY}",
  "compatibility_flags": ["nodejs_compat"],

  "assets": { "directory": "./dist/client/" },

  "send_email": [
    { "name": "EMAIL", "allowed_sender_addresses": ["info@${DOMAIN}", "noreply@${DOMAIN}"] }
  ],

  "email": [{ "name": "EMAIL_ROUTER" }],

  "queues": {
    "producers": [{ "binding": "EMAIL_QUEUE", "queue": "${PROJECT_SLUG}-email-queue" }],
    "consumers": [{ "queue": "${PROJECT_SLUG}-email-queue", "max_batch_size": 10, "max_batch_timeout": 5, "max_retries": 3 }]
  },

  "d1_databases": [
    { "binding": "DB", "database_name": "${PROJECT_SLUG}-db", "database_id": "${D1_PROD_ID:-FILL_ME}" }
  ],

  "r2_buckets": [
    { "binding": "IMAGES", "bucket_name": "${PROJECT_SLUG}-images" }
  ],

  "kv_namespaces": [
    { "binding": "SESSIONS", "id": "${KV_ID:-FILL_ME}" }
  ],

  "vars": {
    "ENVIRONMENT": "production",
    "SITE_URL": "https://${DOMAIN}",
    "COMPANY_NAME": "${PROJECT_NAME}"
  },

  "env": {
    "staging": {
      "name": "${PROJECT_SLUG}-staging",
      "vars": { "ENVIRONMENT": "staging", "SITE_URL": "https://staging.${DOMAIN}", "COMPANY_NAME": "${PROJECT_NAME}" },
      "d1_databases": [
        { "binding": "DB", "database_name": "${PROJECT_SLUG}-db-staging", "database_id": "${D1_STAGING_ID:-FILL_ME}" }
      ],
      "kv_namespaces": [
        { "binding": "SESSIONS", "id": "${KV_STAGING_ID:-FILL_ME}" }
      ],
      "queues": {
        "producers": [{ "binding": "EMAIL_QUEUE", "queue": "${PROJECT_SLUG}-email-queue-staging" }]
      }
    }
  }
}
WRANGLER
ok "wrangler.jsonc aggiornato"

# ─── project-config.ts ───────────────────────────────────────────────────────

step "Creazione src/lib/project-config.ts"
cat > src/lib/project-config.ts << TSCONFIG
// src/lib/project-config.ts
// COMPILARE questo file con i dati reali del progetto.
// Viene generato da setup/init.sh e poi personalizzato dall'AI durante l'onboarding.

export const projectConfig = {
  name:        '${PROJECT_NAME}',
  slug:        '${PROJECT_SLUG}',
  domain:      '${DOMAIN}',
  siteUrl:     'https://${DOMAIN}',

  // Da compilare dopo l'onboarding (Fase 4 — PROJECT.md)
  description: '',                      // ← descrizione per meta e Schema.org
  ateco:       '',                      // ← codice ATECO
  cluster:     '' as const,             // ← ecommerce / hospitality / professional / ...

  legal: {
    companyName: '${PROJECT_NAME}',
    vat:         '',                    // ← P.IVA IT12345678901
    rea:         '',                    // ← REA MI-1234567
    address:     '',                    // ← Via Roma 1, 20100 Milano (MI)
    email:       'info@${DOMAIN}',
    pec:         '',                    // ← nome@pec.it
    phone:       '',                    // ← +39 02 1234567
    hasTerms:    false,                 // ← true se e-commerce o SaaS
    isEcommerce: false,
  },

  geo: {
    lat:      0,                        // ← coordinate decimali
    lng:      0,
    city:     '',                       // ← Comune
    province: '',                       // ← Sigla provincia
    region:   '',                       // ← Regione
    country:  'IT',
  },

  sameAs: [
    // 'https://www.wikidata.org/wiki/QXXXXXX',
    // 'https://it.wikipedia.org/wiki/...',
    // 'https://www.google.com/maps?cid=...',
  ],

  // Lingue attive per questo progetto (sottoinsieme delle 24 EU)
  // Le prime sono prioritarie — i contenuti vengono scritti prima in queste
  activeLangs: ['it', 'en'] as const,

  // FAQ per Schema.org e llms.txt
  // Domande che gli utenti pongono a Google e agli LLM
  faqs: [
    // { q: 'Domanda?', a: 'Risposta diretta con gerarchia geografica.' },
  ],
};

export type ProjectConfig = typeof projectConfig;
TSCONFIG
ok "src/lib/project-config.ts creato"

# ─── .env ────────────────────────────────────────────────────────────────────

cat > .env << ENV
# .env — variabili build-time Astro (NON segreti runtime)
# I segreti runtime vanno in: wrangler secret put NOME --env staging

# Turnstile — chiave di test (staging). In produzione: dashboard CF → Turnstile
PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA
SITE_URL=http://localhost:8787
ENV
ok ".env creato"

# ─── GitHub Repository ───────────────────────────────────────────────────────

step "Creazione repository GitHub"
git init -b main >/dev/null 2>&1 || true
git add -A
git commit -m "chore: initial scaffold from template" --quiet

gh repo create "${GH_OWNER}/${PROJECT_SLUG}" \
  --"${GH_VISIBILITY}" \
  --source=. \
  --push \
  --description "$(echo ${PROJECT_NAME}) — Astro + Cloudflare Workers" \
  2>/dev/null || warn "Repo già esistente — verificare su github.com/${GH_OWNER}/${PROJECT_SLUG}"

ok "Repository: https://github.com/${GH_OWNER}/${PROJECT_SLUG}"

# ─── GitHub Secrets ──────────────────────────────────────────────────────────

step "Configurazione GitHub Secrets"
CF_API_TOKEN=$(wrangler auth token 2>/dev/null || true)

if [ -n "$CF_API_TOKEN" ]; then
  gh secret set CLOUDFLARE_API_TOKEN  --body "$CF_API_TOKEN"  --repo "${GH_OWNER}/${PROJECT_SLUG}"
  gh secret set CLOUDFLARE_ACCOUNT_ID --body "$CF_ACCOUNT_ID" --repo "${GH_OWNER}/${PROJECT_SLUG}"
  ok "Secrets GitHub configurati"
else
  warn "Token CF non rilevato automaticamente."
  echo "  Crea manualmente su: dash.cloudflare.com → My Profile → API Tokens"
  echo "  Template: 'Edit Cloudflare Workers'"
  echo "  Poi esegui:"
  echo "    gh secret set CLOUDFLARE_API_TOKEN  --body 'IL_TOKEN'"
  echo "    gh secret set CLOUDFLARE_ACCOUNT_ID --body '${CF_ACCOUNT_ID}'"
fi

# ─── Install + Tipi + Build + Deploy staging ─────────────────────────────────

step "Installazione dipendenze"
pnpm install --frozen-lockfile 2>/dev/null || pnpm install
ok "Dipendenze installate"

step "Generazione tipi Cloudflare"
pnpm exec wrangler types
ok "Tipi generati"

step "Build"
pnpm build
ok "Build completato"

step "Deploy staging (primo deploy)"
STAGING_URL=$(pnpm exec wrangler deploy --env staging 2>&1 | grep -oP 'https://[^\s]+\.workers\.dev' | head -1 || true)
[ -n "$STAGING_URL" ] && ok "Staging live: $STAGING_URL" || warn "Deploy staging: verificare manualmente"

# ─── Applicazione migrazioni D1 ──────────────────────────────────────────────

if [ -d "drizzle" ] && ls drizzle/*.sql >/dev/null 2>&1; then
  step "Migrazioni D1 staging"
  pnpm exec wrangler d1 migrations apply "${PROJECT_SLUG}-db-staging" --remote --env staging
  ok "Migrazioni staging applicate"
fi

# ─── Riepilogo finale ─────────────────────────────────────────────────────────

echo ""
echo -e "${BOLD}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${RESET}"
echo -e "${BOLD}${GREEN}  Setup completato!${RESET}"
echo -e "${BOLD}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${RESET}"
echo ""
echo -e "  ${BOLD}Repository GitHub:${RESET}  https://github.com/${GH_OWNER}/${PROJECT_SLUG}"
[ -n "${STAGING_URL:-}" ] && echo -e "  ${BOLD}Staging live:${RESET}       $STAGING_URL"
echo ""
echo -e "${BOLD}Prossimi passi:${RESET}"
echo "  1. Compila src/lib/project-config.ts con i dati reali"
echo "  2. Aggiungi il contenuto del sito"
echo "  3. Per produzione: collega il dominio ${DOMAIN} su CF Dashboard"
echo "  4. Primo deploy produzione: git push origin main"
echo "  5. Dominio custom: CF Dashboard → Workers → ${PROJECT_SLUG} → Custom Domains"
echo ""
echo -e "${BOLD}Segreti da aggiungere manualmente (se non già fatto):${RESET}"
echo "  pnpm exec wrangler secret put TURNSTILE_SECRET_KEY --env staging"
echo "  pnpm exec wrangler secret put TURNSTILE_SECRET_KEY"
echo ""
