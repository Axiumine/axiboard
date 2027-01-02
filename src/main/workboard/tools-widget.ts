// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent's "add" of a widget, by its name: the widget makes what it shows (its "make", which may make a file), and the
// widget goes on the board. A layout is given as add and connect ops, which are read here on a board of their own.
import { around, moved, roundedBox } from '../../../shared/src/workboard/geometry';
import { WIDGETS, type WidgetId } from '../../../shared/src/workboard/widgets/registry';
import type { NewElement } from '../../../shared/src/workboard/types';
import { dropFile } from './files';
import { addDrawing, connect, DRAWINGS, PLACE_KEYS } from './tools-add';
import { fail, only, point, record, type Args } from './tools-args';
import { bare, Draft } from './tools-draft';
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
  return fromOrigin(sheet.live().map(bare));
}

export function fromOrigin(elements: readonly NewElement[]): NewElement[] {
  const all = around(elements.map(({ box }) => box));
  return all ? elements.map((one) => ({ ...one, box: roundedBox(moved(one.box, -all[0], -all[1])) })) : [...elements];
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
    draft.undos.push(() => {
      dropFile(place.project.root, file);
    });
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
