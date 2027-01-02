// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The parts of the desktop's editor the page is built with ('desktop-editor/…', desktop-editor.d.ts), for esbuild: taken from
// the root, with the packages of this app, and with what of the desktop they reach beyond themselves put in by desktop/.
import { join, sep } from 'node:path';

const STAND_INS = { './prefs': 'prefs.ts', '../state/optional-api': 'optional-api.ts', './languages': 'languages.ts', './find': 'find.ts', './theme': 'theme.ts' };

/** The plugin, for the companion's folder `root`. */
export function desktopParts(root) {
  const editor = join(root, '..', 'src', 'renderer', 'editor');
  const source = join(root, '..', 'src') + sep;
  return {
    name: 'desktop-editor',
    setup(b) {
      b.onResolve({ filter: /^desktop-editor\// }, ({ path }) => ({ path: join(editor, `${path.slice('desktop-editor/'.length)}.ts`) }));
      b.onResolve({ filter: /.*/ }, ({ path, importer, kind, pluginData }) => {
        if (pluginData === 'here' || !importer.startsWith(source)) return undefined;
        if (Object.hasOwn(STAND_INS, path)) return { path: join(root, 'scripts', 'editor-page', 'desktop', STAND_INS[path]) };
        return path.startsWith('.') ? undefined : b.resolve(path, { resolveDir: root, kind, pluginData: 'here' });
      });
    },
  };
}
