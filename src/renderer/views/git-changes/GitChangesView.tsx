// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Changes view of a project's Git tab (project-git-view.js
// renderProjectGitTab and everything it draws), in React: the repository
// header and overview, the lists by side (list or tree), the diff pane with
// hunk and line staging, discard, ignore and the row menu. The per-project
// state is gitTabState (other Git views read it), the edit mode is edit-mode.ts
// (the CodeMirror viewer is the editor's), and what it asks of the page goes through page-deps.ts.
import * as React from 'react';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { mountIsland } from '../../app/mount';
import type { ChangeTarget } from '../../../../shared/src/git-change-actions';
import { GICONS, PICONS, htmlNodes } from './changes-html';
import { gitSelectedItem, gitSelectionKey, gitSideItems } from './changes-model';
import type { GitRepo, GitTabState, Side } from './changes-model';
import { currentRepo, gitCanCommit, gitCanDiscard, gitCanEdit, gitCanStage, gitChangesViewMode, gitDiscard, gitStageFiles, gitStageLines, paintRepositories, prepareChanges, prepareRepository, refreshRepositories, requestDiff, rowMenuItems, setGitChangesViewMode, storeFor, tabState } from './changes-store';
import type { GitTabStore, Project } from './changes-store';
import { outdateDiffs } from './diff-reads';
import { gitExitEdit, gitSaveEdit, gitStartEdit, gitEditState, gitWatchEdit } from './edit-mode';
import { useIpcEvent } from '../../state/useIpcEvent';
import type { IpcSubscribe } from '../../state/useIpcEvent';
import { gitDiffLines } from '../git-workspace/workspace';
import { pageDeps } from './page-deps';
import { FoldedNote } from './folder-entry';
import { DiffPane } from './diff-pane';
import type { DiffActions } from './diff-pane';
import { CommentsButton, CommentsTold } from '../diff-comments/CommentsButton';
import { splitVcsId } from '../../../../shared/src/vcs-id';
import { takeAskedBranch } from './branch-asked';
import { branchRepo, branchView, stateOf } from './branch-view';
import { BranchNote, ScopeToggle, useBranch } from './BranchScope';
import { diffSource, requestSides, sideDiffs } from './comment-diffs';
import { useKeptFocus } from './kept-focus';
import { ChangesList } from './change-rows';
import type { RowActions } from './change-rows';
import { RepoHeader, Overview } from './repo-overview';
import { diffHandlers } from './diff-menu';
import { UnusableRepository } from './repo-unusable';
import { elementOf } from '../../ui/event-target';
import { maybe } from '../../../common/maybe';
import { saidOr } from '../git-graph/view-values';

const ico = (html: string): React.ReactNode => htmlNodes(html);

function fileIcon(name: string, opts?: { dir: boolean; open: boolean }): string {
  return opts ? pageDeps.fileIconHtml(name, opts) : pageDeps.fileIconHtml(name);
}

/** A file of the list, opened in a window of its own as it is on disk (a deleted one opens nothing). */
function openItems(repo: GitRepo, target: ChangeTarget): { label: string; onClick: () => void }[] {
  if (target.dir) return [];
  return [{ label: 'Open File', onClick: () => void window.api.openFileWindow(`${repo.path}/${target.path}`) }];
}

function openRowMenu(event: React.MouseEvent, store: GitTabStore, repo: GitRepo, at: { side: Side; target: ChangeTarget }): void {
  const items = [...openItems(repo, at.target), ...rowMenuItems(store, repo, at, { plus: GICONS.plus(14), minus: GICONS.minus(14), discard: GICONS.discard(14) })];
  if (!items.length) return;
  event.preventDefault();
  event.stopPropagation();
  pageDeps.showContextMenu(items, { x: event.clientX, y: event.clientY });
}

