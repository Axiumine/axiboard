// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a project takes from and gives to files of the computer: a picture for its icon, and its plan as Markdown.
import { readFile, stat, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { renderTodos, renderTracker } from '@axiboard/shared/plan-serializer';
import { active } from '@axiboard/shared/plan-entries';
import type { Project } from '@axiboard/shared/remote/dto';
import { attempt } from '../attempt';
import { act } from '../../ui/act';
import { change, type Deps } from './session-actions';
import { pickFolder } from './folder-picker';

const PICTURE = /\.(png|jpe?g|svg)$/i;
export const MOST_PICTURE_BYTES = 5 * 1024 * 1024;

/** The picture of a file as the project's icon; the computer resizes and crops it. */
export async function chooseIcon(deps: Deps, project: Project): Promise<void> {
  const path = (await deps.dialogs.prompt({ title: 'Icon from a file', label: 'The path of a PNG, JPG or SVG image on this computer' }))?.trim();
  if (!path) return;
  if (!PICTURE.test(path)) {
    deps.dialogs.notice('Choose a PNG, JPG or SVG image.', 'error');
    return;
  }
  await attempt(deps.dialogs, async () => {
    const { size } = await stat(path);
    if (!size || size > MOST_PICTURE_BYTES) throw new Error(size ? 'The picture is too large' : 'The file is empty');
    await act(deps.link, 'import-project-icon', project.id, basename(path), (await readFile(path)).toString('base64'));
  });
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
