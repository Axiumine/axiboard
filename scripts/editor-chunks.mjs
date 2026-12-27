// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// The editor's chunks in the renderer build (vite.config.mts): its add-ons
// (src/renderer/editor/addons/*.ts, loaded with import() by editor/addons.ts)
// are chunks of their own, out/renderer/chunks/*.js, and must not carry a copy
// of what they share with the editor: a second copy of @codemirror/state would
// make an add-on's extensions foreign to the editor. Vite keeps one copy of
// every module for the whole build; scripts/build-renderer.mjs checks it here
// on the build's metafile (build/licenses/meta/renderer.json) and fails the
// build otherwise.
//
// Until R24 the add-ons were esbuild IIFEs of their own that took these
// modules from the editor bundle (window.__axEditorModules); they import them
// now. editor/codemirror-setup.ts keeps the list as EDITOR_SHARED_MODULES, which
// test/editor-settings.test.js holds to this one.

/** The packages an add-on shares with the editor. */
export const SHARED_MODULES = [
  '@codemirror/state',
  '@codemirror/view',
  '@codemirror/language',
  '@codemirror/commands',
  '@codemirror/search',
  '@codemirror/autocomplete',
  '@codemirror/lint',
  '@lezer/common',
  '@lezer/highlight',
  '@lezer/lr',
  'marked',
  // The languages the editor has, that the add-on's languages build on (PHP and Vue on HTML, Sass on CSS …).
  '@codemirror/lang-html',
  '@codemirror/lang-css',
  '@codemirror/lang-javascript',
  '@lezer/javascript',
  '@lezer/html',
  '@lezer/css',
];

/** @param {string} s */
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/**
 * A package from SHARED_MODULES among the files bundled, if any.
 * @param {Record<string, unknown>} inputs  the metafile's inputs, by file
 * @returns {string[]}
 */
export function strayShared(inputs) {
  return Object.keys(inputs).filter((file) => SHARED_MODULES.some((name) => file.includes(`node_modules/${name}/`)));
}

const ADDON_INPUT = /^src\/renderer\/editor\/addons\/([\w-]+)\.ts$/;

/**
 * What is wrong with the editor's chunks in a metafile (esbuild's shape, as
 * scripts/vite-license-meta.mjs writes it): an add-on chunk that carries a
 * shared package, a shared package in more than one output, an add-on in no
 * chunk or sharing one with the pages' code. Empty when all is well.
 * @param {{ outputs: Record<string, { inputs: Record<string, unknown> }> }} meta
 * @param {string[]} addons  the add-ons' names (editor/addons/*.ts)
 * @returns {string[]}
 */
export function editorChunkProblems(meta, addons) {
  /** @type {string[]} */
  const problems = [];
  /** @type {Set<string>} */
  const found = new Set();
  for (const [output, { inputs }] of Object.entries(meta.outputs)) {
    const names = Object.keys(inputs)
      .map((file) => ADDON_INPUT.exec(file)?.[1])
      .filter((name) => name !== undefined);
    if (!names.length) continue;
    for (const name of names) found.add(name);
    const stray = strayShared(inputs);
    if (stray.length) problems.push(`${output} (the editor's ${names.join(', ')}) carries its own copy of shared modules:\n  ${stray.join('\n  ')}`);
    const pages = Object.keys(inputs).filter((file) => file.startsWith('src/renderer/') && !file.startsWith('src/renderer/editor/addons/'));
    if (pages.length) problems.push(`${output} (the editor's ${names.join(', ')}) is not a chunk of its own: it has ${pages[0]}`);
  }
  for (const name of addons) if (!found.has(name)) problems.push(`the editor's ${name} add-on is in no chunk`);
  for (const name of SHARED_MODULES) {
    const where = Object.entries(meta.outputs)
      .filter(([, { inputs }]) => Object.keys(inputs).some((file) => new RegExp(`(^|/)node_modules/${escape(name)}/`).test(file)))
      .map(([output]) => output);
    if (where.length > 1) problems.push(`${name} is in ${where.length} outputs, not one: ${where.join(', ')}`);
  }
  return problems;
}
