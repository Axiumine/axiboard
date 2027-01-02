// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// doc.ts — what is on the board as this window shows it: the elements by id, where each one is (spatial-index.ts), the
// connectors of each, and the order from the back to the front. Elements that were taken away are kept, to bring them back.
import { aroundPoints, grown } from '../../../../../../shared/src/workboard/geometry';
import type { BoardChange, Kept } from '../../../../../../shared/src/workboard/ops';
import { byOrder } from '../../../../../../shared/src/workboard/order';
import { isWire } from '../../../../../../shared/src/workboard/removal';
import type { BoardElement, Box, ElementWith } from '../../../../../../shared/src/workboard/types';
import { wirePath } from '../../../../../../shared/src/workboard/wires';
import { Emitter } from './emitter';
import { SpatialIndex } from './spatial-index';

/** `local`: this window made it. `remote`: somebody else did. `load`: the board was read. */
export type Origin = 'local' | 'remote' | 'load';
export interface DocChange {
  ids: ReadonlySet<string>;
  origin: Origin;
  /** As they were before, for those that were there. */
  before: ReadonlyMap<string, BoardElement>;
}

/** How much room a connector takes around its way: its line, its ends and its label. */
const AROUND_WIRE = 14;

const endsOf = (wire: ElementWith<'connector'>): string[] => [wire.props.from, wire.props.to].flatMap((end) => ('el' in end ? [end.el] : []));

export class BoardDoc {
  readonly #live = new Map<string, BoardElement>();
  readonly #gone = new Map<string, BoardElement>();
  readonly #index = new SpatialIndex();
  readonly #wires = new Map<string, Set<string>>();
  readonly changed = new Emitter<DocChange>();
  #list: BoardElement[] | null = null;
  #ranks: Map<string, number> | null = null;

  get = (id: string): BoardElement | undefined => this.#live.get(id);

  get size(): number {
    return this.#live.size;
  }

  /** From the back to the front. */
  all(): BoardElement[] {
    this.#list ??= [...this.#live.values()].sort(byOrder);
    return this.#list;
  }

  rank(id: string): number {
    this.#ranks ??= new Map(this.all().map((element, index) => [element.id, index]));
    return this.#ranks.get(id) ?? 0;
  }

  read = (id: string): Kept | null => {
    const live = this.#live.get(id);
    if (live) return { element: live, isDeleted: false };
    const gone = this.#gone.get(id);
    return gone ? { element: gone, isDeleted: true } : null;
  };

  /** Keeps an element that was taken away, so that it can be restored here. */
  remember(element: BoardElement): void {
    if (!this.#live.has(element.id)) this.#gone.set(element.id, element);
  }

  /** The room an element takes; a connector's is reckoned from its way. */
  boxOf = (id: string): Box | undefined => this.#index.boxOf(id);

  /** What touches a box. */
  query(box: Box): BoardElement[] {
    return this.#index.query(box).flatMap((id) => this.#live.get(id) ?? []);
  }

  wiresOf(id: string): ReadonlySet<string> {
    return this.#wires.get(id) ?? new Set();
  }

  /** All of the board, as it was read. */
  load(elements: readonly BoardElement[]): void {
    const ids = new Set([...this.#live.keys(), ...elements.map(({ id }) => id)]);
    const before = new Map(this.#live);
    this.#live.clear();
    this.#gone.clear();
    this.#index.clear();
    this.#wires.clear();
    for (const element of elements) this.#live.set(element.id, element);
    for (const element of elements) this.#place(element);
    this.#tell(ids, 'load', before);
  }

  /** Puts elements as a change made them, and takes away the deleted. */
  write(entries: readonly Pick<BoardChange, 'id' | 'after'>[], origin: Origin): void {
    if (entries.length === 0) return;
    const before = new Map<string, BoardElement>();
    for (const { id, after } of entries) {
      const old = this.#live.get(id);
      if (old) before.set(id, old);
      this.#unwire(old);
      if (after.isDeleted) {
        this.#live.delete(id);
        this.#index.delete(id);
        this.#gone.set(id, after.element);
      } else {
        this.#gone.delete(id);
        this.#live.set(id, after.element);
      }
    }
    for (const { id } of entries) this.#placeWithWires(id);
    this.#tell(new Set(entries.map(({ id }) => id)), origin, before);
  }

  #placeWithWires(id: string): void {
    const element = this.#live.get(id);
    if (element) this.#place(element);
    for (const wire of this.wiresOf(id)) {
      const found = this.#live.get(wire);
      if (found) this.#place(found);
    }
  }

  #place(element: BoardElement): void {
    if (!isWire(element)) {
      this.#index.set(element.id, element.box);
      return;
    }
    for (const end of endsOf(element)) {
      const wires = this.#wires.get(end);
      if (wires) wires.add(element.id);
      else this.#wires.set(end, new Set([element.id]));
    }
    const path = wirePath(element.props, (end) => this.#live.get(end)?.box);
    const box = path ? aroundPoints(path.points) : null;
    if (box) this.#index.set(element.id, grown(box, AROUND_WIRE));
    else this.#index.delete(element.id);
  }

  #unwire(element: BoardElement | undefined): void {
    if (element && isWire(element)) for (const end of endsOf(element)) this.#wires.get(end)?.delete(element.id);
  }

  #tell(ids: ReadonlySet<string>, origin: Origin, before: ReadonlyMap<string, BoardElement>): void {
    this.#list = null;
    this.#ranks = null;
    this.changed.emit({ ids, origin, before });
  }
}
