// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The answer to a question about the screen of a Mac. A yes is signed in the
// phone's chip, after the user's fingerprint or face. What it is for is read out
// of the very bytes that are signed and shown before: the question on the screen
// comes from the computer, which could say one thing and ask for another.
import { Alert, Platform } from 'react-native';

import { request, useConnection } from '@/store/connection';
import type { ScreenSignature } from '@axiboard/shared/remote/dto-screen-yes';
import { decodeUtf8, fromBase64 } from '@axiboard/shared/remote-protocol';
import { wishIn, wordsOf } from '@axiboard/shared/screen-signing';

import { removeSigningKey, signText } from '../../modules/axiboard-signing';
import { screenKeyName } from './key';

const TITLE = 'Say yes to the screen?';
const UNKNOWN = 'This app does not know what the computer asks it to sign. Update the app, or answer at the computer.';
const LET_IN_AGAIN = 'The fingerprints or the face of this phone changed, so its key no longer works. Let this phone in again in Settings › Computer.';

const codeOfError = (err: unknown): unknown => (err as { code?: unknown } | null)?.code;

/** An iPhone that knows a face signs as soon as it sees it, and shows no words: they come first. */
function agreed(words: string): Promise<boolean> {
  if (Platform.OS !== 'ios') return Promise.resolve(true);
  return new Promise((resolve) => {
    Alert.alert(TITLE, words, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Sign', onPress: () => resolve(true) },
    ]);
  });
}

async function signatureOf(name: string, text: string, words: string): Promise<string | null> {
  try {
    return await signText(name, text, { title: TITLE, words });
  } catch (err) {
    const code = codeOfError(err);
    if (code === 'CANCELLED') return null;
    if (code !== 'CHANGED' && code !== 'NO_KEY') throw err;
    await removeSigningKey(name);
    throw new Error(LET_IN_AGAIN);
  }
}

/** Null when the user thought better of it. */
async function signedFor(id: string): Promise<ScreenSignature | null> {
  const desktop = useConnection.getState().desktop;
  if (!desktop) throw new Error('No computer is paired');
  const { text } = await request('get-screen-yes-text', [id]);
  const wish = wishIn(decodeUtf8(fromBase64(text)));
  if (!wish) throw new Error(UNKNOWN);
  const words = wordsOf(wish);
  if (!(await agreed(words))) return null;
  const signature = await signatureOf(screenKeyName(desktop.desktopKey), text, words);
  return signature === null ? null : { text, signature };
}

/** `ok` false when it was answered or closed already; null when the user cancelled, and it stays open. */
export async function answerScreenQuestion(id: string, yes: boolean): Promise<{ ok: boolean } | null> {
  if (!yes) return request('answer-screen-question', [id, false]);
  const signed = await signedFor(id);
  return signed && request('answer-screen-question', [id, true, signed]);
}
