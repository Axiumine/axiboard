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
import * as DiffModel from '../../../../shared/src/git-diff-model';
import * as ChangeActions from '../../../../shared/src/git-change-actions';
import type { ChangeTarget } from '../../../../shared/src/git-change-actions';
import { GICONS, PICONS, htmlNodes } from './changes-html';
import {
  gitDiffKey, gitDiffNote, gitDiffSideLabel, gitEditKey, gitSelectedItem, gitSelectionKey, gitSideItems, gitStagesLines, gitVcsOf,
} from './changes-model';
import type { DiffEntry, EditSession, GitEditSession, GitRepo, GitTabState, Item, Side } from './changes-model';
import {
  currentRepo, gitCanCommit, gitCanDiscard, gitCanEdit, gitCanStage, gitChangesViewMode, gitDiscard, gitStageFiles, gitStageLines,
  paintRepositories, prepareChanges, prepareRepository, refreshRepositories, requestDiff, rowMenuItems, setGitChangesViewMode, storeFor, tabState,
} from './changes-store';
import type { GitTabStore, Project } from './changes-store';
import { gitExitEdit, gitSaveEdit, gitStartEdit, gitEditState, gitWatchEdit } from './edit-mode';
import { useIpcEvent } from '../../state/useIpcEvent';
import { gitDiffLines } from '../git-workspace/workspace';
import { pageDeps } from './page-deps';
import { FoldedNote, FolderPane, entryNoun, isFolderEntry } from './folder-entry';
import { ChangesList } from './change-rows';
import type { RowActions } from './change-rows';
import { RepoHeader, Overview } from './repo-overview';
import { Hunks } from './diff-lines';
import { linesInTextSelection, pickingHandlers } from './diff-picking';
import { UnusableRepository } from './repo-unusable';
import { elementOf } from '../../ui/event-target';
import { present } from '../../../common/present';
import { saidOr } from '../git-graph/view-values';

export { gitChangesRefreshAfterCommit } from './changes-store';

const ico = (html: string): React.ReactNode => htmlNodes(html);

function fileIcon(name: string, opts?: { dir: boolean; open: boolean }): string {
  return opts ? pageDeps.fileIconHtml(name, opts) : pageDeps.fileIconHtml(name);
}

function openRowMenu(event: React.MouseEvent, store: GitTabStore, repo: GitRepo, at: { side: Side; target: ChangeTarget }): void {
  const items = rowMenuItems(store, repo, at, { plus: GICONS.plus(14), minus: GICONS.minus(14), discard: GICONS.discard(14) });
  if (!items.length) return;
  event.preventDefault();
  event.stopPropagation();
  pageDeps.showContextMenu(items, { x: event.clientX, y: event.clientY });
}

/** What the list's rows ask of the tab: their module may import neither the store nor the page. */
function rowActions(store: GitTabStore, repo: GitRepo): RowActions {
  const state = tabState(store.project.id);
  return {
    state,
    body: store.body,
    canStage: gitCanStage(),
    canDiscard: gitCanDiscard(),
    canCommit: gitCanCommit(),
    fileIcon,
    select: (side, change) => {
      state.selectedFiles.set(repo.path, gitSelectionKey(side, change.path));
      store.staleNote = '';
      requestDiff(store, state, repo, { side, change });
      store.emit();
    },
    redraw: () => { prepareChanges(store, state, repo, false); store.emit(); },
    stage: (changes, stage, item) => { void gitStageFiles(store, repo, changes, { stage, item: item ?? null }); },
    discard: (target) => { void gitDiscard(store, repo, target); },
    commit: () => { if (!state.busy) void pageDeps.openCommitDialog({ projectId: store.project.id, repoPath: repo.path }); },
    menu: (event, side, target) => { openRowMenu(event, store, repo, { side, target }); },
  };
}

// --- The diff pane ---

/** Save is on with unsaved text, and says so while it saves. */
function SaveEditButton({ store, repo, item, session }: { store: GitTabStore; repo: GitRepo; item: Item; session: GitEditSession }): React.ReactElement {
  const watch = useCallback((listener: () => void) => gitWatchEdit(session, listener), [session]);
  const read = (): ReturnType<typeof gitEditState> => gitEditState(session);
  const state = useSyncExternalStore(watch, read, read);
  return (
    <button type="button" className="ws-ghost ws-ghost--sm git-edit-save" title="Save to disk (⌘S)" disabled={state !== 'dirty'}
      onClick={() => { void gitSaveEdit(store, repo, item, { session }); }}>{state === 'saving' ? 'Saving…' : 'Save'}</button>
  );
}

