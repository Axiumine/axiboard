// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The renderer's build (R24): Vite multi-page, run by scripts/build-renderer.mjs
// (npm run bundle). Every window's page, src/renderer/<page>.html, becomes
// out/renderer/<page>.html, where the main process opens it with loadFile (so a
// page's origin, and its localStorage, are those of the file:// URL as before).
//
// - A page has ONE module script, its islands entry (src/renderer/islands/<page>.tsx),
//   built to out/renderer/islands-<page>.js with React, xterm, CodeMirror,
//   DOMPurify, marked and the JSONC parser inside; what they share, and what an
//   entry loads with import() (the editor's languages and add-ons), goes to
//   out/renderer/chunks/. One copy of every module for the whole build: the
//   editor's @codemirror/state is one instance (scripts/editor-chunks.mjs checks it).
// - The pages' other tags stay what they were: their stylesheets, theme-boot.js
//   (the blocking head script) and the scripts built apart (pptx-preview-bundle.js,
//   project-icon.js) are left as written (classicTags below) and their files are
//   copied or built beside the pages, under the same names (style.css …:
//   scripts/apply-theme.ps1 edits out/renderer/style.css inside the asar).
// - The styles, pictures and data of src/renderer/legacy (and xterm's style, now
//   that xterm is bundled) are copied as they are, the links into node_modules
//   one level deeper (the CSS writes them for a file one folder below the app folder;
//   out/renderer is two folders below it):
//   material-icon-theme and @fontsource* stay runtime dependencies, loaded from
//   node_modules by URL, in development and inside the asar alike.
// - What every output has inside goes to build/licenses/meta/renderer.json
//   (scripts/vite-license-meta.mjs), for the notices.
//
// `npm run dev:renderer` serves the pages with hot reload, for a look in a
// browser (opt-in; no window.api there; never used to verify a change).
import { defineConfig, type Plugin } from 'vite';
import * as fs from 'node:fs';
import * as path from 'node:path';
import licenseMeta from './scripts/vite-license-meta.mjs';
import { SHARED_MODULES } from './scripts/editor-chunks.mjs';

const APP_DIR = import.meta.dirname;
const ROOT = path.join(APP_DIR, 'src/renderer');
const LEGACY_DIR = path.join(ROOT, 'legacy');
const OUT_DIR = path.join(APP_DIR, 'out/renderer');
const META_FILE = path.join(APP_DIR, 'build/licenses/meta/renderer.json');

/** The windows' pages: src/renderer/<page>.html. */
export const PAGES = ['index', 'file-window', 'commands', 'prompt-improver', 'stats', 'task-manager', 'notifications', 'web-window', 'annotations', 'listening', 'voice', 'screen-control', 'pptx-preview', 'document-pdf', 'document-word', 'project-icon'] as const;

/** The copy's own text: the CSS links into node_modules as for a file one folder below the app folder (`../node_modules/`); out/renderer is two folders below it. */
export function relink(text: string): string {
  return text.split('../node_modules/').join('../../node_modules/');
}

/**
 * The files copied beside the pages, output → source: src/renderer/legacy's
 * styles, pictures and data (since R23h it holds only CSS and images; a script,
 * a page or a .d.ts that finds its way there is not copied), and xterm's
 * stylesheet (index.html links it as xterm.css).
 */
export function staticFiles(): Record<string, string> {
  const files: Record<string, string> = {};
  const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));
  for (const src of walk(LEGACY_DIR)) {
    if (/\.(js|html)$/.test(src) || src.endsWith('.d.ts')) continue;
    files[path.join(OUT_DIR, path.relative(LEGACY_DIR, src))] = src;
  }
  files[path.join(OUT_DIR, 'xterm.css')] = path.join(APP_DIR, 'node_modules/@xterm/xterm/css/xterm.css');
  // The Generative UI's components (genui/styles.ts links it the first time one is shown).
  files[path.join(OUT_DIR, 'openui.css')] = path.join(APP_DIR, 'node_modules/@openuidev/react-ui/dist/styles/index.css');
  return files;
}

/** Copy staticFiles() into out/renderer, the text ones relinked. */
function copyStatic(): Plugin {
  return {
    name: 'copy-static',
    apply: 'build',
    writeBundle() {
      for (const [dest, src] of Object.entries(staticFiles())) {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        if (src.endsWith('.css')) fs.writeFileSync(dest, relink(fs.readFileSync(src, 'utf8')));
        else fs.copyFileSync(src, dest);
      }
    },
  };
}

