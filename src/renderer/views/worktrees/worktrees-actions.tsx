// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab's actions (wtApi, the
// notice, reload, launch a session, open a folder, copy a path, open in the Git
// tab or the Git Graph, attach, detach, unlock, repair, collapse a group), typed.
// The same window.api calls with the same arguments, the same notices, the same
// state changes. What lives elsewhere (project state, the launch helpers, the
// Git views: page-deps.ts) is imported; the paint functions and the form dialog
// come through an environment, which the tab's actions (worktrees-tab.tsx) and
// the tests hand their own.
import { reasonOf } from '../../../common/unknown-values';
import { mountIsland } from '../../app/mount';
import { gitGraphAsk } from '../git-graph/asked';
import { Notice } from './WorktreesList';
import { wtFormDialog } from './WtFormDialog';
import { pageDeps, pageHas } from './page-deps';
import { wtLabel } from './worktrees-list';
import type { Worktree, WorktreeRepo, WorktreeSettings, WorktreesState, WtNotice } from './worktrees-list';
import type { LaunchTarget } from '../projects/types';

// --- Data ---

/** What a preload call answers; any call can come back as { error }. */
export interface WtApiResult {
  ok?: boolean;
  error?: string;
  output?: string;
  [key: string]: unknown;
}

/** getProjectWorktrees' answer. */
interface ProjectWorktreesAnswer extends WtApiResult {
  repositories?: WorktreeRepo[];
  settings?: WorktreeSettings;
  homeDir?: string;
}

/** A folder attached to the project, as the project keeps it. */
export interface WtFolder {
  path: string;
  [key: string]: unknown;
}

export interface WtActionProject {
  id: string;
  folders?: WtFolder[] | null;
  [key: string]: unknown;
}

/** What the tab keeps (legacy wtTabState). */
export interface WtTabState extends WorktreesState {
  request: number;
  dialogOpen: boolean;
  picked?: ReadonlySet<string> | null;
  /** When the last read asked for by an action started, until the redraw that follows it. */
  askedAt?: number;
  rows?: Map<string, unknown>;
  tabsHtml?: string;
}

export interface WtDialogOptions {
  title: string;
  html: string;
  confirm?: string;
  danger?: boolean;
  wide?: boolean;
  submit: () => unknown;
}

/** The pieces of the page the actions touch. */
export interface WtActionsEnv {
  /** wtTabState: the tab's state for a project, made on first use. */
  tabState(projectId: string): WtTabState;
  /** wtActiveBody: the body when this view is the one on screen for the project, else null. */
  activeBody(project: WtActionProject): HTMLElement | null;
  /** paintWorktreesTab: the whole tab. */
  paintTab(project: WtActionProject, state: WtTabState, body: HTMLElement): void;
  /** paintWorktreeList: just the list. */
  paintList(project: WtActionProject, state: WtTabState, body: HTMLElement): void;
  /** wtFormDialog: resolves with what submit gave, null when cancelled. */
  formDialog(options: WtDialogOptions): Promise<unknown>;
  /** The home folder main reports, kept to shorten paths. */
  setHomeDir(dir: string): void;
}

// --- Tab state, kept while the app runs ---

const tabStates = new Map<string, WtTabState>();

export function wtTabState(projectId: string): WtTabState {
  let state = tabStates.get(projectId);
  if (!state) {
    state = {
      repositories: null,
      selectedRepo: null,
      selectedRepos: [],
      tabsHtml: '',
      settings: null,
      query: '',
      filter: 'all',
      notice: null,
      rows: new Map(),
      request: 0,
      dialogOpen: false,
    };
    tabStates.set(projectId, state);
  }
  return state;
}

let homeDirValue = '';
/** The home folder main last reported (legacy wtHomeDir). */
export const wtHomeDir = (): string => homeDirValue;

// --- Calling the page ---

const pageApi = (): object | undefined => (typeof window === 'undefined' ? undefined : window.api);

type PreloadCall = (...args: unknown[]) => WtApiResult | Promise<WtApiResult | undefined> | undefined;
/** What a preload method answers is checked no further than this. */
const isCall = (fn: unknown): fn is PreloadCall => typeof fn === 'function';

/** Call a preload method; a missing one or a throw comes back as { error }. `R` is what main answers for that method: nothing checks it here. */
export function wtApi<R extends WtApiResult = WtApiResult>(name: string, ...args: unknown[]): Promise<R>;
export async function wtApi(name: string, ...args: unknown[]): Promise<WtApiResult> {
  const api = pageApi();
  const fn: unknown = api && Reflect.get(api, name);
  if (!isCall(fn)) return { error: 'This version of Axiboard cannot do that.' };
  try {
    return (await fn(...args)) || { error: 'No answer from Axiboard.' };
  } catch (err) {
    return { error: reasonOf(err) };
  }
}

