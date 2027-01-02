// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Removing one worktree, as the desktop asks it: unlock it first, lose its uncommitted changes, delete its branch too.
// An unmerged branch is asked about again once the worktree is gone.
import type { RemoveResult, Worktree, WorktreeRepository } from '@axiboard/shared/remote/dto-git';
import type { Session } from '@axiboard/shared/remote/dto';
import { sessionTitle } from '@axiboard/shared/session-rows';
import { plural, shortPath, worktreeLabel } from '@axiboard/shared/worktree-list';
import { removeReady } from '@axiboard/shared/worktree-remove';
import { textOf } from '@axiboard/shared/text-of';
import { isHg, vcsWords } from '@axiboard/shared/worktree-vcs';
import { useState, type ReactNode } from 'react';
import { Form } from '../../ui/form';
import type { Field, FormValues } from '../../ui/form-model';
import { Message } from '../../ui/state';
import { ask, run, type Ops } from './ops';

export interface RemovePanelProps {
  readonly ops: Ops;
  readonly repo: WorktreeRepository;
  readonly wt: Worktree;
  readonly running: readonly Session[];
  readonly preRemoveCmd: string;
  readonly focused: boolean;
  readonly onDone: () => void;
}

function fields(wt: Worktree, hg: boolean): Field[] {
  const words = vcsWords(hg);
  const unlock: Field = { kind: 'switch', id: 'unlock', label: 'Unlock it first', value: false, help: wt.lockReason ? `Locked: ${wt.lockReason}` : 'It is locked.' };
  const force: Field = { kind: 'switch', id: 'force', label: 'Discard its uncommitted changes', value: false, help: wt.dirty ? `It has some. They are lost: ${words.tool} cannot bring them back.` : 'Only needed if it has any.' };
  const branch: Field = { kind: 'switch', id: 'deleteBranch', label: `Also delete the ${words.branch} ${wt.branch}`, value: false, help: hg ? 'Its commits stay in the repository.' : 'If it is not merged you are asked again.' };
  return [...(wt.locked ? [unlock] : []), ...(wt.exists ? [force] : []), ...(wt.branch ? [branch] : [])];
}

/** What removing it takes with it, in lines. */
export function removeNotes(wt: Worktree, running: readonly Session[], { preRemoveCmd, hg }: { preRemoveCmd: string; hg: boolean }): string[] {
  const { tool } = vcsWords(hg);
  const whose = hg ? 'the' : "git's";
  const lost = running.length ? [`${plural(running.length, 'running session')} here will lose ${running.length === 1 ? 'its' : 'their'} folder.`, ...running.map((session) => `• ${sessionTitle(session)}`)] : [];
  return [
    ...lost,
    ...(wt.exists ? [] : [`The folder is already gone: this drops ${whose} record of it.`]),
    ...(preRemoveCmd && wt.exists ? [`Runs ${preRemoveCmd} first. If it fails, the worktree stays.`] : []),
    ...(wt.exists ? [`Files ${tool} ignores there, like node_modules or a copied .env, go with the folder.`] : []),
    ...(wt.attached ? ['It is detached from the project too.'] : []),
  ];
}

/** Asks about a branch git would not delete, once the worktree is gone. */
async function branchLeft({ ops, repo }: RemovePanelProps, result: RemoveResult): Promise<void> {
  const branch = result.branch;
  if (result.unmerged && branch) {
    const why = result.branchError ? `\n\n${result.branchError.split('\n')[0]}` : '';
    const sure = await ops.dialogs.confirm({ title: `Delete ${branch} anyway?`, text: `The worktree is gone, but the branch has commits that are not merged. Deleting it loses them unless another branch or tag points at them.${why}`, yes: 'Delete the branch', danger: true });
    if (sure) await run(ops, `Deleting ${branch}…`, { call: () => ops.link.request('worktree-delete-branch', ops.id, repo.mainPath, branch, { force: true }), ok: `Deleted the branch ${branch}` });
  } else if (result.branchError) ops.say({ kind: 'error', text: `Removed, but the branch stays: ${result.branchError}` });
}

function useRemoval(props: RemovePanelProps) {
  const { ops, wt, onDone } = props;
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (values: FormValues): Promise<void> => {
    const ticks = { unlock: values['unlock'] === true, force: values['force'] === true, deleteBranch: values['deleteBranch'] === true };
    if (busy || !removeReady(wt, ticks)) {
      setProblem(busy ? '' : 'Unlock it, or discard its changes, to remove it.');
      return;
    }
    setBusy(true);
    const result = await ask(() => ops.link.request('worktree-remove', ops.id, wt.path, ticks));
    setBusy(false);
    const removed = result.value;
    if (!result.ok || !removed) {
      const why = [result.error || 'Could not remove the worktree.', result.output].filter(Boolean).join('\n');
      setProblem(removed?.dirty ? 'It has uncommitted changes. Turn on “Discard its uncommitted changes” to remove it anyway.' : why);
      return;
    }
    const branch = removed.branchDeleted ? ` and the ${vcsWords(isHg(ops.id)).branch} ${textOf(removed.branch)}` : '';
    ops.say({ kind: 'ok', text: `Removed ${worktreeLabel(wt)}${branch}` });
    onDone();
    ops.reload();
    await branchLeft(props, removed);
  };
  return { problem, busy, submit };
}

export function RemovePanel(props: RemovePanelProps): ReactNode {
  const { ops, wt, running, preRemoveCmd, focused, onDone } = props;
  const removal = useRemoval(props);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`Remove the worktree ${worktreeLabel(wt)}?`} tone="accent" />
      <Message text={shortPath(wt.path, ops.homeDir)} />
      {removeNotes(wt, running, { preRemoveCmd, hg: isHg(ops.id) }).map((note) => (
        <Message key={note} text={note} tone="warning" />
      ))}
      {removal.problem ? <Message text={removal.problem} tone="danger" /> : null}
      {removal.busy ? <Message text="Removing…" /> : null}
      <Form fields={fields(wt, isHg(ops.id))} focused={focused} submitLabel="Remove worktree" onSubmit={(values) => void removal.submit(values)} onCancel={onDone} />
    </box>
  );
}
