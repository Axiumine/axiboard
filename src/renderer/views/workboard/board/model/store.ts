// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// store.ts — a board that is open in this window: what is on it, the changes made here, at once and with the same rules as
// the computer (shared/src/workboard/ops.ts), and taking them back.
import { applyBatch, inverseOf, type BoardChange, type BoardOp } from '../../../../../../shared/src/workboard/ops';
import type { BoardInfo } from '../../../../../../shared/src/workboard/types';
import type { WorkboardHost } from '../../host';
import { BoardDoc } from './doc';
import { Emitter } from './emitter';
import { History, type Way } from './history';
import { Sync } from './sync';

export interface StoreDeps {
  host: WorkboardHost;
  projectId: string;
  board: BoardInfo;
}

export type Notice = { kind: 'stale'; ids: readonly string[]; ops: readonly BoardOp[] } | { kind: 'error'; message: string } | { kind: 'skipped'; count: number };

const USER = { session: null, name: '' };

export class BoardStore {
  readonly doc = new BoardDoc();
  readonly history = new History();
  readonly sync: Sync;
  readonly notices = new Emitter<Notice>();
  /** The board itself or what can be undone changed. */
  readonly changed = new Emitter<null>();
  board: BoardInfo;

  constructor({ host, projectId, board }: StoreDeps) {
    this.board = board;
    this.sync = new Sync({
      host,
      projectId,
      boardId: board.id,
      doc: this.doc,
      onBoard: (next) => {
        this.board = { ...next, count: this.doc.size };
        this.changed.emit(null);
      },
      onStale: (ids, ops) => this.notices.emit({ kind: 'stale', ids, ops }),
      onError: (message) => this.notices.emit({ kind: 'error', message }),
    });
  }

  /** Makes changes here and sends them. `record` false: they are not a step of undo of their own. */
  commit(ops: readonly BoardOp[], { record = true }: { record?: boolean } = {}): BoardChange[] {
    const changes = this.#apply(ops)?.changes ?? [];
    if (record && changes.length > 0) {
      this.history.add(inverseOf(changes));
      this.changed.emit(null);
    }
    return changes;
  }

  /** One step of undo for changes that were committed without one, as the words of one stay in an editor. */
  record(inverse: BoardOp[]): void {
    this.history.add(inverse);
    this.changed.emit(null);
  }

  /** Undoes or does again one step. What others changed since is left as it is. */
  step(way: Way): void {
    const ops = this.history.take(way);
    if (!ops) return;
    const made = this.#apply(ops, { isStep: true });
    if (made) {
      this.history.keep(way === 'undo' ? 'redo' : 'undo', inverseOf(made.changes));
      if (made.stale.length > 0) this.notices.emit({ kind: 'skipped', count: made.stale.length });
    }
    this.changed.emit(null);
  }

  #apply(ops: readonly BoardOp[], { isStep = false } = {}): { changes: BoardChange[]; stale: string[] } | null {
    if (ops.length === 0) return null;
    const answer = applyBatch(this.doc.read, { ops, by: USER, stale: 'skip' });
    if (!answer.ok) {
      this.notices.emit({ kind: 'error', message: answer.error });
      return null;
    }
    // Told to the computer even when nothing changed here, as it may know better; but what a step of undo left alone here
    // is not asked again.
    const skipped = new Set(isStep ? answer.stale : []);
    this.sync.send(ops.filter((op) => !skipped.has(op.op === 'put' ? op.element.id : op.id)));
    this.doc.write(answer.changes, 'local');
    return answer;
  }
}
