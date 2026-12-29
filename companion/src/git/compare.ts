// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Comparing 2 to 4 commits of the Git Graph: the model is shared/src/git-compare.ts; here is where its diff screen
// sits in the phone's stack.

import type { FileChange } from '@axiboard/shared/remote/dto-git';
export { COMPARE_MAX, compareBase, compareLabel, compareMatrix, compareOrder, compareParams, compareSteps, compareTarget, parseSubjects, type CompareStep, type MatrixRow } from '@axiboard/shared/git-compare';
export { UNCOMMITTED_HASH } from '@axiboard/shared/git-history';
export type { FileChange };

/**
 * The diff screen right after `key` in the stack, if that is what follows it
 * (on a Surface Duo, the screen on the right of the comparison): its params
 * are changed rather than a new one pushed.
 */
export function diffRouteAfter<R extends { key: string; name: string }>(routes: R[], key: string): R | null {
  const at = routes.findIndex((route) => route.key === key);
  const next = at >= 0 ? routes[at + 1] : undefined;
  return next && next.name === 'compare-diff' ? next : null;
}
