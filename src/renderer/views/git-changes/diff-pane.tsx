// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The diff pane of the Changes view: its head with what can be done to the file, the editor in edit mode, and the
// diff itself. It imports neither the store nor the page: GitChangesView.tsx hands it
// what it asks of them (DiffActions).
import * as React from 'react';
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import * as DiffModel from '../../../../shared/src/git-diff-model';
import * as ChangeActions from '../../../../shared/src/git-change-actions';
import { GICONS, htmlNodes } from './changes-html';
import { gitDiffKey, gitDiffNote, gitEditKey, gitStagesLines, gitVcsOf } from './changes-model';
import type { DiffEntry, EditSession, GitChange, GitEditSession, GitRepo, GitTabState, Item, Side } from './changes-model';
import type { gitEditState, gitWatchEdit } from './edit-mode';
import { FolderPane, entryNoun, isFolderEntry, sideLabel } from './folder-entry';
import { tellHeadHeight } from './head-height';
import { Hunks } from './diff-lines';
import { present } from '../../../common/present';
import { spanOf, type SideDiffs } from '../diff-comments/anchor';
import { countOf } from '../diff-comments/comment-words';
import { LooseComments } from '../diff-comments/LineComment';
import { useLineComments, type CommentTarget, type LineComments } from '../diff-comments/use-line-comments';
import { splitVcsId } from '../../../../shared/src/vcs-id';

/** The diff on screen of an item, with the lines picked in it. */
export interface ShownDiff {
  item: Item;
  cached: DiffEntry;
  picked: Set<number>;
  /** Whether it can be staged in parts. */
  pickable: boolean;
  /** Null where its lines take no comment. */
  comments: LineComments | null;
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
  /** The menu of a diff whose lines can be staged or commented, and the picking of those that can be staged. */
  handlers: (diff: ShownDiff, key: string) => React.HTMLAttributes<HTMLDivElement>;
  /** Both sides of a file as they were read, and the reading of those that were not. */
  sides: (path: string) => SideDiffs;
  requestSides: (path: string) => void;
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
  repo: GitRepo;
  item: Item;
  /** Null while there is none to show. */
  diff: ShownDiff | null;
}

const verbOf = (side: Side): 'Stage' | 'Unstage' => (side === 'staged' ? 'Unstage' : 'Stage');

function pickedLabel(verb: string, count: number): string {
  if (!count) return `${verb} Selected Lines`;
  const plural = count === 1 ? '' : 's';
  return `${verb} ${count} Selected Line${plural}`;
}

/** The lines picked take a comment too, from the first to the last, which are in one hunk. */
function PickComment({ comments, cached, picked }: Readonly<{ comments: LineComments; cached: DiffEntry; picked: Set<number> }>): React.ReactElement {
  const span = spanOf(present(cached.parsed, 'parsed diff'), [...picked]);
  return (
    <button type="button" className="ws-ghost ws-ghost--sm git-pick-comment" disabled={!span} onClick={() => span && comments.start(span.first, span.last)}>
      {span ? `Comment on ${countOf(span.count, 'Line')}` : 'Comment: pick in one hunk'}
    </button>
  );
}

