// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// writing.ts — what is being written in, from the first letter to the last. It is saved a while after the typing stops and
// when the writing ends, and taken back as one step. When somebody else changes or takes away that element meanwhile, what
// was typed is kept and the user chooses (a conflict): nothing is lost.
import { bare } from '../../../../../../shared/src/workboard/copying';
import { fitSize, heightAt } from '../../../../../../shared/src/workboard/fit';
import { inverseOf, type BoardOp } from '../../../../../../shared/src/workboard/ops';
import { isEmpty, plainText } from '../../../../../../shared/src/workboard/rich';
import { between } from '../../../../../../shared/src/workboard/order';
import { same } from '../../../../../../shared/src/workboard/same';
import type { BoardElement, Box, Rich } from '../../../../../../shared/src/workboard/types';
import type { Kit } from '../kit';
import { newId } from '../model/ids';
import type { Conflict } from './state';

type Words = Readonly<Record<string, unknown>>;
export interface Room {
  width: number;
  height: number;
}

const IDLE_MS = 1500;
/** The props that hold what is typed. */
const TYPED = ['text', 'title', 'label'] as const;

interface Writing {
  /** As it was when the writing began. */
  base: BoardElement;
  /** What was typed, null before the first letter. */
  mine: Words | null;
  box: Box | null;
  /** The words as this window saved them last. */
  saved: Words;
  timer: ReturnType<typeof setTimeout> | undefined;
  stop: () => void;
}

const open = new WeakMap<Kit, Writing>();

const wordsOf = (element: BoardElement): Words => Object.fromEntries(TYPED.map((name) => [name, Reflect.get(element.props, name) ?? null]));

const sameWords = (element: BoardElement, words: Words): boolean => Object.entries(words).every(([name, value]) => same(Reflect.get(element.props, name) ?? null, value));

/** The box that follows the words: a text as wide as they are, a note that grows when they no longer fit. */
function boxFor(element: BoardElement, words: Words, room: Room | undefined): Box | null {
  const [x, y, w, h] = element.box;
  if (element.kind === 'text' && room) return [x, y, element.props.auto ? Math.max(24, Math.ceil(room.width) + 2) : w, Math.max(16, Math.ceil(room.height))];
  const rich = words['text'] as Rich | undefined;
  if (element.kind !== 'sticky' || !rich) return null;
  const size = element.props.size === 'auto' ? fitSize(rich, w - 28, h - 28) : element.props.size;
  const needed = Math.ceil(heightAt(plainText(rich), size, w - 28) + 28);
  return needed > h ? [x, y, w, needed] : null;
}

function save(kit: Kit): void {
  const writing = open.get(kit);
  if (!writing?.mine) return;
  clearTimeout(writing.timer);
  const element = kit.store.doc.get(writing.base.id);
  if (!element) return;
  const box = writing.box && !same(writing.box, element.box) ? writing.box : null;
  if (!box && sameWords(element, writing.mine)) return;
  writing.saved = { ...writing.saved, ...writing.mine };
  kit.store.commit([{ op: 'patch', id: element.id, set: { props: writing.mine, ...(box && { box }) }, ver: element.ver }], { record: false });
}

/** The words go one step back, and the box with them; what others moved stays. */
function record(kit: Kit, { base, mine, box }: Writing): void {
  const now = kit.store.doc.get(base.id);
  if (!mine || !now) return;
  const after = { ...base, props: { ...base.props, ...mine }, ...(box && { box }) } as BoardElement;
  if (same(after.props, base.props) && same(after.box, base.box)) return;
  kit.store.record(inverseOf([{ id: base.id, before: { element: base, isDeleted: false }, after: { element: after, isDeleted: false } }]));
}

function close(kit: Kit): Writing | undefined {
  const writing = open.get(kit);
  if (!writing) return undefined;
  clearTimeout(writing.timer);
  writing.stop();
  open.delete(kit);
  kit.ui.setState({ editing: null });
  kit.engine.pin(new Set());
  return writing;
}

/** What was typed is kept aside and the user is asked. */
function clash(kit: Kit): void {
  const writing = close(kit);
  if (!writing?.mine) return;
  kit.ui.setState({ conflict: { id: writing.base.id, mine: writing.mine, was: { ...writing.base, props: { ...writing.base.props, ...writing.mine } } as BoardElement }, said: 'Somebody else changed this while you were writing.' });
}

