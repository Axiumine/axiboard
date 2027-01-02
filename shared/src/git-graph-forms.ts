// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The forms on a commit: branch and tag there, check out, cherry-pick, revert, drop, merge, rebase and reset
// (git-graph-form.ts says what a form is).
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import { defaultsFor, isOn, listIn, nameCheck, nameIn, textIn } from './git-graph-form';
import type { ActionForm, CheckField, ChoiceField, FormAnswer, FormDefaults, FormIo, FormValues } from './git-graph-form';

/** The commit a form is on: its hash, and the short one its title says. */
type OnCommit = { commit?: string | undefined; short?: string | undefined };

/** What a merge or a rebase takes from: `refType` says whether `ref` is a hash, a branch or the branch of a remote. */
type From = { ref?: string | undefined; refType?: string | undefined; remote?: string | undefined };

const SQUASH_FORMATS: ChoiceField['options'] = [
  { value: 'default', label: 'Default' },
  { value: 'git-squash-msg', label: 'Git SQUASH_MSG' },
];

const ALREADY = /already exists/i;

/** " main" after a title, or nothing on no branch. */
const named = (branch: string | null | undefined): string => (branch ? ` ${branch}` : '');

const noFastForward = (value: boolean): CheckField => ({ kind: 'check', id: 'noff', label: 'Create a new commit even if fast-forward is possible', value });

/** Squash, and the message it takes once it is ticked. Mercurial has no squash. */
function squashFields(defaults: { squashCommits: boolean; squashMessageFormat: string }): [CheckField, ChoiceField] {
  return [
    { kind: 'check', id: 'squash', label: 'Squash Commits', value: defaults.squashCommits },
    { kind: 'choice', id: 'squashformat', label: 'Squash Message Format', value: defaults.squashMessageFormat, options: SQUASH_FORMATS, shown: (values) => isOn(values, 'squash') },
  ];
}

/** Which parent of a merge commit an action takes, by its number; no field for another commit. */
function parentField(parents: readonly (string | null | undefined)[]): ChoiceField[] {
  if (parents.length < 2) return [];
  return [{ kind: 'choice', id: 'parent', label: 'Parent', value: '1', options: parents.map((hash, i) => ({ value: String(i + 1), label: `${i + 1}. ${(hash ?? '').slice(0, 8)}` })) }];
}

/** The parent chosen, for a merge commit alone. */
const parentIn = (values: FormValues): number | undefined => (textIn(values, 'parent') ? Number(textIn(values, 'parent')) : undefined);

/** Makes a branch or a tag; when the name is taken, and the user says so, the old one goes first. */
async function makeOrReplace(io: FormIo, { make, remove, question }: { make: () => Promise<FormAnswer>; remove: () => Promise<FormAnswer>; question: string }): Promise<FormAnswer> {
  const made = await make();
  if (!made.error || !ALREADY.test(made.error) || !(await io.confirm(question))) return made;
  const removed = await remove();
  return removed.error ? removed : make();
}

function createBranchForm({ commit, given, spaces }: OnCommit & FormDefaults): ActionForm {
  return {
    id: 'createbranch',
    title: 'Create Branch',
    submit: 'Create Branch',
    fields: [
      { kind: 'text', id: 'name', label: 'Name', value: '', name: true },
      { kind: 'check', id: 'checkout', label: 'Check out', value: defaultsFor('createBranch', given).checkOut },
    ],
    check: nameCheck(spaces),
    run: (values, io) => {
      const name = nameIn(values, 'name', spaces);
      return makeOrReplace(io, {
        make: () => io.run('createBranch', { name, commit, checkOut: isOn(values, 'checkout') }),
        remove: () => io.run('deleteBranch', { name, forceDelete: true, remotes: [] }),
        question: `A branch named "${name}" already exists. Replace it?`,
      });
    },
  };
}

/** The fields of Add Tag: the message only for an annotated tag, the remotes only when it is pushed and there are several. */
function addTagFields(remotes: readonly string[], suggested: string | undefined, given: FormDefaults['given']): ActionForm['fields'] {
  const defaults = defaultsFor('addTag', given);
  const types: ChoiceField['options'] = [
    { value: 'annotated', label: 'Annotated' },
    { value: 'lightweight', label: 'Lightweight' },
  ];
  return [
    { kind: 'text', id: 'name', label: 'Name', value: suggested ?? '', name: true },
    { kind: 'choice', id: 'type', label: 'Type', value: defaults.type, options: types },
    { kind: 'text', id: 'message', label: 'Message', value: '', placeholder: 'Optional', lines: true, enabled: (values) => textIn(values, 'type') === 'annotated' },
    { kind: 'check', id: 'push', label: 'Push to remote', value: defaults.pushToRemote },
    ...(remotes.length > 1 ? [{ kind: 'remotes' as const, id: 'remotes', names: remotes, value: remotes, shown: (values: FormValues) => isOn(values, 'push') }] : []),
  ];
}

