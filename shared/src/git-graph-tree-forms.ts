// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The forms on the uncommitted changes and on a stash (git-graph-form.ts says what a form is).
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import { defaultsFor, isOn, nameCheck, nameIn, textIn } from './git-graph-form';
import type { ActionForm, FormDefaults } from './git-graph-form';
import { HARD, MIXED } from './git-graph-forms';

function stashPushForm({ given }: FormDefaults): ActionForm {
  return {
    id: 'stashpush',
    title: 'Stash uncommitted changes',
    submit: 'Stash Changes',
    fields: [
      { kind: 'text', id: 'message', label: 'Message', value: '', placeholder: 'Optional' },
      { kind: 'check', id: 'untracked', label: 'Include Untracked', value: defaultsFor('stashUncommittedChanges', given).includeUntracked },
    ],
    run: (values, io) => io.run('stashPush', { message: textIn(values, 'message').trim(), includeUntracked: isOn(values, 'untracked') }),
  };
}

function resetUncommittedForm({ given }: FormDefaults): ActionForm {
  return {
    id: 'resetuncommitted',
    title: 'Reset uncommitted changes',
    submit: 'Reset',
    danger: true,
    asksAgain: true,
    fields: [{ kind: 'choice', id: 'mode', label: 'Mode', value: defaultsFor('resetUncommittedChanges', given).mode, options: [MIXED, HARD] }],
    run: async (values, io) => {
      const mode = textIn(values, 'mode');
      if (mode === 'hard' && !(await io.confirm('This discards all uncommitted changes. Continue?'))) return null;
      return io.run('resetUncommitted', { mode });
    },
  };
}

function cleanUntrackedForm({ given }: FormDefaults): ActionForm {
  return {
    id: 'clean',
    title: 'Clean untracked files',
    submit: 'Clean',
    danger: true,
    asksAgain: true,
    fields: [{ kind: 'check', id: 'dirs', label: 'Also remove directories', value: defaultsFor('cleanUntracked', given).removeDirectories }],
    run: async (values, io) => {
      if (!(await io.confirm('This permanently deletes untracked files. Continue?'))) return null;
      return io.run('cleanUntracked', { removeDirectories: isOn(values, 'dirs') });
    },
  };
}

/** The stash a form is on. `hash`: what a paired device saw there, for the computer to check it is still that one. */
type OnStash = { stashRef?: string | undefined; label?: string | undefined; hash?: string | undefined };

const stashOf = ({ stashRef, hash }: OnStash): Record<string, unknown> => ({ stashRef, ...(hash === undefined ? {} : { stashHash: hash }) });
const quoted = (label: string | undefined): string => (label ? ` "${label}"` : '');

/** Apply, or pop. `hg`: a shelve of Mercurial has no index to put back. */
function restoreStashForm(pop: boolean, { given, hg = false, ...stash }: OnStash & FormDefaults & { hg?: boolean | undefined }): ActionForm {
  const verb = pop ? 'Pop' : 'Apply';
  return {
    id: pop ? 'popstash' : 'applystash',
    title: `${verb} Stash${quoted(stash.label)}`,
    submit: `${verb} Stash`,
    fields: hg ? [] : [{ kind: 'check', id: 'index', label: 'Reinstate Index', value: defaultsFor(pop ? 'popStash' : 'applyStash', given).reinstateIndex }],
    run: (values, io) => io.run(pop ? 'stashPop' : 'stashApply', { ...stashOf(stash), reinstateIndex: isOn(values, 'index') }),
  };
}

function stashBranchForm({ spaces, ...stash }: OnStash & FormDefaults): ActionForm {
  return {
    id: 'stashbranch',
    title: 'Create Branch from Stash',
    submit: 'Create Branch',
    fields: [{ kind: 'text', id: 'name', label: 'Branch Name', value: '', name: true }],
    check: nameCheck(spaces),
    run: (values, io) => io.run('stashCreateBranch', { name: nameIn(values, 'name', spaces), ...stashOf(stash) }),
  };
}

function dropStashForm(stash: OnStash): ActionForm {
  return {
    id: 'dropstash',
    title: 'Drop Stash',
    submit: 'Drop',
    danger: true,
    warning: `Drop stash${quoted(stash.label)}? This cannot be undone.`,
    fields: [],
    run: (_values, io) => io.run('stashDrop', stashOf(stash)),
  };
}

export { stashPushForm, resetUncommittedForm, cleanUntrackedForm, restoreStashForm, stashBranchForm, dropStashForm };
