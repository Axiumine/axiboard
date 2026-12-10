// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/git-graph/compare/island.ts (legacy git-graph-compare.js): only gitGraphRenderCompareView
// is still called by name (the project window draws the comparison through it); GG_COMPARE_MAX is asserted by
// compare.golden.test.tsx and handed to the page as a lexical by golden-drive.ts. For the tests that drive a page by
// them (testing/page-names/README.md).
import * as compare from '../../../../../src/renderer/views/git-graph/compare/compare';

/** The top-level functions of git-graph-compare.js still called by name. */
export const GIT_GRAPH_COMPARE_GLOBALS = ['gitGraphRenderCompareView'] as const;

/** The constants of git-graph-compare.js still read by bare name. */
export const GIT_GRAPH_COMPARE_VALUES = ['GG_COMPARE_MAX'] as const;

/** git-graph-compare.js's globals. */
export function installGitGraphCompare(target: Record<string, unknown> = window as unknown as Record<string, unknown>): void {
  const table = compare as unknown as Record<string, unknown>;
  for (const name of [...GIT_GRAPH_COMPARE_GLOBALS, ...GIT_GRAPH_COMPARE_VALUES]) target[name] = table[name];
}
