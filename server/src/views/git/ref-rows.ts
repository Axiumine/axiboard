// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The names of the Branches list, each repository's in turn, and what Select All, Deselect All and Invert Selection make
// of them.
import type { RepoConfig } from '@axiboard/shared/git-graph-options';
import { branchesButtonText, branchKeys, everySelected, multiRefsLabel, singleRefsLabel, sortedRefNames, visibleRemotes, type RefSelection } from '@axiboard/shared/git-graph-refs';
import type { RepoRow, Slice } from '@axiboard/shared/git-multi-history';
import type { Change, RefTab } from './graph-picks';

/** One repository's part of the list. */
export interface Section {
  readonly folder: string;
  /** What is listed, in order. */
  readonly names: readonly string[];
  readonly selected: ReadonlySet<string>;
  /** The branches picked: with none, Select All names the tags. */
  readonly branches: RefSelection;
}

export interface Listing {
  readonly slices: readonly Slice[];
  readonly configs: Readonly<Record<string, RepoConfig>>;
  readonly branchesOf: (folder: string) => RefSelection;
  readonly tagsOf: (folder: string) => RefSelection;
}

function branchNames({ data }: Slice, config: RepoConfig | undefined): string[] {
  const refs = data?.refs;
  const remotes = config?.['showRemoteBranches'] === false ? [] : visibleRemotes(refs?.remotes, config?.perRemoteVisibility);
  return branchKeys(refs?.heads ?? [], remotes);
}

const tagNames = ({ data }: Slice): string[] => (data?.refs?.tags ?? []).map((tag) => tag.name);

export function sectionsOf(listing: Listing, tab: RefTab, sort: number): Section[] {
  return listing.slices.map((slice) => {
    const { folder } = slice;
    const names = sortedRefNames(tab === 'tags' ? tagNames(slice) : branchNames(slice, listing.configs[folder]), sort);
    const branches = listing.branchesOf(folder);
    const selection = tab === 'tags' ? listing.tagsOf(folder) : branches;
    return { folder, names, branches, selected: new Set(selection === 'all' ? names : selection) };
  });
}

/** Show Remote, as the repositories shown have it. */
export const showsRemote = ({ slices, configs }: Listing): boolean => slices.every((slice) => configs[slice.folder]?.['showRemoteBranches'] !== false);

/** What the Branches button of the desktop says of what is selected. */
export function refsLabel(listing: Listing): string {
  const [only, ...more] = listing.slices;
  if (only && !more.length) return branchesButtonText(singleRefsLabel(listing.branchesOf(only.folder), listing.tagsOf(only.folder)));
  const picks = sectionsOf(listing, 'branches', 1).map(({ folder, branches, names }) => ({ branches, tags: listing.tagsOf(folder), all: names.length }));
  return branchesButtonText(multiRefsLabel(picks, picks.length));
}

/** A name of the list as the labels of a commit carry it: a local branch, a remote's one, or a tag. */
export function namedRef({ slices }: Listing, { folder, name }: { folder: string; name: string }, tab: RefTab): NonNullable<RepoRow['refs']> {
  if (tab === 'tags') return { heads: [], remotes: [], tags: [name] };
  const refs = slices.find((slice) => slice.folder === folder)?.data?.refs;
  const isLocal = refs?.heads.some((head) => head.name === name) === true;
  const remote = isLocal ? undefined : refs?.remotes?.find((one) => `${one.remote}/${one.name}` === name);
  return remote ? { heads: [], remotes: [{ remote: remote.remote, name: remote.name }], tags: [] } : { heads: [name], remotes: [], tags: [] };
}

export type Bulk = 'all' | 'none' | 'invert';

/** What each of the three makes of one repository's part. */
const BULK: Readonly<Record<Bulk, (section: Section, tab: RefTab) => RefSelection>> = {
  all: (section, tab) => everySelected(section.branches, tab, section.names),
  none: () => [],
  invert: (section) => section.names.filter((name) => !section.selected.has(name)),
};

export const bulk = (sections: readonly Section[], tab: RefTab, act: Bulk): Change[] => sections.map((section) => ({ folder: section.folder, next: BULK[act](section, tab) }));

/** A name ticked or unticked. */
export function ticked(section: Pick<Section, 'folder' | 'selected'>, name: string, on: boolean): Change {
  const next = new Set(section.selected);
  if (on) next.add(name);
  else next.delete(name);
  return { folder: section.folder, next: [...next] };
}
