// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lists of the Changes view: a heading for each side, then its files, flat
// or in a tree with its folders. The rows ask the tab for what they need through
// RowActions, so this module imports neither the store nor the page.
import * as React from 'react';
import * as ChangeActions from '../../../../shared/src/git-change-actions';
import type { ChangeTarget } from '../../../../shared/src/git-change-actions';
import { GICONS, PICONS, htmlNodes } from './changes-html';
import { GIT_SIDES, buildGitChangeTree, gitCodeClass, gitEditKey, gitSelectionKey, gitSideCode, gitSideLists, gitTreeRows } from './changes-model';
import type { GitChange, GitRepo, GitTabState, Item, Side, TreeRow } from './changes-model';
import { canDiscardFolder, canDiscardRow, canDiscardTarget, rowParts, sideLabel } from './folder-entry';
import type { RowParts } from './folder-entry';
import { elementOf } from '../../ui/event-target';

/** What the rows ask of the tab. */
export interface RowActions {
  readonly state: GitTabState;
  readonly body: HTMLElement;
  readonly canStage: boolean;
  readonly canDiscard: boolean;
  readonly canCommit: boolean;
  readonly fileIcon: (name: string, opts?: { dir: boolean; open: boolean }) => string;
  readonly select: (side: Side, change: GitChange) => void;
  /** Draw the lists again, as after a folder opened or closed. */
  readonly redraw: () => void;
  readonly stage: (changes: GitChange[], stage: boolean, item?: Item) => void;
  readonly discard: (target: ChangeTarget | null) => void;
  readonly commit: () => void;
  readonly menu: (event: React.MouseEvent, side: Side, target: ChangeTarget) => void;
}

function closestAct(event: React.MouseEvent): HTMLElement | null {
  // React hands a click on a text node over as a click on the element around it.
  return elementOf(event.target)?.closest<HTMLElement>('.git-row-act') ?? null;
}

function RowActs({ children }: Readonly<{ children: React.ReactNode }>): React.ReactElement {
  return <span className="git-row-acts">{children}</span>;
}

function DiscardButton({ name }: Readonly<{ name: string }>): React.ReactElement {
  return (
    <button type="button" className="git-row-act" data-act="discard" title="Discard Changes" aria-label={`Discard changes in ${name}`}>
      {htmlNodes(GICONS.discard(13))}
    </button>
  );
}

function StageButton({ side, name }: Readonly<{ side: Side; name: string }>): React.ReactElement {
  if (side === 'staged') {
    return (
      <button type="button" className="git-row-act" data-act="unstage" title="Unstage Changes" aria-label={`Unstage ${name}`}>
        {htmlNodes(GICONS.minus(13))}
      </button>
    );
  }
  const title = side === 'merge' ? 'Stage (Mark as Resolved)' : 'Stage Changes';
  return (
    <button type="button" className="git-row-act" data-act="stage" title={title} aria-label={`Stage ${name}`}>
      {htmlNodes(GICONS.plus(13))}
    </button>
  );
}

// --- A file's row ---

/** Enter and Space pick the row, the arrows move to the next one. */
function onFileKey(event: React.KeyboardEvent<HTMLElement>, body: HTMLElement, select: () => void): void {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    select();
    return;
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  const rows = [...body.querySelectorAll<HTMLElement>('.git-file-row, .git-folder-row')];
  const at = rows.indexOf(event.currentTarget) + (event.key === 'ArrowDown' ? 1 : -1);
  const next = rows.find((_row, index) => index === at);
  if (!next) return;
  next.focus();
  if (next.classList.contains('git-file-row')) next.click();
}

/** A click on the row: its Discard or Stage button, else the row is picked. */
function onFileClick(event: React.MouseEvent, actions: RowActions, item: Item): void {
  const act = closestAct(event);
  if (!act) {
    actions.select(item.side, item.change);
    return;
  }
  event.stopPropagation();
  if (act.dataset.act === 'discard') actions.discard({ path: item.change.path, dir: false });
  else actions.stage([item.change], act.dataset.act === 'stage', item);
}

function fileRowClass(tree: boolean, selected: boolean, editing: boolean): string {
  return `git-file-row${tree ? ' tree' : ''}${selected ? ' selected' : ''}${editing ? ' is-editing' : ''}`;
}

/** The icon, the name, the pencil of a file in edit mode, and the folder beside the name. */
function FileNames({ parts, tree, editing, icon }: Readonly<{ parts: RowParts; tree: boolean; editing: boolean; icon: string }>): React.ReactElement {
  const { folder, name, shown, dir } = parts;
  return (
    <>
      {htmlNodes(icon)}
      <span className="git-file-path mono">{tree ? shown : name}</span>
      {editing ? (
        <span className="git-file-editing" title="In edit mode">
          {htmlNodes(GICONS.edit(11))}
        </span>
      ) : null}
      {tree && !folder ? null : <span className="git-file-dir">{dir}</span>}
    </>
  );
}

