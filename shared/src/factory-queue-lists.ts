// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The work items of the three sources as a screen holds them while it reads them, and the order of the keys the user picked: the
// desktop's queue dialog and the phone's read the same rules. Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { FactoryLevel, FactorySource, WorkProvenance } from './factory-types';
import { LEVEL_LABELS } from './factory-labels';

const SOURCES: readonly FactorySource[] = ['plan', 'todo', 'issue'];

/** What these rules read of a work item. */
interface Listed {
  key: string;
  title: string;
}

type Loaded<I extends Listed = Listed> = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ready'; items: I[] };

type Lists<I extends Listed = Listed> = Partial<Record<FactorySource, Loaded<I>>>;

/** The source a work item key belongs to (`plan:<id>`), or undefined for a key of no source. */
function sourceOf(key: string): FactorySource | undefined {
  return SOURCES.find((source) => key.startsWith(`${source}:`));
}

/**
 * The keys picked that an item of a list read so far has, in the order shown (plan, todos, issues). A mark of an item that is
 * gone (ticked, deleted) is in no list: it has no row to untick, so it is not run.
 */
function orderedKeys(lists: Lists, picked: ReadonlySet<string>): string[] {
  return SOURCES.flatMap((source) => {
    const loaded = lists[source];
    return loaded?.status === 'ready' ? loaded.items.map((item) => item.key) : [];
  }).filter((key) => picked.has(key));
}

/** `keys` with the ones the user ordered first, in their order, then the rest as they were. */
function inOrder(keys: readonly string[], order: readonly string[]): string[] {
  const first = order.filter((key) => keys.includes(key));
  return [...first, ...keys.filter((key) => !first.includes(key))];
}

/** `keys` with `key` moved `delta` places (-1 up, 1 down); the same order when it cannot move. */
function moveKey(keys: readonly string[], key: string, delta: -1 | 1): string[] {
  const from = keys.indexOf(key);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= keys.length) return [...keys];
  const next = [...keys];
  next.splice(from, 1);
  next.splice(to, 0, key);
  return next;
}

/** The title of the item with `key` in the lists read so far, or the key itself. */
function titleOf(lists: Lists, key: string): string {
  for (const loaded of Object.values(lists)) {
    const item = loaded.status === 'ready' ? loaded.items.find((one) => one.key === key) : undefined;
    if (item) return item.title;
  }
  return key;
}

/** The words of the queue picker ("Run the queue" and "Run one item"), as the desktop's dialog and the phone's sheet say them. */
const TAB_LABELS: Readonly<Record<FactorySource, string>> = { plan: 'Plan', todo: 'Todos', issue: 'Issues' };

const FILTER_PLACEHOLDER = 'Filter by title';
const NO_MATCH = 'Nothing matches the filter.';
const FOLDER_LABEL = 'Folder';
const DEFAULT_FOLDER = 'Default folder';
const LEVEL_FIELD = 'Level for this run';
const LOADING = 'Loading...';
const TRY_AGAIN = 'Try again';

/** What a tab says when its list has no item. */
const EMPTY: Readonly<Record<FactorySource, string>> = {
  plan: 'No plan items.',
  todo: 'No open todos.',
  issue: 'No open issues with the factory label.',
};

const queueTitle = (one: boolean): string => (one ? 'Run one item' : 'Run the queue');

/** The button that runs the picked items: `Run 3`, or `Run` for the one item. */
const runLabel = (one: boolean, count: number): string => (one ? 'Run' : `Run ${count}`);

/** The levels of a run, from the least far to the furthest. */
const LEVELS: readonly FactoryLevel[] = Object.keys(LEVEL_LABELS).filter((key): key is FactoryLevel => key in LEVEL_LABELS);

/** The levels a run may be given: up to the one the project's autonomy allows. */
const levelsUpTo = (highest: FactoryLevel): readonly FactoryLevel[] => LEVELS.slice(0, LEVELS.indexOf(highest) + 1);

/** The folder of an issue is its repository's: a run that sends it to another folder is refused, and the hint says so. */
const ISSUE_FOLDER_HINT = 'An issue is built in the folder of its repository (the default folder): choose the default folder to run it.';

/** The hint under the folder choice, or null: it applies to a folder chosen for a run that has an issue in it. */
function issueFolderHint(folder: string, keys: readonly string[]): string | null {
  return folder === '' || !keys.some((key) => key.startsWith('issue:')) ? null : ISSUE_FOLDER_HINT;
}

/** Whose label of an issue is not trusted, and who opened an issue from outside. */
const INSIDERS: readonly string[] = ['OWNER', 'MEMBER', 'COLLABORATOR'];

/** Who labeled an issue the autopilot may not start, or null (a trusted labeler, or no label; only an issue has one). */
const untrustedLabeler = ({ provenance }: { provenance: WorkProvenance }): string | null => (!provenance.trusted && provenance.labeledBy ? provenance.labeledBy : null);

/** Whether an issue was opened by someone from outside, whose label a person must vouch for. */
const fromOutside = ({ provenance }: { provenance: WorkProvenance }): boolean => !provenance.trusted && !INSIDERS.includes(provenance.authorAssociation ?? '');

const labeledByText = (login: string): string => `Labeled by ${login}`;
const OUTSIDE_AUTHOR = 'outside author';
const TRUST_BUTTON = 'Trust this bot';
const JOB_TITLE = 'This item already has a job';

/** Only a bot's label can be trusted (a person's is vouched for by the project's own list). */
const canTrust = (login: string): boolean => login.endsWith('[bot]');

/** What the user confirms before a bot's label starts issues by itself. */
const trustQuestion = (login: string): string => `Trust ${login}? From now on an issue it labels starts by itself, at the levels that start work alone.`;

/** The line after an issue's title: its number and who opened it. */
const issueMeta = (item: { id: string; provenance: WorkProvenance }): string => (item.provenance.author ? `#${item.id} · @${item.provenance.author}` : `#${item.id}`);

/** `picked` with `key` ticked or unticked; a radio holds only the one picked. */
function toggled(picked: ReadonlySet<string>, key: string, radio: boolean): Set<string> {
  const next = new Set(radio ? [] : picked);
  if (picked.has(key) && !radio) next.delete(key);
  else next.add(key);
  return next;
}

/** The items whose title has the filter's words in it, the case of the letters aside. */
function matching<I extends Listed>(items: readonly I[], filter: string): I[] {
  const needle = filter.trim().toLowerCase();
  return items.filter((item) => item.title.toLowerCase().includes(needle));
}

export {
  DEFAULT_FOLDER,
  EMPTY,
  FILTER_PLACEHOLDER,
  FOLDER_LABEL,
  INSIDERS,
  ISSUE_FOLDER_HINT,
  JOB_TITLE,
  LEVEL_FIELD,
  LOADING,
  NO_MATCH,
  OUTSIDE_AUTHOR,
  SOURCES,
  TAB_LABELS,
  TRUST_BUTTON,
  TRY_AGAIN,
  canTrust,
  fromOutside,
  inOrder,
  issueFolderHint,
  issueMeta,
  labeledByText,
  levelsUpTo,
  matching,
  moveKey,
  orderedKeys,
  queueTitle,
  runLabel,
  sourceOf,
  titleOf,
  toggled,
  trustQuestion,
  untrustedLabeler,
};
export type { Listed, Loaded, Lists };
