// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A divider of a tile tree dragged (tile-tree.ts): the press, the moves that resize live, and the end. The drag ends when the
// pointer is let go, when the system cancels it or takes the capture away, when the window loses focus, and when the divider
// itself leaves the tree (a session that exits, a layout that changes): its listeners sit on the divider's element, and one
// that is gone never hears the end, which left every pane unclickable.

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** A divider of the tree: its element, the place of its split in the tree (a, b…), the rect that split shares out and its direction. */
export interface Divider {
  el: HTMLElement;
  path: string[];
  rect: Rect;
  row: boolean;
}

interface DragState {
  divider: Divider;
  pointerId: number;
  box: DOMRect;
  ratio: number | null;
}

/** What the drag asks of the tree. */
export interface DragHost {
  root: HTMLElement;
  /** The divider with this key, while the tree has it. */
  divider(key: string): Divider | undefined;
  /** The split at `path` has this ratio now: the tree draws it, live. */
  resize(path: string[], ratio: number): void;
  /** The divider was let go at this ratio. */
  commit(path: string[], ratio: number): void;
}

/** One drag at a time on the dividers of one tree. */
export class DividerDrag {
  private readonly host: DragHost;
  private drag: DragState | null = null;
  private win: Window = window;

  constructor(host: DragHost) {
    this.host = host;
  }

  private readonly move = (e: PointerEvent): void => {
    if (!this.drag || e.pointerId !== this.drag.pointerId) return;
    const { divider, box } = this.drag;
    const { rect, row } = divider;
    const along = row ? (e.clientX - box.left) / box.width : (e.clientY - box.top) / box.height;
    const ratio = (along * 100 - (row ? rect.x : rect.y)) / (row ? rect.width : rect.height);
    if (!Number.isFinite(ratio)) return;
    this.drag.ratio = ratio;
    this.host.resize(divider.path, ratio);
  };

  /** The end of the drag by a pointer event: only that of the pointer that drags counts. */
  private readonly finish = (e: PointerEvent): void => {
    if (this.drag && e.pointerId === this.drag.pointerId) this.end();
  };

  /** Takes the drag down: its listeners, its capture and the classes of the root. Returns what it was, or null when none was going on. */
  private release(): DragState | null {
    const done = this.drag;
    if (!done) return null;
    this.drag = null;
    const { el } = done.divider;
    el.removeEventListener('pointermove', this.move);
    el.removeEventListener('pointerup', this.finish);
    el.removeEventListener('pointercancel', this.finish);
    el.removeEventListener('lostpointercapture', this.finish);
    this.win.removeEventListener('blur', this.end);
    try {
      el.releasePointerCapture(done.pointerId);
    } catch {
      // The pointer is not captured any more (the system took it, or the element is gone): nothing to give back.
    }
    this.host.root.classList.remove('tile-dragging', 'tile-dragging-row', 'tile-dragging-col');
    return done;
  }

  /** Ends the drag that is going on, if any, and tells where the divider was let go (what a pointer up does). */
  readonly end = (): void => {
    const done = this.release();
    if (done && done.ratio !== null) this.host.commit(done.divider.path, done.ratio);
  };

  /** A press on the divider with this key. */
  start(e: PointerEvent, key: string): void {
    const { host } = this;
    const divider = host.divider(key);
    if (e.button !== 0 || !divider || this.drag) return;
    e.preventDefault();
    e.stopPropagation();
    this.drag = { divider, pointerId: e.pointerId, box: host.root.getBoundingClientRect(), ratio: null };
    try {
      divider.el.setPointerCapture(e.pointerId);
    } catch {
      // The pointer cannot be captured (it is not active any more): the drag goes on with the events the divider gets.
    }
    divider.el.addEventListener('pointermove', this.move);
    divider.el.addEventListener('pointerup', this.finish);
    divider.el.addEventListener('pointercancel', this.finish);
    divider.el.addEventListener('lostpointercapture', this.finish);
    // The window the root is in now (the sidebar's tree may be in the detached window).
    this.win = host.root.ownerDocument.defaultView ?? window;
    this.win.addEventListener('blur', this.end);
    host.root.classList.add('tile-dragging', divider.row ? 'tile-dragging-row' : 'tile-dragging-col');
  }

  /** The divider leaves the tree: a drag on it ends, with no ratio told, because the split it was moving may be gone. */
  dividerGone(divider: Divider): void {
    if (this.drag?.divider === divider) this.release();
  }
}