function PickButtons({ actions, diff: { item, cached, picked, comments } }: Readonly<{ actions: DiffActions; diff: ShownDiff }>): React.ReactElement {
  const n = picked.size;
  return (
    <>
      {n && comments ? <PickComment comments={comments} cached={cached} picked={picked} /> : null}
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

function StageActions({ actions, item, diff }: Readonly<Omit<HeadProps, 'repo'>>): React.ReactElement {
  const { side, change } = item;
  const fileLabel = side === 'merge' ? 'Mark as Resolved' : `${verbOf(side)} ${entryNoun(change.path)}`;
  return (
    <span className="git-diff-actions">
      {diff?.pickable ? <PickButtons actions={actions} diff={diff} /> : null}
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
  const { actions, repo, item } = head;
  const { side, change } = item;
  const renamed = change.oldPath ? `${change.oldPath} → ${change.path}` : change.path;
  let buttons: React.ReactNode = null;
  if (edit) buttons = <EditActions actions={actions} item={item} session={edit} />;
  else if (actions.canStage) buttons = <StageActions {...head} />;
  const label = edit ? 'Editing' : sideLabel(repo, side, change);
  return (
    <div className="git-diff-title" ref={tellHeadHeight}>
      <span className="git-diff-file mono" title={renamed}>
        {renamed}
      </span>
      <span className={`git-diff-side ${edit ? 'editing' : side}`}>{label}</span>
      {buttons}
    </div>
  );
}

/** The pane's element: the same one whatever it holds, so that it is never made again. */
function paneDiv({ path, ref }: { path: string; ref: React.Ref<HTMLDivElement> }, children: React.ReactNode, handlers: React.HTMLAttributes<HTMLDivElement> = {}): React.ReactElement {
  return (
    <div className="git-diff-pane" id="git-diff-pane" data-path={path} ref={ref} {...handlers}>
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
      <DiffHead actions={actions} repo={repo} item={item} diff={null} edit={editing} />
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
function unreadBody({ actions, repo }: PaneProps, item: Item, stale: React.ReactElement | null, cached: DiffEntry | undefined): React.ReactElement {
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
  return <FolderPane head={<DiffHead actions={actions} repo={repo} item={item} diff={null} edit={null} />} />;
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

/** `cut`: what a diff that was cut is too long for, or '' for a whole one. */
function DiffNote({ note, cut }: Readonly<{ note: string; cut: string }>): React.ReactElement | null {
  if (!note && !cut) return null;
  const tail = cut ? ` · too long to ${cut}` : '';
  return (
    <div className="git-diff-note">
      {note ? (
        <>
          {note}
          {tail}
        </>
      ) : (
        `Too long to ${cut}`
      )}
    </div>
  );
}

function diffContent(actions: DiffActions, { item, cached, picked, pickable, comments }: ShownDiff, key: string): React.ReactElement {
  if (!cached.diff) return <div className="git-diff-empty">No textual diff is available.</div>;
  // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- gitDiffLines escapes every line of the diff
  if (!pickable && !comments) return <pre className="git-diff" dangerouslySetInnerHTML={{ __html: actions.diffHtml(cached.diff) }} />;
  return <Hunks key={key} parsed={present(cached.parsed, 'parsed diff')} verb={pickable ? verbOf(item.side) : null} picked={picked} onStage={(lines) => actions.stageLines(item, cached, lines)} comments={comments} />;
}

/** The diff as the comments see it; null when its lines take none, or it is not on screen. */
function commentTarget({ actions, state, repo, item }: PaneProps): CommentTarget | null {
  if (!item || item.side === 'merge' || state.editors.has(gitEditKey(repo, item.change.path))) return null;
  const { path, oldPath } = item.change;
  const parsed = state.diffs.get(gitDiffKey(repo, item.side, path))?.parsed;
  if (!parsed || !DiffModel.canCommentLines(parsed)) return null;
  return { repo: repo.path, path, from: oldPath ?? undefined, where: repo.base ? 'branch' : item.side, parsed, sides: actions.sides(path) };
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

/** The comments of the diff on screen; the other side of its file is read too, as a comment must know what is like its lines there. A branch has none. */
function usePaneComments(props: PaneProps, pane: React.RefObject<HTMLDivElement | null>): LineComments | null {
  const { actions, projectId } = props;
  const target = commentTarget(props);
  const comments = useLineComments(splitVcsId(projectId).projectId, target, pane);
  useEffect(() => {
    if (target && target.where !== 'branch') actions.requestSides(target.path);
  });
  return comments;
}

const cutOf = (repo: GitRepo): string => (repo.base ? 'show in full' : 'stage in parts');

/** The diff of a file as it was read: its head, its notes, the comments whose lines are gone, and its lines. */
function readBody({ actions, projectId, state, repo }: PaneProps, item: Item, { key, cached, stale, comments }: { key: string; cached: DiffEntry; stale: React.ReactElement | null; comments: LineComments | null }) {
  const parsed = present(cached.parsed, 'parsed diff');
  const pickable = !repo.base && gitStagesLines(projectId) && DiffModel.canPickLines(parsed) && !cached.truncated;
  const diff: ShownDiff = { item, cached, picked: pickedOf(state, key, cached.diffId), pickable, comments };
  const body = (
    <>
      {stale}
      <DiffHead actions={actions} repo={repo} item={item} diff={diff} edit={null} />
      <DiffNote note={gitDiffNote(parsed)} cut={cached.truncated ? cutOf(repo) : ''} />
      {comments ? <LooseComments comments={comments} /> : null}
      {diffContent(actions, diff, key)}
    </>
  );
  return { body, handlers: comments || (actions.canStage && pickable) ? actions.handlers(diff, key) : {} };
}

export function DiffPane(props: Readonly<PaneProps>): React.ReactElement {
  const { actions, projectId, state, repo, item, staleText } = props;
  const pane = useRef<HTMLDivElement>(null);
  const comments = usePaneComments(props, pane);
  if (!item) {
    return (
      <div className="git-diff-pane" id="git-diff-pane" ref={pane}>
        <div className="git-diff-empty">Select a changed file to view its diff.</div>
      </div>
    );
  }
  const { side, change } = item;
  const editing = state.editors.get(gitEditKey(repo, change.path)) ?? null;
  const at = { path: change.path, ref: pane };
  if (editing) return paneDiv(at, editBody({ actions, projectId, repo, item, editing }));
  const key = gitDiffKey(repo, side, change.path);
  const cached = state.diffs.get(key);
  const stale = staleNote(staleText);
  if (!cached || cached.error) return paneDiv(at, unreadBody(props, item, stale, cached));
  const { body, handlers } = readBody(props, item, { key, cached, stale, comments });
  return paneDiv(at, body, handlers);
}
