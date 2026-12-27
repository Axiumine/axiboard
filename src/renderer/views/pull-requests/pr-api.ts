// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pull Requests view's calls of the preload, by name, and what main answers them with. Every field of an answer
// may be missing: a failed call gives the error alone.
import { fieldsIn, reasonOf } from '../../../common/unknown-values';
import type { Check, ChecksSummary, Commit } from './commits-checks-helpers';
import type { PrHead, PrThread, PrTimelineItem } from './conversation';
import type { PrTexts } from './search';
import type { Pr, PrFile, PrRepoData, Remote } from './tab';

type Head = PrHead & { title?: string; headOid?: string; mine?: boolean; pendingReviewId?: string | null };
type Answer = { ok?: boolean; error?: string; code?: string; [key: string]: unknown };
// The repository comes with a call that worked, and with no other.
export type ListAnswer = Answer & { remotes?: Remote[]; remote?: string } & ({ ok: true; repo: NonNullable<PrRepoData['open']>['repo']; items?: Pr[]; totalCount?: number; truncated?: boolean } | { ok?: false });
export type PageAnswer = Answer & { items?: Pr[]; totalCount?: number; hasNextPage?: boolean; endCursor?: string };
export type FilesAnswer = Answer & { files?: PrFile[]; truncated?: boolean };
export type TextsAnswer = Answer & { items?: (PrTexts & { number: number })[] };
export type ChangeAnswer = Answer & { message?: string };
/** What main answers the detail's calls with, each filling its own fields. */
export type DetailAnswer = ChangeAnswer & {
  pr?: Head;
  timeline?: { items?: PrTimelineItem[]; hasNextPage?: boolean; endCursor?: string | null };
  threads?: PrThread[];
  commits?: Commit[];
  totalCount?: number;
  truncated?: boolean;
  checks?: Check[];
  summary?: ChecksSummary;
  rollup?: string | null;
  headOid?: string;
  viewed?: Record<string, string>;
  files?: PrFile[];
  text?: string;
};

const isCall = (value: unknown): value is (...args: unknown[]) => unknown => typeof value === 'function';

/** Call a preload method; a missing one or a throw comes back as { error }. The caller says what the call answers. */
function prApi<A extends Answer = Answer>(name: string, ...args: unknown[]): Promise<A>;
async function prApi(name: string, ...args: unknown[]): Promise<unknown> {
  const fn = typeof window !== 'undefined' ? fieldsIn(window.api)[name] : null;
  if (!isCall(fn)) return { error: 'This version of Axiboard cannot do that.' };
  try {
    return (await fn(...args)) || { error: 'No answer from Axiboard.' };
  } catch (err) {
    return { error: reasonOf(err) };
  }
}

export { prApi };
export type { Answer };
