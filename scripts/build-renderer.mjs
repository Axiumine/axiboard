// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The windows' files, in out/renderer: what the pages load, next to each other
// the way the main process opens them (loadFile out/renderer/<page>.html).
//
//   node scripts/build-renderer.mjs
//
// 1. Vite (vite.config.mts): every page, src/renderer/<page>.html, with its one
//    module script, its islands entry (src/renderer/islands/<page>.tsx), built
//    to out/renderer/islands-<page>.js with React, xterm, the editor, DOMPurify,
//    marked and the JSONC parser inside, what the entries share in
//    out/renderer/chunks/; the styles, pictures and data of src/renderer/legacy
//    copied beside the pages under their own names. Its metafile:
//    build/licenses/meta/renderer.json (scripts/vite-license-meta.mjs). The
//    editor's add-ons are chunks of their own, loaded with import(), that share
//    one copy of CodeMirror with the editor: scripts/editor-chunks.mjs checks
//    it on the metafile, and the build fails otherwise.
//
// 2. The classic scripts built apart, which Vite leaves as the pages name them:
//    the theme, src/renderer/theme/boot.ts as out/renderer/theme-boot.js, the
//    blocking script every page's <head> runs before its first paint (the app
//    theme, the accent and the fonts; esbuild IIFE), and project-icon.js
//    (project-icon.html), src/common/project-icon.ts with its types stripped.
//    npm run bundle then builds the PowerPoint preview (bundle:pptx) beside
//    them.
import { build, transformSync } from 'esbuild';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { editorChunkProblems } from './editor-chunks.mjs';

const APP_DIR = path.resolve(import.meta.dirname, '..');
const COMMON_DIR = path.join(APP_DIR, 'src/common');
const OUT_DIR = path.join(APP_DIR, 'out/renderer');
const META_DIR = path.join(APP_DIR, 'build/licenses/meta');

const posix = (/** @type {string} */ p) => p.split(path.sep).join('/');
const rel = (/** @type {string} */ p) => posix(path.relative(APP_DIR, p));

/**
 * The copy's own text: the CSS links into node_modules as for a file one folder below the app folder (`../node_modules/`); out/renderer is two folders below it.
 * @param {string} text
 */
export function relink(text) {
  return text.split('../node_modules/').join('../../node_modules/');
}

/**
 * The page copy of a src/common module written in TypeScript: the same classic
 * script (its own IIFE that sets the page's globals), types stripped and
 * nothing else, as out/renderer/<name>.js.
 * @param {string} source
 * @param {string} sourcefile
 */
export function commonPageScript(source, sourcefile) {
  return transformSync(source, { loader: 'ts', sourcefile }).code;
}

/** The src/common modules a page loads as a classic script (project-icon.html: project-icon.js). */
const PAGE_COMMON = ['project-icon.ts'];

function copyCommon() {
  /** @type {Record<string, { inputs: Record<string, { bytesInOutput: number }>, bytes: number }>} */
  const outputs = {};
  for (const file of PAGE_COMMON) {
    const src = path.join(COMMON_DIR, file);
    const dest = path.join(OUT_DIR, file.replace(/\.ts$/, '.js'));
    const bytes = Buffer.from(relink(commonPageScript(fs.readFileSync(src, 'utf8'), rel(src))));
    fs.writeFileSync(dest, bytes);
    outputs[rel(dest)] = { inputs: { [rel(src)]: { bytesInOutput: bytes.length } }, bytes: bytes.length };
  }
  fs.writeFileSync(path.join(META_DIR, 'renderer-common.json'), JSON.stringify({ inputs: {}, outputs }));
  return Object.keys(outputs).length;
}

/** How theme-boot.js is built (the tests build it the same way, in memory). */
/** @satisfies {import('esbuild').BuildOptions} */
export const THEME_BOOT = {
  absWorkingDir: APP_DIR,
  entryPoints: { 'theme-boot': 'src/renderer/theme/boot.ts' },
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'chrome140',
  minify: true,
  metafile: true,
  tsconfig: 'tsconfig.renderer.json',
  logLevel: 'warning',
};

/** Build out/renderer/theme-boot.js from src/renderer/theme/boot.ts. */
export async function buildThemeBoot() {
  const result = await build({ ...THEME_BOOT, outdir: 'out/renderer', sourcemap: 'linked' });
  fs.writeFileSync(path.join(META_DIR, 'theme-boot.json'), JSON.stringify(result.metafile));
}

