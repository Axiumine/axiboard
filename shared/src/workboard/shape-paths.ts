// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shape-paths.ts — the outline of each shape as the `d` of an SVG path, at a size: the canvas and the exports draw the same.
// And the room inside it for its words.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { isShape } from './shapes';
import type { ShapeName } from './shapes';
import type { Box } from './types';

type Path = (w: number, h: number) => string;

const r = (value: number): number => Math.round(value * 10) / 10;
/** A closed way through points given as parts of the width and the height. */
const polygon =
  (points: readonly (readonly [number, number])[]): Path =>
  (w, h) => {
    const way = points.map(([x, y]) => `${r(x * w)} ${r(y * h)}`).join('L');
    return `M${way}Z`;
  };

function rounded(w: number, h: number, radius: number): string {
  const c = Math.min(radius, w / 2, h / 2);
  return `M${c} 0H${r(w - c)}Q${w} 0 ${w} ${c}V${r(h - c)}Q${w} ${h} ${r(w - c)} ${h}H${c}Q0 ${h} 0 ${r(h - c)}V${c}Q0 0 ${c} 0Z`;
}

const ellipse: Path = (w, h) => `M0 ${r(h / 2)}A${r(w / 2)} ${r(h / 2)} 0 1 0 ${w} ${r(h / 2)}A${r(w / 2)} ${r(h / 2)} 0 1 0 0 ${r(h / 2)}Z`;

const STAR = [
  [0.5, 0],
  [0.62, 0.36],
  [1, 0.38],
  [0.7, 0.62],
  [0.81, 1],
  [0.5, 0.78],
  [0.19, 1],
  [0.3, 0.62],
  [0, 0.38],
  [0.38, 0.36],
] as const;

const PATHS: Readonly<Record<ShapeName, Path>> = {
  rect: (w, h) => `M0 0H${w}V${h}H0Z`,
  roundRect: (w, h) => rounded(w, h, 10),
  ellipse,
  diamond: polygon([
    [0.5, 0],
    [1, 0.5],
    [0.5, 1],
    [0, 0.5],
  ]),
  triangle: polygon([
    [0.5, 0],
    [1, 1],
    [0, 1],
  ]),
  parallelogram: polygon([
    [0.2, 0],
    [1, 0],
    [0.8, 1],
    [0, 1],
  ]),
  hexagon: polygon([
    [0.2, 0],
    [0.8, 0],
    [1, 0.5],
    [0.8, 1],
    [0.2, 1],
    [0, 0.5],
  ]),
  cylinder: (w, h) => {
    const e = r(Math.min(h / 6, w / 4));
    return `M0 ${e}A${r(w / 2)} ${e} 0 0 1 ${w} ${e}V${r(h - e)}A${r(w / 2)} ${e} 0 0 1 0 ${r(h - e)}ZM0 ${e}A${r(w / 2)} ${e} 0 0 0 ${w} ${e}`;
  },
  document: (w, h) => `M0 0H${w}V${r(h * 0.86)}C${r(w * 0.72)} ${r(h * 0.66)} ${r(w * 0.28)} ${r(h * 1.14)} 0 ${r(h * 0.88)}Z`,
  cloud: (w, h) =>
    `M${r(w * 0.22)} ${r(h * 0.86)}C${r(-w * 0.04)} ${r(h * 0.86)} ${r(-w * 0.04)} ${r(h * 0.42)} ${r(w * 0.18)} ${r(h * 0.4)}C${r(w * 0.16)} ${r(h * 0.04)} ${r(w * 0.56)} ${r(-h * 0.08)} ${r(w * 0.66)} ${r(h * 0.24)}C${r(w * 0.9)} ${r(h * 0.14)} ${r(w * 1.08)} ${r(h * 0.5)} ${r(w * 0.86)} ${r(h * 0.6)}C${r(w * 1.02)} ${r(h * 0.88)} ${r(w * 0.68)} ${r(h * 1.06)} ${r(w * 0.54)} ${r(h * 0.84)}C${r(w * 0.46)} ${r(h * 1.02)} ${r(w * 0.26)} ${r(h)} ${r(w * 0.22)} ${r(h * 0.86)}Z`,
  star: polygon(STAR),
  arrow: polygon([
    [0, 0.28],
    [0.6, 0.28],
    [0.6, 0],
    [1, 0.5],
    [0.6, 1],
    [0.6, 0.72],
    [0, 0.72],
  ]),
  callout: polygon([
    [0, 0],
    [1, 0],
    [1, 0.76],
    [0.44, 0.76],
    [0.2, 1],
    [0.24, 0.76],
    [0, 0.76],
  ]),
};

/** The parts of the box, from its corner, that words do not go into: left, top, right, bottom. */
const INSETS: Readonly<Partial<Record<ShapeName, Box>>> = {
  ellipse: [0.12, 0.12, 0.12, 0.12],
  diamond: [0.22, 0.22, 0.22, 0.22],
  triangle: [0.22, 0.45, 0.22, 0.04],
  parallelogram: [0.16, 0, 0.16, 0],
  hexagon: [0.14, 0, 0.14, 0],
  cylinder: [0, 0.22, 0, 0.08],
  document: [0, 0, 0, 0.16],
  cloud: [0.16, 0.22, 0.16, 0.18],
  star: [0.28, 0.34, 0.28, 0.2],
  arrow: [0.04, 0.28, 0.22, 0.28],
  callout: [0, 0, 0, 0.24],
};

const shapePath = (shape: string, w: number, h: number): string => PATHS[isShape(shape) ? shape : 'rect'](w, h);

/** The room for words in a shape of a size, with the air around them. */
function textRoom(shape: string, w: number, h: number): Box {
  const [left, top, right, bottom] = INSETS[shape as ShapeName] ?? [0, 0, 0, 0];
  const x = w * left + 8;
  const y = h * top + 6;
  return [r(x), r(y), r(Math.max(0, w - x - w * right - 8)), r(Math.max(0, h - y - h * bottom - 6))];
}

export { shapePath, textRoom };