function addTagForm({ commit, short, remotes, suggested, given, spaces }: OnCommit & FormDefaults & { remotes: readonly string[]; suggested?: string | undefined }): ActionForm {
  // The tag this form has already made when only its push failed: trying again pushes it, and does not ask to replace it.
  let made: { name: string; answer: FormAnswer } | null = null;
  const push = async (values: FormValues, io: FormIo, name: string): Promise<string | undefined> => {
    const to = remotes.length > 1 ? listIn(values, 'remotes') : remotes;
    if (!isOn(values, 'push') || !to.length) return undefined;
    const pushed = await io.runEach(
      'pushTag',
      to.map((remote) => ({ tagName: name, remotes: [remote] })),
    );
    return pushed.error;
  };
  return {
    id: 'addtag',
    title: `Add tag to commit ${short ?? ''}`,
    submit: 'Add Tag',
    fields: addTagFields(remotes, suggested, given),
    check: nameCheck(spaces),
    run: async (values, io) => {
      const name = nameIn(values, 'name', spaces);
      const answer =
        made?.name === name
          ? made.answer
          : await makeOrReplace(io, {
              make: () => io.run('addTag', { name, commit, type: textIn(values, 'type'), message: textIn(values, 'message') }),
              remove: () => io.run('deleteTag', { name, remotes: [] }),
              question: `A tag named "${name}" already exists. Replace it?`,
            });
      if (answer.error) return answer;
      made = { name, answer };
      const failed = await push(values, io, name);
      return failed ? { error: `The tag ${name} was created, but pushing it failed:\n${failed}` } : answer;
    },
  };
}

/** `always`: the field that skips this form for the rest of the session, kept by each app for the repository. */
function checkoutCommitForm({ commit, short }: OnCommit): ActionForm {
  return {
    id: 'checkoutcommit',
    title: `Checkout Commit ${short ?? ''}`,
    submit: 'Checkout Commit',
    warning: 'Checking out a specific commit leaves the repository in a detached HEAD state.',
    fields: [{ kind: 'check', id: 'always', label: 'Always Accept (skip this confirmation for the rest of the session)', value: false }],
    run: (_values, io) => io.run('checkoutCommit', { commit }),
  };
}

type OnParents = OnCommit & { parents?: readonly (string | null | undefined)[] | undefined };

function cherryPickForm({ commit, short, parents = [], given }: OnParents & FormDefaults): ActionForm {
  const defaults = defaultsFor('cherryPick', given);
  return {
    id: 'cherrypick',
    title: `Cherry Pick Commit ${short ?? ''}`,
    submit: 'Cherry Pick',
    fields: [...parentField(parents), { kind: 'check', id: 'nocommit', label: 'No Commit', value: defaults.noCommit }, { kind: 'check', id: 'recordorigin', label: 'Record Origin', value: defaults.recordOrigin }],
    run: (values, io) => io.run('cherryPick', { commit, noCommit: isOn(values, 'nocommit'), recordOrigin: isOn(values, 'recordorigin'), parent: parentIn(values) }),
  };
}

function revertForm({ commit, short, parents = [] }: OnParents): ActionForm {
  const fields = parentField(parents);
  return {
    id: 'revert',
    title: `Revert Commit ${short ?? ''}`,
    submit: 'Revert',
    ...(fields.length ? {} : { hint: 'Reverts this commit on top of the current branch.' }),
    fields,
    run: (values, io) => io.run('revert', { commit, parent: parentIn(values) }),
  };
}

function dropCommitForm({ commit, short }: OnCommit): ActionForm {
  return {
    id: 'dropcommit',
    title: 'Drop Commit',
    submit: 'Drop',
    danger: true,
    warning: `Are you sure you want to drop commit ${short ?? ''}? This cannot be undone.`,
    fields: [],
    run: (_values, io) => io.run('dropCommit', { commit }),
  };
}