function DiffHead({ store, repo, item, cached, pickable, picked, edit }: {
  store: GitTabStore; repo: GitRepo; item: Item; cached: DiffEntry | null; pickable: boolean; picked: Set<number>; edit: EditSession | null;
}): React.ReactElement {
  const { side, change } = item;
  const renamed = change.oldPath ? `${change.oldPath} → ${change.path}` : change.path;
  const verb = side === 'staged' ? 'Unstage' : 'Stage';
  let actions: React.ReactNode = null;
  if (edit) {
    actions = (
      <span className="git-diff-actions">
        <button type="button" className="ws-ghost ws-ghost--sm git-edit-exit" title="Back to the diff; what is not saved is dropped"
          onClick={() => { void gitExitEdit(store, repo, item); }}>Exit Edit Mode</button>
        <SaveEditButton store={store} repo={repo} item={item} session={edit} />
      </span>
    );
  } else if (gitCanStage()) {
    const fileLabel = side === 'merge' ? 'Mark as Resolved' : `${verb} ${entryNoun(change.path)}`;
    const n = picked.size;
    actions = (
      <span className="git-diff-actions">
        {pickable && cached ? (
          <>
            <button type="button" className="ws-ghost ws-ghost--sm git-pick-clear" hidden={n === 0}
              onClick={() => { picked.clear(); store.emit(); }}>Clear</button>
            <button type="button" className="ws-ghost ws-ghost--sm git-pick-act" disabled={n === 0}
              onClick={() => { void gitStageLines(store, repo, item, { cached, lines: [...picked] }); }}>
              {n ? `${verb} ${n} Selected Line${n === 1 ? '' : 's'}` : `${verb} Selected Lines`}
            </button>
          </>
        ) : null}
        {gitCanEdit(change) ? (
          <button type="button" className="ws-ghost ws-ghost--sm git-edit-act" title="Edit the file here, with what differs from its staged copy marked"
            onClick={() => { void gitStartEdit(store, repo, item); }}>{ico(GICONS.edit(12))}<span>Edit</span></button>
        ) : null}
        <button type="button" className="ws-ghost ws-ghost--sm git-file-act"
          onClick={() => { void gitStageFiles(store, repo, [change], { stage: side !== 'staged', item }); }}>
          {ico(side === 'staged' ? GICONS.minus(12) : side === 'merge' ? GICONS.check(12) : GICONS.plus(12))}<span>{fileLabel}</span>
        </button>
      </span>
    );
  }
  const label = edit ? 'Editing' : gitDiffSideLabel(side, change);
  return (
    <div className="git-diff-title">
      <span className="git-diff-file mono" title={renamed}>{renamed}</span>
      <span className={`git-diff-side ${edit ? 'editing' : side}`}>{label}</span>
      {actions}
    </div>
  );
}

interface DiffMenuItem { label?: string; icon?: string; sep?: boolean; onClick?: () => void }

/** A diff on screen, with the lines picked in it. */
interface PickedDiff { store: GitTabStore; repo: GitRepo; item: Item; cached: DiffEntry; picked: Set<number> }

/**
 * The right-click menu of a diff that can be staged in parts: Stage (or
 * Unstage) Selection, which is the lines picked in the gutter, else the lines
 * the text selected with the mouse touches, else the changed line under the
 * pointer; the hunk under the pointer; and Clear Selection while lines are picked.
 */
