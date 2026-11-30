import type { HtmlTagDescriptor, Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** Where the site is published. Link previews need absolute URLs; change this with the domain. */
const SITE_URL = 'https://marcobarb00.github.io/Instrumentarium/';

// Every page is its own HTML entry. Add new instrument pages here.
const pages: Record<string, string> = {
  main: 'index.html',
  quadrant: 'quadrant/index.html',
  astrolabe: 'astrolabe/index.html',
  sextant: 'sextant/index.html',
  armillary: 'armillary/index.html',
  'cross-staff': 'cross-staff/index.html',
};

/** Description of each page's preview image (public/og/<page>.png, made by scripts/og-images.mjs). */
const PREVIEW_ALT: Record<string, string> = {
  home: 'Line drawings of the five instruments under the title Instrumentarium',
  quadrant: 'A brass quadrant on its post under the night sky',
  astrolabe: 'A brass astrolabe hanging from its stand under the night sky',
  sextant: 'A sextant on a ship’s deck under the night sky',
  armillary: 'Ptolemy’s armillary, a set of brass rings, against the night sky',
  'cross-staff': 'A cross-staff seen from behind the observer’s eye, pointed at the stars',
};

const escapeAttr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/**
 * Adds Open Graph and Twitter card tags to every page, from the page's own <title> and
 * description, so links shared on social media and in chats show a preview card.
 */
function linkPreviews(): Plugin {
  return {
    name: 'link-previews',
    transformIndexHtml(html, ctx) {
      const dir = ctx.path.replace(/^\//, '').replace(/index\.html$/, '');
      const id = dir.replace(/\/$/, '') || 'home';
      const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? 'Instrumentarium';
      const description = /<meta name="description" content="([^"]*)">/.exec(html)?.[1] ?? '';
      const tag = (name: string, attrs: Record<string, string>): HtmlTagDescriptor =>
        ({ tag: name, injectTo: 'head', attrs: Object.fromEntries(Object.entries(attrs).map(([k, v]) => [k, escapeAttr(v)])) });
      const meta = (attr: string, key: string, content: string) => tag('meta', { [attr]: key, content });
      return [
        tag('link', { rel: 'canonical', href: SITE_URL + dir }),
        meta('property', 'og:type', 'website'),
        meta('property', 'og:site_name', 'Instrumentarium'),
        meta('property', 'og:title', title),
        meta('property', 'og:description', description),
        meta('property', 'og:url', SITE_URL + dir),
        meta('property', 'og:image', `${SITE_URL}og/${id}.png`),
        meta('property', 'og:image:width', '1200'),
        meta('property', 'og:image:height', '630'),
        meta('property', 'og:image:alt', PREVIEW_ALT[id] ?? title),
        meta('name', 'twitter:card', 'summary_large_image'),
      ];
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [linkPreviews()],
  build: {
    target: 'es2022',
    // Three.js alone is ~500 kB minified; it is one cached chunk shared by every page.
    chunkSizeWarningLimit: 800,
    rollupOptions: { input: pages },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
