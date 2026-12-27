// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab of a project's Git tab, wired (legacy project-worktrees-view.js:
// renderProjectWorktreesTab, paintWorktreesTab, paintWorktreeList, wtPaintTabs,
// wtBindNotice, applyWorktreeSessionCounts and the window focus refresh). The tab
// is a React tree mounted on the view's body: a full paint mounts it afresh (the
// legacy innerHTML), a list paint renders it again. Its state is the same mutable
// per-project object (wtTabState) the actions and dialogs read and change.
//
// The notice line (#wt-notice) stays a slot of its own with a React root on it:
// setNotice draws in it, a full paint fills it from state.notice, a list paint
// leaves it alone.
// The dialogs, the menus and the actions are imported (the menus of
// worktrees-menus.ts reach the actions through wtActions); island.ts still
// publishes them for the pages that call them by name.
import type { ChangeEvent, MouseEvent, ReactElement } from 'react';
import { isMounted, mountIsland, unmountIsland } from '../../app/mount';
import { WorkspaceRepoTabs } from '../git-workspace/WorkspaceRepoTabs';
import { gitRepoSelectOnly, gitRepoTabsHtml, gitRepoToggle } from './repo-tabs';
import type { RepoTabRepo } from './repo-tabs';
import { SvgIcon } from './SvgIcon';
import { wtGroupColors, wtListModel, wtListRows, wtSessionsByWorktree, wtShownGroups, wtSummaryText, wtTabRepos, wtTabSelection } from './worktrees-list';
import type { WorktreeRepo, WorktreesProject, WorktreesState, WtEnv } from './worktrees-list';
import { WorktreesList } from './WorktreesList';
import type { WtAction, WtTarget } from './WorktreesList';
import { createWorktreeActions, wtActiveBody, wtApi, wtHomeDir, wtJustRead, wtPaintNotice, wtTabState } from './worktrees-actions';
import type { WtActionProject, WtActions, WtTabState } from './worktrees-actions';
import { wtPickRepository, wtRepoMenuItems, wtRowMenuItems, wtRunningMenuItems, wtSessionMenuItems } from './worktrees-menus';
import type { WtMenuItem } from './worktrees-menus';
import type { MenuPosition } from '../../ui/menu-model';
import { wtFormDialog } from './WtFormDialog';
import { pageDeps } from './page-deps';
import { createWorktreeActionDialogs } from './worktrees-action-dialogs';
import type { WtActionDialogs } from './worktrees-action-dialogs';
import { wtChangesDialog } from './worktrees-changes-dialog';
import { defaultCreateHost, wtCreateDialog } from './worktrees-create-dialog';
import { wtBranchWord, wtFiltersFor, wtSortsFor } from './worktrees-vcs';
import { wtPickShown, WtPickingContext, wtTogglePicked } from './worktrees-pick';
import { wtRemoveManyDialog } from './worktrees-selection';
import type { WtRemoveHost } from './worktrees-selection';
import { WtSelectionBar, WtTopActions } from './WtTopBar';

/** The project the tab is drawn for. */
export type WtProject = WtActionProject & WorktreesProject;

let actions: WtActions | null = null;
/**
 * The tab's actions, painting through this module. Made when first wanted, not when the module
 * loads: the import cycles between the views reach this module before worktrees-actions is ready.
 */
export function wtActions(): WtActions {
  if (!actions) {
    actions = createWorktreeActions({
      paintTab: (project, state, body) => paintWorktreesTab(project as WtProject, state, body),
      paintList: (project, state, body) => paintWorktreeList(project as WtProject, state, body),
      formDialog: (options) => wtFormDialog(options),
    });
  }
  return actions;
}

let actionDialogs: WtActionDialogs | null = null;
/** The prune, merged and settings dialogs, over wtActions (made when first wanted). */
export function wtActionDialogs(): WtActionDialogs {
  if (!actionDialogs) actionDialogs = createWorktreeActionDialogs(wtActions());
  return actionDialogs;
}

// --- Selection and tabs ---

/** Make the state hold the selection as the tabs' keys, whatever another view handed over (legacy wtSyncSelection). */
export function wtSyncSelection(state: WorktreesState): void {
  if (!(state.repositories || []).length) return;
  const selection = wtTabSelection(state);
  state.selectedRepo = selection.primary;
  state.selectedRepos = [...selection.paths];
}

/** The tabs' markup as the legacy view kept it in state.tabsHtml (legacy wtTabsHtml). */
function wtTabsHtml(project: WtProject, state: WorktreesState): string {
  return gitRepoTabsHtml(wtTabRepos(state.repositories), wtTabSelection(state), { multi: true, colors: wtGroupColors(project, state) });
}

