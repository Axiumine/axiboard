// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The forms on a branch, on the branch of a remote and on a tag (git-graph-form.ts says what a form is).
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import { defaultsFor, isOn, listIn, nameCheck, nameIn, textIn } from './git-graph-form';
import type { ActionForm, CheckField, ChoiceField, FormDefaults, FormValues, RemotesField } from './git-graph-form';

type OfRemote = { remote?: string | undefined; shortName?: string | undefined };

/** A push goes to one remote at least. */
const remoteCheck = (values: FormValues): string | null => (listIn(values, 'remotes').length ? null : 'Select at least one remote.');

/** What a push that replaces the remote's branch asks first; with a lease, git refuses it when somebody pushed meanwhile. */
const REPLACES = 'This replaces the branch on the remote with yours. Commits there that yours does not have are lost.';
const LEASED = `${REPLACES} It is refused if the remote changed since it was last fetched.`;

/** "Also delete it on the remotes selected below", and the remotes. Nothing where there is none. */
function alsoOnRemotes(label: string, names: readonly string[]): (CheckField | RemotesField)[] {
  if (!names.length) return [];
  return [
    { kind: 'check', id: 'alsoremote', label, value: false },
    { kind: 'remotes', id: 'remotes', names, value: [] },
  ];
}

/** The remotes to delete it on too: none until the box is ticked. */
const alsoDeletedOn = (values: FormValues): readonly string[] => (isOn(values, 'alsoremote') ? listIn(values, 'remotes') : []);

function renameBranchForm({ oldName, spaces }: FormDefaults & { oldName?: string | undefined }): ActionForm {
  return {
    id: 'renamebranch',
    title: `Rename Branch ${oldName ?? ''}`,
    submit: 'Rename Branch',
    fields: [{ kind: 'text', id: 'name', label: 'New Name', value: oldName ?? '', name: true }],
    check: nameCheck(spaces),
    run: (values, io) => io.run('renameBranch', { oldName, newName: nameIn(values, 'name', spaces) }),
  };
}

/** `remotes`: those with a branch of this name. */
function deleteBranchForm({ name, remotes, given }: FormDefaults & { name?: string | undefined; remotes: readonly string[] }): ActionForm {
  return {
    id: 'deletebranch',
    title: `Delete Branch ${name ?? ''}`,
    submit: 'Delete Branch',
    danger: true,
    fields: [{ kind: 'check', id: 'force', label: 'Force Delete', value: defaultsFor('deleteBranch', given).forceDelete }, ...alsoOnRemotes('Also delete the branch on the remote(s) selected below', remotes)],
    run: async (values, io) => {
      const remove = (forceDelete: boolean) => io.run('deleteBranch', { name, forceDelete, deleteOnRemotes: alsoDeletedOn(values) });
      const force = isOn(values, 'force');
      const answer = await remove(force);
      if (force || !answer.error || !/not fully merged/i.test(answer.error)) return answer;
      return (await io.confirm(`Branch "${name}" is not fully merged. Force delete anyway?`)) ? remove(true) : answer;
    },
  };
}

const FORCE: ChoiceField['options'] = [
  { value: 'none', label: 'None' },
  { value: 'force', label: 'Force' },
  { value: 'lease', label: 'Force With Lease' },
];

type PushBranch = FormDefaults & {
  name?: string | undefined;
  remotes: readonly string[];
  /** The remote ticked at first. */
  to?: string | null | undefined;
  /** Mercurial has no upstream to set, and no lease. */
  hg?: boolean | undefined;
  /** Whether a push that replaces the remote's branch asks once more. */
  asksForce?: boolean | undefined;
};

/** What a forced push asks, or null for one that replaces nothing. */
function forceQuestion(force: string): string | null {
  if (force === 'none') return null;
  return force === 'lease' ? LEASED : REPLACES;
}

