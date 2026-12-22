// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a repeating task waits for before it starts: any one of these signals. Pure, no I/O.
import { fieldsOf, isList, isRecord } from '../../common/unknown-values';

interface Condition {
  /** A branch head, local or on the remote, with a commit not seen before. */
  commits: boolean;
  /** A commit with a check that has newly failed. */
  checks: boolean;
  /** An open pull or merge request updated since the last look. */
  pulls: boolean;
  /** A command whose output changes, or null. */
  command: string | null;
}

/** The condition as it is saved, or null when it names no signal. Its keys keep one order: the saved JSON is compared. */
function normalizeCondition(value: unknown): Condition | null {
  const given = fieldsOf(value);
  const condition: Condition = {
    commits: given.commits === true,
    checks: given.checks === true,
    pulls: given.pulls === true,
    command: (typeof given.command === 'string' && given.command.trim()) || null,
  };
  return condition.commits || condition.checks || condition.pulls || condition.command ? condition : null;
}

/** What one repository folder was seen to hold; the command's output, as a hash, is under the key ''. */
interface FolderState {
  local?: string[];
  remote?: string[];
  failing?: string[];
  /** The newest update of an open pull request and of a failed pipeline, by the server's clock; 0 for none. */
  pulls?: number;
  pipelines?: number;
  command?: string;
}

/**
 * The starting state of a task, by folder. A key that is missing was never read
 * and is taken without news; an empty list or a 0 was read and held nothing.
 */
type State = Record<string, FolderState>;

/** How many times a day a task with a condition starts by itself. */
const MAX_STARTS_PER_DAY = 8;

const texts = (value: unknown): string[] | undefined =>
  (isList(value) ? value.filter((item): item is string => typeof item === 'string') : undefined);
const mark = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined);

function folderState(value: unknown): FolderState {
  const { local, remote, failing, pulls, pipelines, command } = fieldsOf(value);
  const read = { local: texts(local), remote: texts(remote), failing: texts(failing), pulls: mark(pulls), pipelines: mark(pipelines), command: typeof command === 'string' ? command : undefined };
  return Object.fromEntries(Object.entries(read).filter(([, item]) => item !== undefined));
}

/** The saved state, or null when there is none. */
function parseState(json: string | null): State | null {
  const value: unknown = json === null ? null : JSON.parse(json);
  if (!isRecord(value)) return null;
  return Object.fromEntries(Object.entries(value).map(([folder, read]) => [folder, folderState(read)]));
}

/** The branch heads read that no saved head names, and those saved; only the sides that were read before count. */
function freshHeads(saved: FolderState, read: FolderState): { fresh: string[]; known: string[] } {
  const known = new Set([...(saved.local ?? []), ...(saved.remote ?? [])]);
  const heads = [...(saved.local ? read.local ?? [] : []), ...(saved.remote ? read.remote ?? [] : [])];
  return { fresh: [...new Set(heads)].filter(head => !known.has(head)), known: [...known] };
}

const higher = (saved: number | undefined, read: number | undefined): boolean => saved !== undefined && read !== undefined && read > saved;

function failedAnew(saved: FolderState, read: FolderState): boolean {
  const before = saved.failing;
  return (!!before && !!read.failing?.some(sha => !before.includes(sha))) || higher(saved.pipelines, read.pipelines);
}

const changed = (saved: FolderState, read: FolderState): boolean => saved.command !== undefined && read.command !== undefined && saved.command !== read.command;

const SIGNALS: [string, (saved: FolderState, read: FolderState) => boolean][] = [
  ['failed checks', failedAnew],
  ['updated pull requests', (saved, read) => higher(saved.pulls, read.pulls)],
  ['the command\'s output changed', changed],
];

/** What is new in `read` since `saved`, in words; `commits` says whether git found a commit not seen before. */
function newsOf(saved: State, read: State, commits: boolean): string[] {
  const news = SIGNALS.filter(([, isNew]) => Object.entries(read).some(([folder, now]) => isNew(saved[folder] ?? {}, now))).map(([words]) => words);
  return commits ? ['new commits', ...news] : news;
}

/** What was read over what was saved; what was not read stays. A closed pull request does not lower a mark. */
function mergeState(saved: State | null, read: State): State {
  const merged: State = { ...saved };
  for (const [folder, now] of Object.entries(read)) {
    const before = merged[folder] ?? {};
    const next: FolderState = { ...before, ...now };
    for (const key of ['pulls', 'pipelines'] as const) {
      const [was, is] = [before[key], now[key]];
      if (was !== undefined && is !== undefined) next[key] = Math.max(was, is);
    }
    merged[folder] = next;
  }
  return merged;
}

const two = (value: number): string => String(value).padStart(2, '0');

/** The local day of `date`, as YYYY-MM-DD: the daily limit starts over with it. */
function dayOf(date: Date): string {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export { normalizeCondition, parseState, freshHeads, newsOf, mergeState, dayOf, MAX_STARTS_PER_DAY };
export type { Condition, FolderState, State };