/** The search's icon, of legacy PICONS (projects-view.js). */
const SEARCH_ICON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';

const showMenu = (items: WtMenuItem[], position: MenuPosition): void => {
  pageDeps.showContextMenu(items, position);
};

/** What removing the ticked worktrees needs of the tab. */
function removeHost(project: WtProject, state: WtTabState): WtRemoveHost {
  return {
    state,
    setNotice: (notice) => {
      wtActions().setNotice(project, notice);
    },
    reload: () => wtActions().reload(project),
    sessions: () => wtSessionsByWorktree(state.repositories),
  };
}

// --- The tab ---

/** What a full paint fixed: the toolbar's starting values (legacy: the markup of paintWorktreesTab). */
interface PaintStart {
  query: string;
  sortOrder: string;
  filter: string;
}

interface TabProps {
  project: WtProject;
  state: WtTabState;
  body: HTMLElement;
  start: PaintStart;
}

/** An option that carries the `selected` attribute when it was the one chosen at paint time, as the legacy markup did. */
function Option({ value, label, selected }: { value: string; label: string; selected: boolean }) {
  return (
    <option
      value={value}
      ref={
        selected
          ? (el) => {
              if (el) el.setAttribute('selected', '');
            }
          : undefined
      }
    >
      {label}
    </option>
  );
}

/** What the parts of the tab work on. */
interface Tab {
  project: WtProject;
  state: WtTabState;
  body: HTMLElement;
  /** The repository tabs and the list again. */
  repaint: () => void;
}

/** A click of the list: the tab, what it was on, and where a menu opens from. */
interface TabClick extends Tab {
  repo: WtTarget['repo'];
  wt: WtTarget['wt'];
  live: NonNullable<WtTarget['live']>;
  anchor: HTMLElement;
}

/** "Show all worktrees": the filter back to all, the combo with it. */
function showAll({ state, body, repaint }: TabClick): void {
  state.filter = 'all';
  const select = body.querySelector<HTMLSelectElement>('#wt-filter');
  if (select) {
    select.value = 'all';
    select.classList.remove('is-on');
  }
  repaint();
}

/** What each button of the list does; a button with no entry does nothing here. */
const CLICKS: Partial<Record<WtAction, (click: TabClick) => void>> = {
  'attach-folder': ({ project }) => {
    void pageDeps.attachFolderAsk(project);
  },
  'show-all': showAll,
  toggle: ({ project, repo }) => {
    if (repo) wtActions().toggleGroup(project, repo);
  },
  'repo-new': ({ project, repo }) => {
    if (repo) void wtCreateDialog(project, repo, defaultCreateHost, wtHomeDir());
  },
  'repo-more': ({ project, repo, anchor }) => {
    if (repo) showMenu(wtRepoMenuItems(project, repo), { anchor });
  },
  running: ({ wt, live, anchor }) => {
    if (wt) showMenu(wtRunningMenuItems(wt, live), { anchor });
  },
  session: ({ project, wt, anchor }) => {
    if (wt) showMenu(wtSessionMenuItems(project, wt), { anchor });
  },
  changes: ({ project, repo, wt }) => {
    if (repo && wt) void wtChangesDialog(project, repo, wt);
  },
  open: ({ project, wt }) => {
    if (wt) void wtActions().openFolder(project, wt.path);
  },
  more: ({ project, repo, wt, live, anchor }) => {
    if (repo && wt) showMenu(wtRowMenuItems(project, repo, wt, live), { anchor });
  },
};

/** A click on a repository's name, and on its checkbox. */
function repoHandlers({ state, repaint }: Tab, repos: RepoTabRepo[]) {
  const onOnly = (repo: RepoTabRepo) => {
    wtSyncSelection(state);
    if (gitRepoSelectOnly(state, repos, repo)) repaint();
  };
  const onToggle = (repo: RepoTabRepo) => {
    wtSyncSelection(state);
    if (!gitRepoToggle(state, repos, repo)) return false;
    repaint();
    return true;
  };
  return { onOnly, onToggle };
}

