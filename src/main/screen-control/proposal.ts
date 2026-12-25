// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Asks whoever thinks what comes next, with a picture of the window. An answer
// that cannot be used is asked for once more, with what is wrong with it.

import { providerLabel, type WorkChoice } from '../../../shared/src/settings-work';
import type { Thinker } from '../reasoning/thinker';
import type { Shot } from '../screen/shots';
import { Refusal, refuse } from '../session-control-messages';
import { againMessage, frameOf, nextMessage, nextSchema, nextSystem, readNext, type Next, type NextAsked } from './next-act';

interface Asking {
  thinker: Pick<Thinker, 'ask'>;
  who: WorkChoice;
  signal: AbortSignal;
  /** A picture is on its way. */
  sent: () => void;
}

const NEXT_TOKENS = 500;

/** What an answer says to do, or what is wrong with it. */
function readable(read: () => Next): { next: Next } | { problem: string } {
  try {
    return { next: read() };
  } catch (err) {
    if (!(err instanceof Refusal)) throw err;
    return { problem: err.message };
  }
}

export async function askNext(shot: Shot, asked: Omit<NextAsked, 'frame'>, { thinker, who, signal, sent }: Asking): Promise<Next> {
  const { apps } = asked.step;
  const frame = frameOf(shot, who.provider === 'local');
  const schema = nextSchema(apps);
  const image = shot.picture.encode(shot.part, frame.image);
  const ask = async (user: string): Promise<ReturnType<typeof readable>> => {
    sent();
    const answer = await thinker.ask({ system: nextSystem(schema), user, schema, images: [image], maxTokens: NEXT_TOKENS }, { who, signal, sent: () => {} });
    return readable(() => readNext(answer, { apps, map: frame.map }));
  };
  const message = nextMessage({ ...asked, frame });
  const first = await ask(message);
  if ('next' in first) return first.next;
  const second = await ask(againMessage(message, first.problem));
  return 'next' in second ? second.next : refuse(`${providerLabel(who.provider)} answered twice with something that cannot be used, so it stopped. ${second.problem}`);
}
