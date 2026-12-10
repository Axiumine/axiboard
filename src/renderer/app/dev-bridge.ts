// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// window.__ax.dev: what the run-desktop skill (.claude/skills/run-desktop) and
// the boot check reach in a running app with `eval`, now that no module puts
// its functions on window (R23g): the shell's state, read-only, and the two
// actions they drive. index.html only.
import { installBridge } from '../state/bridge';
import { loadProjects } from './shell/projects';
import { app } from './shell/state';
import { openDroppedFiles } from '../views/files/files-view';

/** A view of `target` whose reads go through and whose writes do nothing. */
function readOnly<T extends object>(target: T): Readonly<T> {
  return new Proxy(target, {
    set: () => false,
    defineProperty: () => false,
    deleteProperty: () => false,
  });
}

/** Puts the dev hooks on window.__ax (installs the bridge if needed). */
export function installDevBridge(): void {
  installBridge().dev = {
    app: readOnly(app as unknown as Record<string, unknown>),
    loadProjects: (options) => loadProjects(options),
    openDroppedFiles: (paths, target) => openDroppedFiles(paths, target),
  };
}