function watch(kit: Kit, id: string): () => void {
  return kit.store.doc.changed.on(({ ids, origin }) => {
    const writing = open.get(kit);
    if (origin === 'local' || !writing || !ids.has(id)) return;
    const theirs = kit.store.doc.get(id);
    const isTheirs = !theirs || (!sameWords(theirs, wordsOf(writing.base)) && !sameWords(theirs, writing.saved));
    if (isTheirs && writing.mine) clash(kit);
    else if (!theirs) close(kit);
  });
}

const WRITABLE: Readonly<Partial<Record<BoardElement['kind'], 'text' | 'title' | 'label'>>> = { sticky: 'text', text: 'text', shape: 'text', frame: 'title', connector: 'label' };

export const canWrite = (element: BoardElement | undefined): boolean => element !== undefined && !element.lock && WRITABLE[element.kind] !== undefined;

/** Ends the writing there is: saves it as one step. A text left empty goes away. */
export function endWriting(kit: Kit): void {
  if (!open.has(kit)) return;
  save(kit);
  const writing = close(kit);
  if (!writing) return;
  const element = kit.store.doc.get(writing.base.id);
  if (element?.kind === 'text' && isEmpty(element.props.text)) {
    kit.store.commit([{ op: 'delete', id: element.id }]);
    kit.ui.setState({ selection: new Set() });
  } else record(kit, writing);
}

export function startWriting(kit: Kit, id: string): void {
  const element = kit.store.doc.get(id);
  const what = element ? WRITABLE[element.kind] : undefined;
  if (!element || !what || element.lock || kit.ui.getState().editing?.id === id) return;
  endWriting(kit);
  open.set(kit, { base: element, mine: null, box: null, saved: wordsOf(element), timer: undefined, stop: watch(kit, id) });
  kit.engine.pin(new Set([id]));
  kit.ui.setState({ editing: { id, what }, selection: new Set([id]) });
}

export function typed(kit: Kit, words: Words, room?: Room): void {
  const writing = open.get(kit);
  const element = writing && kit.store.doc.get(writing.base.id);
  if (!writing || !element) return;
  writing.mine = { ...writing.mine, ...words };
  writing.box = boxFor(element, words, room);
  if (writing.box) kit.engine.nodes.preview(new Map([[element.id, writing.box]]));
  clearTimeout(writing.timer);
  writing.timer = setTimeout(() => save(kit), IDLE_MS);
}

/** Words that the computer would not write because somebody else's came first. */
export function staleWords(kit: Kit, ids: readonly string[], ops: readonly BoardOp[]): boolean {
  for (const op of ops) {
    if (op.op !== 'patch' || !ids.includes(op.id)) continue;
    const mine = Object.fromEntries(TYPED.flatMap((name) => (op.set.props?.[name] === undefined ? [] : [[name, op.set.props[name]]])));
    const element = kit.store.doc.get(op.id);
    if (!element || Object.keys(mine).length === 0) continue;
    if (open.get(kit)?.base.id === op.id) clash(kit);
    else kit.ui.setState({ conflict: { id: op.id, mine, was: { ...element, props: { ...element.props, ...mine } } as BoardElement } });
    return true;
  }
  return false;
}

export type Choice = 'mine' | 'theirs' | 'both';

function mineOps(kit: Kit, { id, mine, was }: Conflict): BoardOp[] {
  if (kit.store.doc.get(id)) return [{ op: 'patch', id, set: { props: mine } }];
  // Taken away meanwhile: it comes back with my words.
  return kit.store.doc.read(id)
    ? [
        { op: 'restore', id },
        { op: 'patch', id, set: { props: mine } },
      ]
    : [{ op: 'put', element: { ...was, id: newId() } }];
}

function copyOps(kit: Kit, { id, was }: Conflict): BoardOp[] {
  const now = kit.store.doc.get(id);
  const [x, y, w, h] = now?.box ?? was.box;
  return [{ op: 'put', element: { ...bare(was), id: newId(), z: between(kit.store.doc.all().at(-1)?.z ?? '', ''), box: now ? [x + w + 24, y, w, h] : [x, y, w, h] } }];
}

export function settle(kit: Kit, choice: Choice): void {
  const { conflict } = kit.ui.getState();
  if (!conflict) return;
  kit.ui.setState({ conflict: null });
  if (choice !== 'theirs') kit.store.commit(choice === 'mine' ? mineOps(kit, conflict) : copyOps(kit, conflict));
  kit.focus();
}
