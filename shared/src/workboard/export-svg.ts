// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// export-svg.ts — a board, or part of it, as an SVG drawing: shapes, words and pictures held in it. No script, no foreign
// object and no address outside it.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { escapeXml, textSvg, type TextLook } from './export-svg-text';
import { fitSize } from './fit';
import { around, grown, listed } from './geometry';
import { byOrder } from './order';
import { fromPlain } from './rich';
import { shapePath, textRoom } from './shape-paths';
import type { BoardElement, Box, Cap, ElementWith, Point } from './types';
import { readWidget } from './widgets/registry';
import { pointAlong, wirePath, wireText, type WirePath } from './wires';

/** The colours of the theme the drawing is made with. */
interface SvgColors {
  fill: (color: string) => string;
  line: (color: string) => string;
  ground: string;
  ink: string;
  faint: string;
  block: string;
  veil: string;
}
interface SvgOptions {
  colors: SvgColors;
  /** The pictures by their path, as data addresses. */
  pictures: ReadonlyMap<string, string>;
  /** With no ground under it, to be drawn over something else. */
  isBare?: boolean;
}
interface Scene extends SvgOptions {
  boxOf: (id: string) => Box | undefined;
}
interface Drawing {
  svg: string;
  width: number;
  height: number;
}

const MARGIN = 24;
const DASHES = { dashed: ' stroke-dasharray="6 4"', dotted: ' stroke-dasharray="2 4"' } as const;

const rect = ([x, y, w, h]: Box, radius: number, paint: string): string => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radius}" ${paint}/>`;
const words = (scene: Scene, over: Partial<TextLook> & { size: number }): TextLook => ({ color: scene.colors.ink, align: 'left', colorOf: scene.colors.line, ...over });

function sticky({ box, props }: ElementWith<'sticky'>, scene: Scene): string {
  const [x, y, w, h] = box;
  const size = props.size === 'auto' ? fitSize(props.text, w - 28, h - 28) : props.size;
  return rect(box, 4, `fill="${scene.colors.fill(props.color)}"`) + textSvg(props.text, [x + 14, y + 12, w - 28, h - 24], words(scene, { size }));
}

const FONTS = { sans: "-apple-system, 'Segoe UI', Roboto, sans-serif", serif: 'Georgia, serif', mono: 'ui-monospace, Menlo, monospace' } as const;

function textBox({ box, props }: ElementWith<'text'>, scene: Scene): string {
  const { text, size, color, align, font } = props;
  return textSvg(text, box, words(scene, { size, align, font: FONTS[font], color: scene.colors.line(color) }));
}

function shape({ box, props }: ElementWith<'shape'>, scene: Scene): string {
  const [x, y, w, h] = box;
  const { line, fill, text, size = 14, color, valign = 'middle' } = props;
  const dash = line.dash ? DASHES[line.dash] : '';
  const path = `<path transform="translate(${x} ${y})" d="${shapePath(props.shape, w, h)}" fill="${scene.colors.fill(fill)}" stroke="${scene.colors.line(line.color)}" stroke-width="${line.width}"${dash}/>`;
  if (!text) return path;
  const [left, top, width, height] = textRoom(props.shape, w, h);
  return path + textSvg(text, [x + left, y + top, width, height], words(scene, { size, align: 'center', valign, ...(color && { color: scene.colors.line(color) }) }));
}

function frame({ box, props }: ElementWith<'frame'>, scene: Scene): string {
  const [x, y, w] = box;
  const fill = props.fill === 'none' ? scene.colors.veil : scene.colors.fill(props.fill);
  return rect(box, 10, `fill="${fill}" fill-opacity="0.6" stroke="${scene.colors.faint}"`) + textSvg(fromPlain(props.title), [x, y - 24, Math.max(w, 200), 20], words(scene, { size: 14 }));
}

function image({ box, props }: ElementWith<'image'>, scene: Scene): string {
  const data = scene.pictures.get(props.path);
  const [x, y, w, h] = box;
  return data?.startsWith('data:') ? `<image x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice" href="${escapeXml(data)}"/>` : rect(box, 6, `fill="${scene.colors.block}" stroke="${scene.colors.faint}"`);
}

function widget({ box, props, name }: ElementWith<'widget'>, scene: Scene): string {
  const known = readWidget(props);
  const [x, y, w, h] = box;
  const title = name ?? (known ? known.def.summary(known.data) : props.widget);
  const head = textSvg(fromPlain(title), [x + 12, y + 8, w - 24, 20], words(scene, { size: 13 }));
  const about = textSvg(fromPlain(known ? known.def.title : 'Widget'), [x + 12, y + 38, w - 24, h - 44], words(scene, { size: 12, color: scene.colors.faint }));
  return rect(box, 8, `fill="${scene.colors.block}" stroke="${scene.colors.faint}"`) + head + about;
}

