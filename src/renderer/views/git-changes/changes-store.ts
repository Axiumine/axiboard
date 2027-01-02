// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Changes tab's state and actions (project-git-view.js without its DOM):
// the per-project state stays the legacy one (gitTabState, shared with the
// other Git views), read at call time; a small store per tab body tells React
// when to draw again. Everything that touched the DOM in the legacy view is
// now a change to that state followed by store.emit().
import { flushSync } from 'react-dom';
import * as DiffModel from '../../../../shared/src/git-diff-model';
import * as ChangeActions from '../../../../shared/src/git-change-actions';
import type { ChangeTarget } from '../../../../shared/src/git-change-actions';
import { gitDiffKey, gitDiffSide, gitEditKey, gitSelectedItem, gitSelectionKey, gitSideItems, gitSideLists, gitVcsOf } from './changes-model';
import type { DiffEntry, GitChange, GitRepo, GitTabState, Item, Side } from './changes-model';
import { gitDropEditDraft, gitDropEditSession, gitEditDirty } from './edit-sessions';
import { canDiscardTarget, ignoreAsking, ignoreLabel, isFolderEntry } from './folder-entry';
import { alertOnTarget } from '../../ui/overlay-target';
import { editorGlobal } from '../../editor/factories';
import { gitTabState } from '../git-workspace/workspace';
import { pageDeps } from './page-deps';
import type { GitActionAnswer, GitDiffAnswer, GitInfoAnswer } from '../../../common/ipc/git-changes-answers';
import { saidOr } from '../git-graph/view-values';
import { messageOf } from '../../../common/unknown-values';
import { maybe } from '../../../common/maybe';

export type Project = { id: string };

const GIT_CHANGES_VIEW_KEY = 'gitChangesView';

/** 'list' or 'tree'; one preference for every project. */
export function gitChangesViewMode(): 'list' | 'tree' {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(GIT_CHANGES_VIEW_KEY);
  } catch {
    /* storage may be blocked */
  }
  return stored === 'list' ? 'list' : 'tree';
}

export function setGitChangesViewMode(mode: string): void {
  try {
    localStorage.setItem(GIT_CHANGES_VIEW_KEY, mode);
  } catch {
    /* storage may be blocked */
  }
}

/** The shared per-project state (gitTabState, which the other Git views read too). */
export function tabState(projectId: string): GitTabState;
export function tabState(projectId: string): object {
  return gitTabState(projectId);
}

export const gitCanStage = (): boolean => typeof window !== 'undefined' && typeof maybe(window.api)?.stageProjectGitFiles === 'function';
export const gitCanCommit = (): boolean => typeof window !== 'undefined' && typeof maybe(window.api)?.runGitGraphAction === 'function';
export const gitCanDiscard = (): boolean => typeof window !== 'undefined' && typeof maybe(window.api)?.discardProjectGitFiles === 'function';
export const gitCanIgnore = (): boolean => typeof window !== 'undefined' && typeof maybe(window.api)?.ignoreProjectGitPaths === 'function';
export const gitCanEdit = (change: GitChange): boolean => typeof window !== 'undefined' && typeof maybe(window.api)?.readProjectGitEditFile === 'function' && editorGlobal('createUnifiedMergeViewer') !== null && ChangeActions.canEdit(change);
export const gitTrashName = (): string => (typeof window !== 'undefined' && maybe(window.api)?.platform === 'win32' ? 'Recycle Bin' : 'Trash');

type Mode = 'loading' | 'repos' | 'error';

/** Who follows every view of the Changes, as what outlives one does: the page is drawn again, and its views with it. */
const followers = new Set<() => void>();
let drawn = 0;
export const drawnTimes = (): number => drawn;
export function followViews(listener: () => void): () => void {
  followers.add(listener);
  return () => {
    followers.delete(listener);
  };
}

/** What a tab body shows, and who is listening for it to change. */
export class GitTabStore {
  version = 0;
  mode: Mode = 'loading';
  error = '';
  /** A warning put over the diff (a stale partial stage), until the diff is drawn again. */
  staleNote = '';
  drag: { anchor: number; on: boolean; base: Set<number> } | null = null;
  /** The one repository this body shows (the History's panel, the Changes window), or null for the selected one. */
  fixedRepo: string | null = null;
  /** Drawn inside another view (the History's Uncommitted Changes): no repository header, no overview. */
  embedded = false;
  /** The diffs whose reading draws the view again though their file is not the selected one: comments are looked for there. */
  readonly awaited = new Set<string>();
  /** Reads asked for with Refresh still running (its icon turns meanwhile). */
  refreshing = 0;
  private readonly listeners = new Set<() => void>();

