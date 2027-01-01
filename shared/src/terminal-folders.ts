// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folders a project's terminals open in, for every menu that starts one: New session and a session's Split, in the
// desktop app and in the terminal version.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { shortProjectPath } from './session-rows';

/** A folder a terminal opens in, and what its row says beside "Terminal" (nothing for the project's own folder). */
export interface TerminalFolder {
  path: string;
  hint: string;
}

/**
 * `first` (where the menu's other rows start: the project's or the track's
 * folder, a session's), then the project folder and each attached folder, each
 * once. `first` may be inside one of them, so it is a row of its own.
 */
function terminalFolders(project: { root: string; folders?: ReadonlyArray<{ path: string }> | null }, first: string): TerminalFolder[] {
  return [first, project.root, ...(project.folders || []).map((folder) => folder.path)].filter((path, index, all) => path && all.indexOf(path) === index).map((path) => ({ path, hint: path === project.root ? '' : `in ${shortProjectPath(path)}` }));
}

export { terminalFolders };
