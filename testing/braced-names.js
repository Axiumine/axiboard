// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The names of an import or an export, for the harness that reads the renderer's modules as text (renderer-classic.js).
const fs = require('node:fs');
const path = require('node:path');
const { must } = require('./must.ts');

/**
 * The value names between the braces of an import or an export, each with the one it goes by there (after `as`).
 * @param {string} list
 * @returns {[name: string, as: string][]}
 */
function bracedNames(list) {
  const specs = list.split(',').map((part) => part.trim());
  return specs
    .filter((spec) => spec && !spec.startsWith('type '))
    .map((spec) => {
      const [name = spec, as = name] = spec.split(/\sas\s/);
      return [name.trim(), as.trim()];
    });
}

/** @param {string} base a path without extension, or a file */
function resolveFile(base) {
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      /* next */
    }
  }
  return null;
}

// What starts an import that is not of types only, and what ends it.
const IMPORT_HEAD = /^import\s+(?!type\s)/gm;
const IMPORT_FROM = /\sfrom\s+['"]([^'"]+)['"]/g;

/**
 * The clause and the module of each import of `source`: what the one expression "head, then as little as there is up
 * to from" gives, without the search it makes from every space of a clause.
 * @param {string} source
 * @returns {[clause: string, from: string][]}
 */
function importsOf(source) {
  /** @type {[string, string][]} */
  const found = [];
  let taken = 0;
  for (const head of source.matchAll(IMPORT_HEAD)) {
    if (head.index < taken) continue;
    const start = head.index + head[0].length;
    IMPORT_FROM.lastIndex = start;
    const end = IMPORT_FROM.exec(source);
    if (!end) continue;
    taken = IMPORT_FROM.lastIndex;
    found.push([source.slice(start, end.index), end[1] ?? '']);
  }
  return found;
}

/**
 * What an import's clause has between its braces (from the first `{` to the last `}`), and what it has outside them.
 * @param {string} clause
 * @returns {{ inside: string, outside: string }}
 */
function braces(clause) {
  const open = clause.indexOf('{');
  const close = clause.lastIndexOf('}');
  if (open < 0 || close < open) return { inside: '', outside: clause };
  return { inside: clause.slice(open + 1, close), outside: clause.slice(0, open) + clause.slice(close + 1) };
}

/**
 * The value names `importerFile` imports from `target` (default and namespace imports as 'default' and '*').
 * @param {string} importerFile
 * @param {string} target
 */
function importedNames(importerFile, target) {
  const source = fs.readFileSync(importerFile, 'utf8');
  /** @type {Set<string>} */ const names = new Set();
  for (const [imports, from] of importsOf(source)) {
    if (resolveFile(path.resolve(path.dirname(importerFile), from)) !== target) continue;
    const { inside, outside } = braces(imports.trim());
    for (const [imported, local] of bracedNames(inside)) names.add(`${imported}:${local}`);
    const head = outside.replace(/,\s*$/, '').trim();
    if (head.startsWith('* as ')) names.add(`*:${head.slice(5).trim()}`);
    else if (head) names.add('default');
  }
  return names;
}

/**
 * The value names `file` exports (its `export * from` followed).
 * @param {string} file
 * @param {Set<string>} [seen]
 * @returns {string[]}
 */
function exportNames(file, seen = new Set()) {
  if (seen.has(file)) return [];
  seen.add(file);
  const source = fs.readFileSync(file, 'utf8');
  /** @type {Set<string>} */ const names = new Set();
  // `(?:x|)` is an optional part with no repetition around another.
  for (const m of source.matchAll(/^export\s+(?:declare\s+|)(?:async\s+|)(?:function\*?|const|let|var|class|enum)\s+([A-Za-z_$][\w$]*)/gm)) names.add(must(m[1], 'an exported name'));
  for (const m of source.matchAll(/^export\s+(?!type\s)\{([^}]*)}/gm)) {
    for (const [, exported] of bracedNames(must(m[1], 'the names of an export'))) names.add(exported);
  }
  for (const m of source.matchAll(/^export\s+\*\s+from\s+['"]([^'"]+)['"]/gm)) {
    const next = resolveFile(path.resolve(path.dirname(file), must(m[1], 'a re-exported module')));
    if (next) for (const name of exportNames(next, seen)) names.add(name);
  }
  return [...names];
}

module.exports = { resolveFile, importedNames, exportNames };
