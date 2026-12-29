// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// dependency-cruiser: the import rules of AGENTS.md ("The code"), checked on the import graph (npm run deps).
// Violations that were in the code when this gate came are listed in .dependency-cruiser-known-violations.json
// and tolerated; a new one fails. Regenerate that list only when one is fixed: npm run deps:baseline.
// Two modules no interface of the server loads, and so kept in the graph.
const ELECTRON = '^electron$|(^|/)node_modules/electron/';
const CHILD_PROCESS = '^(node:)?child_process$';

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'A cycle makes load order matter and blocks tree shaking: break it with a smaller module.',
      from: {},
      to: { circular: true, viaOnly: { dependencyTypesNot: ['type-only'] } },
    },
    {
      name: 'shared-is-portable',
      severity: 'error',
      comment: 'shared/ runs on the phone too: nothing from Node, Electron or the desktop app.',
      from: { path: '^shared/src' },
      to: { pathNot: '^shared/src', dependencyTypesNot: ['type-only'] },
    },
    {
      name: 'renderer-not-to-main',
      severity: 'error',
      comment: 'The renderer reaches the main process through window.api (the preload), never by import.',
      from: { path: '^src/renderer' },
      to: { path: '^src/(main|workers|preload)/', dependencyTypesNot: ['type-only'] },
    },
    {
      name: 'main-not-to-renderer',
      severity: 'error',
      comment: 'The main process and the workers do not load renderer code.',
      from: { path: '^src/(main|workers)/' },
      to: { path: '^src/renderer/', dependencyTypesNot: ['type-only'] },
    },
    {
      name: 'server-interface-not-to-engine',
      severity: 'error',
      comment: 'A view of Axiboard Server reaches the engine through its Link alone: never src/main, Electron or a child process.',
      from: { path: '^server/src/(ui|views)/' },
      to: { path: `^src/(main|workers|preload)/|${ELECTRON}|${CHILD_PROCESS}` },
    },
    {
      name: 'common-is-neutral',
      severity: 'error',
      comment: 'src/common is loaded by main and the renderer: it imports neither.',
      from: { path: '^src/common/' },
      to: { path: '^src/(main|workers|preload|renderer)/', dependencyTypesNot: ['type-only'] },
    },
    {
      name: 'not-to-unresolvable',
      severity: 'error',
      comment: 'An import that resolves to nothing.',
      // server/ has packages of its own, which the root's checks do not install: its typecheck resolves its imports.
      from: { pathNot: '^server/' },
      to: { couldNotResolve: true },
    },
    {
      name: 'not-to-test',
      severity: 'error',
      comment: 'App code does not import tests or test helpers.',
      from: { path: '^(src|shared/src)/', pathNot: '\\.(test|scenarios)\\.|/test-setup\\.ts$' },
      to: { path: '(^(test|testing)/|\\.(test|scenarios)\\.)' },
    },
  ],
  options: {
    includeOnly: `^(src|shared/src|server/src)/|${ELECTRON}|${CHILD_PROCESS}`,
    exclude: { path: '(^src/renderer/legacy/|\\.generated\\.)' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.renderer.json' },
    enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'require', 'node', 'default'] },
    doNotFollow: { path: 'node_modules' },
    reporterOptions: { text: { highlightFocused: true } },
  },
};
