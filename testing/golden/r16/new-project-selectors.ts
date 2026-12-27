// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The selectors of the new project dialog that the scenarios use (new-project.fixtures.ts).

export const CREATE = '.add-project-add-btn';

export const CANCEL = '.add-project-cancel-btn';

export const NAME = '#np-name';

export const row = (p: string) => `[data-path="${p}"]`;

export const ASK_IN_PLACE = '.np-ask-btn[data-mode="in-place"]';

export const ASK_WORKTREE = '.np-ask-btn--wt';

export const SHARED = '#np-shared-branch';

export const SHARED_BRANCH = '#np-branch-name';

export const ADD = '#np-add-folder';

export const CHANGE = '#np-branch-change';

/** The Select all / Select none buttons of a row's nth checklist (0: all of the first, 1: none of the first, 2, 3: second). */
export const LINKS = '.np-env-actions .np-link';

export const FOUND_BOXES = '[aria-label^="Repositories found"] input';

export const ENV_BOXES = '[aria-label^="Environment files"] input';

export const ROW_BRANCH = '.np-folder-branch input';