  project: Project;
  body: HTMLElement;

  constructor(project: Project, body: HTMLElement) {
    this.project = project;
    this.body = body;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): number => this.version;

  /** Draw again now, as the legacy code did when it repainted. */
  emit(): void {
    this.version++;
    drawn++;
    flushSync(() => {
      for (const listener of [...this.listeners, ...followers]) listener();
    });
  }
}

const stores = new WeakMap<HTMLElement, GitTabStore>();
/** Every store made, until its body leaves the page: who reads again after a commit. */
const live = new Set<GitTabStore>();

export function storeFor(project: Project, body: HTMLElement): GitTabStore {
  let store = stores.get(body);
  if (!store) {
    store = new GitTabStore(project, body);
    stores.set(body, store);
  }
  store.project = project;
  live.add(store);
  return store;
}

/** The stores of a project whose body is on the page now. */
function liveStores(projectId: string): GitTabStore[] {
  for (const store of [...live]) if (!store.body.isConnected) live.delete(store);
  return [...live].filter((store) => store.project.id === projectId);
}

/** The view of a project on the page now, for what `store` was asked by: the page may have been drawn again since. */
export const shownStore = (store: GitTabStore): GitTabStore => liveStores(store.project.id).at(-1) ?? store;

/** Draws every view of a project on the page again. */
export function drawViews(projectId: string): void {
  for (const store of liveStores(projectId)) store.emit();
}

export const existingStore = (body: HTMLElement): GitTabStore | undefined => stores.get(body);

/** The repository the tab shows: the selected one, else the first Git one that was read, else the first Git one, else the first. */
export function currentRepo(state: GitTabState): GitRepo | null {
  const repositories = state.repositories || [];
  const [first] = repositories;
  if (!first) return null;
  return repositories.find((item) => item.path === state.selectedRepo) || repositories.find((item) => item.git && !item.error) || repositories.find((item) => item.git) || first;
}

/** The diff of a file as main reads it: of what is not committed, or of all the branch. */
function readDiff(projectId: string, { path: folder, base }: GitRepo, { side, change: { path, oldPath } }: Item): Promise<GitDiffAnswer | null | undefined> {
  if (!base) return window.api.getProjectGitDiff(projectId, folder, path, gitDiffSide(side));
  return window.api.getBranchDiff(projectId, folder, { base: base.commit, path, ...(oldPath !== undefined && { from: oldPath }) });
}

// --- What a paint decides (the non-DOM half of paintGitRepository / paintGitChanges / paintGitDiff) ---

/** Read a diff of `item` unless it is already held; the pane draws what state.diffs has. */
export function requestDiff(store: GitTabStore, state: GitTabState, repo: GitRepo, item: Item | null): void {
  // A folder's row has no diff to read.
  if (!item || isFolderEntry(item.change.path)) return;
  const { side, change } = item;
  const key = gitDiffKey(repo, side, change.path);
  if (!store.awaited.has(key) && state.editors.get(gitEditKey(repo, change.path))) return;
  const project = store.project;
  const body = store.body;
  const cached = state.diffs.get(key);
  const selectedKey = gitSelectionKey(side, change.path);
  const stillSelected = (): boolean => body.isConnected && state.selectedRepo === repo.path && (store.awaited.has(key) || state.selectedFiles.get(repo.path) === selectedKey || state.selectedFiles.get(repo.path) === change.path);
  // A diff read before the last refresh stays on screen while it is read
  // again, and is drawn again only if it changed.
  if (cached && !(cached.stale && !cached.refreshing)) return;
  if (cached) cached.refreshing = true;
  const settle = (next: DiffEntry): void => {
    const prev = state.diffs.get(key);
    state.diffs.set(key, next);
    if (!stillSelected()) return;
    if (prev && prev !== cached) return; // a newer read already landed
    if (prev && !prev.error && !next.error && prev.diff === next.diff) return;
    const scroll = body.scrollTop;
    store.emit();
    body.scrollTop = scroll;
  };
  Promise.resolve(readDiff(project.id, repo, item))
    .then((result) => {
      if (result?.ok) {
        const diff = result.diff || '';
        settle({ diff, truncated: !!result.truncated, diffId: result.diffId || null, parsed: DiffModel.parseUnifiedDiff(diff) });
      } else {
        settle({ error: result?.error || 'Could not load this diff.' });
      }
    })
    .catch((err: unknown) => settle({ error: saidOr(err, 'Could not load this diff.') }));
}