/** What the list's rows ask of the tab: their module may import neither the store nor the page. */
function rowActions(store: GitTabStore, repo: GitRepo): RowActions {
  const state = stateOf(store.project.id, repo);
  return {
    state,
    body: store.body,
    canStage: !repo.base && gitCanStage(),
    canDiscard: gitCanDiscard(),
    canCommit: gitCanCommit(),
    fileIcon,
    select: (side, change) => {
      state.selectedFiles.set(repo.path, gitSelectionKey(side, change.path));
      store.staleNote = '';
      requestDiff(store, state, repo, { side, change });
      store.emit();
    },
    redraw: () => {
      prepareChanges(store, state, repo, false);
      store.emit();
    },
    stage: (changes, stage, item) => {
      void gitStageFiles(store, repo, changes, { stage, item: item ?? null });
    },
    discard: (target) => {
      void gitDiscard(store, repo, target);
    },
    commit: () => {
      if (!state.busy) void pageDeps.openCommitDialog({ projectId: store.project.id, repoPath: repo.path });
    },
    menu: (event, side, target) => {
      openRowMenu(event, store, repo, { side, target });
    },
  };
}

// --- The diff pane (diff-pane.tsx draws it) ---

/** What the diff pane asks of the store and of the page. */
function diffActions(store: GitTabStore, repo: GitRepo): DiffActions {
  return {
    canStage: !repo.base && gitCanStage(),
    canEdit: gitCanEdit,
    startEdit: (item) => {
      void gitStartEdit(store, repo, item);
    },
    exitEdit: (item) => {
      void gitExitEdit(store, repo, item);
    },
    save: (item, session) => {
      void gitSaveEdit(store, repo, item, { session });
    },
    watchEdit: gitWatchEdit,
    editState: gitEditState,
    stageFile: (item) => {
      void gitStageFiles(store, repo, [item.change], { stage: item.side !== 'staged', item });
    },
    stageLines: (item, cached, lines) => {
      void gitStageLines(store, repo, item, { cached, lines });
    },
    redraw: () => store.emit(),
    diffHtml: gitDiffLines,
    handlers: (diff, key) => diffHandlers({ store, repo, ...diff }, key),
    sides: (path) => sideDiffs(store.project.id, repo.path, path),
    requestSides: (path) => requestSides(store, repo, path),
  };
}

// --- The tab ---

function ViewToggle({ store, repo }: Readonly<{ store: GitTabStore; repo: GitRepo }>): React.ReactElement {
  const state = stateOf(store.project.id, repo);
  const mode = gitChangesViewMode();
  const button = (view: 'list' | 'tree', label: string, icon: string): React.ReactElement => (
    <button
      type="button"
      className={`git-view-btn${mode === view ? ' on' : ''}`}
      data-view={view}
      title={label}
      aria-label={label}
      aria-pressed={mode === view}
      onClick={() => {
        setGitChangesViewMode(view);
        prepareChanges(store, state, repo, false);
        store.emit();
      }}
    >
      {ico(icon)}
    </button>
  );
  return (
    <span className="git-view-toggle" role="group" aria-label="Changes view">
      {button('list', 'View as list', PICONS.list(13))}
      {button('tree', 'View as tree', PICONS.tree(13))}
    </span>
  );
}

/** Read the repository again now (as after staging): what changed on disk since shows. */
function RefreshButton({ store }: Readonly<{ store: GitTabStore }>): React.ReactElement {
  const spinning = store.refreshing > 0;
  return (
    <button
      type="button"
      className={`git-refresh-btn${spinning ? ' is-spinning' : ''}`}
      title="Refresh"
      aria-label="Refresh"
      aria-busy={spinning}
      onClick={() => {
        void refreshRepositories(store);
      }}
    >
      {ico(PICONS.refresh(13))}
    </button>
  );
}

/** What the Changes heading says: how many files changed. A branch with none says it under the heading. */
function changedNote(changed: number, isBranch: boolean): string {
  if (!changed) return isBranch ? '' : 'Working tree clean';
  return `${changed} file${changed === 1 ? '' : 's'}`;
}

/** The files that changed, of what is not committed or of the branch, and the diff of the one selected. */
function ChangedFiles({ store, repo }: Readonly<{ store: GitTabStore; repo: GitRepo }>): React.ReactElement {
  const state = stateOf(store.project.id, repo);
  const selected = gitSelectedItem(state, repo, gitSideItems(repo.changes));
  return (
    <div className="git-changes">
      <ChangesList actions={rowActions(store, repo)} repo={repo} selected={selected} tree={gitChangesViewMode() === 'tree'} />
      <DiffPane actions={diffActions(store, repo)} projectId={store.project.id} state={state} repo={repo} item={selected} staleText={repo.base ? '' : store.staleNote} />
    </div>
  );
}

