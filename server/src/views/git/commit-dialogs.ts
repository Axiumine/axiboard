// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialogs on one commit, with the desktop's titles, fields and words: Add Tag, Create Branch, Checkout, Cherry
// Pick, Revert a merge, Reset.
import { choiceField, namedBy, onCheckout, remoteSwitches, replacing, runEach, runOnce, shownValue, textField, ticked, tickedRemotes, toggle, written, type ActionDialog, type Acts, type Defaults } from './action-dialog';
import type { Field, FormValues } from '../../ui/form-model';

export interface DialogFacts {
  readonly hg: boolean;
  readonly defaults: Defaults;
  /** The names of the repository's remotes. */
  readonly remotes: readonly string[];
}

export interface AtCommit {
  readonly hash: string;
  readonly shortHash: string;
  readonly parents: readonly string[];
}

const TAG_TYPES = [
  ['annotated', 'Annotated'],
  ['lightweight', 'Lightweight'],
] as const;

/** Whether a tag of this type can be pushed: Mercurial's lightweight one stays in its repository. */
const pushable = ({ hg, remotes }: DialogFacts, type: unknown): boolean => remotes.length > 0 && !(hg && type === 'lightweight');

function tagFields(facts: DialogFacts, suggested: string, values: FormValues): Field[] {
  const { defaults, remotes } = facts;
  const type = shownValue(values, 'type', defaults.word('addTag', 'type'));
  const push = shownValue(values, 'push', defaults.flag('addTag', 'pushToRemote')) === true;
  const remoteFields = push && remotes.length > 1 ? remoteSwitches(remotes, remotes) : [];
  return [
    textField('name', 'Name', suggested),
    choiceField('type', 'Type', defaults.word('addTag', 'type'), TAG_TYPES),
    ...(type === 'annotated' ? [textField('message', 'Message', '', true)] : []),
    ...(pushable(facts, type) ? [toggle('push', 'Push to remote', defaults.flag('addTag', 'pushToRemote')), ...remoteFields] : []),
  ];
}

/** The remotes a new tag goes to: the ticked ones, or the only one. */
function tagTargets(facts: DialogFacts, values: FormValues): readonly string[] {
  if (!pushable(facts, values['type']) || !ticked(values, 'push')) return [];
  return facts.remotes.length > 1 ? tickedRemotes(values, facts.remotes) : facts.remotes;
}

export function addTagDialog(facts: DialogFacts, commit: AtCommit, suggested: string): ActionDialog {
  // The tag made already when only its push failed: sending again pushes it, and asks to replace nothing.
  let made = '';
  const create = async (acts: Acts, name: string, values: FormValues): Promise<string> => {
    const params = { name, commit: commit.hash, type: written(values, 'type'), message: written(values, 'message') };
    return replacing(acts, { make: () => acts.run('addTag', params), remove: () => acts.run('deleteTag', { name }), what: 'tag', name });
  };
  return {
    title: `Add tag to commit ${commit.shortHash}`,
    yes: 'Add Tag',
    fields: (values) => tagFields(facts, suggested, values),
    submit: async (values, acts) => {
      const { name, invalid } = namedBy(values, facts.defaults);
      if (invalid) return invalid;
      if (made !== name) {
        const why = await create(acts, name, values);
        if (why) return why;
        made = name;
      }
      const failed = await runEach(
        acts,
        'pushTag',
        tagTargets(facts, values).map((remote) => ({ tagName: name, remotes: [remote] })),
      );
      return failed ? `The tag ${name} was created, but pushing it failed:\n${failed}` : null;
    },
  };
}

export function createBranchDialog({ defaults }: DialogFacts, commit: AtCommit): ActionDialog {
  return {
    title: 'Create Branch',
    yes: 'Create Branch',
    fields: () => [textField('name', 'Name'), toggle('checkOut', 'Check out', defaults.flag('createBranch', 'checkOut'))],
    submit: async (values, acts) => {
      const { name, invalid } = namedBy(values, defaults);
      if (invalid) return invalid;
      const params = { name, commit: commit.hash, checkOut: ticked(values, 'checkOut') };
      const why = await replacing(acts, { make: () => acts.run('createBranch', params), remove: () => acts.run('deleteBranch', { name, forceDelete: true }), what: 'branch', name });
      return why || null;
    },
  };
}

