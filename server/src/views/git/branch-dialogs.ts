// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialogs of the local and remote branches, with the desktop's titles, fields and words: Rename, Delete, Push,
// Checkout a remote one, Fetch into, Pull, Merge and Rebase.
import { choiceField, firstRemote, onCheckout, remoteSwitches, runEach, runOnce, shownValue, textField, ticked, tickedRemotes, toggle, written, type ActionDialog, type Acts } from './action-dialog';
import type { DialogFacts } from './commit-dialogs';
import type { Field, FormValues } from '../../ui/form-model';
import { validateRefName } from '@axiboard/shared/git-dialogs';

/** A name asked for in one field, refused where git would refuse it. */
function nameDialog({ defaults }: DialogFacts, asked: { title: string; yes: string; label: string; initial: string; send: (name: string, acts: Acts) => Promise<string | null> }): ActionDialog {
  return {
    title: asked.title,
    yes: asked.yes,
    fields: () => [textField('name', asked.label, asked.initial)],
    submit: async (values, acts) => {
      const name = defaults.refName(written(values, 'name'));
      return validateRefName(name) ?? (await asked.send(name, acts));
    },
  };
}

export const renameBranchDialog = (facts: DialogFacts, oldName: string): ActionDialog => nameDialog(facts, { title: `Rename Branch ${oldName}`, yes: 'Rename Branch', label: 'New Name', initial: oldName, send: (newName, acts) => runOnce(acts, 'renameBranch', { oldName, newName }) });

export const checkoutRemoteDialog = (facts: DialogFacts, remote: string, shortName: string): ActionDialog =>
  nameDialog(facts, { title: `Checkout Branch ${remote}/${shortName}`, yes: 'Checkout Branch', label: 'Name', initial: shortName, send: (name, acts) => runOnce(acts, 'checkoutRemoteBranch', { remote, shortName, name }) });

/** "Also delete on the remote(s)", and which, among those that have it. */
export function alsoRemoteFields(values: FormValues, label: string, remotes: readonly string[]): Field[] {
  if (!remotes.length) return [];
  return [toggle('alsoRemote', label, false), ...(ticked(values, 'alsoRemote') ? remoteSwitches(remotes, []) : [])];
}

export const alsoRemoteTargets = (values: FormValues, remotes: readonly string[]): string[] => (ticked(values, 'alsoRemote') ? tickedRemotes(values, remotes) : []);

export const andOn = (remotes: readonly string[]): string => (remotes.length ? ` It is deleted on ${remotes.join(', ')} too.` : '');

/** Deletes it; one that is not merged after a second yes. */
async function deleteBranch(acts: Acts, params: { name: string; forceDelete: boolean; deleteOnRemotes: string[] }): Promise<string | null> {
  const why = await acts.run('deleteBranch', params);
  if (!why) return null;
  if (params.forceDelete || !/not fully merged/i.test(why)) return why;
  if (!(await acts.confirm('Force Delete', `Branch "${params.name}" is not fully merged. Force delete anyway?`, 'Force Delete'))) return why;
  return runOnce(acts, 'deleteBranch', { ...params, forceDelete: true });
}

/** `remotes`: those with a branch of the same name. */
export function deleteBranchDialog({ defaults }: DialogFacts, name: string, remotes: readonly string[]): ActionDialog {
  return {
    title: `Delete Branch ${name}`,
    yes: 'Delete Branch',
    fields: (values) => [toggle('forceDelete', 'Force Delete', defaults.flag('deleteBranch', 'forceDelete')), ...alsoRemoteFields(values, 'Also delete the branch on the remote(s) selected below', remotes)],
    submit: async (values, acts) => {
      const deleteOnRemotes = alsoRemoteTargets(values, remotes);
      if (!(await acts.confirm(`Delete ${name}`, `Delete branch ${name}?${andOn(deleteOnRemotes)}`, 'Delete Branch'))) return '';
      return deleteBranch(acts, { name, forceDelete: ticked(values, 'forceDelete'), deleteOnRemotes });
    },
  };
}