/** What is right of the title, `shown` being what has files to list. */
function HeadingRight({ store, repo, shown, isBranch }: Readonly<{ store: GitTabStore; repo: GitRepo; shown: GitRepo | null; isBranch: boolean }>): React.ReactElement {
  const { projectId } = splitVcsId(store.project.id);
  const attached = (): boolean => pageDeps.knIsAttached(store.project, repo.path);
  return (
    <span
      className="git-heading-right"
      onClick={(event) => {
        const target = elementOf(event.target)?.closest('[data-kn-act="git-impact"]');
        if (target && attached()) pageDeps.knOpenImpact(store.project, repo.path, 'uncommitted');
      }}
    >
      {!isBranch && shown && attached() ? htmlNodes(pageDeps.knImpactButtonHtml()) : null}
      <CommentsTold projectId={projectId} repo={repo.path} />
      <CommentsButton projectId={projectId} repo={repo.path} source={() => diffSource(store, repo.path)} />
      {shown ? <ViewToggle store={store} repo={shown} /> : null}
      <RefreshButton store={store} />
      <span className="git-section-meta">{changedNote(shown?.changes.length ?? 0, isBranch)}</span>
    </span>
  );
}

function ChangesSection({ store, repo }: Readonly<{ store: GitTabStore; repo: GitRepo }>): React.ReactElement {
  const focus = useKeptFocus(store.project.id);
  const branch = useBranch(store, repo);
  const read = branch ? branchRepo(branch) : repo;
  const shown = read?.changes.length ? read : null;
  const nothing = branch ? null : <div className="git-empty-row">There are no staged, unstaged, or untracked files.</div>;
  return (
    <section className="git-section" {...focus}>
      <div className="git-section-heading">
        <span>Changes</span>
        <ScopeToggle store={store} repo={repo} />
        <HeadingRight store={store} repo={repo} shown={shown} isBranch={!!branch} />
      </div>
      {/* Always there: a region that comes with its words may not be read out. */}
      <div role="status">{branch ? <BranchNote view={branch} /> : null}</div>
      {branch ? null : <FoldedNote repo={repo} />}
      {shown ? <ChangedFiles store={store} repo={shown} /> : nothing}
    </section>
  );
}

function NoFolders(): React.ReactElement {
  return (
    <div className="git-empty-state">
      <div className="git-empty-title">No folders attached</div>
      <div>Git information will appear here when this project has an attached repository.</div>
    </div>
  );
}

function Repositories({ store }: Readonly<{ store: GitTabStore }>): React.ReactElement {
  const state = tabState(store.project.id);
  const repositories = state.repositories || [];
  const repo = currentRepo(state);
  if (!repo) return <NoFolders />;
  const header = (readOnly: boolean): React.ReactElement => (
    <RepoHeader
      repositories={repositories}
      repo={repo}
      readOnly={readOnly}
      fixed={Boolean(store.fixedRepo)}
      onPick={(path) => {
        state.selectedRepo = path;
        paintRepositories(store);
      }}
    />
  );
  if (!repo.git || repo.error) {
    const unusableHeader = store.embedded ? null : header(true);
    return (
      <UnusableRepository
        repo={repo}
        header={unusableHeader}
        reading={store.refreshing > 0}
        onRetry={() => {
          void refreshRepositories(store);
        }}
      />
    );
  }
  if (store.embedded) {
    // In the History: the branch, the commits and the repository are already there.
    return (
      <div className="git-tab-shell">
        <ChangesSection store={store} repo={repo} />
      </div>
    );
  }
  return (
    <div className="git-tab-shell">
      {header(!gitCanStage())}
      <Overview repo={repo} />
      <ChangesSection store={store} repo={repo} />
    </div>
  );
}

/** The preload's telling of a change git saw in a repository; one function, so a tab subscribes once however often it draws. */
const tellRepoChanged: IpcSubscribe<[string]> = (callback) => window.api.onGitGraphRepoChanged(callback);

/** `tellRepoChanged` for the Changes of one repository, in a page whose preload tells of changes. */
function repoChangesOf(fixedRepo: string | null | undefined): IpcSubscribe<[string]> | undefined {
  return fixedRepo && typeof window !== 'undefined' && typeof maybe(window.api)?.onGitGraphRepoChanged === 'function' ? tellRepoChanged : undefined;
}

