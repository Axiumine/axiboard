// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's Branches dropdown: which names it lists, what a pick keeps, what opens with a repository, and what its
// button says.
//
// Shared with the desktop app and Axiboard Server: no DOM, no Node.
import { isList } from './is-record';

/** Every one, those to come too, or these by name. */
type RefSelection = 'all' | string[];

type Named = { name: string };
/** A remote branch; the desktop's views type both parts as they may be missing. */
type Remote = { remote?: string | undefined; name?: string | undefined };

/** The remote branches that show: not those a repository's settings hide. */
function visibleRemotes<R extends Remote>(remotes: readonly R[] | null | undefined, perRemoteVisibility?: Record<string, unknown> | null): R[] {
  const hidden = perRemoteVisibility || {};
  return (remotes || []).filter((r) => hidden[String(r.remote || r.name)] !== false);
}

/** Local and remote branches as the list names them. */
function branchKeys(heads: readonly Named[], remotes: readonly Remote[]): string[] {
  return [...heads.map((head) => head.name), ...remotes.map((ref) => `${String(ref.remote)}/${String(ref.name)}`)];
}

/** Natural order, so v1.10 sorts after v1.9; `dir` -1 for Z to A. */
function sortedRefNames(names: readonly string[], dir: number): string[] {
  return [...names].sort((a, b) => dir * a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
}

/**
 * Every name taken in: 'all', which also takes the ones to come. With no branch selected the tags are named instead:
 * 'all' only puts their labels on the commits the branches reach.
 */
function everySelected(branchSelection: unknown, tab: string, names: readonly string[]): RefSelection {
  return tab === 'tags' && isList(branchSelection) && !branchSelection.length ? [...names] : 'all';
}

type OpeningConfig = { onLoadShowSpecificBranches?: readonly string[] | undefined; onLoadShowCheckedOutBranch?: unknown };

/** What a repository's settings open it with; null when they say nothing, and what was saved holds. */
function openingSelection(config: OpeningConfig, head: string | null | undefined): string[] | null {
  if (config.onLoadShowSpecificBranches && config.onLoadShowSpecificBranches.length) return [...config.onLoadShowSpecificBranches];
  return config.onLoadShowCheckedOutBranch && head ? [head] : null;
}

const branchesCounted = (count: number): string => `${count} branch${count === 1 ? '' : 'es'}`;

const tagsCounted = (count: number): string => `${count} tag${count === 1 ? '' : 's'}`;

const selectedBranchesText = (selection: unknown): string => {
  if (!isList(selection)) return 'Show All';
  return selection.length ? branchesCounted(selection.length) : 'None';
};

/** What is selected of one repository. */
function singleRefsLabel(branches: unknown, tags: unknown): string {
  const tagLabel = isList(tags) ? ` · ${tagsCounted(tags.length)}` : '';
  return selectedBranchesText(branches) + tagLabel;
}

/** One repository of several: what it picked, and how many branches it lists (counted when it picked none). */
type RepoPick = { branches: unknown; tags: unknown; all: number };

/** What is selected over the `repos` repositories shown. */
function multiRefsLabel(picks: readonly RepoPick[], repos: number): string {
  const count = picks.reduce((sum, pick) => sum + (isList(pick.branches) ? pick.branches.length : pick.all), 0);
  const branches = picks.some((pick) => isList(pick.branches)) ? `${branchesCounted(count)} · ${repos} repos` : 'Show All';
  if (!picks.some((pick) => isList(pick.tags))) return branches;
  return `${branches} · ${tagsCounted(picks.reduce((sum, pick) => sum + (isList(pick.tags) ? pick.tags.length : 0), 0))}`;
}

/** The Branches button's text: every branch, or what was picked. */
const branchesButtonText = (label: string): string => (label === 'Show All' ? 'All branches' : `Branches: ${label}`);

export type { RefSelection, RepoPick };

export { visibleRemotes, branchKeys, sortedRefNames, everySelected, openingSelection, singleRefsLabel, multiRefsLabel, branchesButtonText };
