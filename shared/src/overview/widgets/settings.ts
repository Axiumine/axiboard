// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// widgets/settings.ts — the widgets of what the project's Settings hold: its language servers, its attached folders, the
// changes to the agents' setup that wait for a review, and its data in the database.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { formatBytes } from '../../usage-chart';
import { CATALOG } from '../catalog';
import type { GitSource, GitState } from '../sources-git';
import type { AttachedFolder, FoldersSource, LspServer, LspSource, SetupSource, SpaceSource } from '../sources-files';
import type { Row, Tone, WidgetView } from '../types';
import { fromSources, softSource } from '../view-state';
import type { WidgetDef } from '../widget';
import { branchText, changesSign, countText, numberText } from './git-words';

const SERVER_SIGNS: Readonly<Record<LspServer['state'], { state: string; tone: Tone }>> = {
  on: { state: 'on', tone: 'good' },
  off: { state: 'off', tone: 'neutral' },
  missing: { state: 'not installed', tone: 'warn' },
};

function lspView({ servers }: LspSource): WidgetView {
  if (!servers.length) return { state: 'empty', text: 'No language servers for this project' };
  const on = servers.filter(({ state }) => state === 'on').length;
  const rows = servers.map(({ id, label, state }): Row => ({ key: id, icon: 'server', text: label, ...SERVER_SIGNS[state], open: { op: 'open-tab', tab: 'settings' } }));
  return { state: 'ready', body: { kind: 'rows', rows }, count: `${on} of ${servers.length} on`, total: rows.length };
}

const lsp: WidgetDef = {
  ...CATALOG.lsp,
  sources: ['lsp'],
  shape: 'rows',
  view: (input) => fromSources(input, ['lsp'], ({ lsp: source }) => lspView(source)),
};

/** What git says of a folder, when it could read it. Two folders of one checkout are one part, by the path of the first: its key is where the checkout is. */
type StateOf = (path: string) => GitState | undefined;

function statesIn(git: GitSource | null): StateOf {
  const parts = (git?.parts ?? []).filter(({ failed }) => !failed);
  return (path) => (parts.find(({ repoPath }) => repoPath === path) ?? parts.find(({ key }) => path === key || path.startsWith(`${key}/`)))?.items[0];
}

/** The longest branch that leaves room for the name of its folder, in a narrow card. */
const SHORT_BRANCH = 22;

/** How it is worked in is said in every width, and what changed: a narrow card and a phone leave a detail out. */
function workedIn({ isWorktree, branch }: AttachedFolder, git: GitState | undefined): Pick<Row, 'detail' | 'state' | 'tone'> {
  const mode = isWorktree ? 'worktree' : 'in place';
  // Without git's answer, the branch the worktree was made for.
  const on = git ? branchText(git.branch, git.head) : branch;
  const detail = on ? { detail: on } : {};
  const { state, tone } = git ? changesSign(git) : { state: '', tone: 'good' as const };
  if (tone !== 'good') return { ...detail, state: `${mode} · ${state}`, tone };
  return isWorktree && on && on.length <= SHORT_BRANCH ? { state: `${mode} · ${on}` } : { ...detail, state: mode };
}

function folderRow(folder: AttachedFolder, stateOf: StateOf): Row {
  const { path, name, isWorktree, trouble } = folder;
  const row = { key: path, icon: isWorktree ? ('branch' as const) : ('folder' as const), text: name, open: { op: 'open-tab', tab: 'files', repoPath: path } as const };
  if (trouble) return { ...row, detail: isWorktree ? 'worktree' : 'in place', state: trouble.isGone ? 'not there' : 'cannot be opened', tone: 'bad' };
  return { ...row, ...workedIn(folder, stateOf(path)) };
}

function foldersView({ folders }: FoldersSource, git: GitSource | null): WidgetView {
  if (!folders.length) return { state: 'empty', text: 'No attached folders' };
  const stateOf = statesIn(git);
  // One that cannot be worked in is the first to see.
  const inOrder = [...folders.filter(({ trouble }) => trouble), ...folders.filter(({ trouble }) => !trouble)];
  return { state: 'ready', body: { kind: 'rows', rows: inOrder.map((folder) => folderRow(folder, stateOf)) }, count: numberText(folders.length), total: folders.length };
}

const folders: WidgetDef = {
  ...CATALOG.folders,
  sources: ['folders', 'git'],
  shape: 'rows',
  view: (input) => fromSources(input, ['folders'], ({ folders: source }) => foldersView(source, softSource(input, 'git'))),
};

function setupRow({ path, name, files }: SetupSource['folders'][number]): Row {
  const look = { op: 'open-agent-setup' } as const;
  return { key: path, icon: 'shield', text: name, state: `${countText(files, 'file')} changed`, tone: 'warn', open: look, buttons: [{ label: 'Look', action: look }] };
}

function setupView({ folders: changed }: SetupSource): WidgetView {
  if (!changed.length) return { state: 'empty', text: 'Nothing changed' };
  const rows = changed.map(setupRow);
  return {
    state: 'ready',
    body: { kind: 'rows', rows },
    count: countText(
      changed.reduce((sum, { files }) => sum + files, 0),
      'file',
    ),
    total: rows.length,
  };
}

const setup: WidgetDef = {
  ...CATALOG.setup,
  sources: ['setup'],
  shape: 'rows',
  view: (input) => fromSources(input, ['setup'], ({ setup: source }) => setupView(source)),
};

function spaceView({ bytes, actions, sessions, days }: SpaceSource): WidgetView {
  const open = { op: 'open-tab', tab: 'settings' } as const;
  const old = (count: number, noun: string): { value: string; label: string; hint: string } => ({ value: numberText(count), label: `old ${noun}${count === 1 ? '' : 's'}`, hint: `Older than ${days} days` });
  return {
    state: 'ready',
    body: {
      kind: 'figures',
      figures: [
        { key: 'bytes', value: formatBytes(bytes), label: 'in the database', hint: 'About: the texts of its sessions are not counted', open },
        { key: 'actions', ...old(actions, 'action'), open },
        { key: 'sessions', ...old(sessions, 'session'), open },
      ],
    },
    note: `Old is more than ${days} days ago`,
  };
}

const space: WidgetDef = {
  ...CATALOG.space,
  sources: ['space'],
  shape: 'figures',
  view: (input) => fromSources(input, ['space'], ({ space: source }) => spaceView(source)),
};

export { folders, lsp, setup, setupRow, space };
