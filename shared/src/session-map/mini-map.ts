// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small map in a corner of the session map: always all of it, with what is in sight marked on it.
import { CARD_WIDTH } from './layout';
import type { MapLayout, PlacedCard } from './layout';
import type { MapSession } from './types';

interface Size {
  width: number;
  height: number;
}
interface Spot {
  x: number;
  y: number;
}
/** The corner of the map in the window, and how large it is. */
interface MapSight extends Spot {
  zoom: number;
}
interface MiniMark extends Size, Spot {
  id: string;
  /** Its colour: a session's is its state's. */
  kind: MapSession['state'] | 'question' | 'thing';
  isDimmed: boolean;
}
/** How large it comes out, and how much smaller it is than the map, across and down. */
interface MiniMap extends Size {
  across: number;
  down: number;
  marks: MiniMark[];
}

/** A map of many projects is a long strip: thinner than this it could not be read, nor taken with a finger. */
const THINNEST = 56;
const SMALLEST_MARK = 1.5;

function markOf({ seen, x, y, height }: PlacedCard, across: number, down: number): MiniMark {
  const { node, isDimmed, isVeiled } = seen;
  const kind = node.kind === 'session' ? node.owner.state : node.kind;
  return { id: node.id, kind, isDimmed: isDimmed || isVeiled, x: x * across, y: y * down, width: Math.max(SMALLEST_MARK, CARD_WIDTH * across), height: Math.max(SMALLEST_MARK, height * down) };
}

/** All of the map in `most`. */
function miniMap({ cards, width, height }: Pick<MapLayout, 'cards' | 'width' | 'height'>, most: Size): MiniMap {
  const scale = Math.min(most.width / width, most.height / height);
  const mini = { width: Math.max(THINNEST, width * scale), height: Math.max(THINNEST, height * scale) };
  const [across, down] = [mini.width / width, mini.height / height];
  return { ...mini, across, down, marks: cards.map((card) => markOf(card, across, down)) };
}

/** What of the map is in the window, on the small one: never out of it. */
function miniSight({ width, height, across, down }: MiniMap, { x, y, zoom }: MapSight, window: Size): Size & Spot {
  const cut = (value: number, most: number): number => Math.max(0, Math.min(most, value));
  const [left, top] = [cut((-x / zoom) * across, width), cut((-y / zoom) * down, height)];
  return { x: left, y: top, width: cut(((window.width - x) / zoom) * across, width) - left, height: cut(((window.height - y) / zoom) * down, height) - top };
}

/** The map moved so that a point of the small one is in the middle of the window. */
function sightAt({ across, down }: MiniMap, at: Spot, zoom: number, window: Size): MapSight {
  return { zoom, x: window.width / 2 - (at.x / across) * zoom, y: window.height / 2 - (at.y / down) * zoom };
}

export { miniMap, miniSight, sightAt };
export type { MapSight, MiniMap, MiniMark };
