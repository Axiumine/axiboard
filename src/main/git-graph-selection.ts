// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the History's Branches dropdown selects (branches, tags, Show Remote):
// the refs the graph starts from, and the ones it labels its commits with.

import type { GraphOptions, GraphRefs } from './git-graph-service';

/** Whether a name is in a selection: one that is not a list takes them all. */
function picked(selection: string[] | null | undefined): (name: string) => boolean {
  if (!Array.isArray(selection)) return () => true;
  const names = new Set(selection);
  return (name) => names.has(name);
}

/**
 * The selected refs of a repository. A name that is not there any more (a
 * branch deleted after its merge) is left out: git log fails on an unknown
 * one, and the graph would be empty. A remote branch counts only while the
 * remote ones are shown.
 */
export function selectedRefs(refs: Partial<GraphRefs> | null, opts: GraphOptions): GraphRefs {
  const { heads = [], remotes = [], tags = [] } = refs ?? {};
  const branch = picked(opts.branches);
  const tagged = picked(opts.tags);
  return {
    heads: heads.filter((head) => branch(head.name)),
    remotes: opts.showRemote === false ? [] : remotes.filter((remote) => branch(`${remote.remote}/${remote.name}`)),
    tags: opts.showTags === false ? [] : tags.filter((tag) => tagged(tag.name)),
  };
}

/** The branches and tags the selection names one by one: they are looked up before git log. */
export function namedRefs({ branches, tags }: GraphOptions): string[] {
  return [branches, tags].flatMap((names) => (Array.isArray(names) ? names : []));
}

/**
 * What git log starts from, or null when nothing is selected (git would fall
 * back to HEAD). `selected`: selectedRefs of the same options, needed when
 * they name refs one by one. A list of branches restricts the graph to them
 * and to the tags picked one by one; the tags nobody picked bring their own
 * commits only while every branch is selected, or taking every branch out
 * would leave the whole history there, through its release tags.
 */
export function buildRevspec(opts: GraphOptions, selected: GraphRefs): string[] | null {
  const args: string[] = [];
  const allBranches = !Array.isArray(opts.branches);
  if (allBranches) {
    args.push('--branches');
    if (opts.showRemote) args.push('--remotes');
  } else {
    // By their full names: a tag can have the name of a branch.
    args.push(...selected.heads.map((head) => `refs/heads/${head.name}`), ...selected.remotes.map((remote) => `refs/remotes/${remote.remote}/${remote.name}`));
  }
  if (Array.isArray(opts.tags)) args.push(...selected.tags.map((tag) => `refs/tags/${tag.name}`));
  else if (allBranches && opts.showTags !== false) args.push('--tags');
  if (!args.length && !opts.includeReflogCommits) return null;
  if (opts.includeReflogCommits) args.push('--reflog');
  if (opts.firstParentOnly) args.push('--first-parent');
  return args;
}