interface FileRowProps {
  actions: RowActions;
  repo: GitRepo;
  side: Side;
  change: GitChange;
  selected: boolean;
  tree: boolean;
  depth?: number;
  name?: string;
}

function FileRow({ actions, repo, side, change, selected, tree, depth = 0, name: treeName }: Readonly<FileRowProps>): React.ReactElement {
  const key = gitSelectionKey(side, change.path);
  const code = gitSideCode(change, side);
  const parts = rowParts(change, sideLabel(repo, side, change), treeName);
  const editing = actions.state.editors.has(gitEditKey(repo, change.path));
  const discardable = side === 'unstaged' && actions.canDiscard && canDiscardRow(repo, change.path);
  const icon = parts.folder ? actions.fileIcon(parts.folder, { dir: true, open: false }) : actions.fileIcon(parts.name);
  return (
    <div
      className={fileRowClass(tree, selected, editing)}
      tabIndex={0}
      role="treeitem"
      data-key={key}
      style={tree ? { '--depth': String(depth) } : undefined}
      title={parts.title}
      onClick={(event) => onFileClick(event, actions, { side, change })}
      onContextMenu={(event) => actions.menu(event, side, { path: change.path, dir: false })}
      onKeyDown={(event) => onFileKey(event, actions.body, () => actions.select(side, change))}
    >
      <span className={`git-file-code ${gitCodeClass(code)}`}>{code}</span>
      <FileNames parts={parts} tree={tree} editing={editing} icon={icon} />
      {repo.base ? null : (
        <RowActs>
          {discardable ? <DiscardButton name={parts.name} /> : null}
          <StageButton side={side} name={parts.name} />
        </RowActs>
      )}
    </div>
  );
}

// --- A folder's row ---

interface FolderRowProps {
  actions: RowActions;
  repo: GitRepo;
  side: Side;
  collapsedSet: Set<string>;
  row: { key: string; name: string; depth: number; count: number; collapsed: boolean };
  folderPath: string;
  holdsSelected: boolean;
}

/** Open or close a folder, and put keyboard focus back on its row. */
function toggleFolder(actions: RowActions, collapsedSet: Set<string>, key: string): void {
  if (collapsedSet.has(key)) collapsedSet.delete(key);
  else collapsedSet.add(key);
  actions.redraw();
  [...actions.body.querySelectorAll<HTMLElement>('.git-folder-row')].find((item) => item.dataset.key === key)?.focus();
}

/** A click on the row: its Discard or Stage button, about all that is inside, else the folder opens or closes. */
function onFolderClick(event: React.MouseEvent, props: Readonly<FolderRowProps>): void {
  const { actions, repo, side, collapsedSet, row, folderPath } = props;
  const act = closestAct(event);
  if (!act) {
    toggleFolder(actions, collapsedSet, row.key);
    return;
  }
  event.stopPropagation();
  const target: ChangeTarget = { path: folderPath, dir: true };
  if (act.dataset.act === 'discard') {
    actions.discard(target);
    return;
  }
  const inside = gitSideLists(repo.changes)[side].filter((change) => ChangeActions.inTarget(change.path, target));
  actions.stage(inside, act.dataset.act === 'stage');
}

function FolderRow(props: Readonly<FolderRowProps>): React.ReactElement {
  const { actions, repo, side, collapsedSet, row, folderPath, holdsSelected } = props;
  const name = row.name.slice(row.name.lastIndexOf('/') + 1);
  const iconHtml = actions.fileIcon(name, { dir: true, open: !row.collapsed });
  const target: ChangeTarget = { path: folderPath, dir: true };
  return (
    <div
      className={`git-folder-row${holdsSelected ? ' selected' : ''}`}
      tabIndex={0}
      role="treeitem"
      data-key={row.key}
      style={{ '--depth': String(row.depth) }}
      aria-expanded={row.collapsed ? 'false' : 'true'}
      onClick={(event) => onFolderClick(event, props)}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          toggleFolder(actions, collapsedSet, row.key);
        }
      }}
      onContextMenu={(event) => actions.menu(event, side, target)}
    >
      <span className="git-folder-chevron">{htmlNodes(row.collapsed ? PICONS.chevronRight(11) : PICONS.chevronDown(11))}</span>
      {htmlNodes(iconHtml)}
      <span className="git-folder-name mono">{row.name}</span>
      <span className="git-folder-count">{row.count}</span>
      {actions.canStage ? (
        <RowActs>
          {canDiscardFolder(repo, side, actions.canDiscard, target) ? <DiscardButton name={row.name} /> : null}
          <StageButton side={side} name={row.name} />
        </RowActs>
      ) : null}
    </div>
  );
}

// --- A list's heading ---

interface GroupRowProps {
  actions: RowActions;
  repo: GitRepo;
  side: Side;
  label: string;
  changes: GitChange[];
}

