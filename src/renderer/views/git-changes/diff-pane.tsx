// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The diff pane of the Changes view: its head with what can be done to the file, the editor in edit mode, and the
// diff itself. It imports neither the store nor the page, which are in import cycles: GitChangesView.tsx hands it
// what it asks of them (DiffActions).
import * as React from 'react';
import { useCallback, useSyncExternalStore } from 'react';
import * as DiffModel from '../../../../shared/src/git-diff-model';
import * as ChangeActions from '../../../../shared/src/git-change-actions';
import { GICONS, htmlNodes } from './changes-html';
import { gitDiffKey, gitDiffNote, gitDiffSideLabel, gitEditKey, gitStagesLines, gitVcsOf } from './changes-model';
import type { DiffEntry, EditSession, GitChange, GitEditSession, GitRepo, GitTabState, Item, Side } from './changes-model';
import type { gitEditState, gitWatchEdit } from './edit-mode';
import { FolderPane, entryNoun, isFolderEntry } from './folder-entry';
import { Hunks } from './diff-lines';
import { present } from '../../../common/present';

/** The diff on screen of an item, with the lines picked in it. */
interface ShownDiff {
  item: Item;
  cached: DiffEntry;
  picked: Set<number>;
}

/** What the pane asks of the store and of the page. */
export interface DiffActions {
  canStage: boolean;
  canEdit: (change: GitChange) => boolean;
  startEdit: (item: Item) => void;
  exitEdit: (item: Item) => void;
  save: (item: Item, session: GitEditSession) => void;
  watchEdit: typeof gitWatchEdit;
  editState: typeof gitEditState;
  stageFile: (item: Item) => void;
  stageLines: (item: Item, cached: DiffEntry, lines: number[]) => void;
  redraw: () => void;
  /** The markup of a diff that is only read. */
  diffHtml: (diff: unknown) => string;
  /** The menu and the picking of a diff that can be staged in parts. */
  handlers: (diff: ShownDiff, key: string) => React.HTMLAttributes<HTMLDivElement>;
}

const ico = (html: string): React.ReactNode => htmlNodes(html);

/** Save is on with unsaved text, and says so while it saves. */
function SaveEditButton({ actions, item, session }: Readonly<{ actions: DiffActions; item: Item; session: GitEditSession }>): React.ReactElement {
  const { watchEdit, editState } = actions;
  const watch = useCallback((listener: () => void) => watchEdit(session, listener), [watchEdit, session]);
  const read = (): ReturnType<typeof gitEditState> => editState(session);
  const state = useSyncExternalStore(watch, read, read);
  return (
    <button type="button" className="ws-ghost ws-ghost--sm git-edit-save" title="Save to disk (⌘S)" disabled={state !== 'dirty'} onClick={() => actions.save(item, session)}>
      {state === 'saving' ? 'Saving…' : 'Save'}
    </button>
  );
}

function EditActions({ actions, item, session }: Readonly<{ actions: DiffActions; item: Item; session: EditSession }>): React.ReactElement {
  return (
    <span className="git-diff-actions">
      <button type="button" className="ws-ghost ws-ghost--sm git-edit-exit" title="Back to the diff; what is not saved is dropped" onClick={() => actions.exitEdit(item)}>
        Exit Edit Mode
      </button>
      <SaveEditButton actions={actions} item={item} session={session} />
    </span>
  );
}

interface HeadProps {
  actions: DiffActions;
  item: Item;
  cached: DiffEntry | null;
  pickable: boolean;
  picked: Set<number>;
}

const verbOf = (side: Side): 'Stage' | 'Unstage' => (side === 'staged' ? 'Unstage' : 'Stage');

function pickedLabel(verb: string, count: number): string {
  if (!count) return `${verb} Selected Lines`;
  const plural = count === 1 ? '' : 's';
  return `${verb} ${count} Selected Line${plural}`;
}

function PickButtons({ actions, item, cached, picked }: Readonly<Pick<HeadProps, 'actions' | 'item' | 'picked'> & { cached: DiffEntry }>): React.ReactElement {
  const n = picked.size;
  return (
    <>
      <button
        type="button"
        className="ws-ghost ws-ghost--sm git-pick-clear"
        hidden={n === 0}
        onClick={() => {
          picked.clear();
          actions.redraw();
        }}
      >
        Clear
      </button>
      <button type="button" className="ws-ghost ws-ghost--sm git-pick-act" disabled={n === 0} onClick={() => actions.stageLines(item, cached, [...picked])}>
        {pickedLabel(verbOf(item.side), n)}
      </button>
    </>
  );
}

function fileActionIcon(side: Side): string {
  if (side === 'staged') return GICONS.minus(12);
  return side === 'merge' ? GICONS.check(12) : GICONS.plus(12);
}

function StageActions({ actions, item, cached, pickable, picked }: Readonly<HeadProps>): React.ReactElement {
  const { side, change } = item;
  const fileLabel = side === 'merge' ? 'Mark as Resolved' : `${verbOf(side)} ${entryNoun(change.path)}`;
  return (
    <span className="git-diff-actions">
      {pickable && cached ? <PickButtons actions={actions} item={item} cached={cached} picked={picked} /> : null}
      {actions.canEdit(change) ? (
        <button type="button" className="ws-ghost ws-ghost--sm git-edit-act" title="Edit the file here, with what differs from its staged copy marked" onClick={() => actions.startEdit(item)}>
          {ico(GICONS.edit(12))}
          <span>Edit</span>
        </button>
      ) : null}
      <button type="button" className="ws-ghost ws-ghost--sm git-file-act" onClick={() => actions.stageFile(item)}>
        {ico(fileActionIcon(side))}
        <span>{fileLabel}</span>
      </button>
    </span>
  );
}

