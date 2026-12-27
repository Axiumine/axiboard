// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// forge.ts — the widgets of the open pull requests and merge requests: all of them, those that wait for the user's review,
// and those on GitLab.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { CATALOG } from '../catalog';
import { partTime } from '../repo-parts';
import type { PullItem, PullsSource, RepoPart } from '../sources';
import type { GitLabSource, MergedPull, MineItem, MineSource, OpenMine } from '../sources-forge';
import type { Action, IconName, Row, Tone, WidgetView } from '../types';
import { fromSources } from '../view-state';
import { agoText } from '../when';
import type { WidgetDef } from '../widget';
import { iconOf, joined, rowsView, timeIn, type Told } from './forge-words';

interface Sign {
  text: string;
  tone: Tone;
}

const FAILED = ['FAILURE', 'ERROR'];
const RUNNING = ['PENDING', 'EXPECTED'];

/** GitLab checks a merge request with one pipeline. */
function checksSign({ checks, service }: PullItem): Sign | null {
  if (checks === null) return null;
  const what = service === 'gitlab' ? 'pipeline' : 'checks';
  if (FAILED.includes(checks)) return { text: `${what} failed`, tone: 'bad' };
  if (RUNNING.includes(checks)) return { text: `${what} running`, tone: 'busy' };
  return checks === 'SUCCESS' ? { text: `${what} passed`, tone: 'good' } : null;
}

const TO_REVIEW: Sign = { text: 'to review', tone: 'info' };
const REVIEWS: Record<NonNullable<PullItem['review']>, Sign> = {
  CHANGES_REQUESTED: { text: 'changes requested', tone: 'warn' },
  APPROVED: { text: 'approved', tone: 'good' },
  REVIEW_REQUIRED: TO_REVIEW,
};

/** All that is known of it, what matters most first: what stops it, then what it waits for. */
function signsOf(pull: PullItem): Sign[] {
  const checks = checksSign(pull);
  const review = pull.review && REVIEWS[pull.review];
  const stopped = checks?.tone === 'bad' || (checks?.tone === 'busy' && pull.review !== 'CHANGES_REQUESTED');
  const known = (stopped ? [checks, review] : [review, checks]).filter((sign) => sign !== null);
  return pull.draft ? [{ text: 'draft', tone: 'neutral' }, ...known] : known;
}

const sizeText = ({ additions, deletions }: PullItem): string => (additions === null || deletions === null ? '' : `+${additions} −${deletions}`);

const isOpenMine = (item: MineItem): item is OpenMine => item.role !== 'merged';
const isMerged = (item: MineItem): item is MergedPull => item.role === 'merged';

const openOf = ({ service, repoPath, number }: PullItem): Action => (service === 'github' ? { op: 'open-pull-request', repoPath, number } : { op: 'open-merge-request', repoPath, iid: number });

const openMerged = ({ service, repoPath, number, url }: MergedPull): Action => (service === 'github' ? { op: 'open-pull-request', repoPath, number, ...(url && { url }) } : { op: 'open-merge-request', repoPath, iid: number, isMerged: true });

/** What a row is drawn with; `signs` are those of its pull request, and never none. */
interface Drawing {
  told: Told;
  now: number;
  icon: IconName;
  signs?: Sign[];
}

function pullRow(pull: PullItem, part: RepoPart<unknown>, { told, now, icon, signs = signsOf(pull) }: Drawing): Row {
  const { service, number, title, author, updatedAt } = pull;
  const [first = { text: 'open', tone: 'neutral' as const }, ...rest] = signs;
  const meta = sizeText(pull) || agoText(updatedAt, now);
  return {
    key: `${service}:${part.key}:${number}`,
    icon: iconOf(service, told, icon),
    tone: first.tone,
    text: `${service === 'github' ? '#' : '!'}${number} ${title}`,
    detail: joined([told.repository && part.name, partTime(part, now), author, ...rest.map(({ text }) => text)]),
    state: first.text,
    ...(meta && { meta }),
    open: openOf(pull),
  };
}

const byChange = (a: PullItem, b: PullItem): number => timeIn(b.updatedAt) - timeIn(a.updatedAt);

const prsView = ({ parts }: PullsSource, now: number): WidgetView =>
  rowsView({
    parts,
    source: 'pulls',
    noun: 'open',
    none: 'No open pull requests',
    order: byChange,
    row: (pull, part, told) => pullRow(pull, part, { told, now, icon: 'pull' }),
  });

const prs: WidgetDef = {
  ...CATALOG.prs,
  sources: ['pulls'],
  shape: 'rows',
  opens: { op: 'open-tab', tab: 'git', view: 'pulls' },
  view: (input) => fromSources(input, ['pulls'], ({ pulls }) => prsView(pulls, input.now)),
};

/** That it is to be reviewed is what the widget says of all of them: a row says what else there is, when there is something. */
function reviewSigns(pull: PullItem): Sign[] {
  const others = signsOf(pull).filter((sign) => sign !== TO_REVIEW);
  return others.length ? others : [TO_REVIEW];
}

function reviewRow(pull: PullItem, part: RepoPart<unknown>, drawing: Omit<Drawing, 'signs'>): Row {
  const { meta = '', detail = '', ...row } = pullRow(pull, part, { ...drawing, signs: reviewSigns(pull) });
  // Beside a button there is little room for the title: the size goes under it.
  return { ...row, detail: joined([detail, meta]), buttons: [{ label: 'Review', action: openOf(pull) }] };
}

function myReviewsView({ parts }: MineSource, now: number): WidgetView {
  const waiting = parts.map((part) => {
    const items = part.items.filter(isOpenMine).filter(({ role }) => role === 'review');
    return { ...part, items, total: items.length };
  });
  return rowsView({
    parts: waiting,
    source: 'mine',
    noun: 'waiting',
    none: 'No reviews waiting for you',
    order: byChange,
    row: (pull, part, told) => reviewRow(pull, part, { told, now, icon: 'pull' }),
  });
}

const myreviews: WidgetDef = {
  ...CATALOG.myreviews,
  sources: ['mine'],
  shape: 'rows',
  opens: { op: 'open-tab', tab: 'git', view: 'pulls' },
  view: (input) => fromSources(input, ['mine'], ({ mine }) => myReviewsView(mine, input.now)),
};

function gitLabView({ parts }: GitLabSource, now: number): WidgetView {
  const view = rowsView({
    parts,
    source: 'gitlab',
    noun: 'open',
    none: 'No open merge requests',
    order: byChange,
    row: (pull, part, told) => pullRow(pull, part, { told, now, icon: 'merge' }),
  });
  // The Git tab may be left on a repository of GitHub, which has other views.
  const repoPath = parts.find(({ items }) => items.length)?.repoPath;
  return view.state === 'ready' && repoPath ? { ...view, opens: { op: 'open-tab', tab: 'git', view: 'gitlab-mrs', repoPath } } : view;
}

const gitlab: WidgetDef = {
  ...CATALOG.gitlab,
  sources: ['gitlab'],
  shape: 'rows',
  opens: { op: 'open-tab', tab: 'git', view: 'gitlab-mrs' },
  view: (input) => fromSources(input, ['gitlab'], ({ gitlab: source }) => gitLabView(source, input.now)),
};

export { checksSign, gitlab, isMerged, isOpenMine, myreviews, openMerged, openOf, prs, pullRow, reviewRow };
