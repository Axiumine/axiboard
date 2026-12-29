// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done with a project: its name, star, snooze, settings, notes, picture and removal, with the phone app's words.
import { isRemoveProjectWord, projectBranchName, projectCwdChoices, REMOVE_PROJECT_WORD, removeProjectQuestion, branchHelp } from '@axiboard/shared/project-questions';
import type { Project } from '@axiboard/shared/remote/dto';
import { resolveSnoozePresets } from '@axiboard/shared/snooze';
import type { Choice } from '../../ui/contract';
import { change, type Deps } from './session-actions';

export const update = (deps: Deps, project: Project, fields: Record<string, unknown>): Promise<boolean> => change(deps, 'update-project', project.id, fields);

export async function renameProject(deps: Deps, project: Project): Promise<void> {
  const name = (await deps.dialogs.prompt({ title: 'Rename project', initial: project.name }))?.trim();
  if (name && name !== project.name) await update(deps, project, { name });
}

export const toggleStar = (deps: Deps, project: Project): Promise<boolean> => update(deps, project, { starred: !project.starred });
export const wake = (deps: Deps, project: Project): Promise<boolean> => update(deps, project, { snoozedUntil: null });

export async function snooze(deps: Deps, project: Project, now = new Date()): Promise<void> {
  const choices = resolveSnoozePresets(now).map(({ snoozedUntil, label, whenLabel }) => ({ id: snoozedUntil, title: label, detail: whenLabel }));
  const until = await deps.dialogs.pick({ title: 'Snooze until', choices });
  if (until !== null) await update(deps, project, { snoozedUntil: until });
}

const choicesFrom = (list: readonly { key: string; label: string }[]): Choice[] => list.map(({ key, label }) => ({ id: key, title: label }));

/** "Sessions start in". */
export async function chooseCwd(deps: Deps, project: Project): Promise<void> {
  const picked = await deps.dialogs.pick({ title: 'Sessions start in', choices: choicesFrom(projectCwdChoices(project)), initial: project.defaultCwd ?? '' });
  if (picked !== null) await update(deps, project, { defaultCwd: picked || null });
}

export async function chooseAccount(deps: Deps, project: Project): Promise<void> {
  const { accounts } = await deps.link.request('get-claude-accounts');
  const choices = [{ id: '', title: 'Automatic' }, ...accounts.map((account) => ({ id: account.id, title: account.label }))];
  const picked = await deps.dialogs.pick({ title: 'Claude account', choices, initial: project.claudeConfigDir ?? '' });
  if (picked !== null) await update(deps, project, { claudeConfigDir: picked || null });
}

/** One branch for every worktree of the project, or each names its own. */
export async function chooseBranch(deps: Deps, project: Project): Promise<void> {
  const shared = project.sharedBranch !== false;
  const picked = await deps.dialogs.pick({
    title: 'Worktree branches',
    choices: [
      { id: 'shared', title: 'One branch for every worktree', detail: branchHelp(true) },
      { id: 'own', title: 'Each worktree names its own', detail: branchHelp(false) },
    ],
    initial: shared ? 'shared' : 'own',
  });
  if (picked === 'own') await update(deps, project, { sharedBranch: false });
  if (picked !== 'shared') return;
  const branch = (await deps.dialogs.prompt({ title: 'Branch', initial: projectBranchName({ ...project, sharedBranch: true }) ?? '' }))?.trim();
  if (branch !== undefined) await update(deps, project, { sharedBranch: true, branchName: branch || null });
}

export async function removeProject(deps: Deps, project: Project): Promise<void> {
  const { title, message } = removeProjectQuestion(project);
  const typed = await deps.dialogs.prompt({ title, label: message });
  if (typed === null) return;
  if (!isRemoveProjectWord(typed)) {
    deps.dialogs.notice(`Type ${REMOVE_PROJECT_WORD} to confirm`, 'error');
    return;
  }
  await change(deps, 'delete-project', project.id);
}

export async function removeIcon(deps: Deps, project: Project): Promise<void> {
  if (await deps.dialogs.confirm({ title: 'Remove icon', text: `${project.name} shows its initials again.`, yes: 'Remove', danger: true })) await change(deps, 'remove-project-icon', project.id);
}
