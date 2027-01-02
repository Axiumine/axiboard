// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// sync.ts — keeps the board of this window and that of the computer the same: sends what this window changed, one batch
// after the other, and takes in what others changed, by the revision. What this window has still to send is not overwritten
// by what comes in: its answer will say what became of it.
import type { BoardDelta, ChangeAnswer } from '../../../../../../shared/src/workboard/answers';
import { LIMITS } from '../../../../../../shared/src/workboard/limits';
import type { BoardOp } from '../../../../../../shared/src/workboard/ops';
import { same } from '../../../../../../shared/src/workboard/same';
import type { BoardElement, BoardInfo } from '../../../../../../shared/src/workboard/types';
import type { WorkboardHost } from '../../host';
import type { BoardDoc, Origin } from './doc';

export interface SyncDeps {
  host: WorkboardHost;
  projectId: string;
  boardId: string;
  doc: BoardDoc;
  /** What the computer answered about the board itself. */
  onBoard: (board: BoardInfo) => void;
  /** What was not made because somebody else changed it meanwhile, with the changes that asked for it. */
  onStale: (ids: readonly string[], ops: readonly BoardOp[]) => void;
  onError: (message: string) => void;
}

const idOf = (op: BoardOp): string => (op.op === 'put' ? op.element.id : op.id);
const isDelta = (answer: object): answer is BoardDelta => 'gone' in answer;

export class Sync {
  readonly #deps: SyncDeps;
  readonly #queue: BoardOp[][] = [];
  #rev = 0;
  #isSending = false;
  #isBehind = false;
  #isClosed = false;
  /** Settles when nothing is left to send. */
  #idle: Promise<void> = Promise.resolve();

  constructor(deps: SyncDeps) {
    this.#deps = deps;
  }

  get rev(): number {
    return this.#rev;
  }

  async load(): Promise<void> {
    const { host, projectId, boardId, doc } = this.#deps;
    const answer = await host.read(projectId, boardId);
    if (this.#isClosed) return;
    if ('error' in answer) {
      this.#deps.onError(answer.error);
      return;
    }
    this.#rev = answer.board.rev;
    this.#deps.onBoard(answer.board);
    doc.load(answer.elements);
  }

  send(ops: readonly BoardOp[]): void {
    for (let from = 0; from < ops.length; from += LIMITS.ops) this.#queue.push(ops.slice(from, from + LIMITS.ops));
    if (!this.#isSending) this.#idle = this.#flush();
  }

  /** Others changed the board up to a revision. */
  behind(rev: number): void {
    if (rev <= this.#rev) return;
    this.#isBehind = true;
    if (!this.#isSending) this.#idle = this.#flush();
  }

  /** Takes in again, after a close: a view that is shown anew. */
  resume(): void {
    this.#isClosed = false;
  }

  /** No more is taken in; what is still to send is sent. */
  close(): Promise<void> {
    this.#isClosed = true;
    return this.#idle;
  }

  async #flush(): Promise<void> {
    this.#isSending = true;
    try {
      while (this.#queue.length > 0 || (this.#isBehind && !this.#isClosed)) {
        const ops = this.#queue[0];
        if (ops) await this.#sendOne(ops);
        else await this.#pull();
      }
    } catch (error) {
      this.#queue.length = 0;
      this.#isBehind = false;
      this.#deps.onError(error instanceof Error ? error.message : String(error));
    } finally {
      this.#isSending = false;
    }
  }

  async #sendOne(ops: BoardOp[]): Promise<void> {
    const { host, projectId, boardId } = this.#deps;
    const answer = await host.change(projectId, boardId, ops);
    this.#queue.shift();
    if (this.#isClosed) return;
    if (answer.ok) this.#confirmed(answer, ops);
    else {
      this.#deps.onError(answer.error);
      this.#queue.length = 0;
      await this.load();
    }
  }

  #confirmed(answer: Extract<ChangeAnswer, { ok: true }>, ops: readonly BoardOp[]): void {
    // One more than what was known: nobody came in between. Else what came is read from where this window was.
    if (answer.rev === this.#rev + 1) this.#rev = answer.rev;
    else if (answer.rev > this.#rev) this.#isBehind = true;
    this.#take(answer.elements ?? [], answer.gone, 'local');
    if (answer.stale.length === 0) return;
    this.#isBehind = true;
    this.#deps.onStale(answer.stale, ops);
  }

  async #pull(): Promise<void> {
    const { host, projectId, boardId } = this.#deps;
    this.#isBehind = false;
    const answer = await host.read(projectId, boardId, this.#rev);
    if (this.#isClosed) return;
    if ('error' in answer) {
      this.#deps.onError(answer.error);
      return;
    }
    this.#rev = answer.board.rev;
    this.#deps.onBoard(answer.board);
    this.#take(answer.elements, isDelta(answer) ? answer.gone : [], 'remote');
  }

  #take(elements: readonly BoardElement[], gone: readonly string[], origin: Origin): void {
    const { doc } = this.#deps;
    const waiting = new Set(this.#queue.flatMap((ops) => ops.map(idOf)));
    const put = elements.filter((element) => !waiting.has(element.id) && !same(doc.get(element.id), element)).map((element) => ({ id: element.id, after: { element, isDeleted: false } }));
    const taken = gone.flatMap((id) => {
      const element = doc.get(id);
      return element && !waiting.has(id) ? [{ id, after: { element, isDeleted: true } }] : [];
    });
    doc.write([...put, ...taken], origin);
  }
}
