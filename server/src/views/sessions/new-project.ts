// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "New project": a name, the folders it works in (in place or on new worktrees), and a template.
import type { CreatedProject } from '@axiboard/shared/remote/dto-files';
import { attempt } from '../attempt';
import { pickFolder } from './folder-picker';
import type { Deps } from './session-actions';

interface FolderSpec {
  readonly path: string;
  readonly mode: 'in-place' | 'worktree';
}

const MODES = [
  { id: 'in-place', title: 'In place' },
  { id: 'worktree', title: 'New worktree' },
];

/** Folders one at a time until "Done"; null when the user leaves. */
async function askFolders({ link, dialogs }: Deps): Promise<FolderSpec[] | null> {
  const folders: FolderSpec[] = [];
  for (;;) {
    const listed = folders.map(({ path, mode }) => `${path} (${mode})`).join(', ');
    const picked = await dialogs.pick({
      title: 'Folders it works in',
      choices: [
        { id: 'done', title: 'Done', detail: listed || 'None: only the project folder' },
        { id: 'add', title: 'Add a folder…' },
      ],
    });
    if (picked === null) return null;
    if (picked === 'done') return folders;
    const path = await pickFolder(link, dialogs);
    if (path === null) continue;
    const mode = await dialogs.pick({ title: 'How to work in it', choices: MODES });
    if (mode !== null) folders.push({ path, mode: mode === 'worktree' ? 'worktree' : 'in-place' });
  }
}

/** The branch the worktrees share, or that each names its own; null when the user leaves. */
async function askBranch({ dialogs }: Deps, folders: readonly FolderSpec[]): Promise<{ sharedBranch: boolean; branchName: string } | null> {
  if (!folders.some((folder) => folder.mode === 'worktree')) return { sharedBranch: true, branchName: '' };
  const branch = await dialogs.prompt({ title: 'Branch of the worktrees', label: 'One name for all of them; empty to use the project’s' });
  return branch === null ? null : { sharedBranch: true, branchName: branch.trim() };
}

async function askTemplate({ link, dialogs }: Deps): Promise<string | null> {
  if (!link.has('list-templates')) return '';
  const answer = (await link.request('list-templates')) as { templates?: { kind: string; name: string; description?: string }[] } | null;
  const templates = answer?.templates ?? [];
  if (!templates.length) return '';
  return dialogs.pick({ title: 'Template', choices: [{ id: '', title: 'None' }, ...templates.map(({ kind, name, description }) => ({ id: kind, title: name, ...(description ? { detail: description } : {}) }))] });
}

/** Creates the project and says what could not be made of it. */
async function create(deps: Deps, spec: Record<string, unknown>): Promise<void> {
  await attempt(deps.dialogs, async () => {
    const result = (await deps.link.request('create-project', spec as { name: string })) as Partial<CreatedProject> & { error?: string; errors?: string[] };
    if (!result.project) throw new Error(result.error || 'Could not create the project.');
    deps.reload();
    if (result.errors?.length) deps.dialogs.notice(`Project created, but some worktrees could not be made: ${result.errors.join('; ')}`, 'error');
    deps.navigation.open('sessions.project', { projectId: result.project.id });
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
  await create(deps, { name, ...(folders.length ? { folders, ...branch } : {}), ...(template ? { template } : {}) });
}
