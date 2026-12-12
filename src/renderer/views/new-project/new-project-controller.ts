// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The New project dialog's state and flow (showNewProjectDialog): the folders being attached, what each answer of
// window.api changes, what Create sends and what the page does afterwards.
// Kept as the legacy function kept it, step for step, because the order of the
// api calls and of the repaints is part of what it does: the dialog repaints
// its rows when an answer arrives, a typed name moves the preview but not the
// rows' detail lines, Create stays enabled after a failed attempt...
// NewProjectDialog.tsx draws it; this file has no DOM.
import { alertOnTarget } from '../../ui/overlay-target';
import { escapeAttr, escapeHtml, shortProjectPath } from '../../ui/utils';
import { queryInPage } from '../sidebar/owner-document';
import { PICONS } from '../worktrees/worktrees-icons';
import * as NewProjectModelModule from '../../../common/new-project-model';
import { loadProjects } from '../../app/shell/projects';
import { app } from '../../app/shell/state';
import { showProjectOverview } from '../project-page/routing';
import { projectHelpers, projectsUi } from '../projects/helpers-island';

/** A repository found inside a folder (find-folder-repositories). */
export interface FoundRepo { path: string; rel: string; kind?: string }

/** What get-folder-git-status answers. */
export interface FolderGit { git?: boolean; branch?: string }

/** A folder row of the dialog. `mode` is null until the folder is known: a plain folder becomes in-place on its own, a repository asks. */
export interface NpFolder {
  path: string;
  mode: string | null;
  branch: string;
  git: FolderGit | null;
  envFiles: string[];
  copyEnv: Set<string>;
  scanning: boolean;
  /** The repositories inside the first folder, ticked in foundSelected. */
  found: FoundRepo[];
  foundSelected: Set<string>;
  foundNote: string;
}

interface ProjectFolder { path: string; mode: string | null; branch: string; copyEnv: string[]; nested: boolean }

/** The classic script new-project-model.js (src/common/new-project-model.ts): window.NewProjectModel. */
interface NewProjectModelApi {
  foundRepos(folder: { found?: FoundRepo[] }, folders: Array<{ path: string }>): FoundRepo[];
  projectFolders(folders: NpFolder[]): ProjectFolder[];
  uniqueNames(names: string[]): string[];
}

/** common/new-project-model.ts's API (a UMD module: its module.exports is the default export). */
export function newProjectModel(): NewProjectModelApi {
  const module = NewProjectModelModule as unknown as { default?: NewProjectModelApi };
  return (module.default ?? module) as unknown as NewProjectModelApi;
}

/** The label of a repository found inside a folder, by the way it is there. */
export const NP_REPO_KINDS: Record<string, string> = { submodule: 'submodule', checkout: 'checkout', clone: 'repository' };

/** The branch and folder name a project name makes (legacy slugifyClient). */
export function slugifyClient(name: unknown): string {
  let slug = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (slug.length > 60) slug = slug.slice(0, 60).replace(/-+$/g, '');
  return slug || 'project';
}

/** The last segment of a path, on either separator (legacy pathBasename). */
export function pathBasename(p: string): string {
  const parts = String(p || '').split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || p;
}

export interface NewProjectOptions {
  name?: string;
  folders?: Array<{ path: string; mode?: string | null }>;
}

interface CreateAnswer { error?: string; project?: { id?: string }; errors?: string[] }
interface EnvAnswer { files?: string[]; defaults?: string[] }
interface FindAnswer { repos?: FoundRepo[]; limited?: boolean }

const newFolder = (folderPath: string, mode: string | null = null): NpFolder => ({
  path: folderPath, mode, branch: '', git: null, envFiles: [], copyEnv: new Set(), scanning: false, found: [], foundSelected: new Set(), foundNote: '',
});

