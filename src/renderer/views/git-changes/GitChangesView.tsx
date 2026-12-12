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
import { formatDate } from '../../ui/utils';
import * as DiffModel from '../../../../shared/src/git-diff-model';
import * as ChangeActions from '../../../../shared/src/git-change-actions';
import type { ChangeTarget } from '../../../../shared/src/git-change-actions';
import { GICONS, PICONS, htmlNodes } from './changes-html';
import {
  GIT_SIDES, buildGitChangeTree, gitChangeMeta, gitCodeClass, gitDiffKey, gitDiffNote, gitDiffSide, gitDiffSideLabel, gitEditKey,
  gitRepoName, gitSelectedItem, gitSelectionKey, gitSideCode, gitSideItems, gitSideLists, gitSyncText, gitTreeRows, gitWarnings, pathBasename, gitChangeCode,
} from './changes-model';
import type { DiffEntry, EditSession, GitChange, GitRepo, GitTabState, Item, Side } from './changes-model';
import {
  currentRepo, gitCanCommit, gitCanDiscard, gitCanEdit, gitCanStage, gitChangesViewMode, gitDiscard, gitStageFiles, gitStageLines,
  paintRepositories, prepareChanges, prepareRepository, refreshRepositories, requestDiff, rowMenuItems, setGitChangesViewMode, storeFor, tabState,
} from './changes-store';
import type { GitTabStore, Project } from './changes-store';
import { gitExitEdit, gitSaveEdit, gitStartEdit, gitEditState, gitWatchEdit } from './edit-mode';
import type { GitEditSession } from './edit-mode';
import { listenOnBothWindows } from '../sidebar/owner-document';
import { useIpcEvent } from '../../state/useIpcEvent';
import { gitDiffLines } from '../git-workspace/workspace';
import { pageDeps } from './page-deps';

export { gitChangesRefreshAfterCommit } from './changes-store';

const ico = (html: string): React.ReactNode => htmlNodes(html);
const rowActs = (children: React.ReactNode): React.ReactElement => <span className="git-row-acts">{children}</span>;

function closestAct(event: React.MouseEvent): HTMLElement | null {
  const target = event.target as Element | null;
  return target && target.closest ? target.closest<HTMLElement>('.git-row-act') : null;
}

function fileIcon(name: string, opts?: { dir: boolean; open: boolean }): string {
  return opts ? pageDeps.fileIconHtml(name, opts) : pageDeps.fileIconHtml(name);
}

function openRowMenu(event: React.MouseEvent, store: GitTabStore, repo: GitRepo, side: Side, target: ChangeTarget): void {
  const items = rowMenuItems(store, repo, side, target, { plus: GICONS.plus(14), minus: GICONS.minus(14), discard: GICONS.discard(14) });
  if (!items.length) return;
  event.preventDefault();
  event.stopPropagation();
  pageDeps.showContextMenu(items, { x: event.clientX, y: event.clientY });
}

// --- Rows ---

interface FileRowProps {
  store: GitTabStore;
  repo: GitRepo;
  side: Side;
  change: GitChange;
  selected: boolean;
  tree: boolean;
  depth?: number;
  name?: string;
  listRef: React.RefObject<HTMLDivElement | null>;
}

