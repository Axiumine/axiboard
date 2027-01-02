// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How a phone is let in to say yes to the screen of a Mac: it makes a key in its
// chip, and shows a code made from that key alone. The Mac shows the code of the
// key that reached it, and an administrator says yes there when the two are the
// same. So a key that somebody put in place of this one on the way is seen.
import nacl from 'tweetnacl';

import { request } from '@/store/connection';
import { fromBase64 } from '@axiboard/shared/remote-protocol';
import { codeOf } from '@axiboard/shared/screen-signing';

import { makeSigningKey, removeSigningKey } from '../../modules/axiboard-signing';
import { screenKeyName } from './key';

/** The administrator has to compare the codes and type a password. */
const ADMINISTRATOR_MS = 200_000;

/** Resolves once the Mac took the key. `showCode` gets the code to compare, before the Mac asks. */
export async function letPhoneIn(desktopKey: string, showCode: (code: string) => void): Promise<void> {
  const name = screenKeyName(desktopKey);
  const key = await makeSigningKey(name);
  try {
    showCode(codeOf(nacl.hash, fromBase64(key)));
    await request('add-screen-phone', [key], { timeoutMs: ADMINISTRATOR_MS });
  } catch (err) {
    await removeSigningKey(name);
    throw err;
  }
}