export class NewProjectController {
  readonly initialName: string;
  folders: NpFolder[];
  /** False while the dialog waits for the projects root: then it is the bare form, with no behaviour yet. */
  ready = false;
  closed = false;
  root = '~/Axiboard';
  /** What the name field and the shared branch field hold, and whether the shared box is ticked. */
  name: string;
  branchValue = '';
  shared = true;
  /** The branch box opened by Change. */
  branchOpen = false;
  /** The detail line of each row, as last painted (it is not repainted by every change). */
  details = new Map<NpFolder, string>();
  /** The rows are made again each time the list is painted: this counts the paints. */
  gen = 0;
  /** The placeholder of the rows' branch fields, as of the last paint of the list. */
  rowPlaceholder = '';
  createDisabled = false;
  createTitle: string | undefined;
  createLabel = 'Create project';
  error = '';
  /** The error line's display: unset until the first message or clearing. */
  errorDisplay: 'block' | 'none' | undefined;
  /** Something to focus once the next render is in the page. */
  focusRequest: 'name' | 'branch' | null = null;
  version = 0;
  onClose: (() => void) | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(options: NewProjectOptions = {}) {
    const { name = '', folders = [] } = options;
    this.initialName = name;
    this.name = name;
    this.folders = folders.map(f => newFolder(f.path, f.mode || null));
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getVersion = (): number => this.version;

  private changed(): void {
    this.version++;
    for (const listener of [...this.listeners]) listener();
  }

  // --- what the fields say ---

  slug(): string { return slugifyClient(this.name); }
  branchName(): string { return (this.shared && this.branchValue.trim()) || this.slug(); }
  /** With one shared name every worktree uses it; otherwise each repo names its own, defaulting to the slug. */
  branchFor(folder: { branch: string }): string { return this.shared ? this.branchName() : (folder.branch.trim() || this.slug()); }
  hasWorktree(): boolean { return this.folders.some(f => f.mode === 'worktree'); }
  scanning(): boolean { return this.folders.some(f => f.scanning); }
  shortPath(p: string): string { return shortProjectPath(p); }

  /** The name under repos/ of each worktree, as projects.js gives them: Map(source path to name). */
  worktreeDirs(): Map<string, string> {
    const model = newProjectModel();
    const worktrees = model.projectFolders(this.folders).filter(f => f.mode === 'worktree');
    const names = model.uniqueNames(worktrees.map(f => pathBasename(f.path)));
    return new Map(worktrees.map((f, i) => [f.path, names[i]]));
  }

  /** The repositories found inside a folder that are not rows of their own. */
  foundRepos(folder: NpFolder): FoundRepo[] { return newProjectModel().foundRepos(folder, this.folders); }

  // --- painting (what legacy did to its DOM at each step) ---

  /** Each row's line of detail, repainted when a tick changes a worktree's name. */
  paintDetails(): void {
    const dirs = this.worktreeDirs();
    const next = new Map<NpFolder, string>();
    for (const folder of this.folders) {
      let detail: string;
      if (folder.git === null) detail = `${this.shortPath(folder.path)} · checking…`;
      else if (folder.mode === 'worktree') detail = `worktree · repos/${dirs.get(folder.path)} · ${this.branchFor(folder)}`;
      else if (folder.git.git === true) detail = `${folder.mode === null ? '' : 'in place · '}on ${folder.git.branch} · ${this.shortPath(folder.path)}`;
      else detail = `in place · ${this.shortPath(folder.path)}`;
      next.set(folder, detail);
    }
    this.details = next;
  }

  /** The branch line closes the box when no folder is a worktree any more. */
  renderBranchLine(): void {
    if (!this.hasWorktree()) this.branchOpen = false;
  }

  renderFolders(): void {
    this.gen++;
    this.rowPlaceholder = this.slug();
    this.paintDetails();
    this.renderBranchLine();
    const undecided = this.folders.some(f => f.mode === null && f.git?.git === true);
    this.createDisabled = undecided || this.scanning();
    this.createTitle = undecided ? 'Choose how to work in each repository first.'
      : this.scanning() ? 'Still looking for repositories.' : '';
  }

  /** What Create will make: the preview is drawn from the folders as they are. */
  previewHtml(): string {
    const model = newProjectModel();
    const s = this.slug();
    const chosen = model.projectFolders(this.folders);
    const worktrees = chosen.filter(f => f.mode === 'worktree');
    // A repository still being asked about is left out until it is decided.
    const inPlace = chosen.filter(f => f.mode === 'in-place'
      || (f.mode === null && !f.nested && this.folders.find(row => row.path === f.path)?.git?.git !== true));
    const dirs = this.worktreeDirs();
    const tree = [
      `<span class="np-tree-root">${escapeHtml(this.shortPath(this.root))}/${escapeHtml(s)}/</span>`,
      `<span class="np-tree-item">CLAUDE.md <em>· the brief, read by every session</em></span>`,
      `<span class="np-tree-item">AGENTS.md <em>· the same brief, for Codex</em></span>`,
      `<span class="np-tree-item">plan.md <em>· todos.md · when a session needs them</em></span>`,
    ];
    if (worktrees.length) {
      tree.push(`<span class="np-tree-item np-tree-dir">repos/</span>`);
      for (const f of worktrees) {
        tree.push(`<span class="np-tree-sub">${PICONS.branch(11)}${escapeHtml(dirs.get(f.path))} <em>· branch ${escapeHtml(this.branchFor(f))}</em></span>`);
        if (f.copyEnv.length) tree.push(`<span class="np-tree-sub np-tree-env"><em>copied in: ${escapeHtml(f.copyEnv.join(', '))}</em></span>`);
      }
    }
    return `
      <div class="np-preview-title">What you get</div>
      <div class="np-tree mono">${tree.join('')}</div>
      ${inPlace.length ? `<div class="np-preview-sec"><span class="np-preview-label">Also works in place</span>${inPlace.map(f => `<span class="np-preview-row mono" title="${escapeAttr(f.path)}">${PICONS.folder(11)}<span>${escapeHtml(this.shortPath(f.path))}</span></span>`).join('')}</div>` : ''}
      <div class="np-preview-foot">Sessions start in the project folder and can read every folder listed here.</div>`;
  }

  showError(text: string): void {
    this.error = text;
    this.errorDisplay = text ? 'block' : 'none';
  }

  // --- the flow ---

  /** Waits for the projects root, then starts: the repositories inside the first folder, the git state of each. */
  async open(): Promise<void> {
    try { this.root = ((await window.api.getProjectsRoot()) as string) || this.root; } catch { /* the default root stays */ }
    this.ready = true;
    if (this.folders.length) void this.findInside(this.folders[0]);
    this.renderFolders();
    for (const folder of this.folders) this.readFolder(folder).catch(() => {});
    this.focusRequest = 'name';
    this.changed();
  }

  close(): void {
    this.closed = true;
    this.onClose?.();
  }

  private repaint(folder: NpFolder): void {
    if (this.folders.includes(folder)) { this.renderFolders(); this.changed(); }
  }

  /** A worktree only gets the repository's tracked files, so ask the folder what .env files it has at the same time as its git state. */
  async readFolder(folder: NpFolder): Promise<void> {
    const [git, env] = await Promise.all([
      (window.api.getFolderGitStatus(folder.path) as Promise<FolderGit | null>).catch(() => ({ git: false })),
      (window.api.listEnvFiles(folder.path) as Promise<EnvAnswer | null>).catch(() => null),
    ]);
    folder.git = git || { git: false };
    folder.envFiles = env?.files || [];
    folder.copyEnv = new Set(env?.defaults || []);
    if (!folder.git?.git && folder.mode === null) folder.mode = 'in-place';
    this.repaint(folder);
  }

  /** The first folder is searched for the repositories inside it, all ticked. */
  async findInside(folder: NpFolder): Promise<void> {
    folder.scanning = true;
    let result: FindAnswer | null = null;
    try { result = (await window.api.findFolderRepositories(folder.path)) as FindAnswer | null; } catch { /* a note below says so */ }
    folder.scanning = false;
    folder.found = result?.repos || [];
    folder.foundSelected = new Set(folder.found.map(repo => repo.path));
    if (!result?.repos) folder.foundNote = 'Could not look for repositories inside this folder.';
    else if (result.limited) folder.foundNote = 'The search stopped early: some repositories may be missing.';
    this.repaint(folder);
  }

  async addFolder(folderPath: string | null | undefined): Promise<void> {
    if (!folderPath || this.folders.some(f => f.path === folderPath)) return;
    const folder = newFolder(folderPath);
    this.folders.push(folder);
    if (this.folders.length === 1) void this.findInside(folder);
    this.renderFolders();
    this.changed();
    await this.readFolder(folder);
  }

  async browse(): Promise<void> {
    const picked = (await window.api.browseFolders(this.folders.at(-1)?.path)) as string[] | null | undefined;
    await Promise.all((picked || []).map(folder => this.addFolder(folder)));
  }

  // --- what the fields and buttons do ---

  setName(value: string): void {
    this.name = value;
    if (!this.ready) return;
    this.renderBranchLine();
    this.changed();
  }

  setBranch(value: string): void {
    this.branchValue = value;
    if (!this.ready) return;
    this.renderBranchLine();
    this.changed();
  }

  setShared(on: boolean): void {
    this.shared = on;
    if (!this.ready) return;
    this.renderFolders();
    this.changed();
  }

  toggleBranchBox(): void {
    const open = !this.branchOpen;
    this.branchOpen = open;
    if (open && this.shared) this.focusRequest = 'branch';
    this.changed();
  }

  chooseMode(folder: NpFolder, mode: string): void {
    folder.mode = mode;
    this.renderFolders();
    this.changed();
  }

  removeFolder(folder: NpFolder): void {
    this.folders.splice(this.folders.indexOf(folder), 1);
    this.renderFolders();
    this.changed();
  }

  setRowBranch(folder: NpFolder, value: string): void {
    folder.branch = value;
    this.changed();
  }

  /** A box of the found repositories changed: the detail lines may name the worktrees differently. */
  foundChanged(): void {
    this.paintDetails();
    this.changed();
  }

  /** A box of the environment files changed: only the preview shows it. */
  envChanged(): void { this.changed(); }

  async create(): Promise<void> {
    const name = this.name.trim();
    if (!name) {
      this.showError('Give the project a name.');
      this.focusRequest = 'name';
      this.changed();
      return;
    }
    // Enter reaches here with the button disabled: wait for the repositories.
    if (this.scanning()) return;
    this.showError('');
    this.createDisabled = true;
    this.createLabel = this.hasWorktree() ? 'Creating worktrees…' : 'Creating…';
    this.changed();
    let result: CreateAnswer | null | undefined;
    try {
      result = (await window.api.createProject({
        name,
        folders: newProjectModel().projectFolders(this.folders).map(f => ({
          path: f.path,
          mode: f.mode || 'in-place',
          branch: f.mode === 'worktree' && !this.shared ? f.branch.trim() : '',
          copyEnv: f.mode === 'worktree' ? f.copyEnv : [],
        })),
        sharedBranch: this.shared,
        branchName: this.branchValue.trim(),
      })) as CreateAnswer | null | undefined;
    } catch (err) {
      result = { error: (err as { message?: string } | null)?.message };
    }
    this.createDisabled = false;
    this.createLabel = 'Create project';
    if (!result || result.error) {
      this.showError(result?.error || 'Could not create the project.');
      this.changed();
      return;
    }
    this.changed();
    this.close();
    const selected = result.project?.id || null;
    projectsUi().selectedProjectId = selected;
    projectHelpers().setProjectTab(selected as string, 'overview');
    projectHelpers().saveProjectsUi();
    await loadProjects();
    const tab = queryInPage<HTMLElement>('.sidebar-tab[data-tab="projects"]');
    if (tab && app.activeTab !== 'projects') tab.click();
    else showProjectOverview();
    if (result.errors?.length) {
      alertOnTarget(`Project created, but some worktrees could not be made:\n\n${result.errors.join('\n')}\n\nAttach them again from the project settings.`);
    }
  }
}
