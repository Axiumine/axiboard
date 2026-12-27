// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Drag a session into the split, from a session's row in a project's drawer (the sidebar) or
// from a pane's header, onto a pane of the split or the session shown alone: the half under
// the pointer is lit (tileDropSide), and the drop puts the session there
// (placeTileDrop, tile-view.ts). Only an open session (a live terminal, not in a
// window of its own) of the same project as the one it is dropped on.
import { present } from '../../../common/present';
import { elementOf } from '../../ui/event-target';
import { appendToPageBody } from '../../ui/overlay-target';
import { listenOnBothWindows } from '../sidebar/owner-document';
import { tileDropRect, tileDropSide } from '../tiles/tile-layout-model';
import type { placeTileDrop, tileDropTargetAt } from '../tiles/tile-view';
import { knownSession, openTabSessions } from './tab-sessions';
import type { Rect, SessionsTabState, TabSession, TerminalEntry } from './sessions-tab-types';

export const SESSION_DRAG_TYPE = 'application/x-axiboard-session';

export interface SessionDrop {
  targetId: string;
  side: string;
  rect: Rect;
}

/** The drag's functions, as the calls between them go. */
interface DragCalls {
  canDropSession(id: string, targetId: string): boolean;
  startSessionDrag(e: DragEvent, id: string | undefined): void;
  sessionDropHint(): HTMLElement;
  hideSessionDropHint(): void;
  sessionDropAt(e: DragEvent): SessionDrop | null;
  isSessionDragOverTerminals(e: DragEvent): boolean;
  endSessionDrag: () => void;
  disarmSessionRowDrag(): void;
}

export interface DragHost {
  readonly state: SessionsTabState;
  /** Read when used: a test replaces one. */
  readonly own: () => DragCalls;
  readonly projectIdOf: (session: TabSession) => string | undefined;
  readonly sessionTitle: (session: TabSession | undefined) => string;
  readonly targetAt: typeof tileDropTargetAt;
  readonly drop: typeof placeTileDrop;
}

/** The entry of a session that can be moved: a live terminal, not in a window of its own. */
function movableEntry(id: string): TerminalEntry | null {
  const entry = openTabSessions().get(id);
  return entry && !entry.closed && !entry.shadow ? entry : null;
}

/** Whether session `id` may be dropped beside `targetId`. */
function canDrop({ projectIdOf }: DragHost, id: string | null | undefined, targetId: string | null | undefined): boolean {
  if (!id || !targetId || id === targetId) return false;
  if (!movableEntry(id)) return false;
  const session = knownSession(id);
  const target = knownSession(targetId);
  if (!session || !target || session.archived) return false;
  const project = projectIdOf(session);
  return !!project && projectIdOf(target) === project;
}

/** A drag starts with session `id` (a drawer's row, a pane's header); nothing starts for one that cannot go anywhere. */
function start({ state, sessionTitle }: DragHost, e: DragEvent, id: string | null | undefined): void {
  const entry = id ? movableEntry(id) : null;
  if (!id || !entry) {
    // A pane's header (a stopped session) has nothing to drag; a row may still reorder its group.
    if (elementOf(e.currentTarget)?.classList.contains('tile-pane-header')) e.preventDefault();
    return;
  }
  state.dragId = id;
  const data = present(e.dataTransfer, 'dataTransfer');
  data.setData(SESSION_DRAG_TYPE, id);
  if (!data.getData('text/plain')) data.setData('text/plain', sessionTitle(knownSession(id)));
  // A drawer's Pinned row also reorders its group: both are moves.
  data.effectAllowed = 'move';
}

/** The drop hint: an empty box the dragover places over the half it would go to (made once). */
function sessionDropHint(): HTMLElement {
  let hint = document.getElementById('session-drop-hint');
  if (!hint) {
    hint = document.createElement('div');
    hint.id = 'session-drop-hint';
    hint.hidden = true;
    // Not an overlay: it stays in this page's body, over the panes.
    appendToPageBody(hint);
  }
  return hint;
}

function hideSessionDropHint(): void {
  const hint = document.getElementById('session-drop-hint');
  if (hint) hint.hidden = true;
}

/** The drop under the pointer: { targetId, side, rect } when this drag may go there, else null. */
function dropAt({ state, own, targetAt }: DragHost, e: DragEvent): SessionDrop | null {
  const id = state.dragId;
  if (!id) return null;
  const target = targetAt(present(elementOf(e.target), 'element under the pointer'));
  if (!target?.rect || !own().canDropSession(id, target.id)) return null;
  const side = tileDropSide(target.rect, { x: e.clientX, y: e.clientY });
  return side ? { targetId: target.id, side, rect: present(tileDropRect(target.rect, side), 'half of the pane') } : null;
}

/** A session's drag over the terminals: theirs to place, never a file for the terminal under it to paste. */
function isOverTerminals({ state }: DragHost, e: DragEvent): boolean {
  const types = e.dataTransfer?.types as (ArrayLike<string> & { includes?: (type: string) => boolean }) | undefined;
  return !!state.dragId && !!types?.includes?.(SESSION_DRAG_TYPE) && !!elementOf(e.target)?.closest('#terminals');
}

