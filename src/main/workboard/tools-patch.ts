// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent's "patch": only the fields to change. Moving a frame or a group moves what is in it; a widget's content is
// changed in its file, with the version that was read.
import type { Patch } from '../../../shared/src/workboard/ops';
import { losesLook } from '../../../shared/src/workboard/markdown-out';
import { plainText } from '../../../shared/src/workboard/rich';
import { SHAPES } from '../../../shared/src/workboard/shapes';
import { fitBox } from '../../../shared/src/workboard/text-size';
import type { BoardElement, Box, ElementWith, Rich } from '../../../shared/src/workboard/types';
import { isWidgetId, WIDGETS, type WidgetId } from '../../../shared/src/workboard/widgets/registry';
import { FITS, richOf } from './tools-add';
import { colorOf, fail, oneOf, only, point, record, word, type Args } from './tools-args';
import type { Draft } from './tools-draft';
import { contentsOf, moveWithContents, namedFrame, placeBox, settleFrame } from './tools-place';
import { fieldsFor, makeData } from './tools-widget';
import { WIDGET_PARTS } from './widgets/registry';

const MOVES = ['at', 'near', 'size', 'frame'];
const PLACED = [...MOVES, 'name', 'alt'];
const ROUTES = ['straight', 'elbow', 'curve'] as const;
const OWN: Readonly<Record<string, readonly string[]>> = {
  sticky: ['text', 'color'],
  text: ['text', 'color'],
  shape: ['text', 'color', 'shape'],
  frame: ['title', 'color'],
  icon: ['color'],
  connector: ['label', 'route', 'color', 'from', 'to'],
};

type Props = Record<string, unknown>;

function textProps(draft: Draft, element: BoardElement, value: unknown): Props {
  const text = richOf(value);
  const before = (element.props as { text?: Rich }).text;
  if (before && losesLook(before)) draft.notes.push(`${element.id}: underline, colours, sizes and alignment of the old text are not in the new one.`);
  return { text };
}

/** The colour of an element is in a field of its own in each kind. */
function colorProps(element: BoardElement, value: unknown): Props {
  const color = colorOf(value, 'ink');
  if (element.kind === 'shape' || element.kind === 'frame') return { fill: color };
  return element.kind === 'connector' ? { line: { ...element.props.line, color } } : { color };
}

function endsProps(draft: Draft, set: Args): Props {
  const ends = (['from', 'to'] as const).filter((name) => set[name] !== undefined);
  return Object.fromEntries(ends.map((name) => [name, { el: draft.element(set[name]).id, anchor: 'auto' }]));
}

function labelProps(element: BoardElement, value: unknown): Props {
  if (value === '' || value === null) return { label: null };
  return { label: { at: (element as ElementWith<'connector'>).props.label?.at ?? 0.5, text: word(value, '"label"') } };
}

const OWN_PROPS: Readonly<Record<string, (draft: Draft, element: BoardElement, value: unknown) => Props>> = {
  text: textProps,
  color: (_draft, element, value) => colorProps(element, value),
  title: (_draft, _element, value) => ({ title: word(value, '"title"') }),
  shape: (_draft, _element, value) => ({ shape: oneOf(value, SHAPES, '"shape"') }),
  route: (_draft, _element, value) => ({ route: oneOf(value, ROUTES, '"route"') }),
  label: (_draft, element, value) => labelProps(element, value),
};

function drawingProps(draft: Draft, element: BoardElement, set: Args): Props {
  const names = (OWN[element.kind] ?? []).filter((name) => set[name] !== undefined && Object.hasOwn(OWN_PROPS, name));
  const props = Object.assign({}, ...names.map((name) => OWN_PROPS[name]?.(draft, element, set[name]))) as Props;
  return element.kind === 'connector' ? { ...props, ...endsProps(draft, set) } : props;
}

/** A note or a shape gets higher when its new text asks for it. */
function fitted(element: BoardElement): Box | null {
  if (element.kind !== 'sticky' && element.kind !== 'shape') return null;
  const { text } = element.props;
  if (!text) return null;
  const [x, y, w, h] = element.box;
  const [, height] = fitBox(plainText(text), { ...FITS[element.kind], min: [w, h], most: w });
  return height > h ? [x, y, w, height] : null;
}

