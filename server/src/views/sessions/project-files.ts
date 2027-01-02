// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a project takes from and gives to files of the computer: a picture for its icon, and its plan as Markdown.
import { readFile, stat, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { renderTodos, renderTracker } from '@axiboard/shared/plan-serializer';
import { active } from '@axiboard/shared/plan-entries';
import type { Project } from '@axiboard/shared/remote/dto';
import { codeOf } from '../../../../src/common/unknown-values';
import { expandHome } from '../activity/history';
import { attempt } from '../attempt';
import { act } from '../../ui/act';
import { change, type Deps } from './session-actions';
import { pickFolder } from './folder-picker';

const PICTURE = /\.(png|jpe?g|gif|webp)$/i;
/** A server draws nothing: the file is kept as it is (src/main/project-icons.ts), so it is small or it is not taken. */
export const MOST_PICTURE_BYTES = 1024 * 1024;

/** What is wrong with a path given for a picture, by its name alone; '' for none. */
export function pictureProblem(path: string): string {
  if (/\.svg$/i.test(path)) return 'An SVG picture has to be drawn, which a server cannot do: choose a PNG, JPEG, GIF or WebP image.';
  return PICTURE.test(path) ? '' : 'Choose a PNG, JPEG, GIF or WebP image.';
}

/** What reading answers of a path with no file at its end. */
const NOT_THERE = new Set<string | undefined>(['ENOENT', 'ENOTDIR']);

/** Why a path given for a picture cannot be read, in words. */
function unread(error: unknown): never {
  throw new Error(NOT_THERE.has(codeOf(error)) ? 'There is no file there' : 'The file cannot be read', { cause: error });
}

/** The picture of a file as the project's icon, kept as it is. */
export async function importIcon(link: Deps['link'], projectId: string, path: string): Promise<void> {
  const file = expandHome(path);
  const found = await stat(file).catch(unread);
  if (found.isDirectory()) throw new Error('That is a folder, not a picture');
  const { size } = found;
  if (!size || size > MOST_PICTURE_BYTES) throw new Error(size ? 'The picture is larger than 1 MB, the most a server keeps' : 'The file is empty');
  const bytes = await readFile(file).catch(unread);
  await act(link, 'import-project-icon', projectId, basename(file), bytes.toString('base64'));
}

export async function chooseIcon(deps: Deps, project: Project): Promise<void> {
  const path = (await deps.dialogs.prompt({ title: 'Icon from a file', verb: 'set', label: 'The path of a PNG, JPEG, GIF or WebP image on this computer, at most 1024 × 1024 pixels and 1 MB' }))?.trim();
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