export function diffMenuItems({ store, repo, item, cached, picked }: PickedDiff, pane: HTMLElement, target: Element | null): DiffMenuItem[] {
  const parsed = present(cached.parsed, 'parsed diff');
  const staged = item.side === 'staged';
  const verb = staged ? 'Unstage' : 'Stage';
  const icon = staged ? GICONS.minus(14) : GICONS.plus(14);
  const under = target?.closest?.<HTMLElement>('.git-dl[data-index]');
  const hunk = target?.closest?.<HTMLElement>('.git-hunk[data-hunk]');
  let lines = [...picked];
  if (!lines.length) lines = linesInTextSelection(pane);
  if (!lines.length && under) lines = [Number(under.dataset.index)];
  lines.sort((a, b) => a - b);
  const items: DiffMenuItem[] = [];
  if (lines.length) {
    const count = lines.length === 1 ? '' : ` (${lines.length} Lines)`;
    items.push({ label: `${verb} Selection${count}`, icon, onClick: () => { void gitStageLines(store, repo, item, { cached, lines }); } });
  }
  if (hunk) {
    const hunkLines = DiffModel.changedLineIndices(parsed, Number(hunk.dataset.hunk));
    if (hunkLines.length) items.push({ label: `${verb} Hunk`, icon, onClick: () => { void gitStageLines(store, repo, item, { cached, lines: hunkLines }); } });
  }
  if (picked.size) {
    items.push({ sep: true });
    items.push({ label: 'Clear Selection', onClick: () => { picked.clear(); store.emit(); } });
  }
  return items;
}

/** The pane's element: the same one whatever it holds, so that it is never made again. */
function paneDiv(path: string, children: React.ReactNode, handlers: React.HTMLAttributes<HTMLDivElement> = {}): React.ReactElement {
  return <div className="git-diff-pane" id="git-diff-pane" data-path={path} {...handlers}>{children}</div>;
}

/** A file in edit mode: its head, what the editor marks, and the editor. */
function editBody(store: GitTabStore, repo: GitRepo, item: Item, editing: EditSession): React.ReactElement {
  const note = ChangeActions.editNote(item.change, gitVcsOf(store.project.id));
  return (
    <>
      <DiffHead store={store} repo={repo} item={item} cached={null} pickable={false} picked={new Set()} edit={editing} />
      <div className="git-diff-note">{note}</div>
      <div
        className="git-edit-slot"
        key={gitEditKey(repo, item.change.path)}
        ref={(slot) => {
          if (!slot || slot.contains(editing.host)) return;
          slot.appendChild(editing.host);
          editing.view.requestMeasure();
        }}
      />
    </>
  );
}

/** The warning that stays above a diff after the file changed under the view. */
const staleNote = (store: GitTabStore): React.ReactElement | null =>
  store.staleNote ? <div className="git-diff-note is-warning">{store.staleNote}</div> : null;

/** A diff that is not there to show: still loading, or one Git could not give. */
function unreadBody(store: GitTabStore, repo: GitRepo, item: Item, cached: DiffEntry | undefined): React.ReactElement {
  const stale = staleNote(store);
  if (cached) return <>{stale}<div className="git-diff-empty">{cached.error}</div></>;
  if (!isFolderEntry(item.change.path)) return <>{stale}<div className="git-diff-empty">Loading diff…</div></>;
  return <FolderPane head={<DiffHead store={store} repo={repo} item={item} cached={null} pickable={false} picked={new Set()} edit={null} />} />;
}

/** Picked lines belong to one exact diff; a new one starts with none. */
function pickedOf(state: GitTabState, key: string, diffId: string | null | undefined): Set<number> {
  let entry = state.picked.get(key);
  if (!entry || entry.diffId !== diffId) {
    entry = { diffId, lines: new Set() };
    state.picked.set(key, entry);
  }
  return entry.lines;
}

function DiffNote({ note, truncated }: Readonly<{ note: string | null | undefined; truncated: boolean | undefined }>): React.ReactElement | null {
  if (!note && !truncated) return null;
  const tail = truncated ? ' · too long to stage in parts' : '';
  return <div className="git-diff-note">{note ? <>{note}{tail}</> : 'Too long to stage in parts'}</div>;
}

function diffContent({ store, repo, item, cached, picked }: PickedDiff, pickable: boolean): React.ReactElement {
  if (!cached.diff) return <div className="git-diff-empty">No textual diff is available.</div>;
  if (!pickable) return <pre className="git-diff" dangerouslySetInnerHTML={{ __html: gitDiffLines(cached.diff) }} />;
  const verb = item.side === 'staged' ? 'Unstage' : 'Stage';
  return (
    <Hunks parsed={present(cached.parsed, 'parsed diff')} verb={verb} picked={picked}
      onStage={(lines) => { void gitStageLines(store, repo, item, { cached, lines }); }} />
  );
}

