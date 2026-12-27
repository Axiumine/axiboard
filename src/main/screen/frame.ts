// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How a picture of a window is shown to whoever thinks, and what the places
// they give in it are on the screen.

import { refuse } from '../session-control-messages';
import { fitted, ShotMap, type Size } from './coordinates';
import type { Shot } from './shots';

/** The picture as it is sent, and the units its places are given in. */
export interface Frame {
  image: Size;
  map: ShotMap;
  units: string;
}

/** What the local model was measured with: the long side of a picture, and places from 0 to 1000 on both axes, whatever its size. */
const LOCAL_SIDE = 1440;
const THOUSANDTHS = 1000;

/** Smaller or larger: in a small picture it misses what it finds in the same one made larger. */
function asMeasured({ width, height }: Size): Size {
  const by = LOCAL_SIDE / Math.max(width, height);
  return { width: Math.max(1, Math.round(width * by)), height: Math.max(1, Math.round(height * by)) };
}

/** How a shot is shown to the local model, or to one that counts in pixels. */
export function frameOf({ part, area }: Pick<Shot, 'part' | 'area'>, isLocal: boolean): Frame {
  const on = area ?? refuse('The system does not say where this window is, so nothing can be done in it.');
  if (isLocal) {
    // From 0 to 1000 there are 1001 places.
    return { image: asMeasured(part), map: new ShotMap({ width: THOUSANDTHS + 1, height: THOUSANDTHS + 1 }, on), units: 'Places go from 0 to 1000 on both axes, whatever the size of the picture.' };
  }
  const image = fitted(part);
  return { image, map: new ShotMap(image, on), units: `The picture is ${image.width} by ${image.height} pixels, and places are in its pixels, from its top left corner.` };
}