/** The head of an end: drawn as it is, as not every reader of SVG takes a marker's colour from its line. */
function head(cap: Cap, [x, y]: Point, [fx, fy]: Point, color: string): string {
  if (cap === 'none') return '';
  const angle = (Math.atan2(y - fy, x - fx) * 180) / Math.PI;
  const shapes: Readonly<Record<Exclude<Cap, 'none'>, string>> = {
    arrow: `<path d="M-8 -4L0 0L-8 4" fill="none" stroke="${color}" stroke-width="1.6"/>`,
    triangle: `<path d="M-10 -5L0 0L-10 5z" fill="${color}"/>`,
    circle: `<circle cx="-3.5" r="3.5" fill="${color}"/>`,
    diamond: `<path d="M-10 0L-5 -4L0 0L-5 4z" fill="${color}"/>`,
    bar: `<path d="M-1 -6V6" stroke="${color}" stroke-width="2"/>`,
  };
  return `<g transform="translate(${x} ${y}) rotate(${Math.round(angle)})">${shapes[cap]}</g>`;
}

function heads({ points }: WirePath, start: Cap, end: Cap, color: string): string {
  const [first = [0, 0] as Point, second = first] = points;
  const last = points.at(-1) ?? first;
  const before = points.at(-2) ?? first;
  return head(start, first, second, color) + head(end, last, before, color);
}

function connector({ props }: ElementWith<'connector'>, scene: Scene): string {
  const path = wirePath(props, scene.boxOf);
  if (!path) return '';
  const { line, start, end, label } = props;
  const color = line.color === 'gray' ? scene.colors.faint : scene.colors.line(line.color);
  const way = `<path d="${wireText(path)}" fill="none" stroke="${color}" stroke-width="${line.width}"${line.dash ? DASHES[line.dash] : ''}/>${heads(path, start, end, color)}`;
  if (!label?.text) return way;
  const [x, y] = pointAlong(path, label.at);
  const width = label.text.length * 7 + 14;
  return way + rect([x - width / 2, y - 10, width, 20], 5, `fill="${scene.colors.ground}" stroke="${scene.colors.faint}"`) + textSvg(fromPlain(label.text), [x - width / 2, y - 8, width, 16], words(scene, { size: 12, align: 'center' }));
}

function drawn(element: BoardElement, scene: Scene): string {
  switch (element.kind) {
    case 'sticky':
      return sticky(element, scene);
    case 'text':
      return textBox(element, scene);
    case 'shape':
      return shape(element, scene);
    case 'frame':
      return frame(element, scene);
    case 'image':
      return image(element, scene);
    case 'widget':
      return widget(element, scene);
    case 'connector':
      return connector(element, scene);
    default:
      return '';
  }
}

/** Frames at the back, connectors over them, then the rest: as the board draws them. */
const DEPTHS: Readonly<Partial<Record<BoardElement['kind'], number>>> = { frame: 0, connector: 1 };
const depth = ({ kind }: BoardElement): number => DEPTHS[kind] ?? 2;

function roomOf(element: BoardElement, boxOf: Scene['boxOf']): Box | null {
  if (element.kind === 'frame') return [element.box[0], element.box[1] - 24, element.box[2], element.box[3] + 24];
  if (element.kind !== 'connector') return element.box;
  const path = wirePath(element.props, boxOf);
  return path ? around(path.points.map(([x, y]) => [x, y, 0, 0])) : null;
}

/** `all` also has what the connectors end on, when it is not drawn. */
function boardSvg(elements: readonly BoardElement[], all: readonly BoardElement[], options: SvgOptions): Drawing {
  const boxes = new Map(all.map(({ id, box }) => [id, box]));
  const scene: Scene = { ...options, boxOf: (id) => boxes.get(id) };
  const shown = elements.filter(({ hidden, kind }) => !hidden && kind !== 'group').sort((a, b) => depth(a) - depth(b) || byOrder(a, b));
  const room = around(shown.flatMap((element) => listed(roomOf(element, scene.boxOf)))) ?? [0, 0, 1, 1];
  const [x, y, width, height] = grown(room, MARGIN).map(Math.round) as unknown as Box;
  const body = shown.map((element) => drawn(element, scene)).join('\n');
  const ground = options.isBare ? '' : rect([x, y, width, height], 0, `fill="${options.colors.ground}"`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}">\n${ground}\n${body}\n</svg>\n`;
  return { svg, width, height };
}

export type { Drawing, SvgColors };
export { boardSvg };
