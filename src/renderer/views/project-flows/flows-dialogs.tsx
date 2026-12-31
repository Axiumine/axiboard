// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project flows' four confirmations (confirmDetachFolder,
// the delete-track dialog, confirmStopWork, confirmMarkDone) in React: the same
// overlay, markup, aria, focus (Cancel first), keys (Escape closes, its event stopped)
// and answers. Each opens in a div appended to the page's body and resolves when it
// closes. The strings they show are built by the caller (flows.ts) from the same
// functions the legacy dialogs called.
import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { mountIsland, unmountIsland } from '../../app/mount';
import { useGlobalEvent } from '../sidebar/owner-document';
import { appendToPageBody } from '../../ui/overlay-target';

/** The overlay, dialog frame and Cancel/confirm buttons all four share. */
function FlowShell(props: Readonly<{ titleId: string; confirmLabel: string; onCancel: () => void; onConfirm: () => void; children: ReactNode }>): ReactElement {
  const { titleId, confirmLabel, onCancel, onConfirm, children } = props;
  const cancelRef = useRef<HTMLButtonElement>(null);
  const latest = useRef(onCancel);
  latest.current = onCancel;
  const focused = useRef(false);

  // Escape, as legacy: a bubbling listener on the document whose event goes no further.
  useGlobalEvent('document', 'keydown', (event) => {
    if ('key' in event && event.key === 'Escape') {
      event.stopPropagation();
      latest.current();
    }
  });

  useLayoutEffect(() => {
    if (focused.current) return;
    focused.current = true;
    cancelRef.current?.focus();
  }, []);

  return (
    <div className="add-project-overlay">
      <div className="add-project-dialog ws-prompt" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        {children}
        <div className="add-project-actions">
          <button ref={cancelRef} className="add-project-cancel-btn" type="button" onClick={onCancel}>
            Cancel
          </button>
          <button className="add-project-add-btn" type="button" onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** dialogListHtml's markup: a short list, capped at `max` lines. */
function DialogList({ lines, max = 8 }: Readonly<{ lines: readonly (string | undefined)[]; max?: number }>): ReactElement {
  const shown = lines.slice(0, max);
  const more = lines.length - shown.length;
  return (
    <div className="np-tree mono done-running-list">
      {shown.map((line, i) => (
        <span key={i} className="np-tree-item">
          {line}
        </span>
      ))}
      {more > 0 ? (
        <span className="np-tree-item">
          <em>{`+ ${more} more`}</em>
        </span>
      ) : null}
    </div>
  );
}

/** Mount `render` in a new div of the body; resolves with what finish() is given first. */
function openFlowDialog<T>(render: (finish: (value: T) => void) => ReactElement): Promise<T> {
  return new Promise<T>((resolve) => {
    const container = document.createElement('div');
    // A classless container: it stays in this page's body, nothing is brought forward.
    appendToPageBody(container);
    let done = false;
    const finish = (value: T): void => {
      if (done) return;
      done = true;
      unmountIsland(container, { sync: true });
      container.remove();
      resolve(value);
    };
    mountIsland(container, render(finish), { sync: true });
  });
}

// --- Detach a folder ---

export interface DetachFolderDialogProps {
  /** "Detach <folder> from <project>?" */
  title: string;
  isWorktree: boolean;
  path: string;
  branch: string | null | undefined;
}

function DetachFolderDialog(props: DetachFolderDialogProps & { onFinish: (value: { removeWorktree: boolean } | null) => void }): ReactElement {
  const { title, isWorktree, path, branch, onFinish } = props;
  const [remove, setRemove] = useState(false);
  return (
    <FlowShell titleId="detach-folder-title" confirmLabel={remove ? 'Detach and delete' : 'Detach'} onCancel={() => onFinish(null)} onConfirm={() => onFinish({ removeWorktree: isWorktree && remove })}>
      <h3 id="detach-folder-title">{title}</h3>
      <div className="add-project-hint">{isWorktree ? 'New sessions of the project stop working in it.' : 'New sessions of the project stop working in it. Nothing on disk changes.'}</div>
      <div className="np-tree mono detach-folder-path">
        <span className="np-tree-item">{path}</span>
      </div>
      {isWorktree ? (
        <>
          <label className="new-project-label">
            <input type="checkbox" className="detach-folder-remove" onChange={(e) => setRemove(e.target.checked)} />
            {' Also delete this checkout'}
          </label>
          <div className="add-project-hint">{branch ? `The branch ${branch} and its commits stay.` : 'Its branch and commits stay.'}</div>
        </>
      ) : null}
    </FlowShell>
  );
}

/** Resolves { removeWorktree } to go ahead, or null. */
export function openDetachFolderDialog(props: DetachFolderDialogProps): Promise<{ removeWorktree: boolean } | null> {
  return openFlowDialog((finish) => <DetachFolderDialog {...props} onFinish={finish} />);
}

// --- Delete a track ---

function DeleteTrackDialog(props: Readonly<{ trackName: string; projectName: string; onFinish: (value: { archiveSessions: boolean } | null) => void }>): ReactElement {
  const { trackName, projectName, onFinish } = props;
  const [archive, setArchive] = useState(false);
  return (
    <FlowShell titleId="delete-track-title" confirmLabel="Delete track" onCancel={() => onFinish(null)} onConfirm={() => onFinish({ archiveSessions: archive })}>
      <h3 id="delete-track-title">{`Delete track ${trackName}?`}</h3>
      <div className="add-project-hint">{`Sessions stay in ${projectName} and retain their former track name.`}</div>
      <label className="new-project-label">
        <input type="checkbox" className="delete-track-archive" onChange={(e) => setArchive(e.target.checked)} />
        {' Also archive all sessions in this track'}
      </label>
      <div className="add-project-hint">If selected, running sessions will stop and raw terminals will close.</div>
    </FlowShell>
  );
}

/** Resolves { archiveSessions } to go ahead, or null. */
export function openDeleteTrackDialog(props: { trackName: string; projectName: string }): Promise<{ archiveSessions: boolean } | null> {
  return openFlowDialog((finish) => <DeleteTrackDialog {...props} onFinish={finish} />);
}

// --- Stop running work ---

export interface StopWorkDialogProps {
  title: string;
  busyNote: string;
  lines: readonly string[];
}

function StopWorkDialog(props: StopWorkDialogProps & { onFinish: (value: boolean) => void }): ReactElement {
  const { title, busyNote, lines, onFinish } = props;
  return (
    <FlowShell titleId="stop-running-title" confirmLabel="Stop all" onCancel={() => onFinish(false)} onConfirm={() => onFinish(true)}>
      <h3 id="stop-running-title">{title}</h3>
      <div className="add-project-hint">{busyNote}</div>
      <DialogList lines={lines} />
    </FlowShell>
  );
}

/** Resolves true to go ahead. */
export function openStopWorkDialog(props: StopWorkDialogProps): Promise<boolean> {
  return openFlowDialog((finish) => <StopWorkDialog {...props} onFinish={finish} />);
}

// --- Mark a project done ---

export interface MarkDoneWorktree {
  path: string;
  branch?: string;
  dirty?: boolean;
}

export interface MarkDoneDialogProps {
  title: string;
  stopLines: readonly string[];
  busyNote: string;
  scheduleNames: readonly (string | undefined)[];
  worktrees: readonly MarkDoneWorktree[];
  /** The worktrees' lines in the list: folder, branch, uncommitted changes. */
  worktreeLines: readonly string[];
  /** The short, readable form of a path. */
  shortPath: (path: string) => string;
}

interface WorktreeChoiceProps {
  worktrees: readonly MarkDoneWorktree[];
  worktreeLines: readonly string[];
  shortPath: MarkDoneDialogProps['shortPath'];
  deleting: boolean;
  onChoose: (deleting: boolean) => void;
}

/** What deleting loses: the worktrees with uncommitted changes, `dirty` of the `n`. */
function dirtyWarning(dirty: number, n: number): string {
  const has = dirty === 1 ? 'has' : 'have';
  const who = dirty === n && n === 1 ? 'It has' : `${dirty} of them ${has}`;
  return `${who} uncommitted changes. Deleting loses them.`;
}

/** The project's worktrees: kept on disk, or deleted with it. */
function WorktreeChoice({ worktrees, worktreeLines, shortPath, deleting, onChoose }: Readonly<WorktreeChoiceProps>): ReactElement {
  const dirty = worktrees.filter((w) => w.dirty);
  const n = worktrees.length;
  const plural = n === 1 ? 'worktree' : 'worktrees';
  return (
    <>
      <label className="new-project-label">{n === 1 ? 'Worktree' : `${n} worktrees`}</label>
      <DialogList lines={worktreeLines} />
      <div className="done-choice" role="radiogroup">
        <label className="done-choice-opt">
          <input type="radio" name="done-wt" value="keep" defaultChecked onChange={() => onChoose(false)} />
          <span>
            <b>Keep on disk</b>
            <span className="done-choice-help">Reopen the project any time and pick up where you left off.</span>
          </span>
        </label>
        <label className="done-choice-opt">
          <input type="radio" name="done-wt" value="delete" onChange={() => onChoose(true)} />
          <span>
            <b>{`Delete the ${plural}`}</b>
            <span className="done-choice-help">{`Removes ${n === 1 ? 'this folder' : 'these folders'}. Branches and their commits stay.`}</span>
            <span className="done-choice-paths mono">
              {worktrees.map((w) => (
                <span key={w.path} title={w.path}>
                  {shortPath(w.path)}
                  {w.dirty ? <em> · uncommitted changes</em> : null}
                </span>
              ))}
            </span>
          </span>
        </label>
      </div>
      {dirty.length ? (
        <div className="done-choice-warn" hidden={!deleting}>
          {dirtyWarning(dirty.length, n)}
        </div>
      ) : null}
    </>
  );
}

function MarkDoneDialog(props: MarkDoneDialogProps & { onFinish: (value: { deleteWorktrees: boolean } | null) => void }): ReactElement {
  const { title, stopLines, busyNote, scheduleNames, worktrees, worktreeLines, shortPath, onFinish } = props;
  const [deleting, setDeleting] = useState(false);
  const n = worktrees.length;
  const plural = n === 1 ? 'worktree' : 'worktrees';
  return (
    <FlowShell titleId="mark-done-title" confirmLabel={deleting ? `Mark as done and delete ${plural}` : 'Mark as done'} onCancel={() => onFinish(null)} onConfirm={() => onFinish({ deleteWorktrees: deleting })}>
      <h3 id="mark-done-title">{title}</h3>
      <div className="add-project-hint">It moves to the Done list. Reopen it any time.</div>
      {stopLines.length ? (
        <>
          <label className="new-project-label">Stops now</label>
          {busyNote ? <div className="add-project-hint">{busyNote}</div> : null}
          <DialogList lines={stopLines} />
        </>
      ) : null}
      {scheduleNames.length ? (
        <>
          <label className="new-project-label">Pauses until reopened</label>
          <DialogList lines={scheduleNames} />
        </>
      ) : null}
      {n ? <WorktreeChoice worktrees={worktrees} worktreeLines={worktreeLines} shortPath={shortPath} deleting={deleting} onChoose={setDeleting} /> : null}
    </FlowShell>
  );
}

/** Resolves { deleteWorktrees } to go ahead, or null. */
export function openMarkDoneDialog(props: MarkDoneDialogProps): Promise<{ deleteWorktrees: boolean } | null> {
  return openFlowDialog((finish) => <MarkDoneDialog {...props} onFinish={finish} />);
}

/** What the flows open their confirmations with (flows.ts); the page's are the React ones above. */
export interface FlowDialogs {
  detachFolder(props: DetachFolderDialogProps): Promise<{ removeWorktree: boolean } | null>;
  deleteTrack(props: { trackName: string; projectName: string }): Promise<{ archiveSessions: boolean } | null>;
  stopWork(props: StopWorkDialogProps): Promise<boolean>;
  markDone(props: MarkDoneDialogProps): Promise<{ deleteWorktrees: boolean } | null>;
}

export const flowDialogs: FlowDialogs = {
  detachFolder: openDetachFolderDialog,
  deleteTrack: openDeleteTrackDialog,
  stopWork: openStopWorkDialog,
  markDone: openMarkDoneDialog,
};
