// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions about the screen of this Mac, for a paired phone. They are not
// among the ones that any device answers (ipc/confirmations.ts): a yes counts
// only when the phone signed it, with a key that an administrator of the Mac let
// in, and the program that sees looks at the signature itself (screen/signed-yes.ts).
// So a device that somebody else added to the paired ones can say nothing here.
// It is not even told what is asked. A no takes no signature.

import type { Confirmation } from '../common/ipc/confirmations-api';
import type { Confirmations } from './manage/confirmations';
import { allow } from './remote-api';
import { fields, isBool, isString, optional, type Check } from './remote-checks';
import type { ClientHandle } from './remote-server-client';
import type { SignedYes, Signature } from './screen/signed-yes';

interface ScreenYesDeps {
  confirmations: () => Pick<Confirmations, 'toSign' | 'wishOf' | 'answerSigned'>;
  signedYes: Pick<SignedYes, 'isHere' | 'phoneOf' | 'meet' | 'add' | 'textFor' | 'take' | 'takeBack'>;
}

/** What a phone may do here: 'sign', say yes; 'meet', ask to be let in; 'nothing', where no program checks a signature. */
export interface ScreenQuestions {
  can: 'sign' | 'meet' | 'nothing';
  questions: Confirmation[];
}

const NOT_OPEN = 'This question was answered or closed already.';
const NOT_LET_IN = 'This phone may not say yes to the screen of this Mac yet.';
const NOT_HERE = 'This computer takes no yes to its screen from a phone.';

const isId = isString(200);
/** Of some bytes: a promise is 64, a key 65, a number 32, a signature 72 at most, and a text some hundreds. */
const isBase64 =
  (most: number): Check =>
  (v) =>
    typeof v === 'string' && v.length > 0 && v.length <= Math.ceil(most / 3) * 4 && /^[A-Za-z0-9+/]+={0,2}$/.test(v);
const MOST_TEXT = 2048;

let bound: ScreenYesDeps | null = null;

/** Gives the methods the questions and the program that sees (app/screen-yes-wiring.ts). */
export function bindRemoteScreenYes(deps: ScreenYesDeps): void {
  bound = deps;
}

function here(): ScreenYesDeps {
  if (!bound?.signedYes.isHere) throw new Error(NOT_HERE);
  return bound;
}

/** The same, for a phone that may say yes. */
async function forPhone({ device }: ClientHandle): Promise<ScreenYesDeps> {
  const deps = here();
  if (!(await deps.signedYes.phoneOf(device.id))) throw new Error(NOT_LET_IN);
  return deps;
}

async function questionsFor({ device }: ClientHandle): Promise<ScreenQuestions> {
  if (!bound?.signedYes.isHere) return { can: 'nothing', questions: [] };
  const may = (await bound.signedYes.phoneOf(device.id)) !== null;
  return may ? { can: 'sign', questions: bound.confirmations().toSign() } : { can: 'meet', questions: [] };
}

async function textFor(client: ClientHandle, id: string): Promise<{ text: string }> {
  const { confirmations, signedYes } = await forPhone(client);
  const wish = confirmations().wishOf(id);
  if (!wish) throw new Error(NOT_OPEN);
  return { text: await signedYes.textFor(wish) };
}

async function answer(client: ClientHandle, id: string, yes: boolean, signed?: Signature | null): Promise<{ ok: boolean }> {
  const { confirmations, signedYes } = await forPhone(client);
  const wish = confirmations().wishOf(id);
  if (!wish) return { ok: false };
  if (!yes) return { ok: confirmations().answerSigned(id, false) };
  if (!signed) throw new Error(NOT_LET_IN);
  await signedYes.take(client.device.id, signed, wish);
  if (confirmations().answerSigned(id, true)) return { ok: true };
  // Somebody else answered while it was looked at.
  await signedYes.takeBack(wish);
  return { ok: false };
}

allow('get-screen-questions', [], { run: questionsFor });
allow('meet-screen-phone', [isBase64(64)], { run: ({ device }: ClientHandle, promise: string) => here().signedYes.meet(device.name, promise) });
allow('add-screen-phone', [isBase64(65), isBase64(32)], {
  run: async ({ device }: ClientHandle, key: string, number: string) => {
    await here().signedYes.add(device.id, key, number);
    return { ok: true };
  },
});
allow('get-screen-yes-text', [isId], { run: textFor });
allow('answer-screen-question', [isId, isBool, optional(fields({ text: isBase64(MOST_TEXT), signature: isBase64(72) }, ['text', 'signature']))], { run: answer });