/** Draw `notice` in the slot (#wt-notice): a live React root on it; nothing for null. `onClose` is the close button's. */
export function wtPaintNotice(slot: Element, notice: WtNotice | null | undefined, onClose: () => void): void {
  mountIsland(slot, <Notice notice={notice} onDismiss={onClose} />, { sync: true });
}

/** The body when this view is the one on screen for the project (Git, Worktrees), else null. */
export function wtActiveBody(project: WtActionProject): HTMLElement | null {
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return null;
  const body = document.getElementById('git-workspace-view');
  if (!body || !body.isConnected) return null;
  const selected = pageDeps.selectedProject();
  const tab = pageDeps.projectTab(project);
  const view = pageDeps.projectGitView(project);
  if (selected?.id !== project.id || tab !== 'git' || view !== 'worktrees') return null;
  return body;
}

/**
 * The default environment. The paint functions belong to the tab (worktrees-tab.tsx), whose actions
 * hand the real ones; actions made without them (a test) paint nothing.
 */
export const defaultEnv: WtActionsEnv = {
  tabState: wtTabState,
  activeBody: wtActiveBody,
  paintTab: () => {},
  paintList: () => {},
  formDialog: (options) => wtFormDialog(options),
  setHomeDir: (dir) => {
    homeDirValue = dir;
  },
};

// --- Reading the list ---

export interface ReloadOptions {
  /** Say on the notice line that it is reading. */
  notice?: boolean;
  /** No redraw of the view follows this read, or it is that redraw: see wtJustRead. */
  passive?: boolean;
}

// An action is followed by projects-changed, which draws the view again about 300 ms later.
const JUST_READ_MS = 2000;

function startRead(state: WtTabState, passive: boolean): number {
  if (!passive) state.askedAt = Date.now();
  return ++state.request;
}

/**
 * Whether a read asked for by an action is so recent that drawing the view again needs no other.
 * Once: a later redraw is for another change.
 */
export function wtJustRead(state: WtTabState): boolean {
  const just = !!state.repositories && Date.now() - (state.askedAt ?? -JUST_READ_MS) < JUST_READ_MS;
  if (just) delete state.askedAt;
  return just;
}

// --- The actions ---

export interface WtActions {
  setNotice(project: WtActionProject, notice: WtNotice | null): void;
  reload(project: WtActionProject, options?: ReloadOptions): Promise<void>;
  launchTarget(project: WtActionProject, wt: Worktree): LaunchTarget;
  startSession(project: WtActionProject, wt: Worktree, runtime: string): Promise<unknown>;
  openFolder(project: WtActionProject, folderPath: string): Promise<void>;
  copyPath(project: WtActionProject, folderPath: string): Promise<void>;
  openInGitTab(project: WtActionProject, folder: WtFolder | null | undefined): void;
  openInGitGraph(project: WtActionProject, folder: WtFolder | null | undefined): void;
  toggleGroup(project: WtActionProject, repo: WorktreeRepo): void;
  run(project: WtActionProject, busyText: string, doCall: () => Promise<WtApiResult | null | undefined>, okText: string | ((result: WtApiResult) => string)): Promise<WtApiResult | null>;
  attach(project: WtActionProject, wt: Worktree): Promise<WtApiResult | null>;
  detach(project: WtActionProject, repo: WorktreeRepo, wt: Worktree): Promise<WtApiResult | null>;
  unlock(project: WtActionProject, wt: Worktree): Promise<WtApiResult | null>;
  repair(project: WtActionProject, repo: WorktreeRepo, paths: string[]): Promise<WtApiResult | null>;
  repairMoved(project: WtActionProject, repo: WorktreeRepo): Promise<WtApiResult | null>;
}

/** The read failed: say so on the notice line, or in place of the tab when nothing was read yet. */
function showReadError({ project, state, body, text }: { project: WtActionProject; state: WtTabState; body: HTMLElement | null; text: string }, setNotice: WtActions['setNotice']): void {
  if (!state.repositories) {
    if (body) {
      mountIsland(
        body,
        <div className="git-empty-state">
          <div className="git-empty-title">Worktrees unavailable</div>
          <div>{text}</div>
        </div>,
        { sync: true },
      );
    }
  } else setNotice(project, { kind: 'error', text });
}

/** Keep what main answered; a read that said it was reading takes its line back. */
function keepRead(env: WtActionsEnv, state: WtTabState, result: ProjectWorktreesAnswer, notice: boolean): void {
  state.repositories = result.repositories || [];
  state.settings = result.settings || state.settings;
  if (result.homeDir) env.setHomeDir(result.homeDir);
  if (notice && state.notice?.kind === 'busy') state.notice = null;
}

