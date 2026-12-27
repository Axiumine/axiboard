// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One question to whoever thinks, with an answer the app has to read. One that
// cannot be used is asked for once more, with what is wrong with it.

import { providerLabel } from '../../../shared/src/settings-work';
import { Refusal, refuse } from '../session-control-messages';
import type { Asking, OneQuestion, Thinker } from './thinker';

/** The question, and what reads its answer: it ends with a Refusal, for whoever gave it, when it cannot. */
export interface Readable<Read> extends OneQuestion {
  read: (answer: string) => Read;
}

const againMessage = (message: string, problem: string): string => `${message}\n\nYour last answer could not be used: ${problem} Answer again, with one JSON object that follows the schema.`;

function readable<Read>(read: () => Read): { is: Read } | { problem: string } {
  try {
    return { is: read() };
  } catch (err) {
    if (!(err instanceof Refusal)) throw err;
    return { problem: err.message };
  }
}

export async function askTwice<Read>(thinker: Pick<Thinker, 'ask'>, { read, ...question }: Readable<Read>, asking: Asking): Promise<Read> {
  const ask = async (user: string): Promise<ReturnType<typeof readable<Read>>> => {
    const answer = await thinker.ask({ ...question, user }, asking);
    return readable(() => read(answer));
  };
  const first = await ask(question.user);
  if ('is' in first) return first.is;
  const second = await ask(againMessage(question.user, first.problem));
  return 'is' in second ? second.is : refuse(`${providerLabel(asking.who.provider)} answered twice with something that cannot be used, so it stopped. ${second.problem}`);
}
