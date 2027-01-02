// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of pull requests narrowed by People and by the search, a repository at a time, as the desktop narrows it
// (views/pull-requests/tab-views.ts): what is left goes into one list as it would without them.
import { prByPeople, prPromptText, prSearchIn, type PromptKind, type Search, type SearchWhere } from '@axiboard/shared/pulls-search';
import { prVisible, type PrFilterKey, type PullRequest, type PullRequestRepo, type RepoPullRequest, type RepoPullRequests } from './model';
import { NO_TEXTS, type PullTexts } from './texts';

export type Narrowing = { filter: readonly PrFilterKey[]; people: string[]; search: Search };

/** Of a repository, what the states filter and People leave: the search looks through these. */
export function candidatesOf(side: RepoPullRequests, { filter, people }: Pick<Narrowing, 'filter' | 'people'>): RepoPullRequests {
  const open = new Set(side.open.map((pr) => pr.number));
  const isIn = (pr: PullRequest) => prVisible(pr, filter) && prByPeople(pr, people);
  // An open one hides the same number in a page.
  return { ...side, open: side.open.filter(isIn), pages: side.pages.filter((pr) => !open.has(pr.number) && isIn(pr)) };
}

/** How far the search has read, over every repository. */
export type SearchProgress = { total: number; read: number; unread: number; failed: number; error: string };

export type Narrowed = { sides: RepoPullRequests[]; where: ReadonlyMap<string, SearchWhere>; progress: SearchProgress };

/** What names a pull request among several repositories. */
export const rowKey = (folder: string, number: number): string => `${folder}#${number}`;

/** `sides` (candidatesOf) with only what the search finds; `textsOf` gives a repository's texts. */
export function narrow(sides: readonly RepoPullRequests[], search: Search, textsOf: (folder: string) => PullTexts | undefined): Narrowed {
  const where = new Map<string, SearchWhere>();
  const progress: SearchProgress = { total: 0, read: 0, unread: 0, failed: 0, error: '' };
  const left = sides.map((side): RepoPullRequests => {
    const all = [...side.open, ...side.pages];
    const texts = textsOf(side.key) ?? NO_TEXTS;
    const found = prSearchIn(all, texts, search);
    const failed = all.filter((pr) => texts.failed.has(pr.number) && !texts.map.has(pr.number)).length;
    progress.total += all.length;
    progress.read += found.read;
    progress.unread += found.unread;
    progress.failed += failed;
    if (failed && !progress.error) progress.error = texts.error ?? '';
    for (const [number, at] of found.where) where.set(rowKey(side.key, number), at);
    const isFound = (pr: PullRequest) => found.where.has(pr.number);
    return { ...side, open: side.open.filter(isFound), pages: side.pages.filter(isFound) };
  });
  return { sides: left, where, progress };
}

const count = (n: number): string => `${n} pull request${n === 1 ? '' : 's'}`;

/** The line over the rows while there is a search: why it stopped, how far it has read, or how many match. */
export function searchLine({ total, read, unread, failed, error }: SearchProgress, matches: number): { text: string; state: 'failed' | 'reading' | 'done' } {
  if (failed && error) return { text: `${count(failed)} could not be searched: ${error}`, state: 'failed' };
  if (unread) return { text: `Searching descriptions, comments and files: ${read} of ${total} read`, state: 'reading' };
  return { text: `${matches} of ${count(total)} match`, state: 'done' };
}

/** A prompt about the pull requests shown, each repository's naming its own, one after the other. */
export function promptOf(kind: PromptKind, rows: readonly RepoPullRequest[], repoOf: (folder: string) => PullRequestRepo | undefined): string {
  const byRepo = new Map<string, PullRequest[]>();
  for (const { key, pr } of rows) byRepo.set(key, [...(byRepo.get(key) ?? []), pr]);
  return [...byRepo]
    .map(([folder, prs]) => prPromptText(kind, prs, repoOf(folder)))
    .filter(Boolean)
    .join('\n');
}

const COPIED: Record<PromptKind, string> = { numbers: 'the numbers', titles: 'the numbers and titles' };

/** What is said once a prompt is on the clipboard. */
export const promptCopied = (kind: PromptKind, shown: number): string => `Copied a prompt with ${COPIED[kind]} of ${count(shown)}.`;

/** What the prompt's menu is about. */
export const promptTitle = (shown: number): string => (shown ? `${count(shown)} shown` : 'No pull requests shown');