/** Where the element goes, its size, and the frame it is in. */
function move(draft: Draft, id: string, set: Args): void {
  const element = draft.element(id);
  const frame = namedFrame(draft, set);
  const isNamedOut = set['frame'] === null || set['frame'] === '';
  const size = set['size'] === undefined ? ([element.box[2], element.box[3]] as const) : point(set['size'], 'size');
  const isElsewhere = set['at'] !== undefined || set['near'] !== undefined || frame !== undefined;
  const skip = new Set([id, ...contentsOf(draft, id).map((one) => one.id)]);
  const box: Box = isElsewhere ? placeBox(draft, { size, at: set['at'], near: set['near'], frame, moving: skip }) : [element.box[0], element.box[1], ...size];
  moveWithContents(draft, element, box);
  if (frame !== undefined) draft.patch(id, { frame });
  else if (isNamedOut) draft.patch(id, { frame: null });
  else if (isElsewhere) settleFrame(draft, id);
}

function elementPatch(set: Args): Patch {
  const named = (['name', 'alt'] as const).filter((name) => set[name] !== undefined);
  return Object.fromEntries(named.map((name) => [name, set[name] === '' ? null : set[name]]));
}

function patchDrawing(draft: Draft, element: BoardElement, set: Args): void {
  const canMove = element.kind !== 'connector';
  const allowed = [...(canMove ? PLACED : ['name', 'alt']), ...(OWN[element.kind] ?? [])];
  only(set, allowed, `"set" of the ${element.kind} ${element.id}`);
  const props = drawingProps(draft, element, set);
  const patch: Patch = { ...(element.kind === 'icon' ? {} : elementPatch(set)), ...(Object.keys(props).length > 0 && { props }) };
  if (Object.keys(patch).length > 0) draft.patch(element.id, patch);
  if (MOVES.some((name) => set[name] !== undefined)) move(draft, element.id, set);
  const higher = set['size'] === undefined && set['text'] !== undefined ? fitted(draft.element(element.id)) : null;
  if (higher) draft.patch(element.id, { box: higher });
}

const picked = (set: Args, names: readonly string[]): Record<string, unknown> => Object.fromEntries(names.filter((name) => set[name] !== undefined).map((name) => [name, set[name]]));

/** Points the widget at another file, and changes what is in its file. */
function widgetContent(draft: Draft, element: ElementWith<'widget'>, widget: WidgetId, set: Args): void {
  const { data } = element.props;
  if (set['path'] !== undefined) {
    draft.patch(element.id, { props: { data: makeData(draft, widget, picked(set, ['path', 'root'])) } });
  }
  const content = picked(set, WIDGETS[widget].agent.changes);
  if (Object.keys(content).length === 0) return;
  const part = WIDGET_PARTS[widget];
  if (!part?.rewrite) fail(`What a ${widget} shows is not changed from here.`);
  else draft.rewritten.push({ id: element.id, data, ...part.rewrite(draft.context.place, data, fieldsFor(draft, widget, { ...content, ...picked(set, ['version']) })) });
  draft.notes.push(`Changed the file of ${element.id}`);
}

function patchWidget(draft: Draft, element: ElementWith<'widget'>, set: Args): void {
  const { widget } = element.props;
  if (!isWidgetId(widget)) {
    only(set, PLACED, `"set" of a widget this version does not know`);
  } else {
    const { changes } = WIDGETS[widget].agent;
    only(set, [...PLACED, 'path', 'root', ...changes, ...(changes.length > 0 ? ['version'] : [])], `"set" of the ${widget} ${element.id}`);
  }
  if (element.lock) fail(`${element.id} is locked: only the user can unlock it.`);
  const named = elementPatch(set);
  if (Object.keys(named).length > 0) draft.patch(element.id, named);
  if (MOVES.some((name) => set[name] !== undefined)) move(draft, element.id, set);
  if (isWidgetId(widget)) widgetContent(draft, element, widget, set);
}

export function patchOp(draft: Draft, op: Args): void {
  only(op, ['patch', 'set'], 'patch (the new values go inside "set")');
  const element = draft.element(op['patch']);
  const set = record(op['set'], 'patch needs "set", the fields to change:');
  if (Object.keys(set).length === 0) fail('"set" is empty.');
  if (element.kind === 'widget') patchWidget(draft, element, set);
  else patchDrawing(draft, element, set);
}
