// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// forge-lists.ts — the widgets of the issues, all of them and the user's, and of the pull requests that change the same files.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { CATALOG } from '../catalog';
import { partTime } from '../repo-parts';
import type { RepoPart } from '../sources';
import type { IssueItem, IssuesSource, OverlapItem, OverlapsSource } from '../sources-forge';
import type { Row, WidgetView } from '../types';
import { fromSources } from '../view-state';
import { agoText } from '../when';
import type { WidgetDef } from '../widget';
import { iconOf, joined, rowsView, timeIn, type Told } from './forge-words';
import { countText } from './git-words';

const MOST_LABELS = 3;

/** The first labels, and how many more there are. */
function labelsText(labels: readonly string[]): string {
  const more = labels.length - MOST_LABELS;
  return [...labels.slice(0, MOST_LABELS), ...(more > 0 ? [`+${more}`] : [])].join(', ');
}

function issueRow(issue: IssueItem, part: RepoPart<IssueItem>, { told, now, meta }: { told: Told; now: number; meta: string }): Row {
  const { service, repoPath, number, title, labels } = issue;
  return {
    key: `${service}:${part.key}:${number}`,
    icon: iconOf(service, told, 'issue'),
    text: `#${number} ${title}`,
    detail: joined([told.repository && part.name, partTime(part, now), labelsText(labels)]),
    ...(meta && { meta }),
    open: { op: 'open-issue', repoPath, number, ...(service === 'gitlab' && { service }) },
  };
}

const newestFirst = (a: IssueItem, b: IssueItem): number => timeIn(b.createdAt) - timeIn(a.createdAt);

const issuesView = ({ parts }: IssuesSource, now: number): WidgetView =>
  rowsView({
    parts,
    source: 'issues',
    noun: 'open',
    none: 'No open issues',
    order: newestFirst,
    row: (issue, part, told) => issueRow(issue, part, { told, now, meta: issue.comments ? countText(issue.comments, 'comment') : '' }),
  });

const issues: WidgetDef = {
  ...CATALOG.issues,
  sources: ['issues'],
  shape: 'rows',
  opens: { op: 'open-tab', tab: 'git', view: 'issues' },
  view: (input) => fromSources(input, ['issues'], ({ issues: source }) => issuesView(source, input.now)),
};

const myIssuesView = ({ parts }: IssuesSource, now: number): WidgetView =>
  rowsView({
    parts,
    source: 'myIssues',
    noun: 'open',
    none: 'Nothing assigned to you',
    order: newestFirst,
    row: (issue, part, told) => issueRow(issue, part, { told, now, meta: agoText(issue.createdAt, now) }),
  });

const myissues: WidgetDef = {
  ...CATALOG.myissues,
  sources: ['myIssues'],
  shape: 'rows',
  opens: { op: 'open-tab', tab: 'git', view: 'issues' },
  view: (input) => fromSources(input, ['myIssues'], ({ myIssues }) => myIssuesView(myIssues, input.now)),
};

function overlapRow({ service, repoPath, first, second, files }: OverlapItem, part: RepoPart<OverlapItem>, { told, now }: { told: Told; now: number }): Row {
  const sign = service === 'github' ? '#' : '!';
  return {
    key: `${service}:${part.key}:${first.number}:${second.number}`,
    icon: iconOf(service, told, 'pull'),
    tone: 'warn',
    text: `${sign}${first.number} and ${sign}${second.number}`,
    detail: joined([told.repository && part.name, partTime(part, now), first.title, second.title]),
    state: `${countText(files, 'file')} in common`,
    open: service === 'github' ? { op: 'open-pull-request', repoPath, number: first.number } : { op: 'open-merge-request', repoPath, iid: first.number },
  };
}

/** Those with the most files in common, then the newest. */
const mostFirst = (a: OverlapItem, b: OverlapItem): number => b.files - a.files || b.second.number - a.second.number || b.first.number - a.first.number;

function overlapView({ parts }: OverlapsSource, now: number): WidgetView {
  const isCut = parts.some((part) => part.isCut);
  const view = rowsView({
    parts,
    source: 'overlaps',
    noun: 'pairs',
    none: isCut ? 'No overlaps found so far' : 'No overlaps',
    order: mostFirst,
    row: (pair, part, told) => overlapRow(pair, part, { told, now }),
  });
  if (view.state !== 'ready') return view;
  return {
    ...view,
    ...(view.total !== undefined && { count: countText(view.total, 'pair', view.isLeast) }),
    ...(isCut && { note: 'Some pull requests or files were not compared.' }),
  };
}

const overlap: WidgetDef = {
  ...CATALOG.overlap,
  sources: ['overlaps'],
  shape: 'rows',
  opens: { op: 'open-tab', tab: 'git', view: 'pulls' },
  view: (input) => fromSources(input, ['overlaps'], ({ overlaps }) => overlapView(overlaps, input.now)),
};

export { issues, myissues, overlap };
