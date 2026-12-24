// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-words.ts — what the widgets of the repositories say in the same words: the branch, where it is against its upstream,
// what changed in it.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { RepoPart } from '../sources';
import type { Upstream } from '../sources-git';
import type { Tone, Trouble, WidgetView } from '../types';
import { agoText } from '../when';

const numberText = (value: number): string => value.toLocaleString('en-US');

/** “1 file”, “3 files”; with `isLeast` “60+ files”. */
const countText = (count: number, noun: string, isLeast = false): string => `${numberText(count)}${isLeast ? '+' : ''} ${noun}${count === 1 && !isLeast ? '' : 's'}`;

/** The branch or, where none is checked out, the commit. */
const branchText = (branch: string | null, head: string | null): string => branch ?? (head ? `detached at ${head.slice(0, 7)}` : 'no branch');

/** “↑2 ↓1”, as of the last fetch. */
function upstreamText(upstream: Upstream | null): string {
  if (!upstream) return 'no upstream';
  return upstream.ahead === null || upstream.behind === null ? 'upstream is gone' : `↑${numberText(upstream.ahead)} ↓${numberText(upstream.behind)}`;
}

/** “+12 −3”, “+12” when no line was removed; empty where the lines are not known, as in a binary file, and where none changed. */
function linesText({ added, removed }: { added: number | null; removed: number | null }): string {
  return [added ? `+${numberText(added)}` : '', removed ? `−${numberText(removed)}` : ''].filter(Boolean).join(' ');
}

/** “2h ago”, “just now”. */
function agoLong(at: number, now: number): string {
  const ago = agoText(at, now);
  return !ago || ago === 'just now' ? ago : `${ago} ago`;
}

/** How much is not committed: the word, and its colour. */
function changesSign({ changed, conflicts, isLeast = false }: { changed: number; conflicts: number; isLeast?: boolean }): { state: string; tone: Tone } {
  if (conflicts > 0) return { state: countText(conflicts, 'conflict'), tone: 'bad' };
  return changed > 0 ? { state: `${numberText(changed)}${isLeast ? '+' : ''} changed`, tone: 'warn' } : { state: 'clean', tone: 'good' };
}

/** Whether a row has to say which repository it is of: it depends on what the project has, and not on what is in it now. */
const isOfSeveral = (parts: readonly RepoPart<unknown>[]): boolean => new Set(parts.map(({ repoPath }) => repoPath).filter(Boolean)).size > 1;

/** Nothing to show: there is none or, when something could not be read, nobody knows. */
const noneOr = (text: string, trouble: Trouble | undefined): WidgetView => (trouble ? { state: 'error', ...trouble } : { state: 'empty', text });

export { agoLong, branchText, changesSign, countText, isOfSeveral, linesText, noneOr, numberText, upstreamText };
