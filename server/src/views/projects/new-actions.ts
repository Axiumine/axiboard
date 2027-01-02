// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What each row of New project does.
import { isList } from '@axiboard/shared/is-record';
import { fieldsOf } from '@axiboard/shared/quota-bars';
import { projectSlug } from '@axiboard/shared/project-slug';
import { dirname } from 'node:path';
import { attempt } from '../../ui/attempt';
import type { Shell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { pickFolder } from '../sessions/folder-picker';
import { importIcon, pictureProblem } from '../sessions/project-files';
import { addFolder, changeFolder, createSpec, hasFolder, removeFolder, type NewFolder, type NewProject } from './new-model';
import { findInside, readFolder } from './new-reads';

export interface Editing {
  readonly link: Shell['link'];
  readonly dialogs: Shell['dialogs'];
  readonly form: NewProject;
  /** Changes the form as it is then: a folder's answer comes when it comes. */
  readonly update: (change: (form: NewProject) => NewProject) => void;
}

/** A folder picked joins the list; the first one is searched for the repositories inside it. */
export async function addPickedFolder({ link, dialogs, form, update }: Editing): Promise<void> {
  // The walk starts beside the folder added last, as the desktop's picker.
  const last = form.folders.at(-1);
  const path = await pickFolder(link, dialogs, last && dirname(last.path));
  if (path === null || hasFolder(form, path)) return;
  update((was) => addFolder(was, path));
  const search = !form.folders.length && link.has('find-folder-repositories');
  if (search) update((was) => changeFolder(was, path, () => ({ scanning: true })));
  const patch = (change: (folder: NewFolder) => Partial<NewFolder>): void => update((was) => changeFolder(was, path, change));
  await Promise.all([readFolder(link, path).then(patch), search ? findInside(link, path).then((found) => patch(() => found)) : null]);
}

export async function folderChoices({ dialogs, update }: Editing, folder: NewFolder): Promise<void> {
  // Until the computer has answered there is nothing to choose: a plain folder has no worktree.
  const repository = folder.git !== null && folder.git.git !== false;
  const ways = [
    { id: 'in-place', title: 'As it is', detail: 'Sessions work in the folder, on whatever is checked out.' },
    { id: 'worktree', title: 'New worktree', detail: 'A worktree under the project on its branch. Your checkout is untouched.' },
  ];
  const title = folder.git?.git ? 'This is a git repository. How should the project work in it?' : plainText(folder.path);
  const picked = await dialogs.pick({ title, choices: [...(repository ? ways : []), { id: 'remove', title: 'Remove from the project' }], initial: folder.mode ?? '' });
  if (picked === 'remove') update((was) => removeFolder(was, folder.path));
  if (picked === 'in-place' || picked === 'worktree') update((was) => changeFolder(was, folder.path, () => ({ mode: picked })));
}

/** A text of the form, asked; left as it was when the dialog is left. */
async function askText({ dialogs }: Editing, asked: { title: string; label: string; initial: string }, take: (text: string) => void): Promise<void> {
  const written = await dialogs.prompt({ ...asked, verb: 'set' });
  if (written !== null) take(written.trim());
}

export const askName = (editing: Editing): Promise<void> => askText(editing, { title: 'New project', label: 'Name, such as Website redesign', initial: editing.form.name }, (name) => editing.update((was) => ({ ...was, name })));

export const askFolderBranch = (editing: Editing, folder: NewFolder): Promise<void> => askText(editing, { title: 'Branch of this worktree', label: 'Empty means the project name.', initial: folder.branch }, (branch) => editing.update((was) => changeFolder(was, folder.path, () => ({ branch }))));

export async function chooseBranches(editing: Editing): Promise<void> {
  const { dialogs, form, update } = editing;
  const choices = [
    { id: 'same', title: 'Same branch in every repo', detail: 'One branch name, checked out in every worktree.' },
    { id: 'own', title: 'Each worktree names its own branch', detail: 'Name them on their rows; empty means the project name.' },
  ];
  const picked = await dialogs.pick({ title: 'Worktree branch', choices, initial: form.shared ? 'same' : 'own' });
  if (picked === null) return;
  update((was) => ({ ...was, shared: picked === 'same' }));
  if (picked !== 'same') return;
  const label = `One branch name for every worktree; empty means ${projectSlug(form.name)}.`;
  await askText(editing, { title: 'Worktree branch', label, initial: form.branch }, (branch) => update((was) => ({ ...was, branch })));
}

export async function chooseTemplate({ dialogs, form, update }: Editing, templates: readonly { id: string; title: string; detail?: string }[]): Promise<void> {
  const picked = await dialogs.pick({ title: 'Template', choices: [{ id: '', title: 'None' }, ...templates], initial: form.template });
  if (picked !== null) update((was) => ({ ...was, template: picked }));
}

export async function askIcon(editing: Editing): Promise<void> {
  const label = 'The path of a PNG, JPEG, GIF or WebP image on this computer, at most 1024 × 1024 pixels and 1 MB. Empty shows the initials.';
  await askText(editing, { title: 'Icon from a file', label, initial: editing.form.icon }, (icon) => {
    const problem = icon ? pictureProblem(icon) : '';
    if (problem) editing.dialogs.notice(problem, 'error');
    else editing.update((was) => ({ ...was, icon }));
  });
}

/** The lines of an answer's list as one text. What Git said in them is others' text. */
const lines = (value: unknown): string => (isList(value) ? plainText(value.join('; ')) : '');

/**
 * What the computer could not make, and the worktrees it made although a hook of theirs failed, said; true when there was
 * something.
 */
function saidFailed(dialogs: Shell['dialogs'], errors: unknown, warnings: unknown): boolean {
  const failed = lines(errors);
  const hooks = lines(warnings);
  if (!failed && !hooks) return false;
  const made = failed ? `Project created, but some worktrees could not be made: ${failed}. Attach them again from the project settings.` : 'Project created.';
  dialogs.notice([made, hooks].filter(Boolean).join(' '), 'error');
  return true;
}

/**
 * Makes the project, says what could not be made of it, gives it its icon, and opens its Overview. `done` says that the
 * form is kept no more, and whether it is still on screen: a user who left it is not taken from where they went.
 */
export async function createProject({ link, dialogs, navigation }: Pick<Shell, 'link' | 'dialogs' | 'navigation'>, form: NewProject, done: () => boolean): Promise<void> {
  await attempt(dialogs, async () => {
    const { project, error, errors, warnings } = fieldsOf(await link.request('create-project', createSpec(form)));
    const { id } = fieldsOf(project);
    if (typeof id !== 'string') throw new Error(typeof error === 'string' ? plainText(error) : 'Could not create the project.');
    const failed = saidFailed(dialogs, errors, warnings);
    if (form.icon) await attempt(dialogs, () => importIcon(link, id, form.icon));
    if (done()) {
      navigation.close();
      navigation.open('overview.main', { projectId: id });
    } else if (!failed) dialogs.notice(`Project ${form.name.trim()} created.`);
  });
}