/**
 * The theme comes from the package OpenUI's own components take it from, not through react-ui's main file, which only
 * passes it on: esbuild would keep that file's chat too, never used here and left out of the window's pages by Vite.
 * @type {import('esbuild').Plugin}
 */
const THEME_ALONE = {
  name: 'theme-alone',
  setup(builder) {
    const resolveDir = path.join(APP_DIR, 'node_modules/@openuidev/react-ui');
    builder.onResolve({ filter: /^@openuidev\/react-ui$/ }, () => builder.resolve('@openuidev/react-components/theme', { resolveDir, kind: 'import-statement' }));
  },
};

/** The style sheets of the page a paired device draws an agent's interface in, the last one winning. */
const DEVICE_GENUI_STYLES = ['node_modules/@openuidev/react-ui/dist/styles/index.css', 'src/renderer/legacy/palette.css', 'src/renderer/legacy/genui.css'];

/**
 * out/renderer/genui-device.html: the interfaces of show_ui as one page with everything inside, which a paired device
 * asks for (remote-genui.ts) and draws in a frame of its own. No network: its policy allows nothing from outside.
 * Axiboard Server builds it into its own folder, and its metafile names the files `from` there.
 */
export async function buildDeviceGenUi({ from = APP_DIR, outDir = OUT_DIR, metaFile = path.join(META_DIR, 'genui-device.json') } = {}) {
  const own = (/** @type {string} */ file) => (from === APP_DIR ? file : path.join(APP_DIR, file));
  const result = await build({
    absWorkingDir: from,
    entryPoints: [own('src/renderer/genui/device-page.tsx')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2020',
    minify: true,
    write: false,
    metafile: true,
    outdir: own('out/renderer'),
    jsx: 'automatic',
    tsconfig: own('tsconfig.renderer.json'),
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'error',
    plugins: [THEME_ALONE],
  });
  const script = (result.outputFiles[0]?.text ?? '').replace(/<\/script/gi, '<\\/script');
  const styles = DEVICE_GENUI_STYLES.map((file) => fs.readFileSync(path.join(APP_DIR, file), 'utf8'))
    .join('\n')
    .replace(/<\/style/gi, '<\\/style');
  const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:";
  fs.writeFileSync(
    path.join(outDir, 'genui-device.html'),
    [
      '<!doctype html><html><head><meta charset="utf-8">',
      `<meta http-equiv="Content-Security-Policy" content="${policy}">`,
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      `<style>${styles}</style>`,
      '<style>html, body { margin: 0; background: var(--genui-bg, #111118); } #root { padding: 12px; }</style>',
      '</head><body><div id="root"></div>',
      `<script>${script}</script></body></html>`,
    ].join('\n'),
  );
  fs.writeFileSync(metaFile, JSON.stringify(result.metafile));
}

/** The pages, their islands entries and the copied files, by Vite (vite.config.mts); fails on an editor chunk that is wrong. */
export async function buildPages() {
  const { build: viteBuild } = await import('vite');
  await viteBuild({ configFile: path.join(APP_DIR, 'vite.config.mts'), logLevel: 'warn' });
  /** @type {{ outputs: Record<string, { inputs: Record<string, unknown> }> }} */
  const meta = JSON.parse(fs.readFileSync(path.join(META_DIR, 'renderer.json'), 'utf8'));
  const addons = fs
    .readdirSync(path.join(APP_DIR, 'src/renderer/editor/addons'))
    .filter((f) => f.endsWith('.ts'))
    .map((f) => f.replace(/\.ts$/, ''));
  const problems = editorChunkProblems(meta, addons);
  if (problems.length) throw new Error(`The renderer build's editor chunks are wrong:\n${problems.join('\n')}`);
}

export async function buildRenderer() {
  fs.mkdirSync(META_DIR, { recursive: true });
  // Vite empties out/renderer first: what is built apart comes after it.
  await buildPages();
  await buildThemeBoot();
  await buildDeviceGenUi();
  const common = copyCommon();
  const pages = fs.readdirSync(OUT_DIR).filter((f) => f.endsWith('.html'));
  return { pages, common };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  buildRenderer().then(
    ({ pages, common }) => console.log(`renderer: ${pages.length} pages (${pages.join(', ')}) and ${common} classic script built apart in out/renderer`),
    (/** @type {Error} */ err) => {
      console.error(err.message);
      process.exit(1);
    },
  );
}