/**
 * The pages' tags that are not their module entry stay as written: their
 * stylesheets, and the classic scripts (theme-boot.js, the bundles built
 * apart). Vite would otherwise bundle the stylesheets of a page into one file
 * of its own, and warn about every classic script. (`vite-ignore`, which Vite
 * removes from the output.)
 */
function classicTags(): Plugin {
  return {
    name: 'classic-tags',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return html.replace(/<link\b(?![^>]*\bvite-ignore\b)([^>]*\brel="stylesheet"[^>]*)>/g, '<link$1 vite-ignore>').replace(/<script\b(?![^>]*\btype="module")(?![^>]*\bvite-ignore\b)([^>]*\bsrc="[^"]*"[^>]*)>/g, '<script$1 vite-ignore>');
      },
    },
  };
}

/**
 * The shared modules that name a file under node_modules relative to the page
 * (shared's file-icons.ts: the icons' folder), relinked as the copies
 * are.
 */
function relinkSharedPaths(): Plugin {
  return {
    name: 'relink-shared-paths',
    transform(code, id) {
      if (!/[\\/]shared[\\/]src[\\/][\w-]+\.ts$/.test(id) || !code.includes('../node_modules/')) return null;
      return { code: relink(code), map: null };
    },
  };
}

/** In the dev server only: node_modules by URL, and what the build makes apart (theme-boot.js …) from out/renderer. */
function devFiles(): Plugin {
  return {
    name: 'dev-files',
    apply: 'serve',
    configureServer(server) {
      const types: Record<string, string> = { '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
      server.middlewares.use((req, res, next) => {
        const url = decodeURIComponent((req.url || '').split('?', 1).join(''));
        let file: string | null = null;
        if (url.startsWith('/node_modules/')) file = path.join(APP_DIR, url);
        else if (!fs.existsSync(path.join(ROOT, url))) file = path.join(OUT_DIR, url);
        if (file && file.startsWith(APP_DIR + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
          res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
          res.end(fs.readFileSync(file));
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  root: ROOT,
  base: './',
  publicDir: false,
  cacheDir: path.join(APP_DIR, 'node_modules/.vite-renderer'),
  logLevel: 'warn',
  oxc: { jsx: { runtime: 'automatic' } },
  // The editor's shared packages from the app's own node_modules, wherever they are imported from: an add-on's
  // dependency with a copy of its own (@codemirror/lsp-client's marked) gets the editor's, as the add-ons' esbuild
  // bundles did until R24 (scripts/editor-chunks.mjs).
  resolve: { dedupe: SHARED_MODULES },
  plugins: [
    classicTags(),
    relinkSharedPaths(),
    copyStatic(),
    devFiles(),
    licenseMeta({
      appDir: APP_DIR,
      outDir: OUT_DIR,
      metaFile: META_FILE,
      copied: staticFiles,
    }),
  ],
  build: {
    outDir: OUT_DIR,
    emptyOutDir: true,
    // Electron 41's Chromium.
    target: 'chrome146',
    modulePreload: { polyfill: false },
    assetsInlineLimit: 0,
    sourcemap: true,
    reportCompressedSize: false,
    chunkSizeWarningLimit: 8192,
    rolldownOptions: {
      // "use client" at the top of the Generative UI's packages (Radix, OpenUI): meaningless in a bundle, one warning each.
      onLog(level, message, tell) {
        if (message.code === 'MODULE_LEVEL_DIRECTIVE' && /[\\/]node_modules[\\/]/.test(message.id ?? '')) return;
        tell(level, message);
      },
      input: Object.fromEntries(PAGES.map((page) => [page, path.join(ROOT, `${page}.html`)])),
      output: {
        entryFileNames: 'islands-[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: '[name][extname]',
        // The Generative UI's Icon component (src/renderer/genui, @openuidev/react-ui) loads a lucide icon by its
        // name with import(), from lucide-react's map of every icon: one chunk of ~1,700 files otherwise.
        // Together they are one chunk, loaded when the first icon is drawn.
        codeSplitting: { groups: [{ name: 'lucide-icons', includeDependenciesRecursively: false, test: /node_modules[\\/]lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/]/ }] },
      },
    },
  },
});
