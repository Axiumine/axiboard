// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// forge.ts — the widgets of what the repositories have on GitHub and GitLab.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { CATALOG } from '../catalog';
import { itemsOf, partsSummary, partTime } from '../repo-parts';
import type { PullItem, PullsSource, RepoPart } from '../sources';
import type { IconName, Row, Tone, WidgetView } from '../types';
import { fromSources } from '../view-state';
import { agoText } from '../when';
import type { WidgetDef } from '../widget';

interface Sign { text: string; tone: Tone }

const FAILED = ['FAILURE', 'ERROR'];
const RUNNING = ['PENDING', 'EXPECTED'];

function checksSign({ checks }: PullItem): Sign | null {
  if (checks === null) return null;
  if (FAILED.includes(checks)) return { text: 'checks failed', tone: 'bad' };
  if (RUNNING.includes(checks)) return { text: 'checks running', tone: 'busy' };
  return checks === 'SUCCESS' ? { text: 'checks passed', tone: 'good' } : null;
}

const REVIEWS: Record<NonNullable<PullItem['review']>, Sign> = {
  CHANGES_REQUESTED: { text: 'changes requested', tone: 'warn' },
  APPROVED: { text: 'approved', tone: 'good' },
  REVIEW_REQUIRED: { text: 'to review', tone: 'info' },
};

/** All that is known of it, what matters most first: what stops it, then what it waits for. */
function signsOf(pull: PullItem): Sign[] {
  const checks = checksSign(pull);
  const review = pull.review && REVIEWS[pull.review];
  const stopped = checks?.tone === 'bad' || (checks?.tone === 'busy' && pull.review !== 'CHANGES_REQUESTED');
  const known = (stopped ? [checks, review] : [review, checks]).filter(sign => sign !== null);
  return pull.draft ? [{ text: 'draft', tone: 'neutral' }, ...known] : known;
}

const sizeText = ({ additions, deletions }: PullItem): string => (additions === null || deletions === null ? '' : `+${additions} −${deletions}`);

/**
 * What the rows of a project need to say, and those of another do not: which repository, and which service. It depends on
 * the repositories it has, and not on which of them have pull requests now.
 */
interface Told { repository: boolean; service: boolean }

const isMoreThanOne = (values: readonly (string | null)[]): boolean => new Set(values.filter(Boolean)).size > 1;

const toldOf = (parts: PullsSource['parts']): Told =>
  ({ repository: isMoreThanOne(parts.map(({ repoPath }) => repoPath)), service: isMoreThanOne(parts.map(({ service }) => service)) });

function pullRow(pull: PullItem, part: RepoPart<PullItem>, told: Told, now: number): Row {
  const { service, repoPath, number, title, author, updatedAt } = pull;
  const isGitHub = service === 'github';
  const [first = { text: 'open', tone: 'neutral' as const }, ...rest] = signsOf(pull);
  const icon: IconName = told.service ? service : 'pull';
  const meta = sizeText(pull) || agoText(updatedAt, now);
  return {
    key: `${service}:${part.key}:${number}`, icon, tone: first.tone,
    text: `${isGitHub ? '#' : '!'}${number} ${title}`,
    detail: [told.repository ? part.name : '', partTime(part, now), author, ...rest.map(({ text }) => text)].filter(Boolean).join(' · '),
    state: first.text,
    ...(meta && { meta }),
    open: isGitHub ? { op: 'open-pull-request', repoPath, number } : { op: 'open-merge-request', repoPath, iid: number },
  };
}

const changedAt = ({ updatedAt }: PullItem): number => (updatedAt ? Date.parse(updatedAt) || 0 : 0);

function prsView({ parts }: PullsSource, now: number): WidgetView {
  const { trouble, ...summary } = partsSummary(parts, 'pulls', 'open');
  // What could not be read may well have some: “none” would be a guess.
  if (!itemsOf(parts).length) return trouble ? { state: 'error', ...trouble } : { state: 'empty', text: 'No open pull requests' };
  const told = toldOf(parts);
  const pulls = parts.flatMap(part => part.items.map(pull => ({ pull, part }))).sort((a, b) => changedAt(b.pull) - changedAt(a.pull));
  return {
    state: 'ready',
    body: { kind: 'rows', rows: pulls.map(({ pull, part }) => pullRow(pull, part, told, now)) },
    ...summary,
    ...(trouble && { trouble }),
  };
}

const prs: WidgetDef = {
  ...CATALOG.prs,
  sources: ['pulls'],
  shape: 'rows',
  opens: { op: 'open-tab', tab: 'git', view: 'pulls' },
  view: input => fromSources(input, ['pulls'], ({ pulls }) => prsView(pulls, input.now)),
};

export { checksSign, prs };
