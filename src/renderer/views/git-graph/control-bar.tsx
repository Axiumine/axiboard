// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Git Graph" project tab: the control bar (Branches, the checked-out branch,
// Compare, Find, Settings, Fetch, Refresh, Terminal, selection), the Branches
// dropdown, the network actions and their progress bar. Ported 1:1 from the
// legacy project-git-graph-view.js (lines 1376-1696): names, signatures and
// behaviour unchanged. The bar is React components drawn in the tab's live root
// (paint.tsx), the dropdown a live root of its own (#gg-branches-menu, its
// element's display and place the tab's state), each with its own handlers; the
// ticked count and the compare buttons redraw with the ticks (table.tsx). The
// icons come from the render module as SVG strings: as elements (<Icon svg>)
// beside text, or through dangerouslySetInnerHTML on a button that holds only one.
import { Fragment, useLayoutEffect, useRef } from 'react';
import type { CSSProperties, ChangeEvent, InputEvent, MouseEvent as ReactMouseEvent } from 'react';
import { Icon } from '../../ui/Icon';
import { gitGraphDraw, gitGraphDrawCount, gitGraphNotify, useGgDraw, useGitGraphTopic } from './root';
import type { GgProject, GgRefs, GgRepo, GgRow, GgState } from './types';
import { gitGraphApi, gitGraphIsMulti, gitGraphRepoName, gitGraphSaveUiPrefs, gitGraphShownRepos } from './state';
import { pageDeps } from './page-deps';
import type { GgView } from './state';
import { gitGraphIcon } from './render';
import { gitGraphInitProjectFolder, gitGraphLoadGraph, gitGraphReloadSlice } from './data';
import { gitGraphAllBranchKeys, gitGraphCommitSelections } from './menu-ctx';
import { gitGraphPaint } from './paint';
import { gitGraphToggleSettings } from './find';
import { GitGraphCompareSlot, GitGraphSelectedCount, gitGraphSelectionMenuItems } from './table';
import { listenOnBothWindows } from '../sidebar/owner-document';
import { usePainter } from '../../theme/react';

type GgBody = HTMLElement;

/** What the dropdown and the network actions keep on the tab's state besides its own fields. */
interface GgMenuState {
  branchesMenuOpen?: boolean;
  branchesMenuTab?: string;
  branchesFilter?: string;
  branchesMenuCleanup?: (() => void) | null;
  /** The dropdown element's display and place, as the last open or close left them, in the tab's draw `draw`. */
  branchesMenuDom?: GgMenuDom | null;
}

/** The dropdown's own style: shown or not, and where (fixed under the Branches button). */
interface GgMenuDom {
  display: 'block' | 'none';
  top: string;
  left: string;
  maxHeight: string;
  draw: number;
}
type GgMenuHost = GgState & GgMenuState;

/** A running network action (fetch, push, pull): its text and the folder it runs in. */
interface GgProgress {
  actionId: string;
  text: string;
  folderPath?: string;
}

/** The name a repository goes by in the tabs: its label, else its folder's name. */
function repoDisplayName(repo: GgRepo): string {
  return pageDeps.gitRepoTabLabel(repo as never) || repo.path;
}

function repoColors(project: GgProject, state: GgState): Record<string, string> {
  return pageDeps.gitRepoColors(project as never, (state.repositories || []) as never) as Record<string, string>;
}

const colorKeyOf = (repo: GgRepo): string => (repo.colorKey as string | undefined) || repo.path;

// --- Control bar ---

