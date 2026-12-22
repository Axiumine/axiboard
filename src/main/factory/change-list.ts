// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The changed files of a branch as the reviewers are told them: one line each, its status and its path.
import type { FileChange } from './git-ops';

/** A path as one line holds it: quoted when a control character in it would break the list. */
const shown = (path: string): string => (/\p{Cc}/u.test(path) ? JSON.stringify(path) : path);

/** `M src/a.ts`, or `R old -> new` for a rename or a copy. */
function changeLine({ status, path, from }: FileChange): string {
  return from === undefined ? `${status} ${shown(path)}` : `${status} ${shown(from)} -> ${shown(path)}`;
}

export { changeLine };
