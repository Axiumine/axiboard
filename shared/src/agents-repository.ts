// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents and the squads that a repository has in its .axiboard-team folder: their shapes, and the words of how each
// one is, what a look at it brings and what a write of it changes. What main refuses comes in its own words.
//
// Shared with Axiboard Server: no DOM, no Node.

import { importItemLine } from './agents-squads-text';
import type { AgentPackageFile } from './remote/dto-agents-package';
import type { AgentsImportItem } from './remote/dto-agents-squads';

type RepositoryItemKind = AgentsImportItem['what'];

/**
 * How a file of the repository and what is here stand:
 * - `new`: nobody here follows it, and nobody has its name.
 * - `another`: nobody here follows it, and an agent or a squad that is here, one of the catalog too, has its name.
 * - `same`: nothing changed since the last import or write, or the two say the same.
 * - `changedThere`, `changedHere`, `changedBoth`: who changed since then.
 * - `gone`: one that is here follows a file that the folder no longer has.
 * - `unreadable`: `reason` says why.
 */
type RepositoryItemState = 'new' | 'another' | 'same' | 'changedThere' | 'changedHere' | 'changedBoth' | 'gone' | 'unreadable';

interface RepositoryItem {
  what: RepositoryItemKind;
  /** What the repository calls it: the name of its folder, or of its file. */
  id: string;
  name: string;
  state: RepositoryItemState;
  /** Why it cannot be read; '' when it can. */
  reason: string;
  /**
   * The one that follows it, or with `another` the one that has its name: its id is a profile's, `catalog:<id>` for one
   * of the catalog that is nobody's yet, or a squad's. A squad is always approved. null when there is none.
   */
  here: { id: string; name: string; approved: boolean } | null;
}

interface RepositoryAgents {
  /** What the other calls take: the address of the repository without credentials, or its path. */
  repository: string;
  name: string;
  /** The working copy that is read and written, and its branch: '' on none, and outside git. */
  folder: string;
  branch: string;
  projectIds: string[];
  /** Those of its team folder, and those here that follow one it no longer has. A repository with none can be written to. */
  items: RepositoryItem[];
  /** Why none of it is read: the folder does not answer, or its team folder is a link. '' when it is read. */
  problem: string;
}

interface RepositoryLookItem extends AgentsImportItem {
  /** The same files as they are here now, to compare; none for a new one. */
  before: AgentPackageFile[];
}

/** Something found in the texts that would be written, by file. */
interface RepositoryFinding {
  file: string;
  what: string;
  count: number;
}

/** What a write would put in the working copy. Its paths start from the root of it. */
interface RepositoryWritePreview {
  /** What writeRepositoryFiles takes; null when something stops it. */
  token: string | null;
  folder: string;
  branch: string;
  /** Those that are new or change; `before` is null for a new one. None when the folder says it already. */
  files: (AgentPackageFile & { before: string | null })[];
  /** Those that go. */
  removed: string[];
  /** While there is one, nothing can be written: the agent is to be corrected first. */
  stops: RepositoryFinding[];
  /** To look at, as an email address. */
  warnings: RepositoryFinding[];
  notes: string[];
}

const REPOSITORY_WORDS = {
  title: 'From your repositories',
  about: 'Agents and squads that your repositories share in their .axiboard-team folder. They do nothing until you import them.',
  none: 'None of your repositories has such a folder. To make one, choose Share in a repository… in the menu of an agent or of a squad.',
  unread: 'The repositories could not be read.',
  readingList: 'Reading the repositories…',
  reading: 'Reading…',
  readAgain: 'Read again',
  waits: 'Waits for your approval',
  author: 'The name of a repository does not say who wrote these texts. Read them before you import.',
  agentApproved: 'Once approved, it works in all your projects, not only in this repository.',
  squadImported: 'A squad works in all your projects as soon as it is imported, not only in this repository. Each agent it brings waits for your approval.',
  replace: 'Replace mine',
  onlyHere: 'Here, and not in the repository',
  lookAt: 'Look at',
  notes: 'What happens',
  share: 'Share in a repository…',
  repository: 'Repository',
  pick: 'Choose a repository…',
  noRepository: 'None of your projects has a folder to write in. Add a project first.',
  readers: 'Whoever can see this repository can read these texts.',
  git: 'The files go in the working copy. Nothing is staged, committed or pushed: that is yours to do.',
  stopped: 'Nothing can be written: take out what is listed here first.',
  stops: 'What stops it',
  removed: 'Taken out of the repository',
  nothingToWrite: 'The repository has it already, as it is here. No file changes.',
  follows: 'No file changed. From now on it follows the file of this repository.',
  changes: 'Open Changes',
} as const;

/** What can be done with a row: look at it and import it, write it in the repository, or stop following its file. */
type RowAction = 'look' | 'write' | 'stop';

const STATES: Record<RepositoryItemState, { text: string; actions: readonly RowAction[] }> = {
  new: { text: 'Not here yet', actions: ['look'] },
  same: { text: 'Up to date', actions: [] },
  changedThere: { text: 'Changed in the repository', actions: ['look'] },
  changedHere: { text: 'Changed by you', actions: ['write'] },
  changedBoth: { text: 'Changed on both sides', actions: ['look', 'write'] },
  another: { text: 'You have another', actions: ['look'] },
  gone: { text: 'No longer in this folder', actions: ['stop'] },
  unreadable: { text: 'It cannot be read.', actions: [] },
};