/** The Branches button's text: what is selected, over one repository or over all the ones shown. */
export function gitGraphBranchesLabel(state: GgState): string {
  if (gitGraphIsMulti(state)) {
    const slices = gitGraphShownRepos(state).map(r => state.slices && state.slices.get(r.path)).filter(Boolean) as NonNullable<ReturnType<GgState['slices']['get']>>[];
    const filtered = slices.some(slice => Array.isArray(slice.branchSelection));
    const tagged = slices.filter(slice => Array.isArray(slice.tagSelection));
    const repoCount = gitGraphShownRepos(state).length;
    const branchCount = slices.reduce((sum, slice) => sum + (Array.isArray(slice.branchSelection) ? slice.branchSelection.length : gitGraphAllBranchKeys(slice).length), 0);
    const branches = filtered ? `${branchCount} branch${branchCount === 1 ? '' : 'es'} · ${repoCount} repos` : 'Show All';
    if (!tagged.length) return branches;
    const tagCount = tagged.reduce((sum, slice) => sum + (slice.tagSelection as string[]).length, 0);
    return `${branches} · ${tagCount} tag${tagCount === 1 ? '' : 's'}`;
  }
  const branchLabel = !Array.isArray(state.branchSelection) ? 'Show All'
    : state.branchSelection.length
      ? `${state.branchSelection.length} branch${state.branchSelection.length === 1 ? '' : 'es'}`
      : 'None';
  const tagCount = Array.isArray(state.tagSelection) ? state.tagSelection.length : null;
  const tagLabel = tagCount === null ? '' : ` · ${tagCount} tag${tagCount === 1 ? '' : 's'}`;
  return branchLabel + tagLabel;
}

/** The checked-out branch of a repository: its name, "detached at <hash>", or null while it is not known. */
export function gitGraphHeadName(view: Record<string, unknown>, repo?: GgRepo | null): string | null {
  const name = (view.headBranchName as string | null | undefined) || (repo && !repo.detached && (repo.branch as string | undefined)) || null;
  if (name) return name;
  const hash = (view.headHash as string | null | undefined) || (repo && (repo.head as string | undefined)) || null;
  if (!hash) return null;
  const commit = ((view.rawCommits || []) as GgRow[]).find(c => c.hash === hash);
  return `detached at ${(commit && commit.shortHash) || String(hash).slice(0, 8)}`;
}

/**
 * Where the toolbar shows the checked-out branch (HEAD) of the repository, so
 * it is in sight: one chip with one repository, one chip per repository shown
 * with several, each in that repository's color (the one of its Repository
 * column), with the repository's name as the tooltip.
 */
/** The checked-out branch's upstream ("origin/main") in a repository's loaded refs, or null (detached, or none set). */
export function gitGraphHeadUpstream(view: Record<string, unknown>): { branch: string; upstream: string } | null {
  const refs = view.refs as GgRefs | null | undefined;
  const head = ((refs && refs.heads) || []).find(h => h.isHead) as { name?: string; upstream?: string | null } | undefined;
  return head && head.name && head.upstream ? { branch: head.name, upstream: head.upstream } : null;
}

export function GitGraphHeadBranches({ project, state }: { project: GgProject; state: GgState }) {
  const ctx = useGgDraw();
  const painter = usePainter();
  const shown = gitGraphShownRepos(state);
  const multi = shown.length > 1;
  const colors = multi ? repoColors(project, state) : {};
  const busy = !!state.progress;
  const chips = shown.map((repo) => {
    const view = multi ? (state.slices && state.slices.get(repo.path)) || {} : state;
    const name = gitGraphHeadName(view as Record<string, unknown>, repo);
    if (!name) return null;
    const repoName = repoDisplayName(repo);
    const color = multi ? colors[colorKeyOf(repo)] : '';
    const style = color ? painter.style({ '--repo-color': color } as CSSProperties) : undefined;
    const title = multi ? `${repoName}: ${name}` : `Checked out: ${name}`;
    // Pull, beside the branch it pulls: `git pull` from its upstream, as in a terminal.
    const tracking = gitGraphHeadUpstream(view as Record<string, unknown>);
    const pullTitle = tracking ? `Pull ${tracking.upstream} into ${tracking.branch}${multi ? ` (${repoName})` : ''}` : '';
    const onPull = ctx && tracking
      ? () => gitGraphRunNetworkAction(ctx.project, ctx.state, ctx.body, 'pullCurrentBranch', { expectedBranch: tracking.branch }, repo.path)
      : undefined;
    return (
      <Fragment key={repo.path}>
        <span className="gg-head-branch" title={title} style={style}><Icon svg={gitGraphIcon('branch', 12)} /><span>{name}</span></span>
        {tracking ? (
          <button type="button" className="gg-icon-btn gg-head-pull" data-repo={repo.path} title={pullTitle} aria-label={pullTitle} disabled={busy} onClick={onPull}
            dangerouslySetInnerHTML={{ __html: gitGraphIcon('pull', 13) }} />
        ) : null}
      </Fragment>
    );
  }).filter(Boolean);
  return chips.length ? <div className="gg-head-branches" id="gg-head-branches">{chips}</div> : null;
}

