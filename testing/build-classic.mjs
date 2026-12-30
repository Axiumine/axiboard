#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// The shared modules (shared/src/<name>.ts) as the classic scripts the pages
// loaded before R23a, for the tests that still run them that way: each one is
// written to testing/classic/<name>.js (ignored by git, made again whenever
// its source changes) and sets the same window globals as before, and is a
// CommonJS module when required. The pages and the main process import
// shared/src directly; only the tests need these.
//
// testing/run-node-tests.mjs, vitest.config.mts and npm run typecheck run it
// first, so a test never reads an old copy.
//
//   node testing/build-classic.mjs
//
// A module's source keeps one rule for this: its exports are a single
// `export { a, b as c };` statement (the order of the API object), and a
// module it needs is imported as `import * as Name from './name'` or
// `import { a } from './name'`.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHARED = join(ROOT, 'shared', 'src');
const OUT = join(ROOT, 'testing', 'classic');

// The global a page gets from each module: a name for its API object, or
// null when its functions go straight onto window.
/** @type {Record<string, string | null>} */
const GLOBALS = {
  'session-config': 'SessionConfig',
  'plan-parser': null,
  snooze: null,
  'git-graph-layout': null,
  'git-diff-model': 'GitDiffModel',
  'text-search': 'TextSearch',
  'file-icons': null,
  'usage-chart': 'UsageChart',
  'file-selection': 'FileSelection',
  'git-change-actions': 'GitChangeActions',
  'star-tints': 'StarTints',
  donate: 'Donate',
  'knowledge-model': 'KnowledgeModel',
  'actions-model': 'ActionsModel',
  'repo-colors': 'RepoColors',
  'repo-selection': 'RepoSelection',
  'action-icons': 'ActionIcons',
  'pinned-order': 'PinnedOrder',
  'session-next-step': 'SessionNextStep',
  'command-catalog-model': 'CommandCatalogModel',
  'env-files-model': 'EnvFilesModel',
  'prompt-improver-model': 'PromptImproverModel',
  'settings-choices': 'SettingsChoices',
  'settings-work': 'SettingsWork',
  'settings-voice': 'SettingsVoice',
  'settings-model': 'SettingsModel',
  'markdown-links': 'MarkdownLinks',
  'terminal-links': 'TerminalFileLinks',
  'app-theme-data': 'AppThemeData',
  'app-themes': 'AppThemes',
  'earlier-messages': null,
  'session-view-model': 'SessionViewModel',
};
// A module split over several files: its classic copy holds them all, in this order, ahead of its own code and
// inside its one function, so it sets the same globals and no more. A part imports only types and other parts.
/** @type {Record<string, string[]>} */
const PARTS = {
  'knowledge-model': ['knowledge-symbols', 'knowledge-choices', 'knowledge-trace', 'knowledge-compare', 'knowledge-text'],
  'actions-model': ['text-of', 'actions-tables', 'actions-search', 'actions-logs', 'actions-dispatch', 'actions-graph', 'actions-pages'],
  'app-theme-data': ['app-theme-data-builtin', 'app-theme-data-builtin-colors', 'app-theme-data-community', 'app-theme-data-community-catppuccin', 'app-theme-data-community-more', 'app-theme-data-community-ayu', 'app-theme-licenses'],
  'settings-model': ['text-of', 'settings-search', 'settings-checks'],
  'command-catalog-model': ['text-of'],
  donate: ['text-of'],
  'file-icons': ['text-of'],
  'file-selection': ['text-of'],
  'git-change-actions': ['text-of'],
  'git-diff-model': ['text-of'],
  'git-graph-layout': ['text-of'],
  'markdown-links': ['text-of'],
  'plan-parser': ['text-of'],
  'prompt-improver-model': ['text-of'],
  'repo-colors': ['text-of'],
  'star-tints': ['text-of'],
  'text-search': ['text-of'],
  'usage-chart': ['text-of', 'usage-ring'],
  'app-themes': ['app-themes-color', 'app-themes-base', 'app-themes-palettes', 'app-themes-scan'],
};
// The page's global object, as each module has always looked for it.
const WINDOW = "typeof window !== 'undefined' ? window : globalThis";
/** @type {Record<string, string>} */
const ROOT_OF = { 'session-view-model': "typeof globalThis !== 'undefined' ? globalThis : window" };

// A module whose copy goes in front of another's: a page that has always loaded the other alone still works.
/** @type {Record<string, string>} */
const IN_FRONT = { 'session-view-model': 'session-next-step' };

