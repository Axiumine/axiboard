// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialogs of the uncommitted changes and of the stashes, with the desktop's titles, fields and words.
import { choiceField, runOnce, textField, ticked, toggle, written, type ActionDialog } from './action-dialog';
import type { DialogFacts } from './commit-dialogs';

export function stashPushDialog({ defaults }: DialogFacts): ActionDialog {
  return {
    title: 'Stash uncommitted changes',
    yes: 'Stash Changes',
    fields: () => [textField('message', 'Message'), toggle('includeUntracked', 'Include Untracked', defaults.flag('stashUncommittedChanges', 'includeUntracked'))],
    submit: (values, acts) => runOnce(acts, 'stashPush', { message: written(values, 'message'), includeUntracked: ticked(values, 'includeUntracked') }),
  };
}

const UNCOMMITTED_MODES = [
  ['mixed', 'Mixed - Keep working tree, but reset index'],
  ['hard', 'Hard - Discard all changes'],
] as const;

export function resetUncommittedDialog({ defaults }: DialogFacts): ActionDialog {
  return {
    title: 'Reset uncommitted changes',
    yes: 'Reset',
    fields: () => [choiceField('mode', 'Mode', defaults.word('resetUncommittedChanges', 'mode'), UNCOMMITTED_MODES)],
    submit: async (values, acts) => {
      const mode = written(values, 'mode');
      if (mode === 'hard' && !(await acts.confirm('Reset uncommitted changes', 'This discards all uncommitted changes. Continue?', 'Reset'))) return '';
      return runOnce(acts, 'resetUncommitted', { mode });
    },
  };
}

export function cleanDialog({ defaults }: DialogFacts): ActionDialog {
  return {
    title: 'Clean untracked files',
    yes: 'Clean',
    fields: () => [toggle('removeDirectories', 'Also remove directories', defaults.flag('cleanUntracked', 'removeDirectories'))],
    submit: async (values, acts) => {
      if (!(await acts.confirm('Clean untracked files', 'This permanently deletes untracked files. Continue?', 'Clean'))) return '';
      return runOnce(acts, 'cleanUntracked', { removeDirectories: ticked(values, 'removeDirectories') });
    },
  };
}

/** A stash as the computer is asked about it: its hash lets it check that it is still this one at that place. */
export interface AtStash {
  readonly stashRef: string;
  readonly stashHash: string;
  readonly label: string;
}

const named = (label: string): string => (label ? ` "${label}"` : '');

const ids = ({ stashRef, stashHash }: AtStash) => ({ stashRef, stashHash });

const RESTORES = { stashApply: { verb: 'Apply', dialog: 'applyStash' }, stashPop: { verb: 'Pop', dialog: 'popStash' } } as const;

/** Apply and Pop. Mercurial has no index to reinstate. */
export function restoreStashDialog({ hg, defaults }: DialogFacts, actionId: keyof typeof RESTORES, stash: AtStash): ActionDialog {
  const { verb, dialog } = RESTORES[actionId];
  return {
    title: `${verb} Stash${named(stash.label)}`,
    yes: `${verb} Stash`,
    fields: () => (hg ? [] : [toggle('reinstateIndex', 'Reinstate Index', defaults.flag(dialog, 'reinstateIndex'))]),
    submit: (values, acts) => runOnce(acts, actionId, { ...ids(stash), reinstateIndex: ticked(values, 'reinstateIndex') }),
  };
}

export function stashBranchDialog({ defaults }: DialogFacts, stash: AtStash, invalid: (name: string) => string | null): ActionDialog {
  return {
    title: 'Create Branch from Stash',
    yes: 'Create Branch',
    fields: () => [textField('name', 'Branch Name')],
    submit: async (values, acts) => {
      const name = defaults.refName(written(values, 'name'));
      return invalid(name) ?? (await runOnce(acts, 'stashCreateBranch', { name, ...ids(stash) }));
    },
  };
}
