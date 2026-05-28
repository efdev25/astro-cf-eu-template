#!/usr/bin/env node
/**
 * analyze-existing-site.mjs
 *
 * Scarica e analizza tutte le immagini di un sito esistente.
 * Le converte nel formato ottimale (AVIF + WebP), le rinomina in modo SEO-friendly
 * e genera un report con raccomandazioni.
 *
 * USO:
 *   node scripts/analyze-existing-site.mjs --url https://esempio.com
 *   node scripts/analyze-existing-site.mjs --url https://mio-sito.com --reference https://competitor.com
 *
 * OUTPUT:
 *   public/images/original/   → originali scaricati
 *   public/images/avif/       → versioni AVIF (formato primario 2026)
 *   public/images/webp/       → versioni WebP (fallback)
 *   scripts/output/image-report.md   → report leggibile
 *   scripts/output/image-report.json → dati strutturati
 *   scripts/output/image-slugs.json  → slug SEO in 24 lingue EU (se ANTHROPIC_API_KEY presente)
 *
 * REQUISITI:
 *   pnpm add -D sharp   (già in onlyBuiltDependencies nel package.json)
 *   ANTHROPIC_API_KEY   (opzionale, per generazione slug multilingua)
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join, extname, basename } from 'path';
import { parseArgs } from 'util';

// ─── Configurazione ───────────────────────────────────────────────────────────

const { values: args } = parseArgs({
  options: {
    url:       { type: 'string', short: 'u' },   // sito da analizzare
    reference: { type: 'string', short: 'r' },   // sito di riferimento/competitor
    output:    { type: 'string', short: 'o', default: 'scripts/output' },
    limit:     { type: 'string', short: 'l', default: '200' }, // max immagini
    'no-convert': { type: 'boolean', default: false }, // solo analisi, no conversione
  }
});

if (!args.url) {
  console.error('❌ Specifica un URL: --url https://esempio.com');
  process.exit(1);
}

// ─── Utility ─────────────────────────────────────────────────────────────────

function slugify(text) {
  return text
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 60);
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getImageType(width, height, fileSize) {
  const ratio = width / height;
  if (width >= 1200 && height >= 600) return 'hero';
  if (Math.abs(ratio - 1) < 0.1) return 'square';    // circa quadrata
  if (ratio > 1.7) return 'landscape';
  if (ratio < 0.6) return 'portrait';
  return 'standard';
}

function assessQuality(width, height, fileSize, format) {
  const pixels = width * height;
  const bytesPerPixel = fileSize / pixels;

  // AVIF/WebP esistenti: già ottimizzati
  if (['avif', 'webp'].includes(format)) return 'optimized';

  // Immagini troppo piccole: non vale tenerle
  if (width < 200 || height < 200) return 'too-small';

  // Immagini molto grandi non compresse
  if (bytesPerPixel > 3 && ['png', 'bmp', 'tiff'].includes(format)) return 'uncompressed';

  // JPEG con buona qualità
  if (format === 'jpeg' || format === 'jpg') {
    if (bytesPerPixel > 0.5) return 'good';
    if (bytesPerPixel > 0.1) return 'acceptable';
    return 'low-quality';
  }

  return 'acceptable';
}

function getRecommendation(assessment, width, height, isDecorative) {
  if (isDecorative) return 'skip';
  if (assessment === 'too-small') return 'replace';
  if (assessment === 'optimized') return 'keep';
  if (assessment === 'low-quality') return 'replace';
  if (width >= 400 && height >= 300) return 'optimize';
  return 'replace';
}

// ─── Crawling HTML ────────────────────────────────────────────────────────────

async function fetchHtml(url) {
  console.log(`\n🌐 Scarico HTML da ${url}...`);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; SiteAnalyzer/1.0; image-audit)',
        'Accept': 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } catch (err) {
    console.error(`⚠️  Impossibile scaricare ${url}: ${err.message}`);
    return null;
  }
}

function extractImageUrls(html, baseUrl) {
  const urls = new Set();
  const base = new URL(baseUrl);

  // <img src="..." srcset="...">
  const imgSrcRegex = /<img[^>]+src=["']([^"']+)["']/gi;
  const imgSrcsetRegex = /srcset=["']([^"']+)["']/gi;
  // CSS background-image: url(...)
  const bgRegex = /background-image:\s*url\(['"]?([^'")\s]+)['"]?\)/gi;
  // <picture><source srcset="...">
  const sourceRegex = /<source[^>]+srcset=["']([^"']+)["']/gi;
  // Open Graph og:image
  const ogRegex = /property=["']og:image["'][^>]+content=["']([^"']+)["']/gi;

  const resolve = (url) => {
    try {
      const resolved = new URL(url, base).href;
      // Salta pixel di tracking, icone tiny, data URI
      if (resolved.startsWith('data:')) return null;
      if (resolved.includes('pixel') || resolved.includes('beacon')) return null;
      return resolved;
    } catch { return null; }
  };

  for (const regex of [imgSrcRegex, bgRegex, sourceRegex, ogRegex]) {
    let match;
    while ((match = regex.exec(html)) !== null) {
      const url = resolve(match[1]);
      if (url) urls.add(url);
    }
  }

  // srcset contiene più URL separate da spazio/virgola
  let match;
  while ((match = imgSrcsetRegex.exec(html)) !== null) {
    match[1].split(',').forEach(part => {
      const u = resolve(part.trim().split(/\s+/)[0]);
      if (u) urls.add(u);
    });
  }

  return [...urls];
}

function extractAltTexts(html) {
  const alts = {};
  const regex = /<img[^>]+src=["']([^"']+)["'][^>]*alt=["']([^"']*)["']/gi;
  const regex2 = /<img[^>]+alt=["']([^"']*)["'][^>]*src=["']([^"']+)["']/gi;
  let match;
  while ((match = regex.exec(html)) !== null) {
    if (match[2]) alts[match[1]] = match[2];
  }
  while ((match = regex2.exec(html)) !== null) {
    if (match[1]) alts[match[2]] = match[1];
  }
  return alts;
}

// ─── Download immagini ────────────────────────────────────────────────────────

async function downloadImage(url, destPath) {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SiteAnalyzer/1.0)' },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return false;

    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length < 500) return false; // scarta file troppo piccoli

    writeFileSync(destPath, buffer);
    return true;
  } catch {
    return false;
  }
}

// ─── Analisi e conversione con Sharp ─────────────────────────────────────────

async function analyzeAndConvert(srcPath, avifDir, webpDir, baseName, convert) {
  let sharp;
  try {
    sharp = (await import('sharp')).default;
  } catch {
    console.warn('⚠️  sharp non installato. Esegui: pnpm add -D sharp');
    return null;
  }

  try {
    const img = sharp(srcPath);
    const meta = await img.metadata();
    const stats = await img.stats();
    const fileSize = readFileSync(srcPath).length;

    const format = meta.format ?? extname(srcPath).slice(1).toLowerCase();
    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    const hasAlpha = meta.hasAlpha ?? false;
    const assessment = assessQuality(width, height, fileSize, format);

    // Stima se è decorativa (troppo piccola o SVG)
    const isDecorative = width < 50 || height < 50 || format === 'svg';
    const recommendation = getRecommendation(assessment, width, height, isDecorative);

    // Calcola colore dominante (primo pixel significativo)
    const { dominant } = stats;
    const dominantColor = dominant
      ? `rgb(${Math.round(dominant.r)},${Math.round(dominant.g)},${Math.round(dominant.b)})`
      : null;

    let avifSize = null;
    let webpSize = null;
    let savingsPercent = null;

    if (convert && recommendation !== 'skip' && recommendation !== 'replace') {
      // Converti in AVIF
      const avifPath = join(avifDir, `${baseName}.avif`);
      const webpPath = join(webpDir, `${baseName}.webp`);

      // Dimensioni massime responsive: max 2400px lato lungo, mantieni proporzioni
      const maxDim = 2400;
      const resizeOpts = width > maxDim || height > maxDim
        ? { width: width > height ? maxDim : undefined, height: height >= width ? maxDim : undefined, fit: 'inside' }
        : {};

      try {
        const resized = img.clone().resize(resizeOpts);

        await resized.clone()
          .avif({ quality: 75, effort: 6 })  // effort 6 = buon bilanciamento velocità/qualità
          .toFile(avifPath);
        avifSize = readFileSync(avifPath).length;

        await resized.clone()
          .webp({ quality: 82, effort: 4 })
          .toFile(webpPath);
        webpSize = readFileSync(webpPath).length;

        const bestSize = Math.min(avifSize, webpSize);
        savingsPercent = Math.round((1 - bestSize / fileSize) * 100);
      } catch (convErr) {
        console.warn(`  ⚠️  Conversione fallita per ${baseName}: ${convErr.message}`);
      }
    }

    return {
      originalFormat: format,
      width, height,
      fileSize,
      avifSize,
      webpSize,
      savingsPercent,
      hasAlpha,
      isDecorative,
      assessment,
      recommendation,
      imageType: getImageType(width, height, fileSize),
      dominantColor,
    };
  } catch (err) {
    return null;
  }
}

// ─── Generazione slug con Claude ─────────────────────────────────────────────

async function generateSlugWithAI(imageName, altText, imageType) {
  if (!process.env.ANTHROPIC_API_KEY) return null;

  const context = altText
    ? `Alt text: "${altText}". Tipo: ${imageType}.`
    : `Nome file originale: "${imageName}". Tipo: ${imageType}.`;

  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 1000,
        system: `Sei un esperto SEO multilingua. Dato il contesto di un'immagine, crea slug URL
ottimizzati per le 24 lingue ufficiali EU. Gli slug devono essere: descrittivi (2-4 parole),
URL-safe (solo lettere minuscole, numeri, trattini), SEO-rilevanti, naturali nella lingua.
Rispondi SOLO con JSON: {"it":"...","en":"...","fr":"...","de":"...","es":"...","pt":"...",
"nl":"...","pl":"...","sv":"...","da":"...","fi":"...","el":"...","cs":"...","sk":"...",
"ro":"...","hu":"...","hr":"...","sl":"...","bg":"...","et":"...","lv":"...","lt":"...",
"mt":"...","ga":"..."}. Nessun testo aggiuntivo.`,
        messages: [{ role: 'user', content: context }],
      }),
    });
    const data = await res.json();
    const text = data.content?.[0]?.text ?? '{}';
    return JSON.parse(text.replace(/```json|```/g, '').trim());
  } catch {
    return null;
  }
}

// ─── Generazione report ───────────────────────────────────────────────────────

function generateReport(results, url, referenceUrl) {
  const byRec = {
    keep:     results.filter(r => r.analysis?.recommendation === 'keep'),
    optimize: results.filter(r => r.analysis?.recommendation === 'optimize'),
    replace:  results.filter(r => r.analysis?.recommendation === 'replace'),
    skip:     results.filter(r => r.analysis?.recommendation === 'skip'),
    failed:   results.filter(r => !r.analysis),
  };

  const totalOriginal = results.reduce((s, r) => s + (r.analysis?.fileSize ?? 0), 0);
  const totalOptimized = results.reduce((s, r) => s + (r.analysis?.avifSize ?? r.analysis?.fileSize ?? 0), 0);
  const savings = totalOriginal > 0
    ? Math.round((1 - totalOptimized / totalOriginal) * 100)
    : 0;

  const formatRec = (emoji, label, items) => {
    if (!items.length) return '';
    const rows = items.map(r => {
      const a = r.analysis;
      const size = a ? `${a.width}×${a.height} · ${formatBytes(a.fileSize)}` : 'N/D';
      const saving = a?.savingsPercent != null ? ` → -${a.savingsPercent}% con AVIF` : '';
      const alt = r.altText ? ` · alt: "${r.altText.slice(0, 40)}"` : ' · ⚠️ nessun alt';
      return `  - \`${r.name}\` (${size}${saving}${alt})`;
    }).join('\n');
    return `\n${emoji} **${label}** (${items.length})\n${rows}\n`;
  };

  return `# Report Analisi Immagini
**Fonte:** ${url}${referenceUrl ? `\n**Riferimento:** ${referenceUrl}` : ''}
**Data:** ${new Date().toISOString().slice(0, 10)}
**Immagini trovate:** ${results.length}

## Riepilogo

| Stato | Conteggio |
|-------|-----------|
| ✅ Tenere | ${byRec.keep.length} |
| ⚡ Ottimizzare | ${byRec.optimize.length} |
| 🔄 Sostituire | ${byRec.replace.length} |
| 🚫 Scartare | ${byRec.skip.length} |
| ❓ Errore analisi | ${byRec.failed.length} |

**Peso totale originale:** ${formatBytes(totalOriginal)}
**Peso dopo ottimizzazione:** ${formatBytes(totalOptimized)}
**Risparmio:** ${savings}% — da ${formatBytes(totalOriginal)} a ${formatBytes(totalOptimized)}

## Dettaglio
${formatRec('✅', 'DA TENERE — buona qualità, già in uso', byRec.keep)}
${formatRec('⚡', 'DA OTTIMIZZARE — convertite in AVIF+WebP', byRec.optimize)}
${formatRec('🔄', 'DA SOSTITUIRE — qualità insufficiente o troppo piccole', byRec.replace)}
${formatRec('🚫', 'SCARTATE — decorative, icone, tracking pixel', byRec.skip)}

## Osservazioni SEO

${byRec.keep.concat(byRec.optimize).filter(r => !r.altText).length} immagini da tenere/ottimizzare **mancano di alt text** — aggiungere prima del lancio.

## File pronti per il progetto

Le immagini ottimizzate si trovano in:
- \`public/images/avif/\` — formato primario (AVIF)
- \`public/images/webp/\` — fallback (WebP)
- \`public/images/original/\` — originali (backup)

Per usarle nei componenti Astro con \`<Picture>\`:
\`\`\`astro
<picture>
  <source srcset="/images/avif/nome-immagine.avif" type="image/avif" />
  <source srcset="/images/webp/nome-immagine.webp" type="image/webp" />
  <img src="/images/webp/nome-immagine.webp" alt="[alt in lingua corrente]" />
</picture>
\`\`\`

## Prossimi passi

1. Rivedi le immagini in "DA SOSTITUIRE" — servono foto originali?
2. Conferma gli slug SEO multilingua in \`scripts/output/image-slugs.json\`
3. Aggiungi alt text mancanti nella struttura \`SiteImage\` (\`src/lib/images.ts\`)
`;
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const targetUrl = args.url;
  const referenceUrl = args.reference;
  const outputDir = args.output;
  const limit = parseInt(args.limit, 10);
  const convert = !args['no-convert'];

  // Setup directory
  const dirs = {
    original: 'public/images/original',
    avif:     'public/images/avif',
    webp:     'public/images/webp',
    output:   outputDir,
  };
  Object.values(dirs).forEach(d => mkdirSync(d, { recursive: true }));

  console.log(`\n🔍 Analisi immagini per: ${targetUrl}`);
  if (referenceUrl) console.log(`   Riferimento: ${referenceUrl}`);
  console.log(`   Conversione AVIF+WebP: ${convert ? 'sì' : 'no (solo analisi)'}`);

  // Raccolta URL immagini
  const allImageUrls = new Map(); // url → { altText }
  const altTexts = {};

  for (const url of [targetUrl, referenceUrl].filter(Boolean)) {
    const html = await fetchHtml(url);
    if (!html) continue;
    const alts = extractAltTexts(html);
    Object.assign(altTexts, alts);
    extractImageUrls(html, url).forEach(imgUrl => {
      allImageUrls.set(imgUrl, { altText: alts[imgUrl] ?? null });
    });
  }

  const imageUrls = [...allImageUrls.entries()].slice(0, limit);
  console.log(`\n📦 Trovate ${allImageUrls.size} immagini. Processo le prime ${imageUrls.length}...\n`);

  // Download e analisi
  const results = [];
  const slugsMap = {};
  let processed = 0;

  for (const [url, { altText }] of imageUrls) {
    processed++;
    process.stdout.write(`\r  [${processed}/${imageUrls.length}] elaborazione...`);

    // Nome file basato sull'URL
    const urlPath = new URL(url).pathname;
    const ext = extname(urlPath) || '.jpg';
    const originalName = basename(urlPath, ext) || `image-${processed}`;
    const safeName = slugify(originalName) || `image-${processed}`;
    const destPath = join(dirs.original, `${safeName}${ext}`);

    const downloaded = await downloadImage(url, destPath);
    if (!downloaded) continue;

    const analysis = await analyzeAndConvert(
      destPath, dirs.avif, dirs.webp, safeName, convert
    );

    const result = {
      url, name: safeName, originalName, altText, analysis,
    };
    results.push(result);

    // Genera slug AI per immagini valide
    if (analysis?.recommendation !== 'skip' && analysis?.recommendation !== 'replace') {
      const slugs = await generateSlugWithAI(originalName, altText, analysis?.imageType);
      if (slugs) slugsMap[safeName] = { altText, imageType: analysis?.imageType, slugs };

      // Rate limiting gentile per l'API
      if (slugs) await new Promise(r => setTimeout(r, 300));
    }
  }

  process.stdout.write('\r' + ' '.repeat(60) + '\r');

  // Genera output
  const report = generateReport(results, targetUrl, referenceUrl);
  writeFileSync(join(outputDir, 'image-report.md'), report);
  writeFileSync(join(outputDir, 'image-report.json'), JSON.stringify(results, null, 2));
  writeFileSync(join(outputDir, 'image-slugs.json'), JSON.stringify(slugsMap, null, 2));

  // Riepilogo finale
  const keep     = results.filter(r => r.analysis?.recommendation === 'keep').length;
  const optimize = results.filter(r => r.analysis?.recommendation === 'optimize').length;
  const replace  = results.filter(r => r.analysis?.recommendation === 'replace').length;
  const skip     = results.filter(r => r.analysis?.recommendation === 'skip').length;
  const totalOrig = results.reduce((s, r) => s + (r.analysis?.fileSize ?? 0), 0);
  const totalOpt  = results.reduce((s, r) => s + (r.analysis?.avifSize ?? r.analysis?.fileSize ?? 0), 0);
  const savings   = totalOrig > 0 ? Math.round((1 - totalOpt / totalOrig) * 100) : 0;

  console.log(`\n✅ ${keep} da tenere`);
  console.log(`⚡ ${optimize} da ottimizzare`);
  console.log(`🔄 ${replace} da sostituire`);
  console.log(`🚫 ${skip} scartate`);
  console.log(`\n📊 Peso: ${formatBytes(totalOrig)} → ${formatBytes(totalOpt)} (-${savings}%)`);
  console.log(`\n📄 Report: ${join(outputDir, 'image-report.md')}`);
  if (Object.keys(slugsMap).length > 0) {
    console.log(`🌍 Slug multilingua: ${join(outputDir, 'image-slugs.json')} (${Object.keys(slugsMap).length} immagini)`);
  } else if (!process.env.ANTHROPIC_API_KEY) {
    console.log(`💡 Per slug SEO in 24 lingue: aggiungi ANTHROPIC_API_KEY e riesegui`);
  }
}

main().catch(err => {
  console.error('\n❌', err.message);
  process.exit(1);
});