/** The selection, and a file in edit mode that is no longer changed leaves edit mode (paintGitChanges). */
export function prepareChanges(store: GitTabStore, state: GitTabState, repo: GitRepo, repaintDiff = true): void {
  for (const [key, session] of [...state.editors]) {
    if (!key.startsWith(`${repo.path}\0`) || repo.changes.some((c) => gitEditKey(repo, c.path) === key) || gitEditDirty(session)) continue;
    state.editors.delete(key);
    gitDropEditDraft(session);
    gitDropEditSession(session);
  }
  const items = gitSideItems(repo.changes);
  const selected = gitSelectedItem(state, repo, items);
  if (selected) state.selectedFiles.set(repo.path, gitSelectionKey(selected.side, selected.change.path));
  if (repaintDiff) {
    store.staleNote = '';
    requestDiff(store, state, repo, selected);
  }
}

/** paintGitRepository without the DOM: which repository shows, and its changes' selection and diff. */
export function prepareRepository(store: GitTabStore, state: GitTabState): void {
  const repo = currentRepo(state);
  if (!repo) return;
  state.selectedRepo = repo.path;
  if (repo.git && repo.changes.length) prepareChanges(store, state, repo, true);
}

/** Show the repositories, keeping the scroll. */
export function paintRepositories(store: GitTabStore): void {
  const state = tabState(store.project.id);
  const scroll = store.body.scrollTop;
  prepareRepository(store, state);
  store.mode = 'repos';
  store.emit();
  store.body.scrollTop = scroll;
}

/** A read the user is told of: the History reads again too, and the Refresh icon turns. */
function announceRead(store: GitTabStore, projectId: string): void {
  pageDeps.gitGraphRefreshAfterCommit(projectId);
  store.refreshing++;
  if (store.body.isConnected) store.emit();
}

/** Keep the repositories just read, and draw them when the tab is still on screen, at the scroll it was at. */
function showRead(store: GitTabStore, state: GitTabState, repositories: GitInfoAnswer['repositories'], scroll: number): void {
  for (const entry of state.diffs.values()) entry.stale = true;
  state.repositories = repositories || [];
  if (!store.body.isConnected) return;
  if (store.fixedRepo) state.selectedRepo = store.fixedRepo;
  store.mode = 'repos';
  prepareRepository(store, state);
  store.emit();
  store.body.scrollTop = scroll;
}

/**
 * Read the repositories again and redraw, keeping the selection and the
 * scroll. Staging, discarding and committing all end here, so the History
 * reads again too (now when it is on screen, else when next shown); `quiet`
 * leaves it alone, when the History already knows (git reported the change,
 * or a commit refreshes both).
 */
export async function refreshRepositories(store: GitTabStore, { quiet = false }: { quiet?: boolean } = {}): Promise<void> {
  const project = store.project;
  const state = tabState(project.id);
  if (!quiet) announceRead(store, project.id);
  const scroll = store.body.scrollTop;
  let result: GitInfoAnswer | null | undefined;
  try {
    result = await window.api.getProjectGitInfo(project.id);
  } catch {
    result = { ok: false };
  }
  if (!quiet) store.refreshing = Math.max(0, store.refreshing - 1);
  if (!result?.ok) {
    if (!quiet && store.body.isConnected) store.emit();
    return;
  }
  showRead(store, state, result.repositories, scroll);
}

/**
 * After a commit attempt (git-commit-dialog): the Changes of one repository
 * on screen (the History's Uncommitted Changes, the Changes window) read
 * again now; git's own report of the commit would come a moment later.
 */
export function gitChangesRefreshAfterCommit(projectId: string): void {
  for (const store of liveStores(projectId)) if (store.fixedRepo) void refreshRepositories(store, { quiet: true });
}