interface Painting {
  env: WtActionsEnv;
  project: WtActionProject;
  state: WtTabState;
  body: HTMLElement;
  /** The first read: there is no tab yet to repaint a part of. */
  first: boolean;
  notice: boolean;
}

/** Draw what was read: the whole tab the first time, else the list and the notice line. */
function paintRead({ env, project, state, body, first, notice }: Painting, setNotice: WtActions['setNotice']): void {
  if (first || !body.querySelector('#wt-list')) env.paintTab(project, state, body);
  else {
    env.paintList(project, state, body);
    if (notice) setNotice(project, state.notice ?? null);
  }
}

/** The notice line, and the read of the worktrees that draws the tab. */
function noticeActions(env: WtActionsEnv): Pick<WtActions, 'setNotice' | 'reload'> {
  function setNotice(project: WtActionProject, notice: WtNotice | null): void {
    const state = env.tabState(project.id);
    state.notice = notice;
    const body = env.activeBody(project);
    const slot = body?.querySelector('#wt-notice');
    if (!body || !slot) return;
    wtPaintNotice(slot, notice, () => setNotice(project, null));
  }

  /** Fetch the worktrees again and repaint the list (or the whole tab the first time). */
  async function reload(project: WtActionProject, { notice = false, passive = false }: ReloadOptions = {}): Promise<void> {
    const state = env.tabState(project.id);
    const request = startRead(state, passive);
    if (notice) setNotice(project, { kind: 'busy', text: 'Reading worktrees…' });
    const result = await wtApi<ProjectWorktreesAnswer>('getProjectWorktrees', project.id);
    if (request !== state.request) return;
    const body = env.activeBody(project);
    if (!result.ok) {
      showReadError({ project, state, body, text: result.error || 'Could not read the worktrees.' }, setNotice);
      return;
    }
    const first = !state.repositories;
    keepRead(env, state, result, notice);
    if (body) paintRead({ env, project, state, body, first, notice }, setNotice);
  }

  return { setNotice, reload };
}

/** Sessions in a worktree, its folder and its path. */
function launchActions(setNotice: WtActions['setNotice']): Pick<WtActions, 'launchTarget' | 'startSession' | 'openFolder' | 'copyPath'> {
  function launchTarget(project: WtActionProject, wt: Worktree): LaunchTarget {
    const target = pageDeps.launchTargetFor(project);
    return { ...target, projectPath: wt.path, trackId: null };
  }

  /**
   * Start a session or a terminal in a worktree. It already is a separate
   * checkout, so Claude is never asked for another worktree on top of it.
   */
  async function startSession(project: WtActionProject, wt: Worktree, runtime: string): Promise<unknown> {
    const target = launchTarget(project, wt);
    if (runtime === 'terminal') return pageDeps.launchTerminalSession(target);
    const options = await pageDeps.resolveDefaultSessionOptions(target);
    options.runtime = runtime;
    options.worktree = false;
    delete options.worktreeName;
    return pageDeps.launchNewSession(target, options);
  }

  async function openFolder(project: WtActionProject, folderPath: string): Promise<void> {
    const result = await wtApi('openPath', folderPath);
    if (result.error) setNotice(project, { kind: 'error', text: result.error });
  }

  async function copyPath(project: WtActionProject, folderPath: string): Promise<void> {
    await wtApi('writeClipboard', folderPath);
    setNotice(project, { kind: 'ok', text: `Copied ${folderPath}` });
  }

  return { launchTarget, startSession, openFolder, copyPath };
}

/** The other views of the Git tab, and a group of the list folded or unfolded. */
function viewActions(env: WtActionsEnv): Pick<WtActions, 'openInGitTab' | 'openInGitGraph' | 'toggleGroup'> {
  /** Its Uncommitted Changes, open in the History (the Changes of the Git tab are that row's panel). */
  function openInGitTab(project: WtActionProject, folder: WtFolder | null | undefined): void {
    if (!folder) return;
    if (pageHas.gitTabState) pageDeps.gitTabState(project.id).selectedRepo = folder.path;
    if (pageHas.gitGraphState) gitGraphAsk(pageDeps.gitGraphState(project.id), { pendingUncommittedRepo: folder.path });
    openInGitGraph(project, folder);
  }

  /**
   * The Git Graph shows the attached folders; pick this one and load its graph
   * (not the cached graph of the repository picked before).
   */
  function openInGitGraph(project: WtActionProject, folder: WtFolder | null | undefined): void {
    if (!folder || !pageHas.gitGraphState) return;
    const state = pageDeps.gitGraphState(project.id);
    if (state.selectedRepo !== folder.path) {
      state.selectedRepo = folder.path;
      state.selectedHash = null;
      state.detailsData = null;
      state.repositories = null;
      if (pageHas.gitGraphSaveUiPrefs) pageDeps.gitGraphSaveUiPrefs(project.id, state);
    }
    // Leaving for History carries this view's selection over: it must be the folder just picked.
    const own = env.tabState(project.id);
    own.selectedRepo = folder.path;
    own.selectedRepos = [folder.path];
    pageDeps.setProjectGitView(project, 'history');
    pageDeps.showProjectTab(project, 'git');
  }

  function toggleGroup(project: WtActionProject, repo: WorktreeRepo): void {
    const state = env.tabState(project.id);
    const collapsed = new Set(state.settings?.collapsedGroups || []);
    if (collapsed.has(repo.id)) collapsed.delete(repo.id);
    else collapsed.add(repo.id);
    state.settings = { ...(state.settings || {}), collapsedGroups: [...collapsed] };
    const body = env.activeBody(project);
    if (body) env.paintList(project, state, body);
    void wtApi('setWorktreeSettings', project.id, { collapsedGroups: [...collapsed] });
  }

  return { openInGitTab, openInGitGraph, toggleGroup };
}

