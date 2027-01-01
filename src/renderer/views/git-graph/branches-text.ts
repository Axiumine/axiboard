// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Branches button of the Git Graph's control bar and its dropdown say: the button's text and the names a
// repository has in the list (control-bar.tsx re-exports the button's text).
import { maybe } from '../../../common/maybe';
import { branchKeys, multiRefsLabel, singleRefsLabel } from '../../../../shared/src/git-graph-refs';
import { gitGraphAllBranchKeys } from './menu-ctx';
import { pageDeps } from './page-deps';
import { gitGraphIsMulti, gitGraphShownRepos } from './state';
import type { GgView } from './types';
import type { GgState } from './types';

/** Several repositories shown: the branches selected over all of them, and the tags picked. */
function multiBranchesLabel(state: GgState): string {
  const slices = gitGraphShownRepos(state)
    .map((r) => maybe(state.slices)?.get(r.path))
    .filter((slice) => slice !== undefined);
  const picks = slices.map((slice) => ({ branches: slice.branchSelection, tags: slice.tagSelection, all: Array.isArray(slice.branchSelection) ? 0 : gitGraphAllBranchKeys(slice).length }));
  return multiRefsLabel(picks, gitGraphShownRepos(state).length);
}

/** The Branches button's text: what is selected, over one repository or over all the ones shown. */
export function gitGraphBranchesLabel(state: GgState): string {
  if (gitGraphIsMulti(state)) return multiBranchesLabel(state);
  return singleRefsLabel(state.branchSelection, state.tagSelection);
}

/** The names the dropdown lists of one repository: its tags, or its heads and the remote branches shown. */
export function gitGraphListedNames(state: GgState, view: GgView, tab: string): string[] {
  return tab === 'tags' ? tagNames(view) : branchNames(state, view);
}

const tagNames = (view: GgView): string[] => (view.refs?.tags || []).map((t) => t.name);

function branchNames(state: GgState, view: GgView): string[] {
  const remotes = state.showRemoteBranches ? pageDeps.gitGraphVisibleRemotes(view.refs?.remotes || [], view.repoConfig && view.repoConfig.perRemoteVisibility) : [];
  return branchKeys(view.refs?.heads || [], remotes);
}