/**
 * git init in the project folder, offered while it is not a Git repository
 * (getProjectGitInfo's projectFolder): it then becomes the first tab,
 * "project". Also in the History's empty state (GitGraphNoFolders).
 */
export function GitGraphProjectFolderButton({ state }: { state: GgState }) {
  const ctx = useGgDraw();
  const folder = state.projectFolder;
  if (!folder || folder.git) return null;
  const busy = !!state.projectFolderBusy;
  const error = state.projectFolderError || '';
  const title = `Initialize Git in the project folder (${folder.path}): it becomes the first repository, "project". Its local.sh and repos/ stay out (.gitignore).`;
  const onClick = ctx && !busy ? () => { void gitGraphInitProjectFolder(ctx.project, ctx.state, ctx.body); } : undefined;
  return (
    <>
      {error ? <span className="gg-project-git-error" role="alert" title={error}>{`Git init failed: ${error}`}</span> : null}
      <button type="button" className="gg-toolbar-btn gg-project-git-btn" id="gg-project-git-btn" title={title} disabled={busy} onClick={onClick}>
        <Icon svg={gitGraphIcon('branch', 13)} /><span>{busy ? 'Initializing…' : 'Init Git in project folder'}</span>
      </button>
    </>
  );
}

/** Commit Staged Changes, there only while the primary repository has staged files. */
export function GitGraphCommitButton({ state }: { state: GgState }) {
  const ctx = useGgDraw();
  const count = state.stagedCount || 0;
  if (!count) return null;
  const repoName = state.selectedRepo ? gitGraphRepoName(state, state.selectedRepo) : '';
  const title = `Commit the ${count} staged file${count === 1 ? '' : 's'}${repoName ? ` of ${repoName}` : ''}`;
  const repo = (state.repositories || []).find(r => r.path === state.selectedRepo);
  const onClick = ctx && repo ? () => pageDeps.openCommitDialog({ projectId: ctx.project.id, repoPath: repo.path }) : undefined;
  return <button type="button" className="gg-toolbar-btn gg-commit-btn" id="gg-commit-btn" title={title} onClick={onClick}>Commit Staged Changes</button>;
}

/** A toolbar button that holds one icon. */
function IconButton({ id, title, icon, size = 14, className = 'gg-icon-btn', ariaLabel, onClick }: {
  id: string; title: string; icon: string; size?: number; className?: string; ariaLabel?: string;
  onClick?: (e: ReactMouseEvent<HTMLButtonElement>) => void;
}) {
  return <button type="button" className={className} id={id} title={title} aria-label={ariaLabel} onClick={onClick} dangerouslySetInnerHTML={{ __html: gitGraphIcon(icon, size) }} />;
}

