// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done with a project: its name, star, snooze, settings, notes, picture and removal, with the phone app's words.
import { isRemoveProjectWord, projectBranchName, projectCwdChoices, REMOVE_PROJECT_WORD, removeProjectQuestion, branchHelp } from '@axiboard/shared/project-questions';
import type { Project } from '@axiboard/shared/remote/dto';
import { resolveSnoozePresets } from '@axiboard/shared/snooze';
import type { Choice } from '../../ui/contract';
import { downloadHistoryNow } from '../projects/history';
import { pickWakeTime } from '../projects/snooze';
import { change, type Deps } from './session-actions';

export const update = (deps: Deps, project: Project, fields: Record<string, unknown>): Promise<boolean> => change(deps, 'update-project', project.id, fields);

export async function renameProject(deps: Deps, project: Project): Promise<void> {
  const name = (await deps.dialogs.prompt({ title: 'Rename project', label: 'Name; the folder on disk keeps its own', verb: 'rename', initial: project.name }))?.trim();
  if (name && name !== project.name) await update(deps, project, { name });
}

export const toggleStar = (deps: Deps, project: Project): Promise<boolean> => update(deps, project, { starred: !project.starred });
export const wake = (deps: Deps, project: Project): Promise<boolean> => update(deps, project, { snoozedUntil: null });

const PICK_TIME = 'pick';

export async function snooze(deps: Deps, project: Project, now = new Date()): Promise<void> {
  const presets = resolveSnoozePresets(now).map(({ snoozedUntil, label, whenLabel }) => ({ id: snoozedUntil, title: label, detail: whenLabel }));
  const picked = await deps.dialogs.pick({ title: 'Snooze until', choices: [...presets, { id: PICK_TIME, title: 'Pick a time…' }] });
  const until = picked === PICK_TIME ? await pickWakeTime(deps.dialogs, project.name, now) : picked;
  if (until !== null) await update(deps, project, { snoozedUntil: until });
}

const choicesFrom = (list: readonly { key: string; label: string }[]): Choice[] => list.map(({ key, label }) => ({ id: key, title: label }));

/** "Sessions start in". */
export async function chooseCwd(deps: Deps, project: Project): Promise<void> {
  const picked = await deps.dialogs.pick({ title: 'Sessions start in', choices: choicesFrom(projectCwdChoices(project)), initial: project.defaultCwd ?? '' });
  if (picked !== null) await update(deps, project, { defaultCwd: picked || null });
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
  const branch = (await deps.dialogs.prompt({ title: 'Branch', label: "The branch of every new worktree; empty: the project's own", verb: 'set', initial: projectBranchName({ ...project, sharedBranch: true }) ?? '' }))?.trim();
  if (branch !== undefined) await update(deps, project, { sharedBranch: true, branchName: branch || null });
}

/** What the agents did can be downloaded here first: false when the user leaves, or takes the history instead. */
async function goOnToRemove(deps: Deps, project: Project, title: string): Promise<boolean> {
  const choices = [
    { id: 'remove', title: 'Remove project…', detail: `It asks you to type ${REMOVE_PROJECT_WORD}` },
    { id: 'history', title: 'Download the history…', detail: 'What the agents did, before it is deleted' },
  ];
  const picked = await deps.dialogs.pick({ title, choices });
  if (picked === 'history') await downloadHistoryNow(deps, project.id);
  return picked === 'remove';
}

export async function removeProject(deps: Deps, project: Project): Promise<void> {
  const { title, message } = removeProjectQuestion(project);
  if (deps.link.has('prepare-history-download') && !(await goOnToRemove(deps, project, title))) return;
  const typed = await deps.dialogs.prompt({ title, label: message, verb: 'confirm' });
  if (typed === null) return;
  if (!isRemoveProjectWord(typed)) {
    deps.dialogs.notice(`Type ${REMOVE_PROJECT_WORD} to confirm`, 'error');
    return;
  }
  if (await change(deps, 'delete-project', project.id)) deps.navigation.open('sessions.projects', {});
}

export async function removeIcon(deps: Deps, project: Project): Promise<void> {
  if (await deps.dialogs.confirm({ title: 'Remove icon', text: `${project.name} shows its initials again.`, yes: 'Remove', danger: true })) await change(deps, 'remove-project-icon', project.id);
}