function dragOver({ own }: DragHost, state: SessionsTabState, e: DragEvent): void {
  if (!own().isSessionDragOverTerminals(e)) {
    if (state.dragId) own().hideSessionDropHint();
    return;
  }
  e.stopPropagation();
  const drop = own().sessionDropAt(e);
  if (!drop) {
    own().hideSessionDropHint();
    return;
  }
  e.preventDefault();
  present(e.dataTransfer, 'dataTransfer').dropEffect = 'move';
  const hint = own().sessionDropHint();
  Object.assign(hint.style, {
    left: `${drop.rect.x}px`,
    top: `${drop.rect.y}px`,
    width: `${drop.rect.width}px`,
    height: `${drop.rect.height}px`,
  });
  hint.hidden = false;
}

function dropped(host: DragHost, e: DragEvent): void {
  const { own, state } = host;
  if (!own().isSessionDragOverTerminals(e)) {
    // Dropped anywhere else (a drawer's Pinned row reorders on its own): the drag is over.
    if (state.dragId) setTimeout(own().endSessionDrag, 0);
    return;
  }
  e.stopPropagation();
  const drop = own().sessionDropAt(e);
  const id = String(state.dragId); // there is one, or there is no drop
  own().endSessionDrag();
  if (!drop) return;
  e.preventDefault();
  host.drop(drop.targetId, id, drop.side);
}

/**
 * A press on a row of an open session in a project's drawer makes it draggable,
 * for this press only: the press ending (mouseup, or the drag's end) puts it back.
 * A Pinned row is draggable anyway, to reorder its group.
 */
function arm({ state }: DragHost, e: MouseEvent): void {
  if (e.button !== 0) return;
  const target = elementOf(e.target);
  const row = target?.closest<HTMLElement>('#sidebar .pane-session[data-session-id]');
  if (!row || target?.closest('button')) return;
  if (movableEntry(String(row.dataset.sessionId)) && !row.draggable) {
    row.draggable = true;
    state.armedRow = row;
  }
}

function disarm({ state }: DragHost): void {
  const row = state.armedRow;
  state.armedRow = null;
  if (row && !row.dataset.orderGroup) row.draggable = false;
}

/** What starts a drag: a drawer's row or a pane's header. */
export function sessionDragSources(host: DragHost) {
  return {
    canDropSession: (id: string | null | undefined, targetId: string | null | undefined): boolean => canDrop(host, id, targetId),
    startSessionDrag: (e: DragEvent, id: string | null | undefined): void => start(host, e, id),
    armSessionRowDrag: (e: MouseEvent): void => arm(host, e),
    disarmSessionRowDrag: (): void => disarm(host),
    onSessionRowDragStart: (e: DragEvent): void => {
      const row = elementOf(e.target)?.closest<HTMLElement>('#sidebar .pane-session[data-session-id]');
      if (row) host.own().startSessionDrag(e, row.dataset.sessionId);
    },
  };
}

/** The drag over the terminals and where it ends. */
export function sessionDropTargets(host: DragHost) {
  const { own, state } = host;
  return {
    sessionDropHint,
    hideSessionDropHint,
    sessionDropAt: (e: DragEvent): SessionDrop | null => dropAt(host, e),
    isSessionDragOverTerminals: (e: DragEvent): boolean => isOverTerminals(host, e),
    /** dragenter and dragleave over the terminals stop here: a terminal would mark itself as a file drop. */
    onSessionDragPass: (e: DragEvent): void => {
      if (own().isSessionDragOverTerminals(e)) e.stopPropagation();
    },
    onSessionDragOver: (e: DragEvent): void => dragOver(host, state, e),
    onSessionDrop: (e: DragEvent): void => dropped(host, e),
    endSessionDrag: (): void => {
      state.dragId = null;
      own().hideSessionDropHint();
      own().disarmSessionRowDrag();
    },
    /** The pointer left the window during a drag: no half is lit. */
    onSessionDragLeaveWindow: (e: DragEvent): void => {
      if (state.dragId && !e.relatedTarget) own().hideSessionDropHint();
    },
  };
}

/** What the listeners call: the drag's functions by their page names. */
type RowDragPage = Record<'armSessionRowDrag' | 'disarmSessionRowDrag', (e: MouseEvent) => void> & Record<'onSessionRowDragStart' | 'onSessionDragPass' | 'onSessionDragLeaveWindow' | 'onSessionDragOver' | 'onSessionDrop', (e: DragEvent) => void> & { endSessionDrag: () => void };

// The row-drag listeners (on this document and the sidebar window's).
let rowDragStops: Array<() => void> = [];

/** Added once the page is ready, after the sidebar bridge: the rows of a detached sidebar are dragged too. */
export function listenForSessionDrags(page: RowDragPage): void {
  const drag = (type: string, handler: (event: DragEvent) => void, capture = false): (() => void) => listenOnBothWindows('document', type, handler, { capture });
  for (const stop of rowDragStops) stop();
  rowDragStops = [
    drag('mousedown', page.armSessionRowDrag, true),
    drag('mouseup', page.disarmSessionRowDrag, true),
    drag('dragstart', page.onSessionRowDragStart),
    // Before the terminals' own drop handling (files dropped as paths).
    drag('dragenter', page.onSessionDragPass, true),
    drag('dragleave', page.onSessionDragPass, true),
    drag('dragleave', page.onSessionDragLeaveWindow),
    drag('dragover', page.onSessionDragOver, true),
    drag('drop', page.onSessionDrop, true),
    drag('dragend', page.endSessionDrag, true),
  ];
}
