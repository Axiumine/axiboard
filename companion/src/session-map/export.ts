// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is in sight of the map, saved or shared as a drawing, a picture or a list.
import { Alert } from 'react-native';

import { shareFrom } from '@/files/download';
import { mapMarkdown } from '@axiboard/shared/session-map/export-markdown';
import { mapSvg } from '@axiboard/shared/session-map/export-svg';
import type { SeenMap } from '@axiboard/shared/session-map/filters';
import { layoutMap } from '@axiboard/shared/session-map/layout';

import { MAP_PALETTE } from './palette';
import { MAP_WORDS } from './words';

export type ExportKind = 'svg' | 'png' | 'md';

/** A PNG of an SVG, as base64: each platform draws it its own way (png.tsx, png.web.tsx). */
export type DrawPng = (svg: string, size: { width: number; height: number }) => Promise<string>;

/** The drawing and the size it says it has. */
export function drawing(seen: SeenMap): { svg: string; width: number; height: number } {
  const svg = mapSvg(layoutMap(seen.roots), { words: MAP_WORDS, palette: MAP_PALETTE });
  const [, width, height] = /^<svg [^>]*?width="(\d+)" height="(\d+)"/.exec(svg)!;
  return { svg, width: Number(width), height: Number(height) };
}

const day = (now: Date): string => [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-');

/** Never asked: what is shared is already here. */
const here = () => Promise.reject(new Error('The map is made on this device'));

export async function exportMap(kind: ExportKind, seen: SeenMap, png: DrawPng): Promise<void> {
  const name = `session-map-${day(new Date())}.${kind}`;
  try {
    if (kind === 'md') await shareFrom(here, name, { text: mapMarkdown(seen, MAP_WORDS) });
    else {
      const { svg, ...size } = drawing(seen);
      await shareFrom(here, name, kind === 'svg' ? { text: svg } : { base64: await png(svg, size) });
    }
  } catch (err: any) {
    Alert.alert('Could not export the map', err?.message || String(err));
  }
}
