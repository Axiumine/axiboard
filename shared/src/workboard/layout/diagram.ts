// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// diagram.ts — a diagram: what it is made from (an outline, or nodes and edges) and the elements that show it, placed by
// the flow layout. The source is kept with the elements, so that the diagram can be changed and drawn again.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { color } from '../colors';
import { isRecord, listOf, oneOf, record, string } from '../fields';
import type { Check } from '../fields';
import { manyBetween } from '../order';
import { fromPlain } from '../rich';
import { SHAPES } from '../shapes';
import { fitBox } from '../text-size';
import type { Box, ElementOf, NewElement, Point } from '../types';
import { clearWire, newConnector, wireBox } from './connector';
import { flowLayout } from './flow';
import { fromOutline, type DiagramNode, type Graph, type Read } from './outline';

/** What a diagram is made from: one of the two. */
type DiagramSource = { outline: string } | Graph;

const MOST_NODES = 100;
const node = record({ id: string(64, 1), text: string(500, 1) }, { shape: oneOf(...SHAPES), color });
const edge = record({ from: string(64, 1), to: string(64, 1) }, { label: string(200) });
const graph = record({ nodes: listOf(node, MOST_NODES) }, { edges: listOf(edge, MOST_NODES * 2) });
const outline = record({ outline: string(20_000, 1) });

/** The nodes and edges of a source, or what is wrong with it. */
function graphOf(source: unknown, at = 'diagram'): Read {
  const given = (isRecord(source) ? source : {}) as { outline?: unknown; nodes?: DiagramNode[]; edges?: Graph['edges'] };
  if (given.outline !== undefined) {
    if (given.nodes !== undefined || given.edges !== undefined) return { error: `${at} takes "outline", or "nodes" with "edges", not both` };
    const wrong = outline(source, at);
    return wrong ? { error: wrong } : fromOutline(given.outline as string);
  }
  if (given.nodes === undefined) return { error: `${at} needs "outline" (a "- item" list) or "nodes" with "edges"` };
  const wrong = graph(source, at);
  return wrong ? { error: wrong } : checked({ nodes: given.nodes, edges: given.edges ?? [] }, at);
}

function checked({ nodes, edges }: Graph, at: string): Read {
  const ids = new Set(nodes.map(({ id }) => id));
  if (nodes.length === 0) return { error: `${at}.nodes is empty` };
  if (ids.size !== nodes.length) return { error: `${at}.nodes has the same id twice` };
  const lost = edges.find(({ from, to }) => !ids.has(from) || !ids.has(to));
  return lost ? { error: `${at}.edges: ${lost.from} -> ${lost.to} names a node that is not in "nodes"` } : { graph: { nodes, edges } };
}

const sourceCheck: Check = (value, at) => graphOf(value, at).error ?? null;

/** The size of a node: a diamond and an ellipse hold less of their box than a rectangle. */
function sizeOf({ text, shape: form }: DiagramNode): Point {
  const roomy = form === 'diamond' ? 1.5 : 1;
  const [w, h] = fitBox(text, { size: 14, min: [140, 56], most: 260, pad: 28 });
  return [Math.round(w * roomy), Math.round(h * roomy)];
}

/** One with a colour has a border of that colour. */
function shapeElement({ id, text, shape: form = 'roundRect', color }: DiagramNode, box: Box, z: string): ElementOf<'shape'> {
  return { id, kind: 'shape', box, z, props: { shape: form, fill: color ?? 'none', line: { color: color ?? 'gray', width: 1.5 }, text: fromPlain(text), size: 14 } };
}

type Drawn = { elements: NewElement[]; error?: undefined } | { elements?: undefined; error: string };

/** The shapes and connectors of a graph, from 0, 0. */
function drawn({ nodes, edges }: Graph): NewElement[] {
  const sizes = nodes.map((one) => ({ id: one.id, size: sizeOf(one) }));
  const places = flowLayout(sizes, edges);
  const orders = manyBetween('', '', nodes.length + edges.length);
  const boxes = new Map<string, Box>(sizes.map(({ id, size }) => [`node-${id}`, [...(places.get(id) ?? [0, 0]), ...size] as Box]));
  const boxOf = (id: string): Box | undefined => boxes.get(id);
  // The lines first in the order: none covers a node. An id of a node is of its own file, and those of the lines are apart.
  const lines = edges.map(({ from, to, label }, index) => {
    const line = newConnector({ id: `line-${index + 1}`, z: orders[index] ?? 'V', from: `node-${from}`, to: `node-${to}`, label }, boxOf);
    const props = clearWire(line.props, boxOf, [...boxes.values()]);
    return { ...line, props, box: wireBox(props, boxOf) ?? line.box };
  });
  const shapes = nodes.map((one, index) => shapeElement({ ...one, id: `node-${one.id}` }, boxOf(`node-${one.id}`) ?? [0, 0, 0, 0], orders[edges.length + index] ?? 'V'));
  return [...lines, ...shapes];
}

function diagramElements(source: unknown): Drawn {
  const read = graphOf(source);
  return read.graph ? { elements: drawn(read.graph) } : { error: read.error };
}

export type { DiagramSource };
export { diagramElements, sourceCheck };
