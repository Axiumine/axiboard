// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-graph.ts — what the small commit graph says of a commit, in both apps: its names, and all there is to know of it.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { CommitRef, GraphCommit } from '../sources-git';
import { agoLong } from './git-words';

const ORDER: readonly CommitRef['kind'][] = ['head', 'branch', 'tag', 'remote'];

/** The names of a commit, `most` of them: what is checked out, then the branches. A remote's branch where its own is says nothing more. */
function refsShown(refs: readonly CommitRef[], most: number): { shown: CommitRef[]; more: number } {
  const own = new Set(refs.filter(({ kind }) => kind === 'head' || kind === 'branch').map(({ name }) => name));
  const all = refs
    .filter(({ kind, name }) => kind !== 'remote' || !own.has(name.slice(name.indexOf('/') + 1)))
    .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  return { shown: all.slice(0, most), more: Math.max(0, all.length - most) };
}

/** Its subject, its names, who made it and when. */
function commitTitle({ hash, subject, author, at, refs }: GraphCommit, now: number): string {
  return [subject, refs.map(({ name }) => name).join(', '), [author, agoLong(at, now), hash.slice(0, 7)].filter(Boolean).join(' · ')].filter(Boolean).join('\n');
}

export { commitTitle, refsShown };