export function GitGraphControlBar({ project, state }: { project: GgProject; state: GgState }) {
  const ctx = useGgDraw();
  const repo = (state.repositories || []).find(r => r.path === state.selectedRepo);
  const on = <T,>(fn: (c: NonNullable<typeof ctx>, e: ReactMouseEvent<T>) => void) => (ctx ? (e: ReactMouseEvent<T>) => fn(ctx, e) : undefined);
  const onBranches = on<HTMLButtonElement>((c, e) => gitGraphToggleBranchesMenu(c.project, c.state, c.body, e.currentTarget));
  const onFind = on<HTMLButtonElement>((c) => { c.state.findOpen = !c.state.findOpen; gitGraphPaint(c.project, c.state, c.body); });
  const onSettings = on<HTMLButtonElement>(c => gitGraphToggleSettings(c.project, c.state, c.body));
  const onFetch = on<HTMLButtonElement>(c => gitGraphRunNetworkAction(c.project, c.state, c.body, 'fetchAllRemotes', {
    prune: !!(c.state.repoConfig && c.state.repoConfig.fetchAndPrune),
    pruneTags: !!(c.state.repoConfig && c.state.repoConfig.fetchAndPruneTags),
  }));
  const onRefresh = on<HTMLButtonElement>(c => gitGraphLoadGraph(c.project, c.state, c.body, { reset: true }));
  const onTerminal = on<HTMLButtonElement>((c) => {
    if (repo) pageDeps.launchTerminalSession({ projectPath: repo.path, projectId: c.project.id });
  });
  const onSelectMenu = on<HTMLButtonElement>((c, e) => pageDeps.showContextMenu(gitGraphSelectionMenuItems(c.project, c.state, c.body), { anchor: e.currentTarget }));
  return (
    <>
      <div className="gg-toolbar">
        <div className="gg-toolbar-left">
          <div className="gg-branches-dropdown">
            <button type="button" className="gg-toolbar-btn" id="gg-branches-btn" onClick={onBranches}>
              <Icon svg={gitGraphIcon('branch', 13)} /><span>{`Branches: ${gitGraphBranchesLabel(state)}`}</span><Icon svg={gitGraphIcon('chevronDown', 10)} />
            </button>
          </div>
          <GitGraphHeadBranches project={project} state={state} />
        </div>
        <div className="gg-toolbar-right">
          <GitGraphProjectFolderButton state={state} />
          <GitGraphCompareSlot state={state} />
          <GitGraphCommitButton state={state} />
          <IconButton id="gg-find-btn" title="Find (Ctrl/Cmd+F)" icon="search" onClick={onFind} />
          <IconButton id="gg-settings-btn" title="Repository Settings" icon="gear" onClick={onSettings} />
          {state.remotes.length ? <IconButton id="gg-fetch-btn" title="Fetch from Remote(s)" icon="fetch" onClick={onFetch} /> : null}
          <IconButton id="gg-refresh-btn" title="Refresh" icon="refresh" className={state.loading ? 'gg-icon-btn gg-spin' : 'gg-icon-btn'} onClick={onRefresh} />
          <IconButton id="gg-terminal-btn" title="Open a Terminal for this Repository" icon="terminal" onClick={onTerminal} />
          <GitGraphSelectedCount state={state} />
          <IconButton id="gg-select-menu-btn" title="Selection: tick commits to compare them" ariaLabel="Selection" icon="more" onClick={onSelectMenu} />
        </div>
      </div>
      <GitGraphBranchesMenuHost state={state} />
    </>
  );
}

/**
 * The dropdown's element (its content is a root of its own, drawn by
 * gitGraphOpenBranchesMenu): hidden when the tab is drawn, shown under the
 * Branches button while open, hidden again (where it was) when it closes.
 */
function GitGraphBranchesMenuHost({ state }: { state: GgState }) {
  const ctx = useGgDraw();
  useGitGraphTopic(state, 'branches');
  const dom = (state as GgMenuHost).branchesMenuDom;
  const style: CSSProperties = ctx && dom && dom.draw === ctx.draw
    ? { display: dom.display, top: dom.top, left: dom.left, maxHeight: dom.maxHeight }
    : { display: 'none' };
  return <div className="gg-branches-menu" id="gg-branches-menu" style={style}></div>;
}

/** What follows a draw of the bar (its listeners are its components' own): the dropdown, if open, opens again under the button. */
export function gitGraphControlBarDrawn(project: GgProject, state: GgState, body: GgBody): void {
  const branchesBtn = body.querySelector<HTMLElement>('#gg-branches-btn');
  // Picking a branch reloads (and repaints) the graph; keep the menu open across that.
  if (branchesBtn && (state as GgMenuHost).branchesMenuOpen) gitGraphOpenBranchesMenu(project, state, body, branchesBtn);
}

/** The name the tab published for the bar's wiring: now only what follows its draw. */
export const gitGraphWireControlBar = gitGraphControlBarDrawn;

/** The dropdown's element shown or hidden (where it was), as the tab's draw `draw` holds it. */
function gitGraphShowBranchesMenu(state: GgState, dom: GgMenuDom): void {
  (state as GgMenuHost).branchesMenuDom = dom;
  gitGraphNotify(state, 'branches');
}

