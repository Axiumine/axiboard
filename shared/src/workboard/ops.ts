// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ops.ts — the changes to a board: many in one batch, all made or none. The store of the computer makes them for good, and
// a page makes the same ones at once on what it shows, before the store has answered.
//
// Each change may say what it was made on: `ver`, the version of the element its author saw, or `was`, the values that it is
// to find (undoing says so, as it takes back one's own changes and nobody else's). When that is no longer so the change is
// stale: the batch is refused, or goes on without it.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { PLACE, checkElement } from './check';
import { isRecord } from './fields';
import { same } from './same';
import type { Author, BoardElement, NewElement, Place } from './types';

/** The fields to change; null takes one away. Those of `props` are changed one by one too. */
type Patch = { [K in keyof Place]?: Place[K] | null | undefined } & { props?: Readonly<Record<string, unknown>> | undefined };
type BoardOp =
  /** With `was` null, only where there is nothing with this id. */
  { op: 'put'; element: NewElement } | { op: 'patch'; id: string; set: Patch; ver?: number | undefined; was?: Patch | undefined } | { op: 'delete'; id: string; ver?: number | undefined; was?: Patch | undefined } | { op: 'restore'; id: string };

/** An element as the store has it: one that was deleted can still be had back. */
interface Kept {
  element: BoardElement;
  isDeleted: boolean;
}
interface BoardChange {
  id: string;
  before: Kept | null;
  after: Kept;
}
interface Batch {
  ops: readonly BoardOp[];
  by: Author;
  /** What a stale change does: the batch is refused, or goes on without it. */
  stale: 'refuse' | 'skip';
}
/** `stale`: the ids of what others changed meanwhile. */
type BatchAnswer = { ok: true; changes: BoardChange[]; stale: string[] } | { ok: false; error: string; stale?: string[] };

/** An element while the batch goes on. `start` is how the batch found it: what its changes say they saw is that. */
interface Draft {
  start: Kept | null;
  element: NewElement;
  isDeleted: boolean;
  isPlaced: boolean;
  isWritten: boolean;
}
interface Run {
  batch: Batch;
  read: (id: string) => Kept | null;
  drafts: Map<string, Draft>;
  stale: string[];
}

/** A change that cannot be made: the whole batch is given up. */
class Refused extends Error {}
const refuse = (message: string): never => {
  throw new Refused(message);
};

function draftOf(run: Run, id: string): Draft {
  const known = run.drafts.get(id);
  if (known) return known;
  const start = run.read(id) ?? refuse(`There is no element ${id} on this board.`);
  return { start, element: start.element, isDeleted: start.isDeleted, isPlaced: false, isWritten: false };
}

const isPlaceField = (name: string): boolean => Object.hasOwn(PLACE, name);
const touchesPlace = (set: Patch): boolean => Object.keys(set).some(isPlaceField);

/** Whether the element still has the values that a change says it finds. */
function holds(element: NewElement, was: Patch): boolean {
  const { props, ...place } = was;
  const has = (values: object, wanted: object): boolean => Object.entries(wanted).every(([name, value]) => same(Reflect.get(values, name), value ?? undefined));
  return has(element, place) && has(element.props, props ?? {});
}

/** Whether others changed the same part of the element after its author saw it. */
function isStale({ start, element }: Draft, op: { set?: Patch; ver?: number | undefined; was?: Patch | undefined }): boolean {
  if (op.was) return !holds(element, op.was);
  if (op.ver === undefined || !start) return false;
  const { placed, written } = start.element;
  // Taking an element away clashes with what was written in it, not with where it was moved.
  if (!op.set) return written > op.ver;
  return (touchesPlace(op.set) && placed > op.ver) || (op.set.props !== undefined && written > op.ver);
}

/** The values with the changes in them: null takes one away. */
function changed(values: object, set: object): Record<string, unknown> {
  const entries = Object.entries({ ...values, ...set }).filter(([, value]) => value !== null && value !== undefined);
  return Object.fromEntries(entries);
}

function patched(draft: Draft, { props, ...place }: Patch): Draft {
  const unknown = Object.keys(place).find((name) => !isPlaceField(name));
  if (unknown) refuse(`${unknown} is not a field that can be changed here: what an element holds goes in "props".`);
  const next = { ...changed(draft.element, place), props: props ? changed(draft.element.props, props) : draft.element.props };
  const checked = checkElement(next, draft.element.id);
  if (!checked.ok) return refuse(checked.error);
  return { ...draft, element: checked.element, isPlaced: draft.isPlaced || touchesPlace(place), isWritten: draft.isWritten || props !== undefined };
}