function FileRow({ store, repo, side, change, selected, tree, depth = 0, name: treeName, listRef }: FileRowProps): React.ReactElement {
  const state = tabState(store.project.id);
  const key = gitSelectionKey(side, change.path);
  const renamed = change.oldPath ? `${change.oldPath} → ${change.path}` : change.path;
  const code = gitSideCode(change, side);
  const codeClass = gitCodeClass(code);
  const name = treeName || pathBasename(change.path) || change.path;
  const dir = change.path.includes('/') ? change.path.slice(0, change.path.lastIndexOf('/')) : '';
  const editing = state.editors.has(gitEditKey(repo, change.path));
  const select = (): void => {
    state.selectedFiles.set(repo.path, key);
    store.staleNote = '';
    requestDiff(store, state, repo, { side, change });
    store.emit();
  };
  const discard = side === 'unstaged' && gitCanDiscard()
    ? <button type="button" className="git-row-act" data-act="discard" title="Discard Changes" aria-label={`Discard changes in ${name}`}>{ico(GICONS.discard(13))}</button> : null;
  const stage = side === 'staged'
    ? <button type="button" className="git-row-act" data-act="unstage" title="Unstage Changes" aria-label={`Unstage ${name}`}>{ico(GICONS.minus(13))}</button>
    : <button type="button" className="git-row-act" data-act="stage" title={side === 'merge' ? 'Stage (Mark as Resolved)' : 'Stage Changes'} aria-label={`Stage ${name}`}>{ico(GICONS.plus(13))}</button>;
  const icon = ico(fileIcon(name));
  const pencil = editing ? <span className="git-file-editing" title="In edit mode">{ico(GICONS.edit(11))}</span> : null;
  const className = `git-file-row${tree ? ' tree' : ''}${selected ? ' selected' : ''}${editing ? ' is-editing' : ''}`;
  return (
    <div
      className={className}
      tabIndex={0}
      role="treeitem"
      data-key={key}
      style={tree ? ({ '--depth': String(depth) } as React.CSSProperties) : undefined}
      title={`${renamed}\n${gitDiffSideLabel(side, change)}`}
      onClick={(event) => {
        const act = closestAct(event);
        if (act) {
          event.stopPropagation();
          if (act.dataset.act === 'discard') void gitDiscard(store, repo, { path: change.path, dir: false });
          else void gitStageFiles(store, repo, [change], act.dataset.act === 'stage', { side, change });
          return;
        }
        select();
      }}
      onContextMenu={(event) => openRowMenu(event, store, repo, side, { path: change.path, dir: false })}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(); return; }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const rows = [...(listRef.current?.querySelectorAll<HTMLElement>('.git-file-row, .git-folder-row') ?? [])];
          const next = rows[rows.indexOf(event.currentTarget) + (event.key === 'ArrowDown' ? 1 : -1)];
          if (next) { next.focus(); if (next.classList.contains('git-file-row')) next.click(); }
        }
      }}
    >
      <span className={`git-file-code ${codeClass}`}>{code}</span>
      {icon}
      <span className="git-file-path mono">{tree ? treeName || change.path : name}</span>
      {pencil}
      {tree ? null : <span className="git-file-dir">{dir}</span>}
      {rowActs(<>{discard}{stage}</>)}
    </div>
  );
}

interface FolderRowProps {
  store: GitTabStore;
  repo: GitRepo;
  side: Side;
  collapsedSet: Set<string>;
  row: { key: string; name: string; depth: number; count: number; collapsed: boolean };
  folderPath: string;
  holdsSelected: boolean;
}