function DiffHead({ edit, ...head }: Readonly<HeadProps & { edit: EditSession | null }>): React.ReactElement {
  const { actions, item } = head;
  const { side, change } = item;
  const renamed = change.oldPath ? `${change.oldPath} → ${change.path}` : change.path;
  let buttons: React.ReactNode = null;
  if (edit) buttons = <EditActions actions={actions} item={item} session={edit} />;
  else if (actions.canStage) buttons = <StageActions {...head} />;
  const label = edit ? 'Editing' : gitDiffSideLabel(side, change);
  return (
    <div className="git-diff-title">
      <span className="git-diff-file mono" title={renamed}>
        {renamed}
      </span>
      <span className={`git-diff-side ${edit ? 'editing' : side}`}>{label}</span>
      {buttons}
    </div>
  );
}

/** The pane's element: the same one whatever it holds, so that it is never made again. */
function paneDiv(path: string, children: React.ReactNode, handlers: React.HTMLAttributes<HTMLDivElement> = {}): React.ReactElement {
  return (
    <div className="git-diff-pane" id="git-diff-pane" data-path={path} {...handlers}>
      {children}
    </div>
  );
}

interface Editing {
  actions: DiffActions;
  projectId: string;
  repo: GitRepo;
  item: Item;
  editing: EditSession;
}

/** A file in edit mode: its head, what the editor marks, and the editor. */
function editBody({ actions, projectId, repo, item, editing }: Editing): React.ReactElement {
  const note = ChangeActions.editNote(item.change, gitVcsOf(projectId));
  return (
    <>
      <DiffHead actions={actions} item={item} cached={null} pickable={false} picked={new Set()} edit={editing} />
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
const staleNote = (text: string): React.ReactElement | null => (text ? <div className="git-diff-note is-warning">{text}</div> : null);

/** A diff that is not there to show: still loading, or one Git could not give. */
function unreadBody(actions: DiffActions, item: Item, stale: React.ReactElement | null, cached: DiffEntry | undefined): React.ReactElement {
  if (cached)
    return (
      <>
        {stale}
        <div className="git-diff-empty">{cached.error}</div>
      </>
    );
  if (!isFolderEntry(item.change.path))
    return (
      <>
        {stale}
        <div className="git-diff-empty">Loading diff…</div>
      </>
    );
  return <FolderPane head={<DiffHead actions={actions} item={item} cached={null} pickable={false} picked={new Set()} edit={null} />} />;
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
  return (
    <div className="git-diff-note">
      {note ? (
        <>
          {note}
          {tail}
        </>
      ) : (
        'Too long to stage in parts'
      )}
    </div>
  );
}

function diffContent(actions: DiffActions, { item, cached, picked }: ShownDiff, pickable: boolean): React.ReactElement {
  if (!cached.diff) return <div className="git-diff-empty">No textual diff is available.</div>;
  // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- gitDiffLines escapes every line of the diff
  if (!pickable) return <pre className="git-diff" dangerouslySetInnerHTML={{ __html: actions.diffHtml(cached.diff) }} />;
  return <Hunks parsed={present(cached.parsed, 'parsed diff')} verb={verbOf(item.side)} picked={picked} onStage={(lines) => actions.stageLines(item, cached, lines)} />;
}

interface PaneProps {
  actions: DiffActions;
  projectId: string;
  state: GitTabState;
  repo: GitRepo;
  item: Item | null;
  /** What the store says of a file that changed under the view, or nothing. */
  staleText: string;
}

export function DiffPane({ actions, projectId, state, repo, item, staleText }: Readonly<PaneProps>): React.ReactElement {
  if (!item) {
    return (
      <div className="git-diff-pane" id="git-diff-pane">
        <div className="git-diff-empty">Select a changed file to view its diff.</div>
      </div>
    );
  }
  const { side, change } = item;
  const editing = state.editors.get(gitEditKey(repo, change.path)) ?? null;
  if (editing) return paneDiv(change.path, editBody({ actions, projectId, repo, item, editing }));
  const key = gitDiffKey(repo, side, change.path);
  const cached = state.diffs.get(key);
  const stale = staleNote(staleText);
  if (!cached || cached.error) return paneDiv(change.path, unreadBody(actions, item, stale, cached));
  const parsed = present(cached.parsed, 'parsed diff');
  const pickable = gitStagesLines(projectId) && DiffModel.canPickLines(parsed) && !cached.truncated;
  const diff: ShownDiff = { item, cached, picked: pickedOf(state, key, cached.diffId) };
  const content = diffContent(actions, diff, pickable);
  return paneDiv(
    change.path,
    <>
      {stale}
      <DiffHead actions={actions} item={item} cached={cached} pickable={pickable} picked={diff.picked} edit={null} />
      <DiffNote note={gitDiffNote(parsed)} truncated={cached.truncated} />
      {content}
    </>,
    actions.canStage && pickable ? actions.handlers(diff, key) : {},
  );
}
