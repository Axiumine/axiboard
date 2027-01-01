// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a project takes from and gives to files of the computer: a picture for its icon, and its plan as Markdown.
import { readFile, stat, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { renderTodos, renderTracker } from '@axiboard/shared/plan-serializer';
import { active } from '@axiboard/shared/plan-entries';
import type { Project } from '@axiboard/shared/remote/dto';
import { expandHome } from '../activity/history';
import { attempt } from '../attempt';
import { act } from '../../ui/act';
import { change, type Deps } from './session-actions';
import { pickFolder } from './folder-picker';

const PICTURE = /\.(png|jpe?g|svg)$/i;
export const MOST_PICTURE_BYTES = 5 * 1024 * 1024;

/** What is wrong with a path given for a picture, by its name alone; '' for none. */
export const pictureProblem = (path: string): string => (PICTURE.test(path) ? '' : 'Choose a PNG, JPG or SVG image.');

/** The picture of a file as the project's icon; the computer resizes and crops it. */
export async function importIcon(link: Deps['link'], projectId: string, path: string): Promise<void> {
  const file = expandHome(path);
  const { size } = await stat(file);
  if (!size || size > MOST_PICTURE_BYTES) throw new Error(size ? 'The picture is too large' : 'The file is empty');
  await act(link, 'import-project-icon', projectId, basename(file), (await readFile(file)).toString('base64'));
}

export async function chooseIcon(deps: Deps, project: Project): Promise<void> {
  const path = (await deps.dialogs.prompt({ title: 'Icon from a file', label: 'The path of a PNG, JPG or SVG image on this computer' }))?.trim();
  if (!path) return;
  const problem = pictureProblem(path);
  if (problem) {
    deps.dialogs.notice(problem, 'error');
    return;
  }
  await attempt(deps.dialogs, () => importIcon(deps.link, project.id, path));
  deps.reload();
}

/** Writes plan-tracker.md and todos.md in the folder chosen: what is active of the plan and the todos. */
export async function exportPlan(deps: Deps, project: Project): Promise<void> {
  const folder = await pickFolder(deps.link, deps.dialogs);
  if (folder === null) return;
  await attempt(deps.dialogs, async () => {
    const data = await deps.link.request('get-project-plan', project.id);
    const phases = active(data.plan.phases).map((phase) => ({ text: phase.title, done: phase.headingDone, items: phase.items }));
    const tracker = renderTracker(phases, project.name);
    const todos = renderTodos(active(data.todos), project.name);
    await writeFile(join(folder, 'plan-tracker.md'), tracker.text, { flag: 'wx' });
    await writeFile(join(folder, 'todos.md'), todos.text, { flag: 'wx' });
    deps.dialogs.notice(`Saved plan-tracker.md and todos.md in ${folder}`);
  });
}

export async function initGit(deps: Deps, project: Project): Promise<void> {
  if (await change(deps, 'init-project-folder-git', project.id)) deps.dialogs.notice('Git was initialized in the project folder');
}
