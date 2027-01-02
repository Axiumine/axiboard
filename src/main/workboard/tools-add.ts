// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an agent draws: the "add" of each kind of drawing, and "connect". Colours are by name, texts are Markdown, and a size
// that was not given is fitted to the text by an estimate.
import { marked } from 'marked';
import { around, grown } from '../../../shared/src/workboard/geometry';
import { newConnector } from '../../../shared/src/workboard/layout/connector';
import { fromTokens } from '../../../shared/src/workboard/markdown-in';
import { plainText } from '../../../shared/src/workboard/rich';
import { SHAPES } from '../../../shared/src/workboard/shapes';
import { fitBox, type Fit } from '../../../shared/src/workboard/text-size';
import type { BoardElement, Box, NewElement, Point, PropsOf, Rich } from '../../../shared/src/workboard/types';
import { LIMITS } from '../../../shared/src/workboard/limits';
import { resolveProjectEntry } from '../project-files';
import { readFile } from './files';
import { colorOf, fail, idList, oneOf, only, point, word, type Args } from './tools-args';
import type { Draft } from './tools-draft';
import { bottomOrder, frameAt, namedFrame, placeBox, topOrder, wireOrder } from './tools-place';
import { pictureSize } from './tools-picture';

export const PLACE_KEYS = ['add', 'ref', 'at', 'near', 'size', 'frame'] as const;
const ROUTES = ['straight', 'elbow', 'curve'] as const;

/** A text of the board from the Markdown an agent wrote. */
export function richOf(value: unknown): Rich {
  if (typeof value !== 'string') return fail('"text" must be a text, in Markdown.');
  return fromTokens(marked.lexer(value));
}

/** The letters and the room of the texts of each kind, to fit a box to them. */
export const FITS: Readonly<Record<'sticky' | 'text' | 'shape', Fit>> = {
  sticky: { size: 14, min: [200, 140], most: 280, pad: 32 },
  text: { size: 16, min: [80, 32], most: 560, pad: 8 },
  shape: { size: 14, min: [160, 80], most: 280, pad: 32 },
};
/** A diamond, an ellipse or a cloud holds less of its box than a rectangle. */
const ROOMY: ReadonlySet<string> = new Set(['diamond', 'ellipse', 'cloud', 'triangle', 'star']);

function shapeSize(text: string, shape: string): Point {
  const [w, h] = fitBox(text, FITS.shape);
  return ROOMY.has(shape) ? [Math.round(w * 1.4), Math.round(h * 1.4)] : [w, h];
}

/** The properties of a new element, and the size it has when none was given. */
interface Made {
  element: Pick<NewElement, 'kind' | 'props'> & { alt?: string };
  size: Point;
}
interface Drawing {
  keys: readonly string[];
  make(draft: Draft, op: Args): Made;
}

function sticky(_draft: Draft, op: Args): Made {
  const text = richOf(op['text']);
  const props: PropsOf['sticky'] = { text, color: colorOf(op['color'], 'yellow'), size: 'auto' };
  return { element: { kind: 'sticky', props }, size: fitBox(plainText(text), FITS.sticky) };
}

function textBox(_draft: Draft, op: Args): Made {
  const text = richOf(op['text']);
  const props: PropsOf['text'] = { text, font: 'sans', size: FITS.text.size, color: colorOf(op['color'], 'ink'), align: 'left', ...(op['size'] === undefined && { auto: true }) };
  return { element: { kind: 'text', props }, size: fitBox(plainText(text), FITS.text) };
}

function shape(_draft: Draft, op: Args): Made {
  const form = oneOf(op['shape'] ?? 'roundRect', SHAPES, '"shape"');
  const text = op['text'] === undefined ? null : richOf(op['text']);
  const props: PropsOf['shape'] = { shape: form, fill: colorOf(op['color'], 'none'), line: { color: colorOf(op['color'], 'gray'), width: 1.5 }, ...(text && { text, size: FITS.shape.size }) };
  return { element: { kind: 'shape', props }, size: shapeSize(text ? plainText(text) : '', form) };
}

function frame(_draft: Draft, op: Args): Made {
  const props: PropsOf['frame'] = { title: word(op['title'], 'a frame\'s "title"'), fill: colorOf(op['color'], 'none') };
  return { element: { kind: 'frame', props }, size: [520, 360] };
}