const LOST = 'This replaces the branch on the remote with yours. Commits there that yours does not have are lost.';
const LEASE = `${LOST} It is refused if the remote changed since it was last fetched.`;

/** Mercurial has no lease to force with, and no upstream to set. */
function forceField({ hg, defaults }: DialogFacts): Field {
  const saved = defaults.word('pushBranch', 'force');
  // A saved default of Git's alone forces nothing in Mercurial.
  const value = hg && saved === 'lease' ? 'none' : saved;
  return choiceField('force', 'Force', value, [['none', 'None'], ['force', 'Force'], ...(hg ? [] : [['lease', 'Force With Lease'] as const])]);
}

function pushFields(facts: DialogFacts): Field[] {
  const upstream = facts.hg ? [] : [toggle('setUpstream', 'Set Upstream', facts.defaults.flag('pushBranch', 'setUpstream'))];
  return [...remoteSwitches(facts.remotes, firstRemote(facts.remotes)), ...upstream, forceField(facts)];
}

/** `where` names the repository, with several shown. */
export function pushDialog(facts: DialogFacts, branch: string, where = ''): ActionDialog {
  return {
    title: `Push Branch ${branch}${where}`,
    yes: 'Push Branch',
    fields: () => pushFields(facts),
    submit: async (values, acts) => {
      const chosen = tickedRemotes(values, facts.remotes);
      if (!chosen.length) return 'Select at least one remote.';
      const force = written(values, 'force');
      if (force !== 'none' && !(await acts.confirm(`Force push ${branch} to ${chosen.join(', ')}${where}`, force === 'lease' ? LEASE : LOST, 'Force Push'))) return '';
      const setUpstream = ticked(values, 'setUpstream');
      const failed = await runEach(
        acts,
        'pushBranch',
        chosen.map((remote) => ({ remotes: [remote], branch, setUpstream, force })),
      );
      return failed || null;
    },
  };
}

export function fetchIntoDialog({ defaults }: DialogFacts, remote: string, shortName: string): ActionDialog {
  return {
    title: `Fetch into Local Branch ${shortName}`,
    yes: 'Fetch',
    fields: () => [toggle('forceFetch', 'Force Fetch', defaults.flag('fetchIntoLocalBranch', 'forceFetch'))],
    submit: async (values, acts) => {
      const forceFetch = ticked(values, 'forceFetch');
      if (forceFetch && !(await acts.confirm(`Force Fetch into ${shortName}`, `Commits of ${shortName} that ${remote}/${shortName} does not have are lost. Continue?`, 'Fetch'))) return '';
      return runOnce(acts, 'fetchIntoLocalBranch', { remote, shortName, localName: shortName, forceFetch });
    },
  };
}

const SQUASH_FORMATS = [
  ['default', 'Default'],
  ['git-squash-msg', 'Git SQUASH_MSG'],
] as const;

type MergeDialog = 'merge' | 'pullBranch';

/** "Squash Commits", and the message of the squash while it is on. Mercurial squashes no merge. */
function squashFields({ hg, defaults }: DialogFacts, dialog: MergeDialog, values: FormValues): Field[] {
  if (hg) return [];
  const squash = shownValue(values, 'squash', defaults.flag(dialog, 'squashCommits')) === true;
  const format = squash ? [choiceField('squashMessageFormat', 'Squash Message Format', defaults.word(dialog, 'squashMessageFormat'), SQUASH_FORMATS)] : [];
  return [toggle('squash', 'Squash Commits', defaults.flag(dialog, 'squashCommits')), ...format];
}

const noFastForward = ({ defaults }: DialogFacts, dialog: MergeDialog): Field => toggle('noFastForward', 'Create a new commit even if fast-forward is possible', defaults.flag(dialog, 'noFastForward'));

