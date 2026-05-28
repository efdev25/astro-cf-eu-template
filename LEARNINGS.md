# LEARNINGS.md

> **Per l'AI:** leggi questo file dopo ARCHITECTURE.md e prima di iniziare qualsiasi task.
> Contiene regole derivate da errori reali commessi su progetti reali.
> Non sono preferenze — sono correzioni a comportamenti sbagliati verificati.
> Ogni regola ha una causa root documentata. Non aggirarle.

---

## Regole di comportamento AI — Universali

Queste regole si applicano a ogni progetto, indipendentemente dallo stack.

### Completamento task

**Regola:** "Fatto" significa risultato verificato, non azione eseguita.

| Trigger | Comportamento sbagliato | Comportamento corretto |
|---------|------------------------|------------------------|
| "Fai tu" / "Implementa" | Eseguire i passi e dichiarare completato | Eseguire + verificare il risultato finale funzionante |
| Push/PR/merge | Dichiarare deploy completato dopo il push | Verificare `gh run list` → workflow verde → smoke test |
| Fix di un bug | Applicare la patch e chiudere | Applicare → committare → pushare → CI verde → verificare |
| Modifiche locali | Lasciare uncommittate assumendo che l'utente le veda | Ogni fix va chiuso: commit + push + verifica |

**Regola:** Mai dichiarare una fase completata se la CI è rossa.
Se la CI fallisce, la fase non è completata — indipendentemente da cosa è stato fatto.

---

### Contesto di sessione

**Regola:** Non inferire il progetto attivo da file residui o sessioni precedenti.

Leggere solo ciò che l'utente chiede nella sessione corrente.
File in cartelle `brain/`, `context/`, `tmp/` possono contenere output di progetti diversi.
Se non è chiaro quale progetto è attivo, chiedere esplicitamente.

**Regola:** `move_agent_to_root` (o equivalente) va eseguito come primo passo,
non dopo aver già editato file dalla directory sbagliata.

---

### Comandi e shell

**Regola:** Controllare sempre l'exit code. Se un comando non dà output chiaro o
resta in attesa di input, abortire e correggere — non assumere successo.

**Regola:** In CI usare solo comandi non interattivi.
Prima di aggiungere uno script alla pipeline, leggere `package.json` e verificare
che la dipendenza sia in `devDependencies`. Se manca → installarla o usare alternativa.

---

### Git e autenticazione

**Regola:** Prima di qualsiasi push, verificare che git sia configurato per HTTPS:
```bash
gh auth status          # verifica autenticazione GitHub
gh auth setup-git       # configura git per usare gh come credential helper
```

**Regola:** Mai mergiare con CI rossa, salvo richiesta esplicita e documentata dell'utente.

---

## Regole tecniche — Stack Astro + Cloudflare Workers

Queste regole derivano da bug specifici verificati in produzione o CI.

### CI/CD — ordine obbligatorio dei comandi

```bash
# ORDINE CORRETTO per CI con Astro + Cloudflare Workers
wrangler types      # 1. genera tipi dai binding CF
astro sync          # 2. genera .astro/types.d.ts (necessario per tsc)
tsc --noEmit        # 3. type check (dipende da astro sync)
astro build         # 4. build finale
```

**Perché:** `tsc` senza `astro sync` fallisce su tipi `astro:middleware`, `ImportMeta.env`
e middleware types perché `.astro/types.d.ts` non esiste ancora.
In locale questi file esistono già da sessioni precedenti — in CI no.

**Regola:** Se `pnpm check` viene usato in CI, verificare che `@astrojs/check`
sia in `devDependencies`. Se non c'è → usare la sequenza manuale sopra.

---

### TypeScript e scripts/

**Regola:** La cartella `scripts/` va esclusa dal `tsconfig.json` principale oppure
va aggiunto `@types/node` se inclusa.

```jsonc
// tsconfig.json — se scripts/ non usa Node.js types
{ "exclude": ["scripts/**"] }

// oppure se scripts/ li usa
// devDependencies: { "@types/node": "..." }
```

**Perché:** Script Node.js in `scripts/` usano `node:fs`, `process`, ecc.
Se inclusi nel tsconfig senza `@types/node`, CI fallisce con errori sui global Node.js.

---

### i18n — slug localizzati negli header HTTP

**Regola:** Gli header HTTP accettano solo ASCII (ByteString).
Path con caratteri Unicode (sloveno `/sl/trgovina/`, greco `/el/ekthesi/`) crashano
se passati direttamente negli header `Link` o `Location`.