function GitTab({ store }: Readonly<{ store: GitTabStore }>): React.ReactElement {
  useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  // The Changes of one repository (the History's panel, the Changes window)
  // read again whenever git reports a change there: staging from a terminal,
  // an agent's edit, a commit.
  useIpcEvent(repoChangesOf(store.fixedRepo), (folderPath) => {
    if (store.fixedRepo && folderPath === store.fixedRepo && store.body.isConnected) void refreshRepositories(store, { quiet: true });
  });
  if (store.mode === 'loading')
    return (
      <div className="git-loading">
        <span className="git-loading-dot" />
        Reading repository…
      </div>
    );
  if (store.mode === 'error') {
    return (
      <div className="git-empty-state">
        <div className="git-empty-title">Git information unavailable</div>
        <div>{store.error}</div>
      </div>
    );
  }
  return <Repositories store={store} />;
}

/** Show what the shared state already holds (or "Reading…"), the store's repository first when it has one of its own. */
function primeStore(store: GitTabStore): void {
  const state: GitTabState = tabState(store.project.id);
  store.staleNote = '';
  if (store.fixedRepo) state.selectedRepo = store.fixedRepo;
  if (state.repositories) {
    prepareRepository(store, state);
    store.mode = 'repos';
  } else {
    store.mode = 'loading';
  }
}

/** Draw the repositories just read, while the project's Changes are still on screen. */
function paintWhileShown(store: GitTabStore, state: GitTabState, projectId: string, body: HTMLElement): void {
  if (!body.isConnected || store.project.id !== projectId) return;
  if (store.fixedRepo) state.selectedRepo = store.fixedRepo;
  paintRepositories(store);
}

/** Read the project's repositories, then draw them while the store is still on screen. */
function loadRepositories(store: GitTabStore): void {
  const project = store.project;
  const body = store.body;
  const state: GitTabState = tabState(project.id);
  const request = ++state.request;
  state.error = '';
  window.api
    .getProjectGitInfo(project.id)
    .then((result) => {
      if (request !== state.request) return;
      if (!result?.ok) throw new Error(result?.error || 'Could not read Git information.');
      outdateDiffs(state);
      state.repositories = result.repositories || [];
      paintWhileShown(store, state, project.id, body);
    })
    .catch((err: unknown) => {
      if (request !== state.request) return;
      state.error = saidOr(err, 'Could not read Git information.');
      if (body.isConnected) {
        store.mode = 'error';
        store.error = state.error;
        store.emit();
      }
    });
}

/**
 * The Changes of a project's repositories (project-git-view.js
 * renderProjectGitTab), drawn again into the same body when called again.
 * With `repoPath`, that repository only, without the picker: the Changes
 * window (renderGitChangesWindow).
 */
export function renderProjectGitTab(project: { id: string; [key: string]: unknown }, body: HTMLElement, { repoPath = null }: { repoPath?: string | null } = {}): void {
  body.className = 'git-workspace-view git-tab-body';
  const store = storeFor(project, body);
  store.fixedRepo = repoPath;
  if (repoPath && takeAskedBranch(project.id, repoPath)) branchView(project.id, repoPath).isShown = true;
  primeStore(store);
  mountIsland(body, <GitTab store={store} />, { sync: true });
  loadRepositories(store);
}

/**
 * The Changes of one repository inside another view (the History's
 * Uncommitted Changes): the lists, the diff, staging, Commit and Refresh, read
 * again whenever git reports a change in that repository. Its element is the
 * store's body, so it lives as long as the view keeps it.
 */
export function GitChangesEmbedded({ project, repoPath }: Readonly<{ project: Project; repoPath: string }>): React.ReactElement {
  const [store, setStore] = useState<GitTabStore | null>(null);
  const hold = useCallback(
    (el: HTMLDivElement | null) => {
      if (!el) {
        setStore(null);
        return;
      }
      const next = storeFor(project, el);
      next.embedded = true;
      next.fixedRepo = repoPath;
      primeStore(next);
      setStore(next);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- by id: another object of the same project must not make the store again
    [project.id, repoPath],
  );
  useEffect(() => {
    if (store) loadRepositories(store);
  }, [store]);
  return (
    <div className="git-tab-body git-changes-embedded" data-repo={repoPath} ref={hold}>
      {store ? <GitTab store={store} /> : null}
    </div>
  );
}
