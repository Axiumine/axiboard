// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session map as a file: a drawing, a picture or an indented list, of what the filters leave in sight.
import { mapMarkdown } from '../../../../shared/src/session-map/export-markdown';
import { mapSvg } from '../../../../shared/src/session-map/export-svg';
import type { MapLayout } from '../../../../shared/src/session-map/layout';
import type { SeenMap } from '../../../../shared/src/session-map/filters';
import { MAP_WORDS, mapPalette } from './map-words';

export type MapFormat = 'svg' | 'png' | 'md';

export const MAP_FORMATS: readonly (readonly [MapFormat, string, string])[] = [
  ['svg', 'SVG', 'sharp at any size'],
  ['png', 'PNG', 'a picture'],
  ['md', 'Markdown', 'an indented list'],
];

/** What a canvas can be: past it the picture comes out empty. */
const LONGEST = 16_000;
/** Twice the size on screen, for who enlarges it. */
const SHARP = 2;

function drawing(map: Element, layout: MapLayout): string {
  const pen = document.createElement('canvas').getContext('2d');
  const measure = pen
    ? (text: string, size: number, weight: number): number => {
        pen.font = `${weight} ${size}px Inter, system-ui, sans-serif`;
        return pen.measureText(text).width;
      }
    : undefined;
  return mapSvg(layout, { words: MAP_WORDS, palette: mapPalette(map), ...(measure ? { measure } : {}) });
}

/** The drawing as a picture, as large as a canvas can be. */
async function picture(svg: string): Promise<Blob> {
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const scale = Math.min(SHARP, LONGEST / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The map is too large for a picture: export it as SVG.'))), 'image/png');
  });
}

/** Electron asks where to save what a page downloads. */
function download(blob: Blob, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  // The download has read it by then.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

export async function exportMap(format: MapFormat, map: Element, shown: { seen: SeenMap; layout: MapLayout }): Promise<void> {
  const name = `session-map.${format}`;
  if (format === 'md') {
    download(new Blob([mapMarkdown(shown.seen, MAP_WORDS)], { type: 'text/markdown' }), name);
    return;
  }
  const svg = drawing(map, shown.layout);
  download(format === 'svg' ? new Blob([svg], { type: 'image/svg+xml' }) : await picture(svg), name);
}