```typescript
// SBAGLIATO — crash su slug non-ASCII
response.headers.set('Link', `<${localizedPath}>; rel="alternate"`);

// CORRETTO — sempre encodare
const safe = new URL(localizedPath, siteUrl).href; // URL encode automatico
response.headers.set('Link', `<${safe}>; rel="alternate"`);
```

---

### Language switcher — pattern corretto

**Regola:** Per dropdown di navigazione con link a URL diversi, non usare `<details>`.
`<details>` si chiude prima che il click sul link venga processato.

```astro
<!-- SBAGLIATO — <details> chiude prima del click -->
<details><summary>IT</summary>
  <a href="/en/">EN</a>
</details>

<!-- CORRETTO — <select> con navigazione esplicita -->
<select onchange="location.href = this.value">
  <option value="/it/">IT</option>
  <option value="/en/">EN</option>
</select>

<!-- OPPURE — dropdown custom con gestione click esplicita in JS -->
```

---

### Segreti Cloudflare in CI

**Regola:** Dopo ogni merge su main, verificare due cose separate:
1. GitHub Actions workflow → verde (`gh run list`)
2. Segreti Cloudflare presenti su GitHub (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`)

I workflow possono essere verdi anche senza che il deploy CF funzioni, se il job di deploy
non è ancora stato raggiunto o se i secret mancano senza far fallire esplicitamente il job.

---

### Script di validazione e chiavi UI

**Regola:** Ogni script che valida chiavi UI (`validate-i18n.ts` o simili) va aggiornato
ogni volta che si aggiunge o rimuove una chiave dal tipo `UiStrings`.
Eseguire `tsc` dopo ogni modifica alle chiavi per verificare la coerenza.

---

## Checklist pre-completamento — obbligatoria

Prima di dichiarare qualsiasi task "completato", verificare nell'ordine:

```
[ ] gh auth status → autenticato
[ ] Tutti i fix committati e pushati (niente di uncommitted)
[ ] CI: wrangler types → astro sync → tsc → build (in quest'ordine)
[ ] gh run list → workflow verde su GitHub (non solo locale)
[ ] Secret Cloudflare presenti: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID
[ ] Smoke test sul URL di staging/produzione dopo deploy
[ ] Nessuna modifica locale non committata
```

---

## Postmortem — Castello di Muggia

**Data:** 2025  
**Progetto:** castellodimuggia.it — sito multilingua Astro + Cloudflare Workers  
**Stato al momento della retrospettiva:** PR #1 mergiata, CI rotta, deploy non verificato

### Root cause principale

CI dichiarata OK senza essere mai stata testata. Il flusso completo
(push → workflow → verde) non è stato verificato prima di dichiarare completato.

### Errori e regole derivate

| Errore | Regola aggiunta |
|--------|-----------------|
| CI dichiarata OK senza test | → Checklist pre-completamento, punto CI |
| `tsc` senza `astro sync` in CI | → Regola ordine comandi CI |
| Merge con CI rossa | → Regola: mai mergiare con CI rossa |
| Fix locali non committati | → Regola: ogni fix va chiuso con commit+push |
| Contesto progetto sbagliato (Duino vs Muggia) | → Regola: non inferire progetto da file residui |
| Push fallito per auth git | → Regola: `gh auth setup-git` prima di push |
| `<details>` per language switcher | → Regola: usare `<select>` o click esplicito |
| ByteString / Unicode negli header | → Regola: encodare sempre i path negli header |
| Chiave `newsletter` rimossa ma in `validate-i18n.ts` | → Regola: aggiornare script dopo ogni cambio chiavi UI |
| `scripts/` in tsconfig senza `@types/node` | → Regola: escludere scripts/ o aggiungere @types/node |

### Stato pendente (da risolvere)

- [ ] Committare e pushare: `.github/workflows/deploy.yml`, `scripts/validate-i18n.ts`, `tsconfig.json`
- [ ] Verificare CI verde dopo il push
- [ ] Verificare deploy CF riuscito (secret configurati?)
- [ ] Smoke test su castellodimuggia.it

---

## Template postmortem — Nuovo progetto

Da compilare dopo ogni progetto o ogni incidente significativo.

```markdown
## Postmortem — [Nome progetto]

**Data:** YYYY-MM-DD
**Progetto:** [URL / descrizione]
**Stato al momento della retrospettiva:** [cosa funziona, cosa no]

### Root cause principale

[La causa fondamentale dell'errore principale]

### Errori e regole derivate

| Errore | Regola aggiunta |
|--------|-----------------|
| [errore] | → [regola] |

### Stato pendente

- [ ] [task non completato]
```

---

*Ultima modifica: 2025 — aggiunto postmortem Castello di Muggia*  
*Aggiorna dopo ogni retrospettiva di progetto.*