/** @param {string} name */
const header = (name) => `// Generated from shared/src/${name}.ts by testing/build-classic.mjs, for the tests.\n` + `// Not committed: change shared/src/${name}.ts.\n\n`;

// `export { a, b as c };` → [['a', 'a'], ['c', 'b']] (exported name, local name).
/**
 * @param {string} name
 * @param {string} source
 * @returns {string[][]}
 */
function exportsOf(name, source) {
  const [first, second] = [...source.matchAll(/^export\s*\{([^}]*)};?\s*$/gm)];
  const list = first?.[1];
  if (list === undefined || second !== undefined) throw new Error(`${name}.ts: needs exactly one "export { … };" statement`);
  if (/^export\s+(?!type\b|interface\b|\{)/m.test(source)) throw new Error(`${name}.ts: export values through the one "export { … };" statement`);
  return (
    list
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      // `local as exported`, or one name for both.
      .map((entry) => [entry.replace(/^[\w$]+\s+as\s+/, ''), entry.split(/\s/, 1).join('')])
  );
}

/**
 * A file of shared/src as plain JavaScript, without its own export statement and its imports of the files of `parts`.
 * @param {typeof import('esbuild')} esbuild
 * @param {string} name
 * @param {string[]} parts
 */
function plainCode(esbuild, name, parts) {
  const source = readFileSync(join(SHARED, `${name}.ts`), 'utf8');
  const code = esbuild.transformSync(source, { loader: 'ts', format: 'esm', sourcefile: `${name}.ts` }).code;
  return code.replace(/^export\s*\{[^}]*};\n?/m, '').replace(/^import\s*\{[^}]*}\s*from "\.\/([a-z-]+)";\n/gm, (line, /** @type {string} */ dep) => (parts.includes(dep) ? '' : line));
}

/**
 * The classic script of a module.
 * @param {typeof import('esbuild')} esbuild
 * @param {string} name
 * @param {string} source
 */
function classicCode(esbuild, name, source) {
  const api = exportsOf(name, source);
  const parts = PARTS[name] || [];
  // Its own export statement goes: the API object below takes its place.
  let code = [...parts, name].map((file) => plainCode(esbuild, file, parts)).join('');
  // A module it needs: required, or read from the global its classic script sets.
  code = code.replace(/^import (.+?) from "\.\/([a-z-]+)";$/gm, (/** @type {string} */ _, /** @type {string} */ what, /** @type {string} */ dep) => {
    const global = GLOBALS[dep];
    if (!global) throw new Error(`${name}.ts imports ./${dep}, which sets no global of its own`);
    // `a as b` of the braces is `a: b` of a destructuring; the character before keeps the search linear.
    const binding = what.startsWith('* as ') ? what.slice(5) : what.replace(/(\S)\s+as\s+/g, '$1: ');
    return `const ${binding} = typeof module !== 'undefined' && module.exports ? require('./${dep}') : root.${global};`;
  });
  if (/^(import|export)\b/m.test(code)) throw new Error(`${name}.ts: an import or export the classic copy cannot take`);
  const members = api.map(([exported, local]) => (exported === local ? local : [exported, local].join(': ')));
  const object = `{ ${members.join(', ')} }`;
  const global = GLOBALS[name];
  const assignment = global ? `root.${global} = api` : 'Object.assign(root, api)';
  return `(function (root) {\n${code}\n` + `  const api = ${object};\n` + `  if (typeof module !== 'undefined' && module.exports) module.exports = api;\n` + `  else ${assignment};\n` + `})(${ROOT_OF[name] || WINDOW});\n`;
}

/** Writes the classic copies that are missing or out of date; returns how many it wrote. */
export function buildClassic() {
  /** @type {typeof import('esbuild')} */
  const esbuild = createRequire(join(ROOT, 'package.json'))('esbuild');
  mkdirSync(OUT, { recursive: true });
  /** @param {string} name */
  const codeOf = (name) => classicCode(esbuild, name, readFileSync(join(SHARED, `${name}.ts`), 'utf8'));
  let written = 0;
  for (const name of Object.keys(GLOBALS)) {
    const needed = IN_FRONT[name];
    const content = header(name) + (needed ? codeOf(needed) : '') + codeOf(name);
    const target = join(OUT, `${name}.js`);
    if (existsSync(target) && readFileSync(target, 'utf8') === content) continue;
    // Written beside it and renamed, so a test process running at the same time never reads half a file.
    const temp = `${target}.${process.pid}.tmp`;
    writeFileSync(temp, content);
    renameSync(temp, target);
    written++;
  }
  return written;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const written = buildClassic();
  if (written) console.log(`testing/classic: ${written} classic copies written from shared/src`);
}