/** The title with what is shown, and the buttons beside it. */
function TabHead({ tab: { project, state, repaint }, shown }: Readonly<{ tab: Tab; shown: WorktreeRepo[] }>) {
  // New, Remove merged and Prune work on the repositories shown.
  const hasRepos = shown.some((repo) => !repo.error);
  const pick = (dialog: (repo: WorktreeRepo) => unknown) => (event: MouseEvent<HTMLButtonElement>) => {
    wtPickRepository(wtTabState(project.id), event.currentTarget, dialog, wtHomeDir());
  };
  return (
    <div className="git-tab-top">
      <div>
        <div className="git-tab-title">Worktrees</div>
        <div className="git-tab-path" id="wt-summary">
          {wtSummaryText(shown)}
        </div>
      </div>
      <WtTopActions
        projectId={project.id}
        hasRepos={hasRepos}
        picking={!!state.picked}
        onNew={() => {
          void wtCreateDialog(project, null, defaultCreateHost, wtHomeDir());
        }}
        onMerged={pick((repo) => wtActionDialogs().merged(project, repo))}
        onPrune={pick((repo) => wtActionDialogs().prune(project, repo))}
        onSelect={() => {
          state.picked = state.picked ? null : new Set();
          repaint();
        }}
        onRefresh={() => {
          void wtActions().reload(project, { notice: true, passive: true });
        }}
        onSettings={() => {
          void wtActionDialogs().settings(project);
        }}
      />
    </div>
  );
}

/** The sort order, kept with the project's worktree settings. */
function sortSelect({ project, state, repaint }: Pick<Tab, 'project' | 'state' | 'repaint'>, selected: string): ReactElement {
  return (
    <select
      className="ws-select wt-sort"
      id="wt-sort"
      title="Sort worktrees"
      aria-label="Sort worktrees"
      defaultValue={selected}
      onChange={(event: ChangeEvent<HTMLSelectElement>) => {
        const sortOrder = event.currentTarget.value;
        state.settings = { ...(state.settings || {}), sortOrder };
        repaint();
        void wtApi('setWorktreeSettings', project.id, { sortOrder });
      }}
    >
      {wtSortsFor(project.id).map(([value, label]) => (
        <Option key={value} value={value} label={label} selected={value === selected} />
      ))}
    </select>
  );
}

/** The search, the sort order and the filter. */
function TabToolbar({ tab: { project, state, repaint }, start }: Readonly<{ tab: Tab; start: PaintStart }>) {
  return (
    <div className="wt-toolbar">
      <label className="wt-search">
        <SvgIcon html={SEARCH_ICON} />
        <input
          type="search"
          id="wt-search"
          placeholder={`Filter by ${wtBranchWord(project.id)}, folder or kind`}
          autoComplete="off"
          spellCheck="false"
          defaultValue={start.query}
          onChange={(event: ChangeEvent<HTMLInputElement>) => {
            state.query = event.currentTarget.value;
            repaint();
          }}
        />
      </label>
      {sortSelect({ project, state, repaint }, start.sortOrder)}
      <select
        className={`ws-select wt-filter${(state.filter || 'all') !== 'all' ? ' is-on' : ''}`}
        id="wt-filter"
        title="Show worktrees"
        aria-label="Show worktrees"
        defaultValue={start.filter}
        onChange={(event: ChangeEvent<HTMLSelectElement>) => {
          state.filter = event.currentTarget.value;
          repaint();
        }}
      >
        {wtFiltersFor(project.id).map(([value, label]) => (
          <Option key={value} value={value} label={label} selected={value === start.filter} />
        ))}
      </select>
    </div>
  );
}

/** The list, with the ticks while worktrees are being picked. */
function TabList({ tab: { project, state, body, repaint }, env }: Readonly<{ tab: Tab; env: WtEnv }>) {
  const onAction = (action: WtAction, target: WtTarget, event: MouseEvent<HTMLElement>) => {
    const { repo, wt, live = [] } = target;
    const anchor = event.currentTarget;
    CLICKS[action]?.({ project, state, body, repaint, repo, wt, live, anchor });
  };
  const onContextMenu = ({ repo, wt, live = [] }: WtTarget, event: MouseEvent<HTMLElement>) => {
    if (repo && wt) showMenu(wtRowMenuItems(project, repo, wt, live), { x: event.clientX, y: event.clientY });
  };
  return (
    <div className="wt-list" id="wt-list">
      <WtPickingContext.Provider
        value={
          state.picked
            ? {
                picked: state.picked,
                toggle: (path) => {
                  wtTogglePicked(state, path);
                  repaint();
                },
              }
            : null
        }
      >
        <WorktreesList project={project} state={state} env={env} onAction={onAction} onContextMenu={onContextMenu} />
      </WtPickingContext.Provider>
    </div>
  );
}

