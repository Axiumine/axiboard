// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// check.ts — whether a value is an element of a board: what comes from a page, a phone, a file or an agent is looked at here
// before it is kept. What a widget holds is its own to check (widgets/registry.ts).
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { color } from './colors';
import { either, flag, isRecord, listOf, number, oneOf, record, string, tuple } from './fields';
import type { Check } from './fields';
import { LIMITS } from './limits';
import { isOrder } from './order';
import { richCheck } from './rich';
import { SHAPES } from './shapes';
import type { ElementKind, NewElement } from './types';

const ID = /^[0-9A-Za-z_-]{1,64}$/;
const id: Check = (value, at) => (typeof value === 'string' && ID.test(value) ? null : `${at} must be an id`);
const place = number(-LIMITS.reach, LIMITS.reach);
const side = number(0, LIMITS.side);
const box = tuple(place, place, side, side);
const fraction = number(0, 1);
const order: Check = (value, at) => (isOrder(value) ? null : `${at} is not an order`);

const line = record({ color, width: number(0, 40) }, { dash: oneOf('dashed', 'dotted') });
const anchor = either('auto, n, e, s, w or [across, down]', oneOf('auto', 'n', 'e', 's', 'w'), tuple(fraction, fraction));
const end = either('{el, anchor} or {at:[x,y]}', record({ el: id, anchor }), record({ at: tuple(place, place) }));
const cap = oneOf('none', 'arrow', 'triangle', 'circle', 'diamond', 'bar');
const fontSize = number(6, 400);
const align = oneOf('left', 'center', 'right', 'justify');
const stroke = record({ tool: oneOf('pen', 'pencil', 'highlighter'), color, width: number(0.25, 80), pts: listOf(place, LIMITS.strokeNumbers) });

/** A file of the project's folder by its path from there: never one that leads out of it. */
const projectPath: Check = (value, at) => {
  const isInside = typeof value === 'string' && value.length > 0 && value.length <= 1000 && !/^(?:[\\/]|[A-Za-z]:)/.test(value) && !value.split(/[\\/]/).includes('..') && !value.includes('\0');
  return isInside ? null : `${at} must be a path inside the project's folder`;
};

const PROPS: Readonly<Record<ElementKind, Check>> = {
  sticky: record({ text: richCheck, color, size: either('auto or a number', oneOf('auto'), fontSize) }),
  text: record({ text: richCheck, font: oneOf('sans', 'serif', 'mono'), size: fontSize, color, align }, { auto: flag }),
  shape: record({ shape: oneOf(...SHAPES), fill: color, line }, { text: richCheck, size: fontSize, color, valign: oneOf('top', 'middle', 'bottom') }),
  connector: record({ from: end, to: end, route: oneOf('straight', 'elbow', 'curve'), start: cap, end: cap, line }, { label: record({ text: string(500), at: fraction }), bend: listOf(place, 20) }),
  ink: record({ strokes: listOf(stroke, LIMITS.strokes) }),
  frame: record({ title: string(200), fill: color }, { order: number(0, 100_000), folded: flag }),
  group: record({}),
  image: record({ path: projectPath, natural: tuple(side, side) }, { crop: tuple(fraction, fraction, fraction, fraction), radius: number(0, 500), decorative: flag }),
  icon: record({ name: string(80, 1), color, stroke: number(0.25, 8) }),
  widget: record({ widget: string(40, 1), v: number(1, 10_000), data: (value, at) => (isRecord(value) ? null : `${at} must be an object`) }),
};

/** The fields of where an element is, which a change may take away but for the first two. */
const PLACE: Readonly<Record<string, Check>> = {
  box,
  z: order,
  rot: number(0, 359.999),
  flip: oneOf('h', 'v', 'hv'),
  parent: id,
  frame: id,
  lock: flag,
  layer: oneOf('bg'),
  hidden: flag,
  name: string(200),
  alt: string(2000),
};
const { box: boxCheck, z: orderCheck, ...RESTING } = PLACE;
const whole = record({ id, box: boxCheck ?? box, z: orderCheck ?? order }, RESTING);

const isKind = (value: unknown): value is ElementKind => typeof value === 'string' && Object.hasOwn(PROPS, value);
const KINDS: readonly string[] = Object.keys(PROPS);

const isTooLarge = (value: unknown): boolean => JSON.stringify(value).length > LIMITS.bytes;

type Checked = { ok: true; element: NewElement } | { ok: false; error: string };

/** An element as it was given, once it is one. `at` is what the error calls it. */
function checkElement(value: unknown, at = 'element'): Checked {
  if (!isRecord(value)) return { ok: false, error: `${at} must be an object` };
  const { kind } = value;
  if (!isKind(kind)) return { ok: false, error: `${at}.kind must be one of: ${KINDS.join(', ')}` };
  const wrong = whole(value, at) ?? PROPS[kind](value['props'], `${at}.props`);
  if (wrong) return { ok: false, error: wrong };
  if (isTooLarge(value)) return { ok: false, error: `${at} holds too much: at most ${LIMITS.bytes} characters` };
  return { ok: true, element: value as unknown as NewElement };
}

export type { Checked };
export { PLACE, checkElement, isKind, projectPath };
