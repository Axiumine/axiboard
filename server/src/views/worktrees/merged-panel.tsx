// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Removing the worktrees of a repository whose branch is merged into a base branch (the default one first), and their
// branches if asked. One that is locked, dirty or missing cannot go; one just made or in use is offered, not ticked.
import type { WorktreeRepository } from '@axiboard/shared/remote/dto-git';
import type { Session } from '@axiboard/shared/remote/dto';
import { plural } from '@axiboard/shared/worktree-list';
import { baseChoices, mergedChoices, type MergedChoice } from '@axiboard/shared/worktree-remove';
import { isHg, vcsWords } from '@axiboard/shared/worktree-vcs';
import { useState, type ReactNode } from 'react';
import { useKeys, useLoaded } from '../../ui/hooks';
import { List } from '../../ui/list';
import { Message, State } from '../../ui/state';
import { refused } from '../git/failure';
import { confirmBulk } from './bulk';
import { ask, type Ops } from './ops';

export interface MergedPanelProps {
  readonly ops: Ops;
  readonly repo: WorktreeRepository;
  readonly running: ReadonlyMap<string, readonly Session[]>;
  readonly preRemoveCmd: string;
  readonly focused: boolean;
  readonly onDone: () => void;
}

/** Removes each in turn and says what became of them. */
export async function removeMerged(ops: Ops, chosen: readonly MergedChoice[], deleteBranch: boolean): Promise<void> {
  const failures: string[] = [];
  let removed = 0;
  for (const item of chosen) {
    ops.say({ kind: 'busy', text: `Removing ${item.branch}…` });
    const done = await ask(() => ops.link.request('worktree-remove', ops.id, item.path, { deleteBranch }));
    if (!done.ok) {
      failures.push(`${item.branch}: ${done.error || 'failed'}`);
      continue;
    }
    removed += 1;
    const stays = done.value?.branchError?.split('\n')[0];
    if (stays) failures.push(`${item.branch}: removed, but the branch stays: ${stays}`);
  }
  const text = `Removed ${plural(removed, 'merged worktree')}`;
  ops.say(failures.length ? { kind: 'error', text: `${text}; ${plural(failures.length, 'problem')}`, output: failures.join('\n'), whole: true } : { kind: 'ok', text });
  ops.reload();
}

/** The base, what was ticked here (the rest keep their default) and the branches too. */
function usePicks({ ops, repo, running }: MergedPanelProps) {
  const [base, setBase] = useState<string | null>(null);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [deleteBranches, setDeleteBranches] = useState(true);
  const branches = useLoaded(`merged-branches:${repo.mainPath}`, async (link) => refused(await link.request('list-worktree-branches', ops.id, repo.mainPath)));
  const against = base ?? branches.data?.defaultBranch ?? '';
  const merged = useLoaded(`merged:${repo.mainPath}\n${against}`, async (link) => (against ? refused(await link.request('worktree-merged', ops.id, repo.mainPath, against)) : null));
  const choices = merged.data ? mergedChoices(merged.data, { repo, homeDir: ops.homeDir, running }) : [];
  const ticked = (choice: MergedChoice): boolean => choice.eligible && (picked[choice.path] ?? choice.ticked);
  const pickBase = async (): Promise<void> => {
    const chosen = await ops.dialogs.pick({ title: 'Merged into', choices: baseChoices(branches.data ?? null, against).map((name) => ({ id: name, title: name })), initial: against });
    if (!chosen) return;
    setBase(chosen);
    setPicked({});
  };
  return { branches, merged, against, choices, ticked, deleteBranches, pickBase, flipBranches: () => setDeleteBranches(!deleteBranches), flip: (choice: MergedChoice) => setPicked({ ...picked, [choice.path]: !ticked(choice) }) };
}

export function MergedPanel(props: MergedPanelProps): ReactNode {
  const { ops, repo, focused, onDone } = props;
  const picks = usePicks(props);
  const { branches } = vcsWords(isHg(ops.id));
  const [at, setAt] = useState<string | null>(null);
  const chosen = picks.choices.filter(picks.ticked);
  const remove = async (): Promise<void> => {
    if (!chosen.length) {
      ops.dialogs.notice('Tick at least one worktree.', 'error');
      return;
    }
    const notes = [picks.deleteBranches ? `Their ${branches} are deleted too.` : `Their ${branches} stay.`];
    if (!(await confirmBulk(ops, 'merged worktree', { names: chosen.map((one) => one.branch), notes, preRemoveCmd: props.preRemoveCmd }))) return;
    onDone();
    await removeMerged(ops, chosen, picks.deleteBranches);
  };
  const flip = (): void => {
    const choice = picks.choices.find((one) => one.path === at);
    if (choice?.eligible) picks.flip(choice);
  };
  useKeys(focused, [
    { key: 'space', label: 'tick', run: flip },
    { key: 'b', label: 'base branch', run: () => void picks.pickBase() },
    { key: 't', label: `delete ${branches}`, run: picks.flipBranches },
    { key: 'return', label: 'remove', run: () => void remove() },
    { key: 'escape', label: 'back', run: onDone },
  ]);
  const markOf = (choice: MergedChoice): string => {
    if (picks.ticked(choice)) return '[x]';
    return choice.eligible ? '[ ]' : ' - ';
  };
  const row = (choice: MergedChoice) => ({ title: choice.branch, detail: choice.notes, mark: markOf(choice) });
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`Remove merged worktrees in ${repo.name}`} tone="accent" />
      <Message text={picks.against ? `Merged into ${picks.against} (b changes)` : 'This repository has no main or master branch: pick a base branch (b).'} />
      <Message text={`Also delete their ${branches}: ${picks.deleteBranches ? 'yes' : 'no'} (t)`} />
      {picks.branches.error ? (
        <Message text={`Error: ${picks.branches.error}`} tone="danger" />
      ) : (
        <State of={picks.merged}>{(data) => <List items={picks.choices} keyOf={(choice) => choice.path} row={row} focused={focused} onSelect={(choice) => setAt(choice.path)} empty={`No worktree has a branch merged into ${data?.base ?? picks.against}.`} />}</State>
      )}
    </box>
  );
}