function actionRunner({ setNotice, reload }: Pick<WtActions, 'setNotice' | 'reload'>): WtActions['run'] {
  /** Run an action, show what happened, refresh. */
  async function run(project: WtActionProject, busyText: string, doCall: () => Promise<WtApiResult | null | undefined>, okText: string | ((result: WtApiResult) => string)): Promise<WtApiResult | null> {
    setNotice(project, { kind: 'busy', text: busyText });
    const result = await doCall();
    if (!result?.ok) {
      setNotice(project, { kind: 'error', text: result?.error || 'That did not work.', output: result?.output });
      await reload(project);
      return null;
    }
    setNotice(project, { kind: 'ok', text: typeof okText === 'function' ? okText(result) : okText, output: result.output || '' });
    await reload(project);
    return result;
  }

  return run;
}

/** What changes a worktree: attach, detach, unlock, repair. */
function changeActions(env: WtActionsEnv, run: WtActions['run']): Pick<WtActions, 'attach' | 'detach' | 'unlock' | 'repair' | 'repairMoved'> {
  function attach(project: WtActionProject, wt: Worktree): Promise<WtApiResult | null> {
    return run(project, `Attaching ${wtLabel(wt)}…`, () => wtApi('attachWorktreeToProject', project.id, wt.path), `Attached ${wtLabel(wt)} to the project`);
  }

  async function detach(project: WtActionProject, repo: WorktreeRepo, wt: Worktree): Promise<WtApiResult | null> {
    // The repository was found through this folder: once detached it may leave the tab.
    if (wt.isMain && !repo.nested) {
      const ok = await env.formDialog({
        title: `Detach ${repo.name} from the project?`,
        html: '<div class="add-project-hint">The folder and its worktrees stay on disk. They stop showing here unless another attached folder holds the repository.</div>',
        confirm: 'Detach',
        submit: () => true,
      });
      if (!ok) return null;
    }
    return run(project, `Detaching ${wtLabel(wt)}…`, () => wtApi('detachWorktreeFromProject', project.id, wt.path), `Detached ${wtLabel(wt)}; the folder stays`);
  }

  function unlock(project: WtActionProject, wt: Worktree): Promise<WtApiResult | null> {
    return run(project, `Unlocking ${wtLabel(wt)}…`, () => wtApi('unlockWorktree', project.id, wt.path), `Unlocked ${wtLabel(wt)}`);
  }

  function repair(project: WtActionProject, repo: WorktreeRepo, paths: string[]): Promise<WtApiResult | null> {
    const [first] = paths;
    return run(
      project,
      `Repairing ${first === undefined ? repo.name : wtLabel({ path: first, branch: '' })}…`,
      () => wtApi('repairWorktrees', project.id, repo.mainPath, paths),
      (result) => (result.output ? 'Repaired' : 'Nothing to repair'),
    );
  }

  async function repairMoved(project: WtActionProject, repo: WorktreeRepo): Promise<WtApiResult | null> {
    const folder: unknown = await wtApi('browseFolder');
    if (!folder || typeof folder !== 'string') return null;
    return run(
      project,
      `Repairing ${folder}…`,
      () => wtApi('repairWorktrees', project.id, repo.mainPath, [folder]),
      (result) => (result.output ? `Reconnected ${folder}` : 'Nothing to repair'),
    );
  }

  return { attach, detach, unlock, repair, repairMoved };
}

export function createWorktreeActions(overrides: Partial<WtActionsEnv> = {}): WtActions {
  const env: WtActionsEnv = { ...defaultEnv, ...overrides };
  const notices = noticeActions(env);
  const run = actionRunner(notices);
  return { ...notices, ...launchActions(notices.setNotice), ...viewActions(env), run, ...changeActions(env, run) };
}
