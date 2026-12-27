// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The session file panel (src/renderer/views/files/file-panel.ts and
// file-panel-install.ts, TypeScript) as a classic script, for the tests that
// ran the legacy file-panel.js in a vm context. Run in a context, it defines
// the exports named in `names` as globals of that context, as the classic
// script's top-level declarations were, then calls the install functions named
// in `install` (installFilePanel publishes the page globals, and the
// filePanelState and currentPanelSessionId accessors, on the context's
// `window`). The module reads the page's globals (window, document,
// localStorage, EditorTabs, ViewerPanel...) by their bare names when called,
// so the context's globals (and stubs) are the ones it finds. Same shape as
// transcript-classic.js.
const fs = require('node:fs');
const path = require('node:path');

const VIEWS = path.resolve(__dirname, '../src/renderer/views');
const MODULES = ['files/file-panel', 'files/file-panel-install'];
const GLOBAL = '__axFilePanelModules';

/** @type {string | null} */
let built = null;

/** The IIFE that sets `__axFilePanelModules` to the modules' exports (built once). */
function modulesScript() {
  if (built) return built;
  const present = MODULES.filter((name) => ['.ts', '.tsx'].some((ext) => fs.existsSync(path.join(VIEWS, name + ext))));
  const lines = present.map((name, i) => `import * as m${i} from './${name}';\nObject.assign(all, m${i});`);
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
  // R23e: the panel imports what it used to read by bare name (the viewers, the session maps, the Files tab);
  // the page boundary of the tests is the double of file-panel-page (forward-globals.js REPLACED) and the
  // stand-ins of the page modules (the state, the viewers...) that reach the context's globals.
  const result = {
    outputFiles: [
      {
        text: require('./forward-globals').buildClassic({
          // R23g: and the publishers of the modules' page globals (testing/page-names), each module's under its own name.
          contents: `const all = {};\nconst pages = [];\n${lines.join('\n')}\n${mirrors.join('\n')}\nexport default all;\nexport { pages };`,
          resolveDir: VIEWS,
          globalName: GLOBAL,
          define: { 'process.env.NODE_ENV': '"production"' },
          tsconfig: path.resolve(__dirname, '../tsconfig.renderer.json'),
        }),
      },
    ],
  };
  built = result.outputFiles[0].text;
  return built;
}

/**
 * The classic script.
 * @param {{ names?: string[], install?: string[] }} [opts]
 * @returns {string}
 */
function filePanelScript({ names = [], install = [] } = {}) {
  return `${modulesScript()}
;(() => {
  const modules = ${GLOBAL}.default;
  const need = (name) => { if (!(name in modules)) throw new Error('file-panel-classic: no export ' + name); return modules[name]; };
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

module.exports = { filePanelScript };