function image(draft: Draft, op: Args): Made {
  const path = word(op['path'], 'an image\'s "path"');
  const { root } = draft.context.place.project;
  let natural: Point;
  try {
    resolveProjectEntry(root, path);
    natural = pictureSize(readFile(root, path, LIMITS.imageBytes).bytes);
  } catch {
    return fail(`There is no picture ${path} in the project's folder.`);
  }
  const props: PropsOf['image'] = { path, natural };
  const width = Math.min(480, Math.max(LIMITS.smallest, natural[0]));
  const alt = op['alt'] === undefined ? {} : { alt: word(op['alt'], '"alt"') };
  return { element: { kind: 'image', props, ...alt }, size: [width, Math.max(LIMITS.smallest, Math.round((natural[1] * width) / Math.max(1, natural[0])))] };
}

function icon(_draft: Draft, op: Args): Made {
  const props: PropsOf['icon'] = { name: word(op['name'], 'an icon\'s "name"'), color: colorOf(op['color'], 'ink'), stroke: 1.5 };
  return { element: { kind: 'icon', props }, size: [48, 48] };
}

export const DRAWINGS: Readonly<Record<string, Drawing>> = {
  sticky: { keys: ['text', 'color'], make: sticky },
  text: { keys: ['text', 'color'], make: textBox },
  shape: { keys: ['shape', 'text', 'color'], make: shape },
  frame: { keys: ['title', 'color', 'around'], make: frame },
  image: { keys: ['path', 'alt'], make: image },
  icon: { keys: ['name', 'color'], make: icon },
};

/** A frame around what is there: behind it, with room for its title, and what it surrounds is in it. */
function surround(draft: Draft, op: Args, made: Made): void {
  const members = idList(op['around'], '"around"').map((id) => draft.element(id));
  const [x, y, w, h] = grown(around(members.map(({ box }) => box)) ?? [0, 0, 0, 0], 24);
  const id = draft.freshId();
  draft.put({ ...made.element, id, box: [x, y - 24, w, h + 24], z: bottomOrder(draft) } as NewElement, op['ref']);
  for (const member of members) if (member.kind !== 'frame' && member.kind !== 'connector') draft.patch(member.id, { frame: id });
}

const isAroundSome = ({ around: ids, at, near }: Args): boolean => at === undefined && near === undefined && ids !== undefined && !(Array.isArray(ids) && ids.length === 0);

export function addDrawing(draft: Draft, drawing: Drawing, op: Args): void {
  only(op, [...PLACE_KEYS, ...drawing.keys], `add "${String(op['add'])}"`);
  const made = drawing.make(draft, op);
  const isFrame = made.element.kind === 'frame';
  if (isFrame && isAroundSome(op)) {
    surround(draft, op, made);
    return;
  }
  const inside = isFrame ? undefined : namedFrame(draft, op);
  const size = op['size'] === undefined ? made.size : point(op['size'], 'size');
  const box: Box = placeBox(draft, { size, at: op['at'], near: op['near'], frame: inside });
  const holder = isFrame ? undefined : (inside ?? frameAt(draft, box));
  const z = isFrame ? bottomOrder(draft) : topOrder(draft);
  draft.put({ ...made.element, id: draft.freshId(), box, z, ...(holder && { frame: holder }) } as NewElement, op['ref']);
}

/** The two elements that a "connect" names. */
function endsOf(draft: Draft, value: unknown): [BoardElement, BoardElement] {
  const [from, to, more] = idList(value, '"connect"').map((id) => draft.element(id));
  if (!from || !to || more) return fail('"connect" must be [fromId, toId].');
  if (from.id === to.id) return fail('A connector joins two different elements.');
  return from.kind === 'connector' || to.kind === 'connector' ? fail('A connector does not join connectors.') : [from, to];
}

export function connect(draft: Draft, op: Args): void {
  only(op, ['connect', 'ref', 'label', 'route', 'color'], 'connect');
  const ends = endsOf(draft, op['connect']);
  const [from, to] = ends;
  const route = op['route'] === undefined ? 'elbow' : oneOf(op['route'], ROUTES, '"route"');
  const label = op['label'] === undefined ? undefined : word(op['label'], '"label"');
  const link = { id: draft.freshId(), z: wireOrder(draft, ends), from: from.id, to: to.id, route, label, color: colorOf(op['color'], 'gray') };
  const wire = newConnector(link, (id) => draft.element(id).box);
  const holder = from.frame !== undefined && from.frame === to.frame ? from.frame : undefined;
  draft.put({ ...wire, ...(holder && { frame: holder }) }, op['ref']);
}