// --- Staging, discarding, ignoring ---

type ActionResult = GitActionAnswer;

function setBusy(store: GitTabStore, state: GitTabState, busy: boolean): void {
  state.busy = busy;
  store.body.classList.toggle('is-busy', busy);
}

async function afterStaging(store: GitTabStore, repo: GitRepo, item: Item | null, result: ActionResult | null | undefined): Promise<void> {
  const state = tabState(store.project.id);
  if (result && result.ok === false && result.code !== 'STALE') alertOnTarget(result.error || 'Git could not do this.');
  if (item) {
    const lists = gitSideLists(repo.changes);
    const index = (maybe(lists[item.side]) ?? []).findIndex((c) => c.path === item.change.path);
    state.selectionHint.set(repo.path, { side: item.side, path: item.change.path, index: Math.max(0, index) });
  }
  await refreshRepositories(store);
  if (result?.code === 'STALE') {
    store.staleNote = result.error || '';
    store.emit();
  }
}

/** Stage or unstage, and the row the selection goes on from, when one asked. */
export interface StageRequest {
  stage: boolean;
  item?: Item | null;
}

export async function gitStageFiles(store: GitTabStore, repo: GitRepo, changes: GitChange[], { stage, item = null }: StageRequest): Promise<void> {
  const state = tabState(store.project.id);
  if (state.busy || !changes.length) return;
  setBusy(store, state, true);
  const paths = [...new Set(changes.flatMap((c) => (!stage && c.oldPath ? [c.path, c.oldPath] : [c.path])))];
  let result: ActionResult | null | undefined;
  try {
    result = await window.api.stageProjectGitFiles(store.project.id, repo.path, paths, stage);
  } catch (err) {
    result = { ok: false, error: messageOf(err) };
  }
  setBusy(store, state, false);
  await afterStaging(store, repo, item, result);
}

/** The lines picked in the diff that is on screen. */
export interface PickedLines {
  cached: DiffEntry;
  lines: number[];
}

export async function gitStageLines(store: GitTabStore, repo: GitRepo, item: Item, { cached, lines }: PickedLines): Promise<void> {
  const state = tabState(store.project.id);
  if (state.busy || !lines.length) return;
  setBusy(store, state, true);
  let result: ActionResult | null | undefined;
  try {
    result = await window.api.stageProjectGitLines(store.project.id, repo.path, item.change.path, gitDiffSide(item.side), cached.diffId, lines);
  } catch (err) {
    result = { ok: false, error: messageOf(err) };
  }
  setBusy(store, state, false);
  if (result?.ok) state.picked.delete(gitDiffKey(repo, item.side, item.change.path));
  await afterStaging(store, repo, item, result);
}

async function confirmLegacy(question: ChangeActions.Question): Promise<boolean> {
  return await pageDeps.gitChangesConfirm(question);
}

/** The files a Discard could not move to the Trash, with why. */
function notTrashed(failed: NonNullable<GitActionAnswer['failed']>): string {
  const lines = failed.map((item) => `${item.path}: ${item.error}`).join('\n');
  return `These could not be moved to the ${gitTrashName()}:\n${lines}`;
}

/** What a row's action answered, to tell: its error, what could not go to the Trash, and `note`; '' when there is nothing to tell. */
function resultNotice(result: ActionResult | null | undefined, failure: string, note: string): string {
  if (!result || result.error || result.ok === false) return result?.error || failure;
  const failed = result.failed?.length ? notTrashed(result.failed) : '';
  return [failed, note].filter(Boolean).join('\n');
}

/** Run one call of the list's row menu with the list held busy, then read the repositories again; `note` is told once it went through. */
async function runRowAction(store: GitTabStore, call: () => Promise<ActionResult | null | undefined>, failure: string, note = ''): Promise<void> {
  const state = tabState(store.project.id);
  if (state.busy) return;
  setBusy(store, state, true);
  let result: ActionResult | null | undefined;
  try {
    result = await call();
  } catch (err) {
    result = { error: messageOf(err) };
  }
  setBusy(store, state, false);
  const notice = resultNotice(result, failure, note);
  if (notice) alertOnTarget(notice);
  await refreshRepositories(store);
}