const actionsOf = ({ state }: RepositoryItem): readonly RowAction[] => STATES[state].actions;

/** Whether it is here through this file and no session can use it before the user's yes. */
const isWaiting = ({ state, here }: RepositoryItem): boolean => state !== 'another' && here?.approved === false;

/** How a row is. One that is here under another name has that name too. */
function stateText(item: RepositoryItem): string {
  const { state, what, name, reason, here } = item;
  const { text } = STATES[state];
  if (state === 'unreadable') return `${text} ${reason}`;
  if (state === 'another') return [`${text} ${what} with this name`, ...(here && here.name !== name ? [here.name] : [])].join(': ');
  return isWaiting(item) ? `${text} · ${REPOSITORY_WORDS.waits}` : text;
}

const kindName = (what: RepositoryItemKind): string => (what === 'squad' ? 'Squad' : 'Agent');

/** The working copy that is read and written, with its branch when it is on one. */
const placeText = ({ folder, branch }: Pick<RepositoryAgents, 'folder' | 'branch'>): string => (branch ? `${folder}, on ${branch}` : folder);

/** Those the list shows: the others have nothing to look at, and can only be written to. */
const shownRepositories = (repositories: readonly RepositoryAgents[]): RepositoryAgents[] => repositories.filter(({ items, problem }) => items.length > 0 || problem !== '');

/** What is shared: an agent of the user's or a squad, by its id here. */
interface SharedHere {
  readonly what: RepositoryItemKind;
  readonly id: string;
}

const isFollowed = ({ items }: RepositoryAgents, { what, id }: SharedHere): boolean => items.some((item) => item.what === what && item.state !== 'another' && item.here?.id === id);

/** The repository to write in: the one the user picked, else the only one there is, else the one that has it already. */
function chosenOf(all: readonly RepositoryAgents[], picked: string, shared: SharedHere): RepositoryAgents | undefined {
  if (picked) return all.find(({ repository }) => repository === picked);
  return all.length === 1 ? all[0] : all.find((one) => isFollowed(one, shared));
}

/** What was found, in a line; how to begin when it is nothing. */
function foundText(repositories: readonly RepositoryAgents[]): string {
  if (repositories.length === 0) return REPOSITORY_WORDS.none;
  const count = repositories.reduce((sum, { items }) => sum + items.length, 0);
  return `${count} ${count === 1 ? 'agent or squad' : 'agents and squads'} in ${repositories.length} ${repositories.length === 1 ? 'repository' : 'repositories'}.`;
}

const stoppedText = (name: string, repository: string): string => `${name} no longer follows ${repository}. It stays here as it is.`;

const replaceNote = (what: RepositoryItemKind, mine: string): string => `Off, it comes in as a new ${what}, and ${mine} stays as it is. On, ${mine} takes these texts and follows this repository.`;

const LOOK_STATES = [
  { status: 'new', text: 'new' },
  { status: 'replaces', text: 'changed' },
  { status: 'same', text: 'the same' },
] as const;

const countedText = (parts: readonly (readonly [number, string])[]): string =>
  parts
    .filter(([count]) => count > 0)
    .map(([count, words]) => `${count} ${words}`)
    .join(' · ');

/** What an import would bring, in a line. */
const lookText = (items: readonly RepositoryLookItem[]): string => countedText(LOOK_STATES.map(({ status, text }) => [items.filter((item) => item.status === status).length, text]));

const lookItemLine = ({ what, status }: Pick<RepositoryLookItem, 'what' | 'status'>): string => (status === 'same' ? `${kindName(what)} · as it is here already` : importItemLine({ what, status }));

/** A file with what it says now where it goes; null when there is none. */
interface FileChange {
  path: string;
  text: string;
  before: string | null;
}

const isChanged = ({ text, before }: FileChange): boolean => before !== null && before !== text;

function fileState(file: FileChange): string {
  if (file.before === null) return 'new';
  return isChanged(file) ? 'changed' : 'the same';
}

/** What a write would change, in a line. */
function writeText({ stops, files, removed }: Pick<RepositoryWritePreview, 'stops' | 'files' | 'removed'>): string {
  if (stops.length > 0) return REPOSITORY_WORDS.stopped;
  const changed = files.filter(isChanged).length;
  const said = countedText([
    [files.length - changed, 'new'],
    [changed, 'changed'],
    [removed.length, 'removed'],
  ]);
  return said || REPOSITORY_WORDS.nothingToWrite;
}

function writtenText({ folder, files }: { folder: string; files: number }): string {
  if (files === 0) return REPOSITORY_WORDS.follows;
  return `${files} ${files === 1 ? 'file' : 'files'} changed in ${folder}. Nothing was staged or committed: review the changes and commit them yourself.`;
}

export { REPOSITORY_WORDS, actionsOf, isWaiting, stateText, kindName, placeText, shownRepositories, chosenOf, foundText, stoppedText, replaceNote, lookText, lookItemLine, isChanged, fileState, writeText, writtenText };
export type { RepositoryItemKind, RepositoryItemState, RepositoryItem, RepositoryAgents, RepositoryLookItem, RepositoryFinding, RepositoryWritePreview, RowAction, FileChange };
