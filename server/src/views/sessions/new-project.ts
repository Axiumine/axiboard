// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "New project": a name, the folders it works in (in place or on new worktrees), and a template.
import type { Params } from '@axiboard/shared/remote/contract';
import { fieldsOf, isList } from '../../../../src/common/unknown-values';
import type { Choice } from '../../ui/contract';
import { attempt } from '../attempt';
import { askFolders, type FolderSpec } from './new-folders';
import type { Deps } from './session-actions';

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The branch the worktrees share, or that each names its own; null when the user leaves. */
async function askBranch({ dialogs }: Deps, folders: readonly FolderSpec[]): Promise<{ sharedBranch: boolean; branchName: string } | null> {
  if (!folders.some((folder) => folder.mode === 'worktree')) return { sharedBranch: true, branchName: '' };
  const branch = await dialogs.prompt({ title: 'Branch of the worktrees', label: 'One name for all of them; empty to use the project’s' });
  return branch === null ? null : { sharedBranch: true, branchName: branch.trim() };
}

/** The templates there are to choose from. */
function templatesOf(answer: unknown): Choice[] {
  const { templates } = fieldsOf(answer);
  return (isList(templates) ? templates : []).map((template) => {
    const { kind, name, description } = fieldsOf(template);
    return { id: textOf(kind), title: textOf(name), ...(description ? { detail: textOf(description) } : {}) };
  });
}

async function askTemplate({ link, dialogs }: Deps): Promise<string | null> {
  if (!link.has('list-templates')) return '';
  let answer: unknown;
  // What cannot be read is said, and the project can still be made with no template.
  await attempt(dialogs, async () => {
    answer = await link.request('list-templates');
    return answer;
  });
  const templates = templatesOf(answer);
  if (!templates.length) return '';
  return dialogs.pick({ title: 'Template', choices: [{ id: '', title: 'None' }, ...templates] });
}

/** Creates the project and says what could not be made of it. */
async function create(deps: Deps, spec: Params<'create-project'>[0]): Promise<void> {
  await attempt(deps.dialogs, async () => {
    const { project, error, errors } = fieldsOf(await deps.link.request('create-project', spec));
    const projectId = textOf(fieldsOf(project)['id']);
    if (!projectId) throw new Error(textOf(error) || 'Could not create the project.');
    deps.reload();
    if (isList(errors) && errors.length) deps.dialogs.notice(`Project created, but some worktrees could not be made: ${errors.map(textOf).join('; ')}`, 'error');
    deps.navigation.open('sessions.project', { projectId });
  });
}

export async function newProject(deps: Deps): Promise<void> {
  const name = (await deps.dialogs.prompt({ title: 'New project', label: 'Name' }))?.trim();
  if (!name) return;
  const folders = await askFolders(deps);
  if (!folders) return;
  const branch = await askBranch(deps, folders);
  if (!branch) return;
  const template = await askTemplate(deps);
  if (template === null) return;
  await create(deps, { name, ...(folders.length ? { folders: [...folders], ...branch } : {}), ...(template ? { template } : {}) });
}
