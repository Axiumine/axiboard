// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// A Vite plugin that says what is inside every file the renderer build writes,
// the way esbuild's metafiles do, for the notices (third-party-notices.js):
// build/licenses/meta/<name>.json with
//
//   { "inputs": {}, "outputs": { "out/renderer/islands-index.js": {
//       "inputs": { "node_modules/@xterm/xterm/lib/xterm.mjs": { "bytesInOutput": 1234 }, ... },
//       "bytes": 5678 } } }
//
// Output paths are relative to the app folder ('out/renderer/...'), input
// paths too, both with forward slashes, as esbuild writes them. Every chunk
// lists its modules; an asset (a style, a picture) the files it was made
// from. Files the build copies without bundling (the plugin's `copied` hook:
// vite.config.mts's static copies) are listed with their source as their one
// input. A module Vite or Rolldown adds of their own ('\0vite/preload-helper.js')
// is given to its package, so the notices name the code it comes from.
//
// third-party-notices.js fails closed: a .js or .css under out/ that no
// metafile lists stops the build. That holds here too: the plugin lists every
// .js and .css the bundle writes.
import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * A chunk or an asset of the output bundle, as far as this file reads it.
 * @typedef {{ type: 'chunk', fileName: string, code: string, modules?: Record<string, { renderedLength?: number }> }
 *   | { type: 'asset', fileName: string, source: string | Uint8Array, originalFileNames?: string[] }} OutputItem
 */

/** @param {string} p */
const posix = (p) => p.split(path.sep).join('/');

/**
 * `id` without its query: from the first "?" of its last line on.
 * @param {string} id
 */
function withoutQuery(id) {
  const lastLine = Math.max(...['\n', '\r', '\u2028', '\u2029'].map((end) => id.lastIndexOf(end))) + 1;
  const at = id.indexOf('?', lastLine);
  return at < 0 ? id : id.slice(0, at);
}

/**
 * The input's key: its path from the app folder, with forward slashes; a
 * virtual module of Vite's or Rolldown's goes under its package.
 * @param {string} id
 * @param {string} appDir
 * @returns {string}
 */
export function inputKey(id, appDir) {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- a module id of the build, one line: no pattern here has more than one repetition to the end
  const clean = withoutQuery(id.replace(/^\0/, ''));
  const virtual = /^(vite|rolldown)\/(.+)$/.exec(clean);
  if (virtual) return `node_modules/${virtual[1]}/${virtual[2]}`;
  if (!path.isAbsolute(clean)) return posix(clean);
  return posix(path.relative(appDir, clean));
}

/**
 * The metafile of a bundle, from Rollup/Rolldown's output bundle.
 * @param {Record<string, OutputItem>} bundle  what generateBundle gets
 * @param {{ appDir: string, outDir: string }} where
 * @returns {{ inputs: {}, outputs: Record<string, { inputs: Record<string, { bytesInOutput: number }>, bytes: number }> }}
 */
export function bundleMeta(bundle, { appDir, outDir }) {
  /** @type {Record<string, { inputs: Record<string, { bytesInOutput: number }>, bytes: number }>} */
  const outputs = {};
  for (const item of Object.values(bundle)) {
    const key = posix(path.relative(appDir, path.join(outDir, item.fileName)));
    /** @type {Record<string, { bytesInOutput: number }>} */
    const inputs = {};
    if (item.type === 'chunk') {
      for (const [id, info] of Object.entries(item.modules || {})) {
        inputs[inputKey(id, appDir)] = { bytesInOutput: info.renderedLength || 0 };
      }
      outputs[key] = { inputs, bytes: Buffer.byteLength(item.code) };
    } else {
      const bytes = typeof item.source === 'string' ? Buffer.byteLength(item.source) : item.source.length;
      for (const file of item.originalFileNames || []) inputs[inputKey(file, appDir)] = { bytesInOutput: bytes };
      outputs[key] = { inputs, bytes };
    }
  }
  return { inputs: {}, outputs };
}

/**
 * @param {{ appDir: string, outDir: string, metaFile: string, copied?: () => Record<string, string> }} options
 *   copied: the files written beside the bundle without bundling, output path → source path (both absolute)
 * @returns {import('vite').Plugin}
 */
export default function licenseMeta({ appDir, outDir, metaFile, copied }) {
  /** @type {ReturnType<typeof bundleMeta> | null} */
  let meta = null;
  return {
    name: 'license-meta',
    apply: 'build',
    generateBundle(_options, bundle) {
      meta = bundleMeta(bundle, { appDir, outDir });
    },
    closeBundle() {
      if (!meta) return;
      for (const [output, source] of Object.entries(copied ? copied() : {})) {
        const bytes = fs.statSync(output).size;
        meta.outputs[posix(path.relative(appDir, output))] = { inputs: { [inputKey(source, appDir)]: { bytesInOutput: bytes } }, bytes };
      }
      fs.mkdirSync(path.dirname(metaFile), { recursive: true });
      fs.writeFileSync(metaFile, JSON.stringify(meta));
    },
  };
}