/** Discard the "Changes" side of a file or folder row (target null: all of it), after asking. */
export async function gitDiscard(store: GitTabStore, repo: GitRepo, target: ChangeTarget | null): Promise<void> {
  const plan = ChangeActions.discardPlan(repo.changes, target, repo.untrackedFolded, { trash: gitTrashName(), vcs: gitVcsOf(store.project.id) });
  if (!plan || tabState(store.project.id).busy) return;
  if (!(await confirmLegacy(plan.question))) return;
  const { paths, left } = plan;
  await runRowAction(store, () => window.api.discardProjectGitFiles(store.project.id, repo.path, paths), 'Git could not discard these changes.', left ? ChangeActions.leftNote(left) : '');
}

/** Add a file or folder to .gitignore; with `untrack`, ask first and take it out of Git too. A folder main sees shown as one row is asked about. */
export async function gitIgnore(store: GitTabStore, repo: GitRepo, target: ChangeTarget, untrack: boolean): Promise<void> {
  const state = tabState(store.project.id);
  if (state.busy) return;
  if (untrack && !(await confirmLegacy(ChangeActions.untrackQuestion(target.path.split('/').pop() || target.path, target.dir, gitVcsOf(store.project.id))))) return;
  const ignore = (...folders: string[][]): Promise<ActionResult | null | undefined> => window.api.ignoreProjectGitPaths(store.project.id, repo.path, [target.path], untrack, ...folders);
  await runRowAction(store, () => ignoreAsking(ignore, confirmLegacy), 'Git could not add this to .gitignore.');
}

interface MenuItem {
  label?: string;
  icon?: string;
  danger?: boolean;
  sep?: boolean;
  onClick?: () => void;
}

type MenuIcons = { plus: string; minus: string; discard: string };

const STAGE_LABELS: Record<Side, string> = { merge: 'Stage (Mark as Resolved)', staged: 'Unstage Changes', unstaged: 'Stage Changes' };

/** Stage (or Unstage) the changes of a row. */
function stageItem(store: GitTabStore, repo: GitRepo, { side, inside, icons }: Readonly<{ side: Side; inside: GitChange[]; icons: MenuIcons }>): MenuItem {
  const stage = side !== 'staged';
  return {
    label: STAGE_LABELS[side],
    icon: stage ? icons.plus : icons.minus,
    onClick: () => {
      void gitStageFiles(store, repo, inside, { stage });
    },
  };
}

function discardItem(store: GitTabStore, repo: GitRepo, target: ChangeTarget, icon: string): MenuItem {
  return {
    label: 'Discard Changes…',
    icon,
    danger: true,
    onClick: () => {
      void gitDiscard(store, repo, target);
    },
  };
}

/** The rows that add a file or folder to .gitignore, none on a conflict. */
function ignoreItems(store: GitTabStore, repo: GitRepo, { side, target }: Readonly<{ side: Side; target: ChangeTarget }>): MenuItem[] {
  const options = gitCanIgnore() && side !== 'merge' ? ChangeActions.ignoreOptions(repo.changes, target) : { ignore: false, untrack: false };
  const items: MenuItem[] = [];
  if (options.ignore)
    items.push({
      label: ignoreLabel(repo, target.path),
      onClick: () => {
        void gitIgnore(store, repo, target, false);
      },
    });
  if (options.untrack)
    items.push({
      label: 'Add to .gitignore and Remove from Git…',
      danger: true,
      onClick: () => {
        void gitIgnore(store, repo, target, true);
      },
    });
  return items;
}

/** The right-click menu of a file or folder row on one side of the list; none in a branch, which is only read. */
export function rowMenuItems(store: GitTabStore, repo: GitRepo, { side, target }: { side: Side; target: ChangeTarget }, icons: MenuIcons): MenuItem[] {
  if (repo.base) return [];
  const inside = (maybe(gitSideLists(repo.changes)[side]) ?? []).filter((change) => ChangeActions.inTarget(change.path, target));
  const items: MenuItem[] = [];
  if (gitCanStage() && inside.length) items.push(stageItem(store, repo, { side, inside, icons }));
  if (side === 'unstaged' && gitCanDiscard() && canDiscardTarget(repo, target)) items.push(discardItem(store, repo, target, icons.discard));
  const ignoring = ignoreItems(store, repo, { side, target });
  if (ignoring.length && items.length) items.push({ sep: true });
  return [...items, ...ignoring];
}