const squashOf = (values: FormValues, { defaults }: DialogFacts, dialog: MergeDialog) => ({ squash: ticked(values, 'squash'), squashMessageFormat: String(values['squashMessageFormat'] ?? defaults.word(dialog, 'squashMessageFormat')) });

const into = (branch: string | null): string => (branch ? ` ${branch}` : '');

/** What is merged or rebased on: a commit, a branch, or a remote's. */
export interface Ref {
  readonly ref: string;
  readonly refType: 'hash' | 'branch' | 'remote-branch';
  readonly remote?: string | undefined;
  /** How it is named on screen. */
  readonly label: string;
}

const remoteOf = ({ remote }: Ref): { remote?: string } => (remote ? { remote } : {});

export function mergeDialog(facts: DialogFacts, from: Ref, current: string | null): ActionDialog {
  return {
    title: `Merge into current branch${into(current)}`,
    yes: 'Merge',
    note: `Merge ${from.label}`,
    fields: (values) => [noFastForward(facts, 'merge'), toggle('noCommit', 'No Commit', facts.defaults.flag('merge', 'noCommit')), ...squashFields(facts, 'merge', values)],
    submit: (values, acts) => onCheckout(acts, 'merge', { ref: from.ref, refType: from.refType, ...remoteOf(from), noFastForward: ticked(values, 'noFastForward'), noCommit: ticked(values, 'noCommit'), ...squashOf(values, facts, 'merge') }),
  };
}

export function pullIntoDialog(facts: DialogFacts, from: { remote: string; shortName: string }, current: string | null): ActionDialog {
  return {
    title: `Pull into current branch${into(current)}`,
    yes: 'Pull',
    note: `Pull ${from.remote}/${from.shortName}`,
    fields: (values) => [noFastForward(facts, 'pullBranch'), ...squashFields(facts, 'pullBranch', values)],
    submit: (values, acts) => onCheckout(acts, 'pullBranch', { ...from, noFastForward: ticked(values, 'noFastForward'), ...squashOf(values, facts, 'pullBranch') }),
  };
}

/** Opens a terminal with the interactive rebase at its prompt: why not, or null. */
export type Interactive = (params: Readonly<Record<string, unknown>>) => Promise<string | null>;

const rebaseFields = ({ hg, defaults }: DialogFacts): Field[] => (hg ? [] : [toggle('ignoreDate', 'Ignore Date (non-interactive rebase only)', defaults.flag('rebase', 'ignoreDate')), toggle('interactive', 'Launch Interactive Rebase in new Terminal', defaults.flag('rebase', 'launchInteractiveRebase'))]);

export function rebaseDialog(facts: DialogFacts, on: Ref, { current, interactive }: { current: string | null; interactive: Interactive }): ActionDialog {
  const upstream = { upstream: on.ref, refType: on.refType, ...remoteOf(on) };
  return {
    title: `Rebase current branch${into(current)} on ${on.label}`,
    yes: 'Rebase',
    fields: () => rebaseFields(facts),
    submit: async (values, acts) => {
      const moved = await acts.moved();
      if (moved) return moved;
      if (ticked(values, 'interactive')) return interactive(upstream);
      return runOnce(acts, 'rebase', { ...upstream, ignoreDate: ticked(values, 'ignoreDate') });
    },
  };
}

/** "Fetch Remote", of one remote, from the settings of the repository. */
export function fetchRemoteDialog({ defaults }: DialogFacts, remote: string): ActionDialog {
  return {
    title: `Fetch Remote ${remote}`,
    yes: 'Fetch',
    fields: () => [toggle('prune', 'Prune', defaults.flag('fetchRemote', 'prune')), toggle('pruneTags', 'Prune Tags', defaults.flag('fetchRemote', 'pruneTags'))],
    submit: (values, acts) => runOnce(acts, 'fetchRemote', { remote, prune: ticked(values, 'prune'), pruneTags: ticked(values, 'pruneTags') }),
  };
}