function pushBranchForm({ name, remotes, to, given, hg = false, asksForce = false }: PushBranch): ActionForm {
  const defaults = defaultsFor('pushBranch', given);
  const upstream: CheckField = { kind: 'check', id: 'upstream', label: 'Set Upstream', value: defaults.setUpstream };
  return {
    id: 'pushbranch',
    title: `Push Branch ${name ?? ''}`,
    submit: 'Push Branch',
    fields: [{ kind: 'remotes', id: 'remotes', names: remotes, value: to ? [to] : [] }, ...(hg ? [] : [upstream]), { kind: 'choice', id: 'force', label: 'Force', value: hg && defaults.force === 'lease' ? 'none' : defaults.force, options: hg ? FORCE.slice(0, 2) : FORCE }],
    check: remoteCheck,
    run: async (values, io) => {
      const force = textIn(values, 'force');
      const question = asksForce ? forceQuestion(force) : null;
      if (question && !(await io.confirm(question))) return null;
      return io.runEach(
        'pushBranch',
        listIn(values, 'remotes').map((remote) => ({ remotes: [remote], branch: name, setUpstream: isOn(values, 'upstream'), force })),
      );
    },
  };
}

function checkoutRemoteBranchForm({ remote, shortName, spaces }: OfRemote & FormDefaults): ActionForm {
  return {
    id: 'checkoutremote',
    title: `Checkout Branch ${remote ?? ''}/${shortName ?? ''}`,
    submit: 'Checkout Branch',
    fields: [{ kind: 'text', id: 'name', label: 'Name', value: shortName ?? '', name: true }],
    check: nameCheck(spaces),
    // A name that is there already is checked out and pulled, a new one is made: the action decides.
    run: (values, io) => io.run('checkoutRemoteBranch', { remote, shortName, name: nameIn(values, 'name', spaces) }),
  };
}

function deleteRemoteBranchForm({ remote, shortName }: OfRemote): ActionForm {
  return {
    id: 'deleteremotebranch',
    title: 'Delete Remote Branch',
    submit: 'Delete Branch',
    danger: true,
    warning: `Delete branch ${shortName ?? ''} on remote ${remote ?? ''}?`,
    fields: [],
    run: (_values, io) => io.run('deleteRemoteBranch', { remote, shortName }),
  };
}

/** `localName`: the branch it goes into. `asksName` lets it be another. */
function fetchIntoLocalBranchForm({ remote, shortName, localName, asksName = false, given, spaces }: OfRemote & FormDefaults & { localName?: string | undefined; asksName?: boolean }): ActionForm {
  return {
    id: 'fetchlocal',
    title: asksName ? `Fetch ${remote}/${shortName} into a Local Branch` : `Fetch into Local Branch ${localName ?? ''}`,
    submit: 'Fetch',
    fields: [...(asksName ? [{ kind: 'text' as const, id: 'name', label: 'Local branch', value: localName ?? '', name: true as const }] : []), { kind: 'check', id: 'force', label: 'Force Fetch', value: defaultsFor('fetchIntoLocalBranch', given).forceFetch }],
    ...(asksName ? { check: nameCheck(spaces) } : {}),
    run: (values, io) => io.run('fetchIntoLocalBranch', { remote, shortName, localName: asksName ? nameIn(values, 'name', spaces) : localName, forceFetch: isOn(values, 'force') }),
  };
}

function deleteTagForm({ name, remotes }: { name?: string | undefined; remotes: readonly string[] }): ActionForm {
  return {
    id: 'deletetag',
    title: 'Delete Tag',
    submit: 'Delete Tag',
    danger: true,
    warning: `Delete tag ${name ?? ''}?`,
    fields: alsoOnRemotes('Also delete this tag on the remote(s) selected below', remotes),
    run: (values, io) => io.run('deleteTag', { name, deleteOnRemotes: alsoDeletedOn(values) }),
  };
}

function pushTagForm({ name, remotes, to }: Pick<PushBranch, 'name' | 'remotes' | 'to'>): ActionForm {
  return {
    id: 'pushtag',
    title: `Push Tag ${name ?? ''}`,
    submit: 'Push Tag',
    fields: [{ kind: 'remotes', id: 'remotes', names: remotes, value: to ? [to] : [] }],
    check: remoteCheck,
    run: (values, io) =>
      io.runEach(
        'pushTag',
        listIn(values, 'remotes').map((remote) => ({ tagName: name, remotes: [remote] })),
      ),
  };
}

export { renameBranchForm, deleteBranchForm, pushBranchForm, checkoutRemoteBranchForm, deleteRemoteBranchForm, fetchIntoLocalBranchForm, deleteTagForm, pushTagForm };