function StageAllButton({ side }: Readonly<{ side: Side }>): React.ReactElement {
  if (side === 'staged') {
    return (
      <button type="button" className="git-row-act" data-act="unstage-all" title="Unstage All Changes" aria-label="Unstage All Changes">
        {htmlNodes(GICONS.minus(13))}
      </button>
    );
  }
  const title = side === 'merge' ? 'Stage All Merge Changes' : 'Stage All Changes';
  return (
    <button type="button" className="git-row-act" data-act="stage-all" title={title} aria-label="Stage All">
      {htmlNodes(GICONS.plus(13))}
    </button>
  );
}

function GroupActs({ actions, repo, side, changes }: Readonly<Omit<GroupRowProps, 'label'>>): React.ReactElement {
  const staging = actions.canStage;
  const commit = staging && side === 'staged' && changes.length > 0 && actions.canCommit;
  const discardAll = staging && side === 'unstaged' && actions.canDiscard && canDiscardTarget(repo, null);
  return (
    <RowActs>
      {discardAll ? (
        <button type="button" className="git-row-act" data-act="discard-all" title="Discard All Changes" aria-label="Discard All Changes">
          {htmlNodes(GICONS.discard(13))}
        </button>
      ) : null}
      {commit ? (
        <button type="button" className="git-row-act git-commit-act" data-act="commit" title="Commit Staged Changes" aria-label="Commit Staged Changes">
          {htmlNodes(GICONS.check(12))}
          <span>Commit</span>
        </button>
      ) : null}
      {staging ? <StageAllButton side={side} /> : null}
    </RowActs>
  );
}

/** A list's heading: its name, how many files, Stage All / Unstage All, and Commit over the staged ones. */
function GroupRow({ actions, repo, side, label, changes }: Readonly<GroupRowProps>): React.ReactElement {
  return (
    <div
      className="git-file-group"
      onClick={(event) => {
        const act = closestAct(event);
        if (!act) return;
        if (act.dataset.act === 'discard-all') {
          actions.discard(null);
          return;
        }
        if (act.dataset.act === 'commit') {
          actions.commit();
          return;
        }
        actions.stage(changes, act.dataset.act === 'stage-all');
      }}
    >
      <span className="git-file-group-label">{label}</span>
      <span className="git-file-group-count">{changes.length}</span>
      <GroupActs actions={actions} repo={repo} side={side} changes={changes} />
    </div>
  );
}

// --- The list ---

interface ListProps {
  actions: RowActions;
  repo: GitRepo;
  selected: Item | null;
  tree: boolean;
}
type ListContext = Readonly<ListProps> & { readonly collapsedSet: Set<string> };

function collapsedFoldersOf(state: GitTabState, repoPath: string): Set<string> {
  let set = state.collapsedFolders.get(repoPath);
  if (!set) {
    set = new Set();
    state.collapsedFolders.set(repoPath, set);
  }
  return set;
}

const isSelected = (selected: Item | null, side: Side, change: GitChange): boolean => selected?.side === side && selected.change.path === change.path;

function treeRow(list: ListContext, side: Side, row: TreeRow): React.ReactElement {
  const { actions, repo, selected, collapsedSet } = list;
  if (row.kind !== 'folder') {
    return <FileRow key={`file:${side}:${row.change.path}`} actions={actions} repo={repo} side={side} change={row.change} selected={isSelected(selected, side, row.change)} tree depth={row.depth} name={row.name} />;
  }
  // A collapsed folder hiding the selected file stands in for it.
  const folderPath = row.key.slice(side.length + 1);
  const holdsSelected = row.collapsed && selected?.side === side && selected.change.path.startsWith(`${folderPath}/`);
  return <FolderRow key={`folder:${row.key}`} actions={actions} repo={repo} side={side} collapsedSet={collapsedSet} row={row} folderPath={folderPath} holdsSelected={holdsSelected} />;
}

/** One side of the list: its heading, then its rows. */
function sideRows(list: ListContext, side: Side, label: string, changes: GitChange[]): React.ReactElement[] {
  const { actions, repo, selected, tree, collapsedSet } = list;
  const heading = <GroupRow key={`group:${side}`} actions={actions} repo={repo} side={side} label={label} changes={changes} />;
  if (tree) return [heading, ...gitTreeRows(buildGitChangeTree(changes), collapsedSet, side).map((row) => treeRow(list, side, row))];
  return [heading, ...changes.map((change) => <FileRow key={`file:${side}:${change.path}`} actions={actions} repo={repo} side={side} change={change} selected={isSelected(selected, side, change)} tree={false} />)];
}

export function ChangesList({ actions, repo, selected, tree }: Readonly<ListProps>): React.ReactElement {
  const lists = gitSideLists(repo.changes);
  const list: ListContext = { actions, repo, selected, tree, collapsedSet: collapsedFoldersOf(actions.state, repo.path) };
  const out = GIT_SIDES.flatMap(({ side, label }) => (lists[side].length ? sideRows(list, side, label, lists[side]) : []));
  return (
    <div className="git-file-list" id="git-file-list" role="tree" aria-label="Changed files">
      {out}
    </div>
  );
}
