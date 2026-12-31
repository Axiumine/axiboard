// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Branches button of the Git Graph's control bar and its dropdown say: the button's text and the names a
// repository has in the list (control-bar.tsx re-exports the button's text).
import { maybe } from '../../../common/maybe';
import { gitGraphAllBranchKeys } from './menu-ctx';
import { pageDeps } from './page-deps';
import { gitGraphIsMulti, gitGraphShownRepos } from './state';
import type { GgView } from './types';
import type { GgState } from './types';

const branchesCounted = (count: number): string => `${count} branch${count === 1 ? '' : 'es'}`;

const tagsCounted = (count: number): string => `${count} tag${count === 1 ? '' : 's'}`;

/** Several repositories shown: the branches selected over all of them, and the tags picked. */
function multiBranchesLabel(state: GgState): string {
  const slices = gitGraphShownRepos(state)
    .map((r) => maybe(state.slices)?.get(r.path))
    .filter((slice) => slice !== undefined);
  const filtered = slices.some((slice) => Array.isArray(slice.branchSelection));
  const tagged = slices.filter((slice) => Array.isArray(slice.tagSelection));
  const repoCount = gitGraphShownRepos(state).length;
  const branchCount = slices.reduce((sum, slice) => sum + (Array.isArray(slice.branchSelection) ? slice.branchSelection.length : gitGraphAllBranchKeys(slice).length), 0);
  const branches = filtered ? `${branchesCounted(branchCount)} · ${repoCount} repos` : 'Show All';
  if (!tagged.length) return branches;
  return `${branches} · ${tagsCounted(tagged.reduce((sum, slice) => sum + slice.tagSelection.length, 0))}`;
}

/** One repository: the branches picked, "None" for none of them. */
function selectedBranchesText(selection: GgState['branchSelection']): string {
  if (!Array.isArray(selection)) return 'Show All';
  return selection.length ? branchesCounted(selection.length) : 'None';
}

/** The Branches button's text: what is selected, over one repository or over all the ones shown. */
export function gitGraphBranchesLabel(state: GgState): string {
  if (gitGraphIsMulti(state)) return multiBranchesLabel(state);
  const tagLabel = Array.isArray(state.tagSelection) ? ` · ${tagsCounted(state.tagSelection.length)}` : '';
  return selectedBranchesText(state.branchSelection) + tagLabel;
}

/** The names the dropdown lists of one repository: its tags, or its heads and the remote branches shown. */
export function gitGraphListedNames(state: GgState, view: GgView, tab: string): string[] {
  return tab === 'tags' ? tagNames(view) : branchNames(state, view);
}

const tagNames = (view: GgView): string[] => (view.refs?.tags || []).map((t) => t.name);

function branchNames(state: GgState, view: GgView): string[] {
  const heads = view.refs?.heads || [];
  const remotes = state.showRemoteBranches ? pageDeps.gitGraphVisibleRemotes(view.refs?.remotes || [], view.repoConfig && view.repoConfig.perRemoteVisibility) : [];
  return [...heads.map((h) => h.name), ...remotes.map((r) => `${r.remote}/${r.name}`)];
}