function gitGraphHideBranchesMenu(state: GgState): void {
  const dom = (state as GgMenuHost).branchesMenuDom;
  if (dom) gitGraphShowBranchesMenu(state, { ...dom, display: 'none' });
}

export function gitGraphCloseBranchesMenu(state: GgState): void {
  const host = state as GgMenuHost;
  host.branchesMenuOpen = false;
  if (host.branchesMenuCleanup) host.branchesMenuCleanup();
  host.branchesMenuCleanup = null;
}

export function gitGraphToggleBranchesMenu(project: GgProject, state: GgState, body: GgBody, anchor: HTMLElement): void {
  if ((state as GgMenuHost).branchesMenuOpen) {
    gitGraphCloseBranchesMenu(state);
    gitGraphHideBranchesMenu(state);
    return;
  }
  gitGraphOpenBranchesMenu(project, state, body, anchor);
}

/** One repository's part of the dropdown. */
export interface GgBranchesSection {
  path: string;
  view: GgView;
  names: string[];
  selected: Set<string>;
  label: string;
  color: string;
}

/**
 * The branches (or tags) the dropdown lists, one section per repository
 * shown: a History of one repository has a single section without a header.
 * Each: { path, label, color, view, names (sorted), selected (Set) }.
 */
export function gitGraphBranchesSections(project: GgProject, state: GgState, tab: string, sortDir: number): GgBranchesSection[] {
  const shown = gitGraphShownRepos(state);
  const multi = shown.length > 1;
  const colors = multi ? repoColors(project, state) : {};
  const selKey = tab === 'tags' ? 'tagSelection' : 'branchSelection';
  return shown.map((repo) => {
    const view: GgView = multi ? (state.slices && state.slices.get(repo.path)) || state : state;
    let names: string[];
    if (tab === 'tags') {
      names = ((view.refs?.tags || []) as { name: string }[]).map(t => t.name);
    } else {
      const heads = (view.refs?.heads || []) as { name: string }[];
      const remotes = state.showRemoteBranches
        ? pageDeps.gitGraphVisibleRemotes(view.refs?.remotes || [], view.repoConfig && view.repoConfig.perRemoteVisibility)
        : [];
      names = [...heads.map(h => h.name), ...remotes.map(r => `${r.remote}/${r.name}`)];
    }
    // Natural order, so v1.10 sorts after v1.9.
    names.sort((a, b) => sortDir * a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
    const selection = view[selKey] || 'all';
    return {
      path: repo.path, view, names, selected: selection === 'all' ? new Set(names) : new Set(selection),
      label: repoDisplayName(repo),
      color: colors[colorKeyOf(repo)] || '',
    };
  });
}

/** What the dropdown's controls act on besides the tab: its sections, tab and order, and the button it opened under. */
export interface GgBranchesMenuActions {
  /** A tick of a branch (or tag) of `section`. */
  onTick(section: GgBranchesSection, name: string, checked: boolean): void;
  /** All or None of one repository's section. */
  onSection(section: GgBranchesSection, act: string): void;
}

export function GitGraphBranchesSection({ section, tab, multi, actions = null, draw = 0, filter = '' }: {
  section: GgBranchesSection; tab: string; multi: boolean;
  actions?: GgBranchesMenuActions | null;
  /** The dropdown's draw: its boxes are new at each open, as the selection then is. */
  draw?: number;
  /** What the filter holds (lower case): the rows that do not match are hidden. */
  filter?: string;
}) {
  const painter = usePainter();
  const rows = section.names.length
    ? section.names.map(name => (
      <label key={name} className="gg-branches-row" data-name={name} style={filter && !name.toLowerCase().includes(filter) ? { display: 'none' } : undefined}>
        <input key={draw} type="checkbox" data-name={name} data-repo={multi ? section.path : undefined} defaultChecked={section.selected.has(name)}
          onChange={actions ? (e: ChangeEvent<HTMLInputElement>) => actions.onTick(section, name, e.currentTarget.checked) : undefined} />{` ${name}`}
      </label>
    ))
    : <div className="gg-empty-row">{`No ${tab}.`}</div>;
  if (!multi) return <>{rows}</>;
  const style = section.color ? painter.style({ '--repo-color': section.color } as CSSProperties) : undefined;
  const act = (name: string) => (actions ? () => actions.onSection(section, name) : undefined);
  return (
    <div className="gg-branches-section" data-repo={section.path} style={style}>
      <div className="gg-branches-section-head">
        <span className="gg-branches-section-name" title={section.path}>{section.label}</span>
        <span className="gg-branches-section-actions">
          <button type="button" data-section-act="all" data-repo={section.path} onClick={act('all')}>All</button>
          <button type="button" data-section-act="none" data-repo={section.path} onClick={act('none')}>None</button>
        </span>
      </div>
      {rows}
    </div>
  );
}

/** The dropdown's own markup: the tabs (Show Remote and the sort button in their row), the filter, the bulk actions and the list. */
export function GitGraphBranchesMenu({ state, tab, sortDir, sections, multi, anchor = null }: {
  state: GgState; tab: string; sortDir: number; sections: GgBranchesSection[]; multi: boolean;
  /** The Branches button it opened under: a tab or the sort button opens it again there. */
  anchor?: HTMLElement | null;
}) {
  const ctx = useGgDraw();
  const draw = ctx ? ctx.draw : 0;
  const host = state as GgMenuHost;
  // The filter hides rows as it is typed into.
  useGitGraphTopic(state, 'branches-filter');
  const filterRef = useRef<HTMLInputElement | null>(null);
  // At each open the filter holds what was typed before (its value: the attribute stays empty).
  useLayoutEffect(() => {
    const filter = filterRef.current;
    if (filter && ctx && filter.value !== (host.branchesFilter || '')) filter.value = host.branchesFilter || '';
  }, [draw]); // eslint-disable-line react-hooks/exhaustive-deps
  const actions = ctx && anchor ? gitGraphBranchesMenuActions(ctx.project, ctx.state, ctx.body, anchor, tab, sortDir, sections) : null;
  const filter = ctx ? (host.branchesFilter || '').toLowerCase() : '';
  return (
    <>
      <div className="gg-branches-tabs">
        <button type="button" className={`gg-branches-tab ${tab === 'branches' ? 'active' : ''}`.trim()} data-tab="branches" onClick={actions ? () => actions.onTab('branches') : undefined}>Branches</button>
        <button type="button" className={`gg-branches-tab ${tab === 'tags' ? 'active' : ''}`.trim()} data-tab="tags" onClick={actions ? () => actions.onTab('tags') : undefined}>Tags</button>
        <label className="gg-checkbox gg-branches-remote" title={multi ? 'Show remote branches in every repository shown' : 'Show remote branches'}>
          <input key={draw} type="checkbox" id="gg-show-remote" defaultChecked={!!state.showRemoteBranches}
            onChange={actions ? (e: ChangeEvent<HTMLInputElement>) => actions.onShowRemote(e.currentTarget.checked) : undefined} />{' Show Remote'}
        </label>
        <button type="button" className="gg-branches-sort" id="gg-branches-sort" title={sortDir === 1 ? 'Sorted A to Z — click for Z to A' : 'Sorted Z to A — click for A to Z'}
          onClick={actions ? actions.onSort : undefined}>{sortDir === 1 ? 'A→Z' : 'Z→A'}</button>
      </div>
      <div className="gg-branches-search"><input ref={filterRef} type="text" id="gg-branches-filter" placeholder={`Filter ${tab}…`}
        onInput={ctx ? (e: InputEvent<HTMLInputElement>) => { host.branchesFilter = e.currentTarget.value; gitGraphNotify(state, 'branches-filter'); } : undefined} /></div>
      <div className="gg-branches-actions">
        <button type="button" data-act="all" onClick={actions ? () => actions.onBulk('all') : undefined}>Select All</button>
        <button type="button" data-act="none" onClick={actions ? () => actions.onBulk('none') : undefined}>Deselect All</button>
        <button type="button" data-act="invert" onClick={actions ? () => actions.onBulk('invert') : undefined}>Invert Selection</button>
      </div>
      <div className="gg-branches-list">
        {sections.map(section => <GitGraphBranchesSection key={section.path} section={section} tab={tab} multi={multi} actions={actions} draw={draw} filter={filter} />)}
      </div>
    </>
  );
}

/** What the dropdown's controls do (the listeners the dropdown had): each picks, sorts or switches and reads the History again or opens the dropdown again. */
function gitGraphBranchesMenuActions(project: GgProject, state: GgState, body: GgBody, anchor: HTMLElement, tab: string, sortDir: number, sections: GgBranchesSection[]) {
  const host = state as GgMenuHost;
  const selKey = tab === 'tags' ? 'tagSelection' : 'branchSelection';
  const multi = sections.length > 1;
  const currentOf = (section: GgBranchesSection): Set<string> => {
    const selection = section.view[selKey] || 'all';
    return selection === 'all' ? new Set(section.names) : new Set(selection);
  };
  // One repository: as it always was. Several: each section's own selection.
  const commit = (changes: { section: GgBranchesSection; next: 'all' | string[] }[]) => {
    if (multi) { void gitGraphCommitSelections(project, state, body, tab as 'tags' | 'branches', changes.map(({ section, next }) => ({ path: section.path, next }))); return; }
    const { next } = changes[0];
    state[selKey] = next;
    gitGraphSaveUiPrefs(project.id, state);
    if (selKey === 'branchSelection') void pageDeps.gitGraphPatchRepoConfig(project, state, { branchDropdownSelection: next });
    void gitGraphLoadGraph(project, state, body, { reset: true });
  };
  return {
    onTab: (next: string) => { host.branchesMenuTab = next; host.branchesFilter = ''; gitGraphOpenBranchesMenu(project, state, body, anchor); },
    // Show Remote applies to every repository shown: the primary's config and
    // the others', then everything is read again.
    onShowRemote: (checked: boolean) => {
      state.showRemoteBranches = checked;
      gitGraphSaveUiPrefs(project.id, state);
      void pageDeps.gitGraphPatchRepoConfig(project, state, { showRemoteBranches: checked });
      for (const section of sections) {
        if (section.path !== state.selectedRepo) void pageDeps.gitGraphPatchRepoConfigFor(project, state, section.path, { showRemoteBranches: checked });
      }
      void gitGraphLoadGraph(project, state, body, { reset: true });
    },
    onSort: () => {
      state.refSort = sortDir === 1 ? 'desc' : 'asc';
      gitGraphSaveUiPrefs(project.id, state);
      gitGraphOpenBranchesMenu(project, state, body, anchor);
    },
    onBulk: (act: string) => {
      commit(sections.map((section) => {
        if (act === 'all') return { section, next: 'all' as const };
        if (act === 'none') return { section, next: [] as string[] };
        const current = currentOf(section);
        return { section, next: section.names.filter(name => !current.has(name)) };
      }));
    },
    onSection: (section: GgBranchesSection, act: string) => { commit([{ section, next: act === 'all' ? 'all' : [] }]); },
    onTick: (tickSection: GgBranchesSection, name: string, checked: boolean) => {
      const section = multi ? sections.find(sec => sec.path === tickSection.path) : sections[0];
      if (!section) return;
      const current = currentOf(section);
      if (checked) current.add(name); else current.delete(name);
      commit([{ section, next: [...current] }]);
    },
  };
}

export function gitGraphOpenBranchesMenu(project: GgProject, state: GgState, body: GgBody, anchor: HTMLElement): void {
  const host = state as GgMenuHost;
  const menu = body.querySelector<HTMLElement>('#gg-branches-menu');
  if (!menu) return;
  if (host.branchesMenuCleanup) host.branchesMenuCleanup();
  host.branchesMenuOpen = true;
  const tab = host.branchesMenuTab === 'tags' ? 'tags' : 'branches';
  const sortDir = state.refSort === 'desc' ? -1 : 1;
  const sections = gitGraphBranchesSections(project, state, tab, sortDir);
  const multi = sections.length > 1;
  // Show Remote lives here, in the row of the tabs before the sort button.
  gitGraphDraw(menu, <GitGraphBranchesMenu state={state} tab={tab} sortDir={sortDir} sections={sections} multi={multi} anchor={anchor} />, { keep: true, ctx: { project, state, body } });
  // Fixed to the button so it floats above the graph instead of sitting in the page flow.
  const rect = anchor.getBoundingClientRect();
  gitGraphShowBranchesMenu(state, {
    display: 'block',
    top: `${rect.bottom + 4}px`,
    left: `${rect.left}px`,
    maxHeight: `${Math.max(200, window.innerHeight - rect.bottom - 24)}px`,
    draw: gitGraphDrawCount(body),
  });
  const dismiss = (e: Event) => {
    if (e.type === 'keydown' ? (e as KeyboardEvent).key !== 'Escape' : (menu.contains(e.target as Node) || anchor.contains(e.target as Node))) return;
    gitGraphCloseBranchesMenu(state);
    gitGraphHideBranchesMenu(state);
  };
  const stopPointer = listenOnBothWindows('document', 'pointerdown', dismiss, { capture: true });
  const stopKey = listenOnBothWindows('document', 'keydown', dismiss, { capture: true });
  host.branchesMenuCleanup = () => {
    stopPointer();
    stopKey();
  };
}

/** A network action (Fetch, Pull) on the primary repository, or on `repoPath` (a Pull beside another repository's branch). */
export function gitGraphRunNetworkAction(project: GgProject, state: GgState, body: GgBody, actionId: string, params: Record<string, unknown>, repoPath: string | null = null): void {
  const repo = (state.repositories || []).find(r => r.path === (repoPath || state.selectedRepo));
  if (!repo) return;
  // The progress events name the folder the action runs in.
  state.progress = { actionId, text: `Running ${actionId}…`, folderPath: repo.path } as GgProgress;
  state.error = '';
  gitGraphPaint(project, state, body);
  gitGraphApi('runGitGraphAction', project.id, repo.path, actionId, params).then((result) => {
    state.progress = null;
    if (!result || !result.ok) {
      // A reload's own `reset` immediately clears state.error, which would
      // otherwise erase the failure it's meant to report before the user
      // ever sees it — only reload (and let that reload's own outcome own
      // the error state) once the action itself actually succeeded.
      state.error = (result && result.error) || `${actionId} failed.`;
      gitGraphPaint(project, state, body);
      return;
    }
    // Only that repository changed (a fetch, a pull): the others are left as they are.
    if (gitGraphIsMulti(state)) void gitGraphReloadSlice(project, state, body, repo.path, { keepScroll: true });
    else void gitGraphLoadGraph(project, state, body, { reset: true });
  });
}

/** The progress bar's content: the text of the running action and its Cancel. */
export function GitGraphProgress({ text, onCancel }: { text: string; onCancel?: () => void }) {
  return (
    <>
      <span className="gg-progress-text">{text}</span>
      <button type="button" className="gg-progress-cancel" onClick={onCancel}>Cancel</button>
    </>
  );
}

/** The bar of the running action, at the top of the tab (drawn with it while state.progress is set). */
export function GitGraphProgressBar({ state }: { state: GgState }) {
  const ctx = useGgDraw();
  // The action's progress text streams in without a draw of the tab (watcher.ts).
  useGitGraphTopic(state, 'progress');
  const progress = state.progress as GgProgress | null | undefined;
  const onCancel = ctx ? () => gitGraphCancelProgress(ctx.project, ctx.state) : undefined;
  return progress ? <div className="gg-progress"><GitGraphProgress text={progress.text} onCancel={onCancel} /></div> : null;
}

/** The progress bar's Cancel: the running action of the folder it runs in. */
export function gitGraphCancelProgress(project: GgProject, state: GgState): void {
  const current = state.progress as GgProgress;
  const path = current.folderPath || state.selectedRepo;
  const repo = (state.repositories || []).find(r => r.path === path);
  if (repo) void gitGraphApi('cancelGitGraphAction', project.id, repo.path, current.actionId);
}

/** The progress bar's Cancel is its component's own (GitGraphProgressBar): nothing to wire after a draw. */
export function gitGraphRenderProgress(_project: GgProject, _state: GgState, _body: GgBody): void { /* React handler */ }
