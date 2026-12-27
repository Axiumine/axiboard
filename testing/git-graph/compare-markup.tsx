// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The compare part of testing/git-graph/markup.tsx (D2b): renderToStaticMarkup
// of the components, under the names the legacy *Html builders had. The History
// draws these components as live React roots (views/git-graph/compare/
// compare.ts, control-bar.tsx); the tests that read the HTML of one part keep
// their assertions through these.
import { GitGraphCompareButtons } from '../../src/renderer/views/git-graph/compare/CompareButtons';
import { CompareStatus, CompareTable, CompareTitle } from '../../src/renderer/views/git-graph/compare/CompareTable';
import {
  gitGraphCompareTableModel, gitGraphCompareTitleCommits,
} from '../../src/renderer/views/git-graph/compare/compare';
import type { CompareDisplay, CompareFile, CompareSpec, CompareTableData } from '../../src/renderer/views/git-graph/compare/compare';
import { staticMarkup } from './static-markup';

/**
 * The Compare button and the one beside it for a window of its own, once two or
 * more commits are ticked. opts.mixed: the ticked commits are of different
 * repositories (the History showing several), which cannot be compared.
 */
export function gitGraphCompareButtonsHtml(count: number, opts: { mixed?: boolean } = {}): string {
  return staticMarkup(<GitGraphCompareButtons count={count} mixed={!!opts.mixed} />);
}

/** The title of the comparison: each commit's name and title, oldest first. */
export function gitGraphCompareTitleHtml(spec: CompareSpec): string {
  return staticMarkup(<CompareTitle commits={gitGraphCompareTitleCommits(spec)} />);
}

export function gitGraphCompareStatusHtml(file: CompareFile): string {
  return staticMarkup(<CompareStatus file={file} />);
}

/** The table: one row per file (under its folders, in the tree), one column per step. */
export function gitGraphCompareTableHtml(spec: CompareSpec, data: CompareTableData, selectedPath: string | null | undefined, display?: CompareDisplay): string {
  const { steps, rows } = gitGraphCompareTableModel(spec, data, selectedPath, display);
  return staticMarkup(<CompareTable steps={steps} rows={rows} />);
}