function FolderRow({ store, repo, side, collapsedSet, row, folderPath, holdsSelected }: FolderRowProps): React.ReactElement {
  const state = tabState(store.project.id);
  const name = row.name.split('/').pop() || row.name;
  const iconHtml = fileIcon(name, { dir: true, open: !row.collapsed });
  const target: ChangeTarget = { path: folderPath, dir: true };
  const toggle = (): void => {
    if (collapsedSet.has(row.key)) collapsedSet.delete(row.key); else collapsedSet.add(row.key);
    prepareChanges(store, state, repo, false);
    store.emit();
    // Put keyboard focus back on this row.
    [...store.body.querySelectorAll<HTMLElement>('.git-folder-row')].find(item => item.dataset.key === row.key)?.focus();
  };
  let actions: React.ReactNode = null;
  if (gitCanStage()) {
    const discard = side === 'unstaged' && gitCanDiscard()
      ? <button type="button" className="git-row-act" data-act="discard" title="Discard Changes" aria-label={`Discard changes in ${row.name}`}>{ico(GICONS.discard(13))}</button> : null;
    const stage = side === 'staged'
      ? <button type="button" className="git-row-act" data-act="unstage" title="Unstage Changes" aria-label={`Unstage ${row.name}`}>{ico(GICONS.minus(13))}</button>
      : <button type="button" className="git-row-act" data-act="stage" title={side === 'merge' ? 'Stage (Mark as Resolved)' : 'Stage Changes'} aria-label={`Stage ${row.name}`}>{ico(GICONS.plus(13))}</button>;
    actions = rowActs(<>{discard}{stage}</>);
  }
  return (
    <div
      className={`git-folder-row${holdsSelected ? ' selected' : ''}`}
      tabIndex={0}
      role="treeitem"
      data-key={row.key}
      style={{ '--depth': String(row.depth) } as React.CSSProperties}
      aria-expanded={row.collapsed ? 'false' : 'true'}
      onClick={(event) => {
        const act = closestAct(event);
        if (act) {
          event.stopPropagation();
          if (act.dataset.act === 'discard') { void gitDiscard(store, repo, target); return; }
          const inside = (gitSideLists(repo.changes)[side] || []).filter(change => ChangeActions.inTarget(change.path, target));
          void gitStageFiles(store, repo, inside, act.dataset.act === 'stage');
          return;
        }
        toggle();
      }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle(); }
      }}
      onContextMenu={(event) => openRowMenu(event, store, repo, side, target)}
    >
      <span className="git-folder-chevron">{ico(row.collapsed ? PICONS.chevronRight(11) : PICONS.chevronDown(11))}</span>
      {ico(iconHtml)}
      <span className="git-folder-name mono">{row.name}</span>
      {row.count ? <span className="git-folder-count">{row.count}</span> : null}
      {actions}
    </div>
  );
}

interface GroupRowProps { store: GitTabStore; repo: GitRepo; side: Side; label: string; changes: GitChange[] }

/** A list's heading: its name, how many files, Stage All / Unstage All, and Commit over the staged ones. */
function GroupRow({ store, repo, side, label, changes }: GroupRowProps): React.ReactElement {
  const state = tabState(store.project.id);
  const staging = gitCanStage();
  let stageAll: React.ReactNode = null;
  if (staging && side === 'staged') {
    stageAll = <button type="button" className="git-row-act" data-act="unstage-all" title="Unstage All Changes" aria-label="Unstage All Changes">{ico(GICONS.minus(13))}</button>;
  } else if (staging) {
    stageAll = <button type="button" className="git-row-act" data-act="stage-all" title={side === 'merge' ? 'Stage All Merge Changes' : 'Stage All Changes'} aria-label="Stage All">{ico(GICONS.plus(13))}</button>;
  }
  const commit = staging && side === 'staged' && changes.length && gitCanCommit()
    ? <button type="button" className="git-row-act git-commit-act" data-act="commit" title="Commit Staged Changes" aria-label="Commit Staged Changes">{ico(GICONS.check(12))}<span>Commit</span></button> : null;
  const discardAll = staging && side === 'unstaged' && gitCanDiscard()
    ? <button type="button" className="git-row-act" data-act="discard-all" title="Discard All Changes" aria-label="Discard All Changes">{ico(GICONS.discard(13))}</button> : null;
  return (
    <div
      className="git-file-group"
      onClick={(event) => {
        const act = closestAct(event);
        if (!act) return;
        if (act.dataset.act === 'discard-all') { void gitDiscard(store, repo, null); return; }
        if (act.dataset.act === 'commit') {
          if (!state.busy) pageDeps.openCommitDialog({ projectId: store.project.id, repoPath: repo.path });
          return;
        }
        void gitStageFiles(store, repo, changes, act.dataset.act === 'stage-all');
      }}
    >
      <span className="git-file-group-label">{label}</span>
      <span className="git-file-group-count">{changes.length}</span>
      {rowActs(<>{discardAll}{commit}{stageAll}</>)}
    </div>
  );
}

