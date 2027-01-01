// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search of the pull requests: its line, and the reading of what it looks through beyond a row (descriptions,
// comments and the paths of changed files, never code), a few pull requests at a time, while a search is on.
import type { RepoRef } from '@axiboard/shared/issues-model';
import { PR_TEXTS_BATCH, PR_TEXTS_PARALLEL, prParseSearch, prSearchMatch, prSearchStatusText, prTextsStale, type PrTexts, type PrTextsAnswer, type Search, type SearchWhere } from '@axiboard/shared/pulls-search-model';
import type { PullRequest } from '@axiboard/shared/remote/dto-review';
import { useEffect, useState, type ReactNode } from 'react';
import type { Link } from '../../link/link';
import { messageOf, useHoldsEscape, useKeys, useShell } from '../../ui/hooks';
import { TextField } from '../../ui/kit';
import { useTheme } from '../../ui/theme';

export interface Searching {
  readonly text: string;
  readonly search: Search;
  /** The line is being written. */
  readonly typing: boolean;
  readonly type: (text: string) => void;
  readonly open: () => void;
  /** Keeps the search and gives the keys back to the list. */
  readonly keep: () => void;
  readonly end: () => void;
}

export function useSearch(): Searching {
  const [text, setText] = useState('');
  const [typing, setTyping] = useState(false);
  const end = (): void => {
    setText('');
    setTyping(false);
  };
  return { text, search: prParseSearch(text), typing, type: setText, open: () => setTyping(true), keep: () => setTyping(false), end };
}

export function SearchLine({ searching, focused }: Readonly<{ searching: Searching; focused: boolean }>): ReactNode {
  const theme = useTheme();
  const live = focused && searching.typing;
  useHoldsEscape(live);
  useKeys(live, [
    { key: 'return', label: 'keep', run: searching.keep },
    { key: 'escape', label: 'end search', run: searching.end },
  ]);
  return (
    <box height={1} flexShrink={0} flexDirection="row" paddingLeft={1}>
      <text flexShrink={0} fg={theme.accent}>
        {'Search '}
      </text>
      <box flexGrow={1} flexShrink={1} flexBasis={0} flexDirection="row">
        <TextField value={searching.text} onChange={searching.type} focused={live} placeholder="Words of titles, comments, files; *.sql for files" />
      </box>
    </box>
  );
}

interface Kept {
  readonly texts: Map<number, PrTexts>;
  readonly failed: Set<number>;
  readonly pending: Set<number>;
  running: number;
  error: string;
}

const KEPT = new WeakMap<Link, Map<string, Kept>>();

/** What was read of a repository's pull requests: kept while the program runs, as GitHub counts every read. */
function keptOf(link: Link, { projectId, folder, remote }: RepoRef): Kept {
  const mine = KEPT.get(link) ?? new Map<string, Kept>();
  KEPT.set(link, mine);
  const key = [projectId, folder, remote ?? ''].join('\n');
  const kept = mine.get(key) ?? { texts: new Map(), failed: new Set<number>(), pending: new Set<number>(), running: 0, error: '' };
  mine.set(key, kept);
  return kept;
}

/** The texts that came are kept; those GitHub did not give are not asked again until a retry. */
function note(kept: Kept, numbers: readonly number[], answer: PrTextsAnswer): void {
  const got = new Set<number>();
  for (const item of answer.items ?? []) {
    kept.texts.set(item.number, item);
    got.add(item.number);
  }
  const missing = numbers.filter((number) => !got.has(number));
  if (!missing.length) return;
  for (const number of missing) kept.failed.add(number);
  kept.error = answer.items ? 'GitHub did not give them.' : answer.error || 'GitHub could not be read.';
}

async function read(link: Link, ref: RepoRef, kept: Kept, numbers: number[]): Promise<void> {
  kept.running += 1;
  for (const number of numbers) kept.pending.add(number);
  try {
    const remote = ref.remote ? { remote: ref.remote } : {};
    note(kept, numbers, await link.computer('get-pull-request-texts', ref.projectId, ref.folder, { numbers, ...remote }));
  } catch (error) {
    note(kept, numbers, { error: messageOf(error) });
  }
  kept.running -= 1;
  for (const number of numbers) kept.pending.delete(number);
}

/** The pull requests of one repository the search looks through. */
export interface Group {
  readonly ref: RepoRef;
  readonly prs: readonly PullRequest[];
}

export interface Searched {
  /** Where the words were found; null for one that does not answer the search, or is not read yet. */
  readonly whereOf: (ref: RepoRef, pr: PullRequest) => SearchWhere | null;
  /** The line over the list while a search is on, and whether some could not be read. */
  readonly status: string;
  readonly failed: boolean;
  readonly retry: () => void;
}

/** What the search finds among the groups, reading the texts it still needs. */
export function useSearched(groups: readonly Group[], search: Search): Searched {
  const { link } = useShell();
  const [, setRead] = useState(0);
  const on = search.terms.length > 0;
  const whereOf: Searched['whereOf'] = (ref, pr) => {
    const found = prSearchMatch(pr, keptOf(link, ref).texts.get(pr.number), search);
    return found.match ? found.where : null;
  };
  // After every draw: what is wanted and neither read nor on its way is asked, two requests at once for a repository.
  useEffect(() => {
    if (!on) return;
    for (const { ref, prs } of groups) {
      const kept = keptOf(link, ref);
      const need = prs.filter((pr) => !kept.pending.has(pr.number) && !kept.failed.has(pr.number) && prTextsStale(kept.texts.get(pr.number), pr)).map((pr) => pr.number);
      while (kept.running < PR_TEXTS_PARALLEL && need.length) void read(link, ref, kept, need.splice(0, PR_TEXTS_BATCH)).then(() => setRead((was) => was + 1));
    }
  });
  const counts = { failed: 0, error: '', read: 0, unread: 0, total: 0, matching: 0 };
  for (const { ref, prs } of groups) {
    const kept = keptOf(link, ref);
    for (const pr of prs) {
      counts.total += 1;
      if (kept.texts.has(pr.number)) counts.read += 1;
      else if (kept.failed.has(pr.number)) counts.failed += 1;
      else counts.unread += 1;
      if (whereOf(ref, pr)) counts.matching += 1;
    }
    counts.error ||= kept.error;
  }
  const retry = (): void => {
    for (const { ref } of groups) {
      const kept = keptOf(link, ref);
      kept.failed.clear();
      kept.error = '';
    }
    setRead((was) => was + 1);
  };
  const failed = on && counts.failed > 0;
  return { whereOf, status: on ? prSearchStatusText(counts) : '', failed, retry };
}