function WorktreesTab({ project, state, body, start }: TabProps) {
  wtSyncSelection(state);
  // The tabs, as wtPaintTabs keeps them; the rows, as wtListHtml keeps them.
  state.tabsHtml = wtTabsHtml(project, state);
  const env: WtEnv = { homeDir: wtHomeDir() };
  state.rows = wtListRows(wtListModel(project, state, env));
  const shown = wtShownGroups(state);
  const repos = wtTabRepos(state.repositories);

  const repaint = () => paintWorktreeList(project, state, body);
  const tab: Tab = { project, state, body, repaint };
  const { onOnly, onToggle } = repoHandlers(tab, repos);

  return (
    <div className="git-tab-shell wt-shell">
      <div id="wt-tabs">
        <WorkspaceRepoTabs projectId={project.id} view="worktrees" repos={repos} selection={wtTabSelection(state)} multi colors={wtGroupColors(project, state)} onOnly={onOnly} onToggle={onToggle} />
      </div>
      <TabHead tab={tab} shown={shown} />
      <TabToolbar tab={tab} start={start} />
      <WtSelectionBar
        state={state}
        onRemove={() => {
          void wtRemoveManyDialog(project, removeHost(project, state)).then(repaint);
        }}
        onAll={() => {
          wtPickShown(project, state);
          repaint();
        }}
        onClear={() => {
          state.picked = new Set();
          repaint();
        }}
        onCancel={() => {
          state.picked = null;
          repaint();
        }}
      />
      <div id="wt-notice" />
      <TabList tab={tab} env={env} />
    </div>
  );
}

// --- Painting ---

interface Mounted {
  paint: number;
  start: PaintStart;
}

const mountedTabs = new WeakMap<HTMLElement, Mounted>();
let paints = 0;

function draw(project: WtProject, state: WtTabState, body: HTMLElement, mounted: Mounted): void {
  mountIsland(body, <WorktreesTab key={mounted.paint} project={project} state={state} body={body} start={mounted.start} />, { sync: true });
}

/** The whole tab, afresh (legacy paintWorktreesTab). */
export function paintWorktreesTab(project: WtProject, state: WtTabState, body: HTMLElement): void {
  const settings = state.settings || {};
  wtSyncSelection(state);
  state.tabsHtml = '';
  const mounted: Mounted = {
    paint: ++paints,
    start: { query: state.query || '', sortOrder: settings.sortOrder || 'default', filter: state.filter || 'all' },
  };
  mountedTabs.set(body, mounted);
  const old = body.querySelector('#wt-notice');
  if (old) unmountIsland(old);
  draw(project, state, body, mounted);
  // A full paint shows the notice the state holds, with its close button: a live root on the slot, which setNotice draws in as well.
  const slot = body.querySelector('#wt-notice');
  if (slot) wtPaintNotice(slot, state.notice, () => wtActions().setNotice(project, null));
}

/** The repository tabs and the list again, the toolbar and the notice as they are (legacy paintWorktreeList). */
export function paintWorktreeList(project: WtProject, state: WtTabState, body: HTMLElement): void {
  const list = body.querySelector('#wt-list');
  if (!list) return;
  const mounted = mountedTabs.get(body);
  if (mounted && isMounted(body)) draw(project, state, body, mounted);
  else paintTab(project, state, body);
}

/** A body this module did not paint (it has a #wt-list of its own): paint the tab there. */
function paintTab(project: WtProject, state: WtTabState, body: HTMLElement): void {
  paintWorktreesTab(project, state, body);
}

/** The tab in the Git tab's view body (legacy renderProjectWorktreesTab). */
export function renderProjectWorktreesTab(project: WtProject, body: HTMLElement): void {
  const state = wtTabState(project.id);
  body.className = 'git-workspace-view git-tab-body wt-tab-body';
  if (state.repositories) paintWorktreesTab(project, state, body);
  else {
    mountedTabs.delete(body);
    mountIsland(
      body,
      <div className="git-loading">
        <span className="git-loading-dot" />
        Reading worktrees…
      </div>,
      { sync: true },
    );
  }
  // What an action read a moment ago is not read a second time when its change draws the view again.
  if (!wtJustRead(state)) void wtActions().reload(project, { passive: true });
}

/** Session counts change without the project changing: repaint just the list. */
export function applyWorktreeSessionCounts(project: WtProject): void {
  const state = wtTabState(project.id);
  const body = wtActiveBody(project);
  if (!body || !state.repositories || state.dialogOpen) return;
  paintWorktreeList(project, state, body);
}

/** A worktree made outside the app (a terminal, Claude, Codex) shows up when the window comes back. */
export function installWorktreesFocusRefresh(target: EventTarget = window): void {
  target.addEventListener('focus', () => {
    const project = pageDeps.selectedProject() ?? null;
    if (!project || !wtActiveBody(project) || wtTabState(project.id).dialogOpen) return;
    void wtActions().reload(project, { passive: true });
  });
}
