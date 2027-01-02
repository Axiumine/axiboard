// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// New project, as the desktop's dialog has it: a name, the folders it works in (each in place or on a worktree of its own
// branch, with the env files a worktree copies and the repositories found inside the first), and what Create will make.
import { createPreview, folderSpecs, type PreviewFolder } from '@axiboard/shared/create-preview';
import { isRecord } from '@axiboard/shared/is-record';
import type { Params } from '@axiboard/shared/remote/contract';
import type { FolderGitAnswer } from '@axiboard/shared/remote/dto-git';
import { shortProjectPath } from '@axiboard/shared/session-rows';
import { narrowed } from '../../../../src/common/narrow';
import * as DialogModel from '../../../../src/common/new-project-model';
import { fieldsIn } from '../../../../src/common/unknown-values';

/** A repository found inside a folder. */
interface Found {
  readonly path: string;
  readonly rel: string;
  readonly kind?: string;
}

export interface NewFolder {
  readonly path: string;
  /** Null until it is known: a plain folder is used in place on its own, a repository asks. */
  readonly mode: 'in-place' | 'worktree' | null;
  readonly branch: string;
  /** Null while the computer is asked; one that cannot say answers nothing. */
  readonly git: Partial<FolderGitAnswer> | null;
  readonly envFiles: readonly string[];
  readonly copyEnv: ReadonlySet<string>;
  readonly scanning: boolean;
  readonly found: readonly Found[];
  readonly foundSelected: ReadonlySet<string>;
  /** What the search for repositories inside it could not do. */
  readonly note: string;
}

export interface NewProject {
  readonly name: string;
  readonly folders: readonly NewFolder[];
  /** One branch for every worktree, or each names its own. */
  readonly shared: boolean;
  readonly branch: string;
  readonly template: string;
  /** The path of a picture for its icon; '' for initials. */
  readonly icon: string;
}

export const EMPTY: NewProject = { name: '', folders: [], shared: true, branch: '', template: '', icon: '' };

const newFolder = (path: string): NewFolder => ({ path, mode: null, branch: '', git: null, envFiles: [], copyEnv: new Set(), scanning: false, found: [], foundSelected: new Set(), note: '' });

export const hasFolder = (form: NewProject, path: string): boolean => form.folders.some((folder) => folder.path === path);

export const addFolder = (form: NewProject, path: string): NewProject => (hasFolder(form, path) ? form : { ...form, folders: [...form.folders, newFolder(path)] });

/** One folder changed; a folder taken out meanwhile takes no change. */
export const changeFolder = (form: NewProject, path: string, change: (folder: NewFolder) => Partial<NewFolder>): NewProject => ({
  ...form,
  folders: form.folders.map((folder) => (folder.path === path ? { ...folder, ...change(folder) } : folder)),
});

export const removeFolder = (form: NewProject, path: string): NewProject => ({ ...form, folders: form.folders.filter((folder) => folder.path !== path) });

/** With `on`, each of `all`; else none. */
export const everyOne = (all: readonly string[], on: boolean): ReadonlySet<string> => new Set(on ? all : []);

export function flipped(set: ReadonlySet<string>, item: string): ReadonlySet<string> {
  return new Set(set.has(item) ? [...set].filter((one) => one !== item) : [...set, item]);
}

interface ChosenFolder {
  readonly path: string;
  readonly mode: NewFolder['mode'];
  readonly branch: string;
  readonly copyEnv: readonly string[];
  /** One of the repositories found inside a folder. */
  readonly nested: boolean;
}

/** What the desktop's dialog and main share of New project (src/common/new-project-model.ts), a CommonJS module. */
interface DialogApi {
  foundRepos(folder: { found?: readonly Found[] }, folders: readonly { path: string }[]): Found[];
  projectFolders(folders: readonly object[]): ChosenFolder[];
}

const isDialogApi = (value: unknown): value is DialogApi => isRecord(value) && typeof value['foundRepos'] === 'function' && typeof value['projectFolders'] === 'function';

const dialogModel = (): DialogApi => narrowed(fieldsIn(DialogModel)['default'], isDialogApi, 'the New project model');

/** The repositories found inside a folder that are no folders of their own in the list. */
export const foundRepos = (form: NewProject, folder: NewFolder): Found[] => dialogModel().foundRepos(folder, form.folders);

/** Every folder the project is made with: each of the list, then the ticked repositories found inside it. */
const chosenFolders = (form: NewProject): ChosenFolder[] => dialogModel().projectFolders(form.folders);

export const hasWorktree = (form: NewProject): boolean => form.folders.some((folder) => folder.mode === 'worktree');

/** A repository with no way of working chosen yet. */
export const asksHow = (folder: NewFolder): boolean => folder.git?.git === true && folder.mode === null;

/** What stops Create, in the desktop's words; '' for nothing. */
export function createProblem(form: NewProject): string {
  if (!form.name.trim()) return 'Give the project a name.';
  if (form.folders.some(asksHow)) return 'Choose how to work in each repository first.';
  return form.folders.some((folder) => folder.scanning || !folder.git) ? 'Still looking for repositories.' : '';
}

/** What Create will make. A repository still to decide about is left out until it is. */
export function previewOf(form: NewProject): ReturnType<typeof createPreview> {
  const gits = new Map(form.folders.map((folder) => [folder.path, folder.git]));
  const folders = chosenFolders(form)
    .filter((folder) => !folder.nested || folder.mode !== null)
    .map((folder): PreviewFolder => ({ ...folder, git: gits.get(folder.path) }));
  return createPreview(form.name, folders, form.shared, form.branch);
}

/** The preview as lines, under the projects folder of the computer. */
export function previewLines(form: NewProject, root: string): string[] {
  const { folder, worktrees, inPlace } = previewOf(form);
  const trees = worktrees.flatMap((tree) => [`    ⎇ ${tree.dir} · branch ${tree.branch}`, ...(tree.env.length ? [`      copied in: ${tree.env.join(', ')}`] : [])]);
  return [
    `${shortProjectPath(root)}/${folder}/`,
    '  CLAUDE.md · the brief, read by every session',
    '  AGENTS.md · the same brief, for Codex',
    ...(trees.length ? ['  repos/', ...trees] : []),
    ...(inPlace.length ? ['', 'Also works in place', ...inPlace.map((path) => `  ${shortProjectPath(path)}`)] : []),
    '',
    'Sessions start in the project folder and can read every folder listed here.',
  ];
}

/** A folder's line of detail; `tree` is its worktree in the preview. That a way is still to be chosen is said beside it. */
export function folderLine(folder: NewFolder, tree: { dir: string; branch: string } | undefined): string {
  const short = shortProjectPath(folder.path);
  if (!folder.git) return `${short} · checking…`;
  if (tree) return `worktree · repos/${tree.dir} · ${tree.branch}`;
  if (folder.git.git !== true) return `as it is · ${short}`;
  const how = asksHow(folder) ? [] : ['as it is'];
  return [...how, ...(folder.git.branch ? [`on ${folder.git.branch}`] : []), short].join(' · ');
}

/** What create-project is sent. */
export function createSpec(form: NewProject): Params<'create-project'>[0] {
  const name = form.name.trim();
  const template = form.template ? { template: form.template } : {};
  if (!form.folders.length) return { name, ...template };
  const folders = folderSpecs(chosenFolders(form), form.shared);
  return { name, folders, sharedBranch: form.shared, branchName: form.shared ? form.branch.trim() : '', ...template };
}
