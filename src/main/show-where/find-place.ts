// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Finds the place of a step in the picture of a window. The local model is
// asked twice: tried with twelve things that were not in a window, it gave a
// place for seven of them. A second, short question, about that place alone,
// took six of the seven away. It also lost two of eleven places that were
// right: to be shown nothing is the better error.

import { askTwice } from '../reasoning/ask-twice';
import type { Asking, Thinker } from '../reasoning/thinker';
import { partAround } from '../screen-control/same-place';
import type { Point, Size } from '../screen/coordinates';
import { frameOf } from '../screen/frame';
import type { Shot } from '../screen/shots';
import { CHECK_SCHEMA, CHECK_SYSTEM, checkMessage, readCheck } from './check-request';
import { readWhere, WHERE_SCHEMA, WHERE_SYSTEM, whereMessage, type WhereAsked } from './where-request';

const TOKENS = 300;
const CHECK_TOKENS = 120;
/** What of the picture the second question is about, in pixels of the one that was sent: a row or a field with its label. */
const AROUND: Size = { width: 640, height: 200 };
const THOUSANDTHS = 1000;

/** The place in points of the screen; null when it is not there. */
export async function findPlace(shot: Shot, asked: Omit<WhereAsked, 'units'>, thinker: Pick<Thinker, 'ask'>, asking: Asking): Promise<Point | null> {
  const isLocal = asking.who.provider === 'local';
  const { image, map, units } = frameOf(shot, isLocal);
  const { at } = await askTwice(
    thinker,
    {
      system: WHERE_SYSTEM,
      user: whereMessage({ ...asked, units }),
      schema: WHERE_SCHEMA,
      images: [shot.picture.encode(shot.part, image)],
      maxTokens: TOKENS,
      read: (answer) => readWhere(answer, map),
    },
    asking,
  );
  if (!at || !isLocal) return at;
  // How many pixels of the picture one of those that were sent is.
  const by = shot.part.width / image.width;
  const { part, at: middle } = partAround(shot, at, { width: AROUND.width * by, height: AROUND.height * by });
  const place = { x: Math.round((middle.x / part.width) * THOUSANDTHS), y: Math.round((middle.y / part.height) * THOUSANDTHS) };
  const isThere = await askTwice(
    thinker,
    {
      system: CHECK_SYSTEM,
      user: checkMessage(asked.text, place),
      schema: CHECK_SCHEMA,
      maxTokens: CHECK_TOKENS,
      read: readCheck,
      images: [shot.picture.encode(part, { width: Math.max(1, Math.round(part.width / by)), height: Math.max(1, Math.round(part.height / by)) })],
    },
    asking,
  );
  return isThere ? at : null;
}
