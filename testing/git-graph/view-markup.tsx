// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tab's part of testing/git-graph/markup.tsx (D2b): the markup of the
// table, the control bar, the find widget and the slice errors, under the
// names of the legacy builders (the static markup of the components the tab's
// live root draws, with a jsdom document where the test has none).
import { staticMarkup as renderToStaticMarkup } from './static-markup';
import type { GgLayoutEntry, GgProject, GgRow, GgState } from '../../src/renderer/views/git-graph/types';
import {
  GitGraphHeader, GitGraphRepoCell, GitGraphRow, GitGraphRows, GitGraphCompareSlot,
} from '../../src/renderer/views/git-graph/table';
import type { GgRepoMeta, GgShowCols } from '../../src/renderer/views/git-graph/table';
import {
  GitGraphBranchesSection, GitGraphCommitButton, GitGraphControlBar, GitGraphHeadBranches,
} from '../../src/renderer/views/git-graph/control-bar';
import { GgFindWidget } from '../../src/renderer/views/git-graph/find';
import { GitGraphSliceErrors } from '../../src/renderer/views/git-graph/paint';

type Section = Parameters<typeof GitGraphBranchesSection>[0]['section'];

export const gitGraphHeaderHtml = (state: GgState): string => renderToStaticMarkup(<GitGraphHeader state={state} />);
export const gitGraphRowsHtml = (project: GgProject, state: GgState): string => renderToStaticMarkup(<GitGraphRows project={project} state={state} />);
export const gitGraphRowHtml = (row: GgRow, layoutEntry: GgLayoutEntry | undefined, state: GgState, showCols: GgShowCols, index: number): string =>
  renderToStaticMarkup(<GitGraphRow row={row} layoutEntry={layoutEntry} state={state} showCols={showCols} index={index} />);
export const gitGraphRepoCellHtml = (meta: GgRepoMeta | null | undefined): string => renderToStaticMarkup(<GitGraphRepoCell meta={meta} />);
export const gitGraphCompareSlotHtml = (state: GgState): string => {
  // The slot's content, as the builder gave it (without the slot itself).
  const html = renderToStaticMarkup(<GitGraphCompareSlot state={state} />);
  return html.replace(/^<span class="gg-compare-slot" id="gg-compare-slot">/, '').replace(/<\/span>$/, '');
};
export const gitGraphControlBarHtml = (project: GgProject, state: GgState): string => renderToStaticMarkup(<GitGraphControlBar project={project} state={state} />);
export const gitGraphHeadBranchesHtml = (project: GgProject, state: GgState): string => renderToStaticMarkup(<GitGraphHeadBranches project={project} state={state} />);
export const gitGraphCommitButtonHtml = (state: GgState): string => renderToStaticMarkup(<GitGraphCommitButton state={state} />);
export const gitGraphBranchesSectionHtml = (section: Section, tab: string, multi: boolean): string =>
  renderToStaticMarkup(<GitGraphBranchesSection section={section} tab={tab} multi={multi} />);
export const gitGraphFindWidgetHtml = (state: GgState): string => renderToStaticMarkup(<GgFindWidget state={state} />);
export const gitGraphSliceErrorsHtml = (state: GgState): string => renderToStaticMarkup(<GitGraphSliceErrors state={state} />);
