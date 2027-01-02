// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { requireOptionalNativeModule } from 'expo';

// The key this phone signs a yes to the screen of a Mac with, one for each
// computer. It is made in the phone's chip (the Secure Enclave, or Android's
// Keystore) and never leaves it; each signature takes the user's fingerprint or
// face, and a key ends when those of the phone change. Without the native module
// (Axiboard Remote, Expo Go, an app built before it) nothing is ever signed.

/** 'not-set': the phone could, once its user sets a fingerprint or a face. 'none': it cannot. */
export type SigningState = 'ready' | 'not-set' | 'none';

type Native = {
  state(): SigningState;
  /** The public half in base64 (X9.63), or null when there is none by this name. */
  publicKey(name: string): Promise<string | null>;
  /** Makes it again when there is one. */
  makeKey(name: string): Promise<string>;
  removeKey(name: string): Promise<void>;
  sign(name: string, text: string, title: string, words: string): Promise<string>;
};

const native = requireOptionalNativeModule<Native>('AxiboardSigning');

function needed(): Native {
  if (!native) throw Object.assign(new Error('This build cannot sign'), { code: 'UNAVAILABLE' });
  return native;
}

export const signingState = (): SigningState => (native ? native.state() : 'none');

export async function signingKey(name: string): Promise<string | null> {
  return native ? native.publicKey(name) : null;
}

export async function makeSigningKey(name: string): Promise<string> {
  return needed().makeKey(name);
}

export async function removeSigningKey(name: string): Promise<void> {
  await native?.removeKey(name);
}

/**
 * Signs these bytes (base64) after the user's fingerprint or face, and gives the
 * signature in base64. `words` say what for: an iPhone that knows a face shows
 * them nowhere, so whoever calls shows them first. Rejects with code CANCELLED,
 * NO_KEY, CHANGED (the fingerprints or the face are others now) or FAILED.
 */
export async function signText(name: string, text: string, { title, words }: { title: string; words: string }): Promise<string> {
  return needed().sign(name, text, title, words);
}
