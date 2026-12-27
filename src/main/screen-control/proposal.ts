// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Asks whoever thinks what comes next, with a picture of the window.

import type { WorkChoice } from '../../../shared/src/settings-work';
import { askTwice } from '../reasoning/ask-twice';
import type { Thinker } from '../reasoning/thinker';
import { frameOf } from '../screen/frame';
import type { Shot } from '../screen/shots';
import { nextMessage, nextSchema, nextSystem, readNext, type Next, type NextAsked } from './next-act';

interface Asking {
  thinker: Pick<Thinker, 'ask'>;
  who: WorkChoice;
  signal: AbortSignal;
  /** A picture is on its way. */
  sent: () => void;
}

const NEXT_TOKENS = 500;

export async function askNext(shot: Shot, asked: Omit<NextAsked, 'frame'>, { thinker, ...asking }: Asking): Promise<Next> {
  const { apps } = asked.step;
  const frame = frameOf(shot, asking.who.provider === 'local');
  const schema = nextSchema(apps);
  return askTwice(
    thinker,
    {
      system: nextSystem(schema),
      user: nextMessage({ ...asked, frame }),
      schema,
      images: [shot.picture.encode(shot.part, frame.image)],
      maxTokens: NEXT_TOKENS,
      read: (answer) => readNext(answer, { apps, map: frame.map }),
    },
    asking,
  );
}