/** Puts a file back as it was at a commit. */
function resetFileForm({ commit, short, path }: OnCommit & { path?: string | undefined }): ActionForm {
  return {
    id: 'resetfile',
    title: 'Reset File to this Revision',
    submit: 'Reset File',
    danger: true,
    warning: `Reset "${path ?? ''}" in the working tree to its content at ${short || commit || ''}? Uncommitted changes to this file will be lost.`,
    fields: [],
    run: (_values, io) => io.run('resetFileToRevision', { commit, relPath: path }),
  };
}

/** `hg`: what Mercurial does not have (a squash, the date of a rebase) is not asked. */
type Into = { into?: string | null | undefined; hg?: boolean | undefined };

function mergeForm({ into, ref, refType, remote, given, hg = false }: From & Into & FormDefaults): ActionForm {
  const defaults = defaultsFor('merge', given);
  const [squash, format] = squashFields(defaults);
  const noCommit: CheckField = { kind: 'check', id: 'nocommit', label: 'No Commit', value: defaults.noCommit };
  return {
    id: 'merge',
    title: `Merge into current branch${named(into)}`,
    submit: 'Merge',
    fields: hg ? [noFastForward(defaults.noFastForward), noCommit] : [noFastForward(defaults.noFastForward), squash, noCommit, format],
    run: (values, io) => io.run('merge', { ref, refType, remote, noFastForward: isOn(values, 'noff'), squash: isOn(values, 'squash'), noCommit: isOn(values, 'nocommit'), squashMessageFormat: textIn(values, 'squashformat') }),
  };
}

function pullBranchForm({ into, remote, shortName, given, hg = false }: Into & FormDefaults & { remote?: string | undefined; shortName?: string | undefined }): ActionForm {
  const defaults = defaultsFor('pullBranch', given);
  return {
    id: 'pull',
    title: `Pull into current branch${named(into)}`,
    submit: 'Pull',
    fields: [noFastForward(defaults.noFastForward), ...(hg ? [] : squashFields(defaults))],
    run: (values, io) => io.run('pullBranch', { remote, shortName, noFastForward: isOn(values, 'noff'), squash: isOn(values, 'squash'), squashMessageFormat: textIn(values, 'squashformat') }),
  };
}

/** `interactive`: whether the app can open the terminal an interactive rebase is run in. */
function rebaseForm({ into, ref, refType, remote, label, given, hg = false, interactive }: From & Into & FormDefaults & { label?: string | undefined; interactive: boolean }): ActionForm {
  const defaults = defaultsFor('rebase', given);
  const on = { upstream: ref, refType, remote };
  const all: CheckField[] = [
    { kind: 'check', id: 'ignoredate', label: 'Ignore Date (non-interactive rebase only)', value: defaults.ignoreDate },
    { kind: 'check', id: 'interactive', label: 'Launch Interactive Rebase in new Terminal', value: defaults.launchInteractiveRebase },
  ];
  const offered = interactive ? all : all.slice(0, 1);
  return {
    id: 'rebase',
    title: `Rebase current branch${named(into)} on ${label || ref || ''}`,
    submit: 'Rebase',
    fields: hg ? [] : offered,
    // rebaseInteractive runs nothing: it answers the command, for the terminal the app opens in the repository.
    run: (values, io) => (isOn(values, 'interactive') ? io.run('rebaseInteractive', on) : io.run('rebase', { ...on, ignoreDate: isOn(values, 'ignoredate') })),
  };
}

const MIXED = { value: 'mixed', label: 'Mixed - Keep working tree, but reset index' };
const HARD = { value: 'hard', label: 'Hard - Discard all changes' };

function resetToCommitForm({ commit, into, given }: OnCommit & Into & FormDefaults): ActionForm {
  const options = [{ value: 'soft', label: 'Soft - Keep all changes, but reset head' }, MIXED, HARD];
  return {
    id: 'resettocommit',
    title: `Reset current branch${named(into)} to this commit`,
    submit: 'Reset',
    fields: [{ kind: 'choice', id: 'mode', label: 'Mode', value: defaultsFor('resetCurrentBranchToCommit', given).mode, options }],
    run: async (values, io) => {
      const mode = textIn(values, 'mode');
      if (mode === 'hard' && !(await io.confirm('This discards all uncommitted and committed changes since this point. Continue?'))) return null;
      return io.run('resetToCommit', { commit, mode });
    },
  };
}

export { MIXED, HARD, createBranchForm, addTagForm, checkoutCommitForm, cherryPickForm, revertForm, dropCommitForm, resetFileForm, mergeForm, pullBranchForm, rebaseForm, resetToCommitForm };
