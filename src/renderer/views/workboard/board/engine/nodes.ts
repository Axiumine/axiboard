// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// nodes.ts — the DOM nodes of what is drawn, and moving them with no React: while something is dragged only its node and its
// connectors are written.
import type { Box, ElementWith } from '../../../../../../shared/src/workboard/types';
import { pointAlong, wirePath, wireText } from '../../../../../../shared/src/workboard/wires';
import type { BoardDoc } from '../model/doc';

export function placeNode(node: HTMLElement, [x, y, w, h]: Box, rot = 0): void {
  node.style.transform = rot ? `translate(${x}px, ${y}px) rotate(${rot}deg)` : `translate(${x}px, ${y}px)`;
  node.style.width = `${w}px`;
  node.style.height = `${h}px`;
}

function placeWire(node: Element, wire: ElementWith<'connector'>, boxOf: (id: string) => Box | undefined): void {
  const path = wirePath(wire.props, boxOf);
  if (!path) return;
  const d = wireText(path);
  for (const line of node.querySelectorAll(':scope > path')) line.setAttribute('d', d);
  const [x, y] = pointAlong(path, wire.props.label?.at ?? 0.5);
  node.querySelector('.wb-label')?.setAttribute('transform', `translate(${x} ${y})`);
}

export class Nodes {
  readonly #doc: BoardDoc;
  readonly elements = new Map<string, HTMLElement>();
  readonly wires = new Map<string, Element>();
  /** Where what is being dragged is now, before it is changed on the board. */
  readonly dragged = new Map<string, Box>();

  constructor(doc: BoardDoc) {
    this.#doc = doc;
  }

  boxOf = (id: string): Box | undefined => this.dragged.get(id) ?? this.#doc.get(id)?.box;

  /** Shows elements at new places, and the connectors that follow them. */
  preview(boxes: ReadonlyMap<string, Box>): void {
    const wires = new Set<string>();
    for (const [id, box] of boxes) {
      this.dragged.set(id, box);
      const node = this.elements.get(id);
      if (node) placeNode(node, box, this.#doc.get(id)?.rot);
      for (const wire of this.#doc.wiresOf(id)) wires.add(wire);
    }
    for (const id of wires) this.#redraw(id);
  }

  /** Back to where the board says. */
  settle(): void {
    const ids = [...this.dragged.keys()];
    this.dragged.clear();
    for (const id of ids) {
      const element = this.#doc.get(id);
      const node = this.elements.get(id);
      if (element && node) placeNode(node, element.box, element.rot);
      for (const wire of this.#doc.wiresOf(id)) this.#redraw(wire);
    }
  }

  #redraw(id: string): void {
    const wire = this.#doc.get(id);
    const node = this.wires.get(id);
    if (node && wire?.kind === 'connector') placeWire(node, wire, this.boxOf);
  }
}
