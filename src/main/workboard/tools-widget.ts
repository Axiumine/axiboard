// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent's "add" of a widget, by its name: the widget makes what it shows (its "make", which may make a file), and the
// widget goes on the board. A layout is given as add and connect ops, which are read here on a board of their own.
import { copies } from '../../../shared/src/workboard/copying';
import { around } from '../../../shared/src/workboard/geometry';
import { WIDGETS, type WidgetId } from '../../../shared/src/workboard/widgets/registry';
import type { BoardElement, NewElement } from '../../../shared/src/workboard/types';
import { addDrawing, connect, DRAWINGS, PLACE_KEYS } from './tools-add';
import { fail, only, point, record, type Args } from './tools-args';
import { Draft } from './tools-draft';
import { frameAt, namedFrame, placeBox, rewire, topOrder } from './tools-place';
import type { Fields } from './widgets/part';
import { WIDGET_PARTS } from './widgets/registry';

const MOST_IN_LAYOUT = 200;

function layoutOp(draft: Draft, value: unknown, at: number): void {
  const op = record(value, `elements[${at}]`);
  const kind = op['add'];
  const drawing = typeof kind === 'string' && Object.hasOwn(DRAWINGS, kind) ? DRAWINGS[kind] : undefined;
  if (drawing) addDrawing(draft, drawing, op);
  else if (op['connect'] !== undefined) connect(draft, op);
  else fail(`elements[${at}] must be an {add} of a drawing kind (${Object.keys(DRAWINGS).join(', ')}) or a {connect}.`);
}

/** The elements of a layout from its ops, with the whole of it starting at 0, 0. */
export function layoutElements(context: Draft['context'], ops: unknown): NewElement[] {
  if (!Array.isArray(ops) || ops.length === 0 || ops.length > MOST_IN_LAYOUT) return fail(`"elements" must be a list of 1 to ${MOST_IN_LAYOUT} add and connect ops.`);
  const sheet = new Draft([], context);
  for (const [at, op] of (ops as unknown[]).entries()) layoutOp(sheet, op, at);
  rewire(sheet);
  return fromOrigin(sheet, sheet.live());
}

/** Elements of a board as they go in a file: from 0, 0, with the ends of a connector free where what it joins is left out. */
export function fromOrigin(draft: Draft, elements: readonly BoardElement[]): NewElement[] {
  // A connector is where what it joins is: its own box may not have been worked out.
  const all = around(elements.filter(({ kind }) => kind !== 'connector').map(({ box }) => box));
  const boxes = new Map(draft.live().map(({ id, box }) => [id, box]));
  const [x, y] = all ?? [0, 0];
  return copies(elements, (id) => boxes.get(id), { newId: draft.context.newId, dx: -x, dy: -y, above: '' });
}

/** What the widget's "make" and "rewrite" take from an op. */
export function fieldsFor(draft: Draft, widget: WidgetId, given: Fields): Fields {
  if (widget !== 'layout' || given['elements'] === undefined) return given;
  return { ...given, elements: layoutElements(draft.context, given['elements']) };
}

/** Makes what a new widget shows, from the fields its "make" takes; the file it made is taken away again if the call fails. */
export function made(draft: Draft, widget: WidgetId, fields: Fields): Record<string, unknown> {
  const part = WIDGET_PARTS[widget];
  if (!part?.make) return fail(`A ${widget} is not made from here.`);
  const { place } = draft.context;
  const { data, file } = part.make(place, fields);
  if (file !== undefined) {
    draft.made.push(file);
    draft.notes.push(`Made the file ${file}`);
  }
  return { ...data };
}

/** The same from the fields of an op. */
export function makeData(draft: Draft, widget: WidgetId, fields: Fields): Record<string, unknown> {
  return made(draft, widget, fieldsFor(draft, widget, fields));
}

export function addWidget(draft: Draft, widget: WidgetId, op: Args): void {
  const def = WIDGETS[widget];
  const own = def.agent.keys;
  only(op, [...PLACE_KEYS, ...own], `add "${widget}"`);
  const fields = Object.fromEntries(own.filter((name) => op[name] !== undefined && op[name] !== null).map((name) => [name, op[name]]));
  const inside = namedFrame(draft, op);
  const size = op['size'] === undefined ? def.size : point(op['size'], 'size');
  const data = makeData(draft, widget, fields);
  const box = placeBox(draft, { size, at: op['at'], near: op['near'], frame: inside });
  const holder = inside ?? frameAt(draft, box);
  draft.put({ id: draft.freshId(), kind: 'widget', box, z: topOrder(draft), ...(holder && { frame: holder }), props: { widget, v: def.version, data } }, op['ref']);
}