const DETACHED_WARNING = 'Checking out a specific commit leaves the repository in a detached HEAD state.';

/** The repositories whose checkouts of a commit are not asked about any more, while the program runs. */
const alwaysAccepted = new Set<string>();

export const alwaysAccepts = (repository: string): boolean => alwaysAccepted.has(repository);

export function checkoutCommitDialog(repository: string, commit: AtCommit): ActionDialog {
  return {
    title: `Checkout Commit ${commit.shortHash}`,
    yes: 'Checkout Commit',
    note: DETACHED_WARNING,
    fields: () => [toggle('always', 'Always Accept (skip this confirmation for the rest of the session)', false)],
    submit: async (values, acts) => {
      const why = await acts.run('checkoutCommit', { commit: commit.hash });
      if (why) return why;
      if (ticked(values, 'always')) alwaysAccepted.add(repository);
      return null;
    },
  };
}

const parentField = ({ parents }: AtCommit): Field =>
  choiceField(
    'parent',
    'Parent',
    '1',
    parents.map((parent, at) => [String(at + 1), `${at + 1}. ${parent.slice(0, 8)}`] as const),
  );

const isMerge = ({ parents }: AtCommit): boolean => parents.length >= 2;

const parentOf = (commit: AtCommit, values: FormValues): { parent?: number } => (isMerge(commit) ? { parent: Number(written(values, 'parent')) } : {});

export function cherryPickDialog({ defaults }: DialogFacts, commit: AtCommit): ActionDialog {
  const own = [toggle('noCommit', 'No Commit', defaults.flag('cherryPick', 'noCommit')), toggle('recordOrigin', 'Record Origin', defaults.flag('cherryPick', 'recordOrigin'))];
  return {
    title: `Cherry Pick Commit ${commit.shortHash}`,
    yes: 'Cherry Pick',
    fields: () => (isMerge(commit) ? [parentField(commit), ...own] : own),
    submit: (values, acts) => onCheckout(acts, 'cherryPick', { commit: commit.hash, noCommit: ticked(values, 'noCommit'), recordOrigin: ticked(values, 'recordOrigin'), ...parentOf(commit, values) }),
  };
}

/** Of a merge, which has a parent to pick; another commit is reverted after a yes alone. */
export function revertDialog(commit: AtCommit): ActionDialog {
  return {
    title: `Revert Commit ${commit.shortHash}`,
    yes: 'Revert',
    fields: () => [parentField(commit)],
    submit: (values, acts) => onCheckout(acts, 'revert', { commit: commit.hash, ...parentOf(commit, values) }),
  };
}

const RESET_MODES = [
  ['soft', 'Soft - Keep all changes, but reset head'],
  ['mixed', 'Mixed - Keep working tree, but reset index'],
  ['hard', 'Hard - Discard all changes'],
] as const;

export function resetDialog({ defaults }: DialogFacts, commit: AtCommit, branch: string | null): ActionDialog {
  const named = branch ? ` ${branch}` : '';
  return {
    title: `Reset current branch${named} to this commit`,
    yes: 'Reset',
    fields: () => [choiceField('mode', 'Mode', defaults.word('resetCurrentBranchToCommit', 'mode'), RESET_MODES)],
    submit: async (values, acts) => {
      const mode = written(values, 'mode');
      if (mode === 'hard' && !(await acts.confirm(`Reset to ${commit.shortHash}`, 'This discards all uncommitted and committed changes since this point. Continue?', 'Reset'))) return '';
      // A commit made meanwhile would go with it.
      return (await acts.moved(true)) || (await runOnce(acts, 'resetToCommit', { commit: commit.hash, mode }));
    },
  };
}
