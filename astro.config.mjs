import { defineConfig } from 'astro/config';
import cloudflare     from '@astrojs/cloudflare';
import react          from '@astrojs/react';
import tailwindcss    from '@tailwindcss/vite';
import { EU_LOCALES } from './src/i18n/locales';
import { projectConfig } from './src/lib/project-config';

export default defineConfig({
  output: 'server',
  adapter: cloudflare({ imageService: 'cloudflare' }),
  integrations: [react()],
  vite: { plugins: [tailwindcss()] },
  site: projectConfig.siteUrl,
  i18n: {
    defaultLocale: projectConfig.activeLangs[0] ?? 'it',
    locales: EU_LOCALES.map(l => l.code),
    routing: { prefixDefaultLocale: true, strategy: 'pathname' },
  },
});
