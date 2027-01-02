// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A board while an agent's ops are read, one after the other: each op sees what those before it made, and is refused on its
// own. Nothing is written here; at the end the difference from how the board was found is one batch for the store.
import { applyBatch, patchBetween, type BoardOp, type Kept, type Patch } from '../../../shared/src/workboard/ops';
import type { Author, BoardElement, NewElement } from '../../../shared/src/workboard/types';
import { putFilesBack, type FileChange } from './file-changes';
import { dropFile } from './files';
import { fail } from './tools-args';
import type { WidgetPlace } from './widgets/part';

export interface DraftContext {
  by: Author;
  newId: () => string;
  /** Where the widgets make and change their files. */
  place: WidgetPlace;
}

const HISTORY: ReadonlySet<string> = new Set(['by', 'ver', 'placed', 'written']);

/** An element as it is put or kept in a file: without who made it and its versions. */
export function bare(element: BoardElement): NewElement {
  return Object.fromEntries(Object.entries(element).filter(([name]) => !HISTORY.has(name))) as unknown as NewElement;
}

function netOf(id: string, start: Kept | undefined, now: Kept): BoardOp[] {
  if (!start) return now.isDeleted ? [] : [{ op: 'put', element: bare(now.element) }];
  const set = patchBetween(start.element, now.element);
  const isChanged = Object.keys(set).length > 0;
  const restored: BoardOp[] = start.isDeleted && !now.isDeleted ? [{ op: 'restore', id }] : [];
  const patched: BoardOp[] = isChanged && !(start.isDeleted && now.isDeleted) ? [{ op: 'patch', id, set }] : [];
  const deleted: BoardOp[] = !start.isDeleted && now.isDeleted ? [{ op: 'delete', id }] : [];
  return [...restored, ...patched, ...deleted];
}

export class Draft {
  readonly context: DraftContext;
  /** The "@name" an op gave to what it made, and the id it got. */
  readonly refs = new Map<string, string>();
  /** The ids of what this call made, in order. */
  readonly added: string[] = [];
  /** What the agent is told besides: files made, looks lost. */
  readonly notes: string[] = [];
  /** The files it made, and those it wrote over. */
  readonly made: string[] = [];
  readonly rewritten: FileChange[] = [];
  readonly #start: ReadonlyMap<string, Kept>;
  readonly #now: Map<string, Kept>;

  constructor(kept: readonly Kept[], context: DraftContext) {
    this.context = context;
    this.#start = new Map(kept.map((one) => [one.element.id, one]));
    this.#now = new Map(this.#start);
  }

  live(): BoardElement[] {
    return [...this.#now.values()].filter(({ isDeleted }) => !isDeleted).map(({ element }) => element);
  }

  /** The id that an agent's word means: a ref of this call, or an id of the board, taken away or not. */
  idOf(given: unknown): string {
    if (typeof given !== 'string' || given === '') return fail('An element id must be a text.');
    if (given.startsWith('@')) return this.refs.get(given) ?? fail(`"${given}" is not a ref set by an earlier op of this call.`);
    return this.#now.has(given) ? given : fail(`There is no element "${given}" on this board: read_workboard lists the ids.`);
  }

  kept(id: string): Kept {
    return this.#now.get(id) ?? fail(`There is no element "${id}" on this board.`);
  }

  /** An element that is on the board. */
  element(given: unknown): BoardElement {
    const id = this.idOf(given);
    const { element, isDeleted } = this.kept(id);
    return isDeleted ? fail(`"${id}" was deleted: {restore:["${id}"]} brings it back.`) : element;
  }

  /** Makes the changes, as the store will: what is locked or does not fit is refused here, with the op that asked for it. */
  run(ops: readonly BoardOp[]): void {
    const answer = applyBatch((id) => this.#now.get(id) ?? null, { ops, by: this.context.by, stale: 'skip' });
    if (!answer.ok) return fail(answer.error);
    for (const { id, after } of answer.changes) this.#now.set(id, after);
  }

  patch(id: string, set: Patch): void {
    this.run([{ op: 'patch', id, set }]);
  }

  freshId(): string {
    let id = this.context.newId();
    while (this.#now.has(id)) id = this.context.newId();
    return id;
  }

  /** Names what an op made, for the later ops of the call. */
  name(ref: unknown, id: string): void {
    if (ref === undefined || ref === null) return;
    if (typeof ref !== 'string' || !ref.startsWith('@')) fail('"ref" must be a text that starts with "@".');
    else if (this.refs.has(ref)) fail(`The ref "${ref}" is used twice.`);
    else this.refs.set(ref, id);
  }

  put(element: NewElement, ref?: unknown): void {
    this.run([{ op: 'put', element }]);
    this.name(ref, element.id);
    this.added.push(element.id);
  }

  /** The changes that make the board as it is here. */
  net(): BoardOp[] {
    return [...this.#now].flatMap(([id, now]) => {
      const start = this.#start.get(id);
      return start === now ? [] : netOf(id, start, now);
    });
  }

  /** How the call found an element; undefined for one it made. */
  before(id: string): Kept | undefined {
    return this.#start.get(id);
  }

  /** The ids of what was taken away with a group, and is still gone. */
  deletedIn(group: string): string[] {
    return [...this.#now.values()].filter(({ element, isDeleted }) => isDeleted && element.parent === group).map(({ element }) => element.id);
  }

  /** Puts the files back as they were, as the call was not made. */
  undo(): void {
    const { place } = this.context;
    putFilesBack(place, this.rewritten.splice(0));
    for (const file of this.made.splice(0)) dropFile(place.project.root, file);
  }
}
