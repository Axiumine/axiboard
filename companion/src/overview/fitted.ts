// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// On a computer a card of the grid is as high as what it shows, its place in the layout at most, and the cards under it
// come up: no holes, as on the desktop.
import { useCallback, useState } from 'react';

import { GAP } from './fit';
import type { CardFrame } from './frames';

/** `fits`: `height` is what the card takes now, `most` what its place gives it. */
export type FittedFrame = CardFrame & { fits?: boolean; most?: number };

type Placed = CardFrame & { top: number; height: number };

const isPlaced = (frame: CardFrame): frame is Placed => frame.top !== undefined && frame.height !== undefined;

const shareColumns = (a: CardFrame, b: CardFrame): boolean => a.left < b.left + b.width && b.left < a.left + a.width;

/** The frames of a grid with each card as high as `measured` says, stacked in the order of the layout. */
export function fittedFrames(frames: readonly CardFrame[], measured: ReadonlyMap<string, number>): FittedFrame[] {
  const placed: Placed[] = [];
  const tops = new Map<string, FittedFrame>();
  for (const frame of [...frames.filter(isPlaced)].sort((a, b) => a.top - b.top || a.left - b.left)) {
    const height = Math.min(measured.get(frame.id) ?? frame.height, frame.height);
    const top = placed.filter((other) => shareColumns(other, frame)).reduce((low, other) => Math.max(low, other.top + other.height + GAP), 0);
    placed.push({ ...frame, top, height });
    tops.set(frame.id, { ...frame, top, height, fits: true, most: frame.height });
  }
  return frames.map((frame) => tops.get(frame.id) ?? frame);
}

/** `frames` as they are, or fitted to the heights the cards tell; `tell` takes each of them. */
export function useFittedFrames(frames: CardFrame[], fit: boolean): [FittedFrame[], (id: string, height: number) => void] {
  const [measured, setMeasured] = useState<ReadonlyMap<string, number>>(() => new Map());
  // A card of a tab out of sight tells that it is 0 high.
  const tell = useCallback((id: string, height: number) => {
    if (height) setMeasured((now) => (now.get(id) === height ? now : new Map(now).set(id, height)));
  }, []);
  return [fit ? fittedFrames(frames, measured) : frames, tell];
}
