// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The publishers of testing/page-names (README.md there): which one mirrors a module's install function.
const fs = require('node:fs');
const path = require('node:path');
const { must } = require('../must.ts');

const RENDERER = path.resolve(__dirname, '../../src/renderer');

/**
 * The mirror of the module `rel` (a path under src/renderer, with or without extension), or null.
 * @param {string} rel
 * @returns {string | null}
 */
function mirrorOf(rel) {
  const base = path.join(__dirname, rel.replace(/\.(tsx?|js)$/, ''));
  for (const ext of ['.ts', '.tsx']) if (fs.existsSync(base + ext)) return base + ext;
  // A folder's index (an install imported from '../terminal').
  for (const ext of ['.ts', '.tsx']) if (fs.existsSync(path.join(base, 'index' + ext))) return path.join(base, 'index' + ext);
  return null;
}

/**
 * Whether the mirror `file` exports a publisher named `name`.
 * @param {string} file
 * @param {string} name
 */
function exportsName(file, name) {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored at a line start with literals between the spaces; name and file are from this repository
  return new RegExp(`^export\\s+(?:async\\s+)?function\\s+${name}\\b|^export\\s+const\\s+${name}\\b`, 'm').test(fs.readFileSync(file, 'utf8'));
}

/**
 * The calls of an entry's imported installs, in order, with the mirror that publishes each one's names:
 * `[{ name, mirror }]` (only those that have one).
 * @param {string} source the entry's text
 * @param {string} baseDir the folder its relative imports start from
 * @returns {{ name: string, mirror: string }[]}
 */
function publishersOf(source, baseDir) {
  /** @type {Map<string, string>} */
  const from = new Map();
  for (const m of source.matchAll(/^import\s*\{([^}]*)}\s*from\s*['"]([^'"]+)['"];/gm)) {
    const rel = path.relative(RENDERER, path.resolve(baseDir, must(m[2], 'the module of an import')));
    for (const part of must(m[1], 'the names of an import').split(',')) {
      const name = part
        .trim()
        .split(/\s+as\s+/)
        .pop();
      if (name) from.set(name, rel);
    }
  }
  /** @type {{ name: string, mirror: string }[]} */
  const out = [];
  // An install is a line of its own, or the whole body of a step (app/step.ts): `step('installX', () => {\n  installX();\n});`.
  const calls = source.replace(/^step\('[^']*',\s*\(\)\s*=>\s*\{\s*([A-Za-z_$][\w$]*\(\);)\s*}\);/gm, '$1');
  for (const m of calls.matchAll(/^([A-Za-z_$][\w$]*)\(\);/gm)) {
    const install = must(m[1], 'the name of a call');
    const rel = from.get(install);
    const mirror = rel ? mirrorOf(rel) : null;
    if (mirror && exportsName(mirror, install)) out.push({ name: install, mirror });
  }
  return out;
}

/** The publishers of an entry file's installs (see publishersOf). @param {string} entryFile */
function entryPublishers(entryFile) {
  return publishersOf(fs.readFileSync(entryFile, 'utf8'), path.dirname(entryFile));
}

/**
 * `source` (an entry's text, its imports relative to `baseDir`) followed by the publishers of its installs, called
 * on window in the same order: for the harnesses that build an entry of their own.
 * @param {string} source
 * @param {string} baseDir
 */
function withPublishers(source, baseDir) {
  const publishers = publishersOf(source, baseDir);
  const spec = (/** @type {string} */ file) => {
    const rel = path.relative(baseDir, file).split(path.sep).join('/');
    return rel.startsWith('.') ? rel : './' + rel;
  };
  return [source, ...publishers.map(({ name, mirror }, i) => `import { ${name} as axPageNames${i} } from ${JSON.stringify(spec(mirror))};`), ...publishers.map((_, i) => `axPageNames${i}(window);`)].join('\n');
}

module.exports = { RENDERER, mirrorOf, exportsName, publishersOf, entryPublishers, withPublishers };
