// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The message viewer and the stopped session panel (src/renderer/views/transcript
// and views/stopped-session, TypeScript and React), and the Plans tab
// (views/plans, installPlans), as a classic script, for the tests that ran the
// legacy scripts (jsonl-viewer.js, stopped-session.js, plans-memory-view.js) in
// a vm context or a jsdom page. Run in a context, it defines the exports named in `names` as
// globals of that context, as the classic scripts' top-level declarations were,
// then calls the install functions named in `install` (and the publishers of
// their page globals, testing/page-names, on the context's `window`).
// The modules read the page's globals (document, jsonlViewerBody, openSessions,
// the app's functions...) by their bare names when called, so the context's
// globals (and stubs) are the ones they find. Same shape as viewer-classic.js.
const fs = require('node:fs');
const path = require('node:path');

const VIEWS = path.resolve(__dirname, '../src/renderer/views');
const MODULES = ['transcript/viewer', 'transcript/message-search', 'transcript/install', 'stopped-session/stopped-session', 'stopped-session/install', 'plans/install'];
const GLOBAL = '__axTranscriptModules';

/** @type {string | null} */
let built = null;

/** The IIFE that sets `__axTranscriptModules` to the modules' exports (built once). */
function modulesScript() {
  if (built) return built;
  const present = MODULES.filter((name) => ['.ts', '.tsx'].some((ext) => fs.existsSync(path.join(VIEWS, name + ext))));
  // Both install modules export names of their own; the others are re-exported as they are.
  const lines = present.map((name, i) => `import * as m${i} from './${name}';\nObject.assign(all, m${i});`);
  // R23g: and the publishers of the modules' page globals (testing/page-names), each module's under its own name.
  const mirrors = present
    .map((name) => require('./page-names').mirrorOf(`views/${name}`))
    .filter(Boolean)
    .map(
      (mirror, i) =>
        `import * as p${i} from ${JSON.stringify(
          path
            .relative(VIEWS, /** @type {string} */ (mirror))
            .split(path.sep)
            .join('/'),
        )};\npages.push(p${i});`,
    );
  // Built with the page global imports' plugin (testing/renderer-classic.js): the modules' imports of what were page
  // globals read the test page's globals, as the bare names did.
  built = require('./renderer-classic').buildWithPageGlobals(
    {
      stdin: {
        contents: `const all = {};\nconst pages = [];\n${lines.join('\n')}\n${mirrors.join('\n')}\nexport default all;\nexport { pages };`,
        resolveDir: VIEWS,
        loader: 'tsx',
        sourcefile: 'transcript-classic.tsx',
      },
      absWorkingDir: path.resolve(__dirname, '..'),
      bundle: true,
      format: 'iife',
      globalName: GLOBAL,
      platform: 'browser',
      target: 'es2022',
      jsx: 'automatic',
      tsconfig: path.resolve(__dirname, '../tsconfig.renderer.json'),
      define: { 'process.env.NODE_ENV': '"production"' },
      logLevel: 'silent',
    },
    present.map((name) => `views/${name}`),
  );
  return built;
}

/**
 * The classic script.
 * @param {{ names?: string[], install?: string[] }} [opts]
 * @returns {string}
 */
function transcriptScript({ names = [], install = [] } = {}) {
  return `${modulesScript()}
;(() => {
  const modules = ${GLOBAL}.default;
  const need = (name) => { if (!(name in modules)) throw new Error('transcript-classic: no export ' + name); return modules[name]; };
  for (const name of ${JSON.stringify(names)}) globalThis[name] = need(name);
  // R23g: a module's page globals come from its publisher in testing/page-names (README.md there).
  const publishers = ${GLOBAL}.pages;
  for (const name of ${JSON.stringify(install)}) {
    if (typeof modules[name] === 'function') modules[name]();
    publishers.find(names => typeof names[name] === 'function')?.[name](typeof window !== 'undefined' ? window : globalThis);
  }
})();
`;
}

module.exports = { transcriptScript };

// node testing/transcript-classic.js '{"install":["installTranscript"]}' prints the script.
if (require.main === module) process.stdout.write(transcriptScript(JSON.parse(process.argv[2] || '{}')));
