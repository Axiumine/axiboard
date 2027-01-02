// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// New project as rows, in the order of the desktop's dialog: the name, the folders it works in with what each asks, the
// branch of the worktrees, and Create.
import { baseName } from '@axiboard/shared/overview/paths';
import { projectSlug } from '@axiboard/shared/project-slug';
import { askFolderBranch, askIcon, askName, addPickedFolder, chooseBranches, chooseTemplate, folderChoices, type Editing } from './new-actions';
import { asksHow, changeFolder, everyOne, flipped, folderLine, foundRepos, hasWorktree, previewOf, type NewFolder } from './new-model';

export interface NewRow {
  readonly key: string;
  readonly title: string;
  readonly detail?: string;
  /** What is still to be done on it: never cut, as the rest of the row gives way to it. */
  readonly state?: string | undefined;
  /** The cursor passes over it. */
  readonly heading?: boolean;
  /** Said quietly, with nothing to open: the cursor passes over it too. */
  readonly note?: boolean;
  readonly run?: () => unknown;
  /** Ticks every item of its list, or none. */
  readonly all?: (on: boolean) => void;
}

export interface Made {
  readonly templates: readonly { id: string; title: string; detail?: string }[];
  /** Why the templates could not be read. */
  readonly templateError: string | null;
  readonly busy: boolean;
  readonly create: () => unknown;
}

const REPO_KINDS: ReadonlyMap<string, string> = new Map([
  ['submodule', 'submodule'],
  ['checkout', 'checkout'],
  ['clone', 'repository'],
]);

const heading = (key: string, title: string): NewRow => ({ key, title, heading: true });
const note = (key: string, title: string): NewRow => ({ key, title, note: true });
const box = (on: boolean, text: string): string => `[${on ? 'x' : ' '}] ${text}`;

/** The ticked list of a folder: its repositories, or its env files. */
interface Ticks {
  readonly field: 'foundSelected' | 'copyEnv';
  readonly title: string;
  readonly help: string;
  readonly items: readonly { id: string; label: string; detail: string }[];
}

function tickRows({ update }: Editing, folder: NewFolder, { field, title, help, items }: Ticks): NewRow[] {
  if (!items.length) return [];
  const ticked = (was: NewFolder, next: (set: ReadonlySet<string>) => ReadonlySet<string>): Partial<NewFolder> => (field === 'copyEnv' ? { copyEnv: next(was.copyEnv) } : { foundSelected: next(was.foundSelected) });
  const set = (next: (was: ReadonlySet<string>) => ReadonlySet<string>): void => update((form) => changeFolder(form, folder.path, (was) => ticked(was, next)));
  const all = (on: boolean): void =>
    set(() =>
      everyOne(
        items.map((item) => item.id),
        on,
      ),
    );
  const rows = items.map(({ id, label, detail }): NewRow => ({ key: `${field}:${folder.path}:${id}`, title: box(folder[field].has(id), label), detail, all, run: () => set((was) => flipped(was, id)) }));
  const count = items.filter((item) => folder[field].has(item.id)).length;
  return [heading(`${field}:${folder.path}`, `${title} (${count} of ${items.length}): ${help}`), ...rows];
}

function repoTicks({ form }: Editing, folder: NewFolder): Ticks {
  const items = foundRepos(form, folder).map(({ path, rel, kind = '' }) => ({ id: path, label: rel, detail: REPO_KINDS.get(kind) ?? '' }));
  return { field: 'foundSelected', title: 'Repositories inside', help: 'the ticked ones join, set up the same way', items };
}

function envTicks(folder: NewFolder): Ticks {
  const items = folder.mode === 'worktree' ? folder.envFiles.map((file) => ({ id: file, label: file, detail: '' })) : [];
  return { field: 'copyEnv', title: 'Environment files', help: 'copied into the new worktree; existing ones are kept', items };
}

function folderRows(editing: Editing, folder: NewFolder): NewRow[] {
  const { form } = editing;
  const { path } = folder;
  const tree = previewOf(form).worktrees.find((one) => one.path === path);
  const branch = { key: `branch:${path}`, title: '  ⎇ Branch', detail: folder.branch || projectSlug(form.name), run: () => askFolderBranch(editing, folder) };
  const state = asksHow(folder) ? 'choose how to work in it' : undefined;
  return [
    { key: `folder:${path}`, title: baseName(path), detail: folderLine(folder, tree), state, run: () => folderChoices(editing, folder) },
    ...(folder.scanning ? [note(`scanning:${path}`, 'Looking for repositories inside…')] : []),
    ...(folder.note ? [note(`note:${path}`, folder.note)] : []),
    ...tickRows(editing, folder, repoTicks(editing, folder)),
    ...tickRows(editing, folder, envTicks(folder)),
    ...(folder.mode === 'worktree' && !form.shared ? [branch] : []),
  ];
}

function branchRows(editing: Editing): NewRow[] {
  const { form } = editing;
  if (!hasWorktree(form)) return [];
  const detail = form.shared ? `Worktrees use ${form.branch.trim() || projectSlug(form.name)}` : 'Each worktree names its own';
  return [{ key: 'branches', title: 'Worktree branch', detail, run: () => chooseBranches(editing) }];
}

function extraRows(editing: Editing, { templates, templateError }: Made): NewRow[] {
  const { form } = editing;
  const chosen = templates.find((template) => template.id === form.template);
  const template = { key: 'template', title: 'Template', detail: chosen ? chosen.title : 'None', run: () => chooseTemplate(editing, templates) };
  return [heading('also', 'Also'), ...(templates.length ? [template] : []), ...(templateError ? [note('templates', `Templates could not be read: ${templateError}`)] : []), { key: 'icon', title: 'Icon', detail: form.icon || 'Initials', run: () => askIcon(editing) }];
}

function createRow({ form }: Editing, { busy, create }: Made): NewRow {
  const doing = hasWorktree(form) ? 'Creating worktrees…' : 'Creating…';
  return { key: 'create', title: busy ? doing : 'Create project', run: create };
}

export function newRows(editing: Editing, made: Made): NewRow[] {
  const { form } = editing;
  return [
    { key: 'name', title: 'Name', detail: form.name || 'Website redesign', run: () => askName(editing) },
    heading('works', 'Works in'),
    ...(form.folders.length ? form.folders.flatMap((folder) => folderRows(editing, folder)) : [note('none', 'None yet: its own folder is enough.')]),
    { key: 'add', title: 'Add a folder…', run: () => addPickedFolder(editing) },
    ...branchRows(editing),
    ...extraRows(editing, made),
    createRow(editing, made),
  ];
}