/** The menu and the picking of a diff that can be staged in parts. */
function diffHandlers(diff: PickedDiff, key: string): React.HTMLAttributes<HTMLDivElement> {
  const { store, cached, picked } = diff;
  const state = tabState(store.project.id);
  return {
    onContextMenu: (event) => {
      const items = diffMenuItems(diff, event.currentTarget, present(elementOf(event.target), 'target of the click'));
      if (!items.length) return;
      event.preventDefault();
      event.stopPropagation();
      pageDeps.showContextMenu(items, { x: event.clientX, y: event.clientY });
    },
    ...pickingHandlers({ store, state, key, picked, parsed: present(cached.parsed, 'parsed diff') }),
  };
}

function DiffPane({ store, repo, item }: { store: GitTabStore; repo: GitRepo; item: Item | null }): React.ReactElement {
  const state = tabState(store.project.id);
  if (!item) {
    return <div className="git-diff-pane" id="git-diff-pane"><div className="git-diff-empty">Select a changed file to view its diff.</div></div>;
  }
  const { side, change } = item;
  const editing = state.editors.get(gitEditKey(repo, change.path)) ?? null;
  if (editing) return paneDiv(change.path, editBody(store, repo, item, editing));
  const key = gitDiffKey(repo, side, change.path);
  const cached = state.diffs.get(key);
  if (!cached || cached.error) return paneDiv(change.path, unreadBody(store, repo, item, cached));
  const parsed = present(cached.parsed, 'parsed diff');
  const pickable = gitStagesLines(store.project.id) && DiffModel.canPickLines(parsed) && !cached.truncated;
  const diff: PickedDiff = { store, repo, item, cached, picked: pickedOf(state, key, cached.diffId) };
  const stale = staleNote(store);
  const content = diffContent(diff, pickable);
  return paneDiv(
    change.path,
    <>
      {stale}
      <DiffHead store={store} repo={repo} item={item} cached={cached} pickable={pickable} picked={diff.picked} edit={null} />
      <DiffNote note={gitDiffNote(parsed)} truncated={cached.truncated} />
      {content}
    </>,
    gitCanStage() && pickable ? diffHandlers(diff, key) : {},
  );
}

// --- The tab ---

function ViewToggle({ store, repo }: { store: GitTabStore; repo: GitRepo }): React.ReactElement {
  const state = tabState(store.project.id);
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
    >{ico(icon)}</button>
  );
  return (
    <span className="git-view-toggle" role="group" aria-label="Changes view">
      {button('list', 'View as list', PICONS.list(13))}
      {button('tree', 'View as tree', PICONS.tree(13))}
    </span>
  );
}

/** Read the repository again now (as after staging): what changed on disk since shows. */
function RefreshButton({ store }: { store: GitTabStore }): React.ReactElement {
  const spinning = store.refreshing > 0;
  return (
    <button
      type="button"
      className={`git-refresh-btn${spinning ? ' is-spinning' : ''}`}
      title="Refresh"
      aria-label="Refresh"
      aria-busy={spinning}
      onClick={() => { void refreshRepositories(store); }}
    >{ico(PICONS.refresh(13))}</button>
  );
}

function ChangesSection({ store, repo }: { store: GitTabStore; repo: GitRepo }): React.ReactElement {
  const state = tabState(store.project.id);
  const changed = repo.changes.length;
  const attached = (): boolean => !!changed && !!pageDeps.knIsAttached(store.project, repo.path);
  const impact = attached() ? htmlNodes(pageDeps.knImpactButtonHtml()) : null;
  const selected = changed ? gitSelectedItem(state, repo, gitSideItems(repo.changes)) : null;
  return (
    <section className="git-section">
      <div className="git-section-heading">
        <span>Changes</span>
        <span
          className="git-heading-right"
          onClick={(event) => {
            const target = elementOf(event.target)?.closest('[data-kn-act="git-impact"]');
            if (target && pageDeps.knIsAttached(store.project, repo.path)) pageDeps.knOpenImpact(store.project, repo.path, 'uncommitted');
          }}
        >
          {impact}
          {changed ? <ViewToggle store={store} repo={repo} /> : null}
          <RefreshButton store={store} />
          <span className="git-section-meta">{changed ? `${changed} file${changed === 1 ? '' : 's'}` : 'Working tree clean'}</span>
        </span>
      </div>
      <FoldedNote repo={repo} />
      {changed ? (
        <div className="git-changes">
          <ChangesList actions={rowActions(store, repo)} repo={repo} selected={selected} tree={gitChangesViewMode() === 'tree'} />
          <DiffPane store={store} repo={repo} item={selected} />
        </div>
      ) : <div className="git-empty-row">There are no staged, unstaged, or untracked files.</div>}
    </section>
  );
}