function put(run: Run, given: NewElement): void {
  const checked = checkElement(given);
  if (!checked.ok) return refuse(checked.error);
  const { element } = checked;
  if (run.drafts.has(element.id) || run.read(element.id)) refuse(`There is an element ${element.id} already.`);
  run.drafts.set(element.id, { start: null, element, isDeleted: false, isPlaced: true, isWritten: true });
}

const isLockedFor = (run: Run, { element }: Draft): boolean => element.lock === true && run.batch.by.session !== null;

function changeOne(run: Run, op: Exclude<BoardOp, { op: 'put' }>): void {
  const draft = draftOf(run, op.id);
  if (op.op === 'restore') {
    if (draft.isDeleted) run.drafts.set(op.id, { ...draft, isDeleted: false, isPlaced: true });
    return;
  }
  // What is gone already is gone: taking it away again asks for nothing.
  if (draft.isDeleted && op.op === 'delete') return;
  if (draft.isDeleted || isStale(draft, op)) {
    run.stale.push(op.id);
    return;
  }
  if (isLockedFor(run, draft)) refuse(`${op.id} is locked: only the user can unlock it.`);
  run.drafts.set(op.id, op.op === 'delete' ? { ...draft, isDeleted: true } : patched(draft, op.set));
}

const isNews = ({ start, element, isDeleted }: Draft): boolean => start === null || start.isDeleted !== isDeleted || !same(start.element, element);

function changeOf(run: Run, id: string, draft: Draft): BoardChange {
  const { start, isDeleted, isPlaced, isWritten } = draft;
  const ver = (start?.element.ver ?? 0) + 1;
  const element: BoardElement = { ...draft.element, by: run.batch.by, ver, placed: isPlaced ? ver : (start?.element.placed ?? ver), written: isWritten ? ver : (start?.element.written ?? ver) };
  return { id, before: start, after: { element, isDeleted } };
}

/** Makes the changes of a batch on what `read` gives. Nothing is written: the answer has what each element was and is. */
function applyBatch(read: Run['read'], batch: Batch): BatchAnswer {
  const run: Run = { batch, read, drafts: new Map(), stale: [] };
  try {
    for (const op of batch.ops) {
      if (op.op === 'put') put(run, op.element);
      else changeOne(run, op);
    }
  } catch (error) {
    if (error instanceof Refused) return { ok: false, error: error.message };
    throw error;
  }
  const stale = [...new Set(run.stale)];
  if (stale.length > 0 && batch.stale === 'refuse') return { ok: false, error: `Changed by someone else meanwhile: ${stale.join(', ')}. Read them again.`, stale };
  const changes = [...run.drafts].filter(([, draft]) => isNews(draft)).map(([id, draft]) => changeOf(run, id, draft));
  return { ok: true, changes, stale };
}

/** The fields in which two values differ, with what `to` has there: null where it has nothing. */
function difference(from: object, to: object, names: readonly string[]): Record<string, unknown> | undefined {
  const other = names.filter((name) => !same(Reflect.get(from, name), Reflect.get(to, name)));
  return other.length > 0 ? Object.fromEntries(other.map((name) => [name, Reflect.get(to, name) ?? null])) : undefined;
}

/** What has to be set on `from` to make it `to`. */
function patchBetween(from: NewElement, to: NewElement): Patch {
  const props = difference(from.props, to.props, [...new Set([...Object.keys(from.props), ...Object.keys(to.props)])]);
  return { ...difference(from, to, Object.keys(PLACE)), ...(props && { props }) };
}

const asFound = (element: NewElement): Patch => ({ ...Object.fromEntries(Object.keys(PLACE).map((name) => [name, Reflect.get(element, name) ?? null])), props: { ...element.props } });

/** The changes that take a batch back. Each is made only where nobody changed the same again. */
function inverseOf(changes: readonly BoardChange[]): BoardOp[] {
  return [...changes].reverse().map(({ id, before, after }): BoardOp => {
    if (after.isDeleted) return { op: 'restore', id };
    if (!before || before.isDeleted) return { op: 'delete', id, was: asFound(after.element) };
    return { op: 'patch', id, set: patchBetween(after.element, before.element), was: patchBetween(before.element, after.element) };
  });
}

/** Whether a value has the shape of a change; what it puts on the board is looked at when it is made. */
function isOp(value: unknown): value is BoardOp {
  if (!isRecord(value)) return false;
  const { op, element, id, set, ver, was } = value;
  if (op === 'put') return isRecord(element);
  const isGuarded = (ver === undefined || typeof ver === 'number') && (was === undefined || isRecord(was));
  if (typeof id !== 'string' || !isGuarded) return false;
  return op === 'patch' ? isRecord(set) : op === 'delete' || op === 'restore';
}

export type { Batch, BatchAnswer, BoardChange, BoardOp, Kept, Patch };
export { applyBatch, inverseOf, isOp, patchBetween };