// --- The diff pane ---

/** Save is on with unsaved text, and says so while it saves. */
function SaveEditButton({ store, repo, item, session }: { store: GitTabStore; repo: GitRepo; item: Item; session: GitEditSession }): React.ReactElement {
  const watch = useCallback((listener: () => void) => gitWatchEdit(session, listener), [session]);
  const read = (): ReturnType<typeof gitEditState> => gitEditState(session);
  const state = useSyncExternalStore(watch, read, read);
  return (
    <button type="button" className="ws-ghost ws-ghost--sm git-edit-save" title="Save to disk (⌘S)" disabled={state !== 'dirty'}
      onClick={() => { void gitSaveEdit(store, repo, item, session); }}>{state === 'saving' ? 'Saving…' : 'Save'}</button>
  );
}

function DiffHead({ store, repo, item, cached, pickable, picked, edit }: {
  store: GitTabStore; repo: GitRepo; item: Item; cached: DiffEntry | null; pickable: boolean; picked: Set<number>; edit: EditSession | null;
}): React.ReactElement {
  const state = tabState(store.project.id);
  const { side, change } = item;
  const renamed = change.oldPath ? `${change.oldPath} → ${change.path}` : change.path;
  const verb = side === 'staged' ? 'Unstage' : 'Stage';
  let actions: React.ReactNode = null;
  if (edit) {
    actions = (
      <span className="git-diff-actions">
        <button type="button" className="ws-ghost ws-ghost--sm git-edit-exit" title="Back to the diff; what is not saved is dropped"
          onClick={() => { void gitExitEdit(store, repo, item); }}>Exit Edit Mode</button>
        <SaveEditButton store={store} repo={repo} item={item} session={edit as GitEditSession} />
      </span>
    );
  } else if (gitCanStage()) {
    const fileLabel = side === 'merge' ? 'Mark as Resolved' : `${verb} File`;
    const n = picked.size;
    actions = (
      <span className="git-diff-actions">
        {pickable && cached ? (
          <>
            <button type="button" className="ws-ghost ws-ghost--sm git-pick-clear" hidden={n === 0}
              onClick={() => { picked.clear(); store.emit(); }}>Clear</button>
            <button type="button" className="ws-ghost ws-ghost--sm git-pick-act" disabled={n === 0}
              onClick={() => { void gitStageLines(store, repo, item, cached, [...picked]); }}>
              {n ? `${verb} ${n} Selected Line${n === 1 ? '' : 's'}` : `${verb} Selected Lines`}
            </button>
          </>
        ) : null}
        {gitCanEdit(change) ? (
          <button type="button" className="ws-ghost ws-ghost--sm git-edit-act" title="Edit the file here, with what differs from its staged copy marked"
            onClick={() => { void gitStartEdit(store, repo, item); }}>{ico(GICONS.edit(12))}<span>Edit</span></button>
        ) : null}
        <button type="button" className="ws-ghost ws-ghost--sm git-file-act"
          onClick={() => { void gitStageFiles(store, repo, [change], side !== 'staged', item); }}>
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

function Hunks({ store, repo, item, cached, picked }: { store: GitTabStore; repo: GitRepo; item: Item; cached: DiffEntry; picked: Set<number> }): React.ReactElement {
  const parsed = cached.parsed as DiffModel.ParsedDiff;
  const verb = item.side === 'staged' ? 'Unstage' : 'Stage';
  return (
    <div className="git-hunks">
      {parsed.hunks.map((hunk, h) => (
        <div className="git-hunk" data-hunk={h} key={h}>
          <div className="git-hunk-head">
            <span className="git-hunk-range mono">{`@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@`}</span>
            <span className="git-hunk-section mono">{hunk.section}</span>
            <button type="button" className="ws-ghost ws-ghost--sm git-hunk-act" data-hunk={h}
              onClick={() => { void gitStageLines(store, repo, item, cached, DiffModel.changedLineIndices(parsed, h)); }}>{verb} Hunk</button>
          </div>
          {hunk.lines.map((line) => {
            if (line.kind === 'eof') {
              return (
                <div className="git-dl eof" key={line.index}>
                  <span className="git-dl-gutter" />
                  <span className="git-dl-text">{line.text.replace(/^\\ ?/, '')}</span>
                </div>
              );
            }
            const changed = line.kind === 'add' || line.kind === 'remove';
            const sign = line.kind === 'add' ? '+' : line.kind === 'remove' ? '−' : ' ';
            const on = changed && picked.has(line.index);
            return (
              <div className={`git-dl ${line.kind}${on ? ' picked' : ''}`} data-index={changed ? line.index : undefined} key={line.index}>
                <span className="git-dl-gutter" title={changed ? `Click or drag to pick lines to ${verb.toLowerCase()}; Shift+click picks a range` : undefined}>
                  <span className="git-dl-num">{line.oldLine ?? ''}</span>
                  <span className="git-dl-num">{line.newLine ?? ''}</span>
                  <span className="git-dl-sign">{sign}</span>
                </span>
                <span className="git-dl-text">{line.text ? line.text : ' '}</span>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** The changed lines of the diff that the text selected with the mouse touches, in `pane`. */
function linesInTextSelection(pane: HTMLElement): number[] {
  const selection = pane.ownerDocument.getSelection?.();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return [];
  const range = selection.getRangeAt(0);
  const lines: number[] = [];
  for (const line of pane.querySelectorAll<HTMLElement>('.git-dl[data-index]')) {
    if (range.intersectsNode(line)) lines.push(Number(line.dataset.index));
  }
  return lines;
}

interface DiffMenuItem { label?: string; icon?: string; sep?: boolean; onClick?: () => void }

/**
 * The right-click menu of a diff that can be staged in parts: Stage (or
 * Unstage) Selection, which is the lines picked in the gutter, else the lines
 * the text selected with the mouse touches, else the changed line under the
 * pointer; the hunk under the pointer; and Clear Selection while lines are picked.
 */
export function diffMenuItems(store: GitTabStore, repo: GitRepo, item: Item, cached: DiffEntry, picked: Set<number>, pane: HTMLElement, target: Element | null): DiffMenuItem[] {
  const parsed = cached.parsed as DiffModel.ParsedDiff;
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
    items.push({ label: `${verb} Selection${count}`, icon, onClick: () => { void gitStageLines(store, repo, item, cached, lines); } });
  }
  if (hunk) {
    const hunkLines = DiffModel.changedLineIndices(parsed, Number(hunk.dataset.hunk));
    if (hunkLines.length) items.push({ label: `${verb} Hunk`, icon, onClick: () => { void gitStageLines(store, repo, item, cached, hunkLines); } });
  }
  if (picked.size) {
    if (items.length) items.push({ sep: true });
    items.push({ label: 'Clear Selection', onClick: () => { picked.clear(); store.emit(); } });
  }
  return items;
}

function DiffPane({ store, repo, item }: { store: GitTabStore; repo: GitRepo; item: Item | null }): React.ReactElement {
  const state = tabState(store.project.id);
  if (!item) {
    return <div className="git-diff-pane" id="git-diff-pane"><div className="git-diff-empty">Select a changed file to view its diff.</div></div>;
  }
  const { side, change } = item;
  const pane = (children: React.ReactNode, handlers: React.HTMLAttributes<HTMLDivElement> = {}): React.ReactElement => (
    <div className="git-diff-pane" id="git-diff-pane" data-path={change.path} {...handlers}>{children}</div>
  );
  const editing = state.editors.get(gitEditKey(repo, change.path)) ?? null;
  if (editing) {
    const note = ChangeActions.editNote(change);
    return pane(
      <>
        <DiffHead store={store} repo={repo} item={item} cached={null} pickable={false} picked={new Set()} edit={editing} />
        <div className="git-diff-note">{note}</div>
        <div
          className="git-edit-slot"
          key={gitEditKey(repo, change.path)}
          ref={(slot) => {
            if (!slot || slot.contains(editing.host)) return;
            slot.appendChild(editing.host);
            (editing.view as { requestMeasure?: () => void }).requestMeasure?.();
          }}
        />
      </>,
    );
  }
  const key = gitDiffKey(repo, side, change.path);
  const cached = state.diffs.get(key);
  const stale = store.staleNote ? <div className="git-diff-note is-warning">{store.staleNote}</div> : null;
  if (!cached) return pane(<>{stale}<div className="git-diff-empty">Loading diff…</div></>);
  if (cached.error) return pane(<>{stale}<div className="git-diff-empty">{cached.error}</div></>);
  const parsed = cached.parsed as DiffModel.ParsedDiff;
  const pickable = DiffModel.canPickLines(parsed) && !cached.truncated;
  // Picked lines belong to one exact diff; a new one starts with none.
  let entry = state.picked.get(key);
  if (!entry || entry.diffId !== cached.diffId) {
    entry = { diffId: cached.diffId, lines: new Set() };
    state.picked.set(key, entry);
  }
  const picked = entry.lines;
  const note = gitDiffNote(parsed);
  let content: React.ReactNode;
  if (!cached.diff) content = <div className="git-diff-empty">No textual diff is available.</div>;
  else if (pickable) content = <Hunks store={store} repo={repo} item={item} cached={cached} picked={picked} />;
  else content = <pre className="git-diff" dangerouslySetInnerHTML={{ __html: gitDiffLines(cached.diff) }} />;

  const between = (a: number, b: number): number[] => {
    const [lo, hi] = a < b ? [a, b] : [b, a];
    return DiffModel.changedLineIndices(parsed).filter(i => i >= lo && i <= hi);
  };
  const handlers: React.HTMLAttributes<HTMLDivElement> = {};
  if (gitCanStage() && pickable) {
    handlers.onContextMenu = (event) => {
      const items = diffMenuItems(store, repo, item, cached, picked, event.currentTarget, event.target as Element);
      if (!items.length) return;
      event.preventDefault();
      event.stopPropagation();
      pageDeps.showContextMenu(items, { x: event.clientX, y: event.clientY });
    };
    handlers.onMouseDown = (event) => {
      const gutter = (event.target as Element).closest('.git-dl-gutter');
      const line = gutter?.closest<HTMLElement>('.git-dl[data-index]');
      if (!line || event.button !== 0) return;
      event.preventDefault();
      const index = Number(line.dataset.index);
      if (event.shiftKey && state.pickAnchor?.key === key) {
        for (const i of between(state.pickAnchor.index, index)) picked.add(i);
        store.emit();
        return;
      }
      const on = !picked.has(index);
      store.drag = { anchor: index, on, base: new Set(picked) };
      state.pickAnchor = { key, index };
      if (on) picked.add(index); else picked.delete(index);
      store.emit();
      const stop = (): void => { store.drag = null; stopListening(); };
      const stopListening = listenOnBothWindows('document', 'mouseup', stop);
    };
    handlers.onMouseOver = (event) => {
      const drag = store.drag;
      if (!drag) return;
      const line = (event.target as Element).closest<HTMLElement>('.git-dl[data-index]');
      if (!line) return;
      const range = new Set(between(drag.anchor, Number(line.dataset.index)));
      picked.clear();
      for (const i of drag.base) picked.add(i);
      for (const i of range) { if (drag.on) picked.add(i); else picked.delete(i); }
      store.emit();
    };
  }
  return pane(
    <>
      {stale}
      <DiffHead store={store} repo={repo} item={item} cached={cached} pickable={pickable} picked={picked} edit={null} />
      {note ? <div className="git-diff-note">{note}{cached.truncated ? ' · too long to stage in parts' : ''}</div> : (cached.truncated ? <div className="git-diff-note">Too long to stage in parts</div> : null)}
      {content}
    </>,
    handlers,
  );
}

// --- The list ---

function ChangesList({ store, repo, selected, listRef }: { store: GitTabStore; repo: GitRepo; selected: Item | null; listRef: React.RefObject<HTMLDivElement | null> }): React.ReactElement {
  const state = tabState(store.project.id);
  const tree = gitChangesViewMode() === 'tree';
  const lists = gitSideLists(repo.changes);
  const collapsedSet = ((): Set<string> => {
    let set = state.collapsedFolders.get(repo.path);
    if (!set) { set = new Set(); state.collapsedFolders.set(repo.path, set); }
    return set;
  })();
  const isSelected = (side: Side, change: GitChange): boolean => !!selected && selected.side === side && selected.change.path === change.path;
  const out: React.ReactNode[] = [];
  for (const { side, label } of GIT_SIDES) {
    const changes = lists[side];
    if (!changes.length) continue;
    out.push(<GroupRow key={`group:${side}`} store={store} repo={repo} side={side} label={label} changes={changes} />);
    if (!tree) {
      for (const change of changes) {
        out.push(<FileRow key={`file:${side}:${change.path}`} store={store} repo={repo} side={side} change={change} selected={isSelected(side, change)} tree={false} listRef={listRef} />);
      }
      continue;
    }
    for (const row of gitTreeRows(buildGitChangeTree(changes), collapsedSet, side)) {
      if (row.kind === 'folder') {
        // A collapsed folder hiding the selected file stands in for it.
        const folderPath = row.key.slice(side.length + 1);
        const holdsSelected = row.collapsed && selected?.side === side && selected.change.path.startsWith(`${folderPath}/`);
        out.push(<FolderRow key={`folder:${row.key}`} store={store} repo={repo} side={side} collapsedSet={collapsedSet} row={row} folderPath={folderPath} holdsSelected={!!holdsSelected} />);
      } else {
        out.push(<FileRow key={`file:${side}:${row.change.path}`} store={store} repo={repo} side={side} change={row.change} selected={isSelected(side, row.change)} tree depth={row.depth} name={row.name} listRef={listRef} />);
      }
    }
  }
  return <div className="git-file-list" id="git-file-list" role="tree" aria-label="Changed files" ref={listRef}>{out}</div>;
}

// --- The tab ---

function RepoHeader({ store, repositories, repo, readOnly }: { store: GitTabStore; repositories: GitRepo[]; repo: GitRepo; readOnly: boolean }): React.ReactElement {
  const state = tabState(store.project.id);
  return (
    <>
      {repositories.length > 1 && !store.fixedRepo ? (
        <div className="git-repo-picker" role="tablist" aria-label="Repositories">
          {repositories.map((item, index) => (
            <button
              type="button"
              key={index}
              className={`git-repo-option ${item.path === repo.path ? 'active' : ''}`}
              data-index={index}
              title={item.path}
              onClick={() => { state.selectedRepo = item.path; paintRepositories(store); }}
            >{gitRepoName(item)}</button>
          ))}
        </div>
      ) : null}
      <div className="git-tab-pathline"><span className="git-tab-path mono">{repo.path}</span>{readOnly ? <span className="git-readonly">Read only</span> : null}</div>
    </>
  );
}

function Overview({ repo }: { repo: GitRepo }): React.ReactElement {
  const latest = repo.commits[0];
  const changed = repo.changes.length;
  const warning = gitWarnings(repo);
  const date = latest ? new Date(latest.date) : null;
  const when = date && !Number.isNaN(date.getTime()) ? formatDate(date) : '';
  return (
    <>
      {warning ? <div className="git-alert">{warning}</div> : null}
      <section className="git-summary">
        <div className="git-summary-top">
          <span className="git-branch">{ico(PICONS.branch(14))}<span>{repo.detached ? (repo.head || 'Detached HEAD') : (repo.branch || 'Unknown branch')}</span></span>
          <span className={`git-clean-state ${changed ? 'changed' : 'clean'}`}>{changed ? `${changed} changed file${changed === 1 ? '' : 's'}` : 'Clean'}</span>
        </div>
        <div className="git-summary-meta">
          <span>{gitSyncText(repo)}</span>
          {repo.stats.insertions || repo.stats.deletions ? (
            <span className="git-stat">
              {repo.stats.insertions ? <span className="git-plus">{`+${repo.stats.insertions}`}</span> : null}
              {repo.stats.insertions && repo.stats.deletions ? ' ' : null}
              {repo.stats.deletions ? <span className="git-minus">{`−${repo.stats.deletions}`}</span> : null}
            </span>
          ) : null}
        </div>
        <div className="git-latest">
          <span className="git-kicker">Latest commit</span>
          {latest ? (
            <>
              <span className="git-latest-subject">{latest.subject}</span>
              <span className="git-latest-meta"><span className="mono">{latest.shortHash}</span>{` · ${latest.author} · ${when}`}</span>
            </>
          ) : <span className="git-empty-inline">No commits yet</span>}
        </div>
      </section>
    </>
  );
}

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
  const listRef = React.useRef<HTMLDivElement | null>(null);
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
            const target = (event.target as Element).closest('[data-kn-act="git-impact"]');
            if (target && changed && pageDeps.knIsAttached(store.project, repo.path)) pageDeps.knOpenImpact(store.project, repo.path, 'uncommitted');
          }}
        >
          {impact}
          {changed ? <ViewToggle store={store} repo={repo} /> : null}
          <RefreshButton store={store} />
          <span className="git-section-meta">{changed ? `${changed} file${changed === 1 ? '' : 's'}` : 'Working tree clean'}</span>
        </span>
      </div>
      {changed ? (
        <div className="git-changes">
          <ChangesList store={store} repo={repo} selected={selected} listRef={listRef} />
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
  if (!repo.git && store.embedded) {
    return <div className="git-empty-state"><div className="git-empty-title">Not a Git repository</div><div>{repo.path}</div></div>;
  }
  if (!repo.git) {
    return (
      <div className="git-tab-shell">
        <RepoHeader store={store} repositories={repositories} repo={repo} readOnly />
        <div className="git-empty-state"><div className="git-empty-title">Not a Git repository</div><div>{repo.path}</div></div>
      </div>
    );
  }
  if (store.embedded) {
    // In the History: the branch, the commits and the repository are already there.
    return <div className="git-tab-shell"><ChangesSection store={store} repo={repo} /></div>;
  }
  return (
    <div className="git-tab-shell">
      <RepoHeader store={store} repositories={repositories} repo={repo} readOnly={!gitCanStage()} />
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
  type InfoResult = { ok?: boolean; error?: string; repositories?: GitRepo[] } | undefined;
  window.api.getProjectGitInfo(project.id).then((raw) => {
    if (request !== state.request) return;
    const result = raw as InfoResult;
    if (!result?.ok) throw new Error(result?.error || 'Could not read Git information.');
    for (const entry of state.diffs.values()) entry.stale = true;
    state.repositories = result.repositories || [];
    if (body.isConnected && store.project.id === project.id) {
      if (store.fixedRepo) state.selectedRepo = store.fixedRepo;
      paintRepositories(store);
    }
  }).catch((err: unknown) => {
    if (request !== state.request) return;
    state.error = (err as Error)?.message || 'Could not read Git information.';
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