function Repositories({ store }: { store: GitTabStore }): React.ReactElement {
  const state = tabState(store.project.id);
  const repositories = state.repositories || [];
  const repo = currentRepo(state);
  if (!repo) {
    return <div className="git-empty-state"><div className="git-empty-title">No folders attached</div><div>Git information will appear here when this project has an attached repository.</div></div>;
  }
  const header = (readOnly: boolean): React.ReactElement => (
    <RepoHeader repositories={repositories} repo={repo} readOnly={readOnly} fixed={Boolean(store.fixedRepo)}
      onPick={(path) => { state.selectedRepo = path; paintRepositories(store); }} />
  );
  if (!repo.git || repo.error) {
    const unusableHeader = store.embedded ? null : header(true);
    return <UnusableRepository repo={repo} header={unusableHeader} reading={store.refreshing > 0} onRetry={() => { void refreshRepositories(store); }} />;
  }
  if (store.embedded) {
    // In the History: the branch, the commits and the repository are already there.
    return <div className="git-tab-shell"><ChangesSection store={store} repo={repo} /></div>;
  }
  return (
    <div className="git-tab-shell">
      {header(!gitCanStage())}
      <Overview repo={repo} />
      <ChangesSection store={store} repo={repo} />
    </div>
  );
}

type RepoChanged = (callback: (folderPath: string) => void) => (() => void) | void;

function GitTab({ store }: { store: GitTabStore }): React.ReactElement {
  useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  // The Changes of one repository (the History's panel, the Changes window)
  // read again whenever git reports a change there: staging from a terminal,
  // an agent's edit, a commit.
  // Read once per repository: subscribed once, however often the tab draws.
  const onRepoChanged = React.useMemo(
    () => (store.fixedRepo && typeof window !== 'undefined' ? (window.api?.onGitGraphRepoChanged as RepoChanged | undefined) : undefined),
    [store.fixedRepo],
  );
  useIpcEvent(onRepoChanged, (folderPath) => {
    if (store.fixedRepo && folderPath === store.fixedRepo && store.body.isConnected) void refreshRepositories(store, { quiet: true });
  });
  if (store.mode === 'loading') return <div className="git-loading"><span className="git-loading-dot" />Reading repository…</div>;
  if (store.mode === 'error') {
    return <div className="git-empty-state"><div className="git-empty-title">Git information unavailable</div><div>{store.error}</div></div>;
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

/** Read the project's repositories, then draw them while the store is still on screen. */
function loadRepositories(store: GitTabStore): void {
  const project = store.project;
  const body = store.body;
  const state: GitTabState = tabState(project.id);
  const request = ++state.request;
  state.error = '';
  window.api.getProjectGitInfo(project.id).then((result) => {
    if (request !== state.request) return;
    if (!result?.ok) throw new Error(result?.error || 'Could not read Git information.');
    for (const entry of state.diffs.values()) entry.stale = true;
    state.repositories = result.repositories || [];
    if (body.isConnected && store.project.id === project.id) {
      if (store.fixedRepo) state.selectedRepo = store.fixedRepo;
      paintRepositories(store);
    }
  }).catch((err: unknown) => {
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
  const store = storeFor(project as Project, body);
  store.fixedRepo = repoPath;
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
export function GitChangesEmbedded({ project, repoPath }: { project: Project; repoPath: string }): React.ReactElement {
  const [store, setStore] = useState<GitTabStore | null>(null);
  const hold = useCallback((el: HTMLDivElement | null) => {
    if (!el) { setStore(null); return; }
    const next = storeFor(project, el);
    next.embedded = true;
    next.fixedRepo = repoPath;
    primeStore(next);
    setStore(next);
  }, [project.id, repoPath]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (store) loadRepositories(store); }, [store]);
  return (
    <div className="git-tab-body git-changes-embedded" data-repo={repoPath} ref={hold}>
      {store ? <GitTab store={store} /> : null}
    </div>
  );
}
