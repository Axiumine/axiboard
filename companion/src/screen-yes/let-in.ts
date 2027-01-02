// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How a phone is let in to say yes to the screen of a Mac: it makes a key in its
// chip and promises it, both then show the same six digits, and an administrator
// of the Mac says yes there. The promise comes before the Mac's own number, so
// nobody between the two can look for another key with the same digits.
import nacl from 'tweetnacl';

import '@/remote/random';
import { request } from '@/store/connection';
import { fromBase64, toBase64 } from '@axiboard/shared/remote-protocol';
import { codeOf, promiseOf } from '@axiboard/shared/screen-signing';

import { makeSigningKey, removeSigningKey } from '../../modules/axiboard-signing';
import { screenKeyName } from './key';

const NUMBER_BYTES = 32;
/** The administrator has to read the digits and type a password. */
const ADMINISTRATOR_MS = 200_000;

/** Resolves once the Mac took the key. `showCode` gets the digits to compare, before the Mac asks. */
export async function letPhoneIn(desktopKey: string, showCode: (code: string) => void): Promise<void> {
  const name = screenKeyName(desktopKey);
  const made = await makeSigningKey(name);
  try {
    const key = fromBase64(made);
    const phoneNumber = nacl.randomBytes(NUMBER_BYTES);
    const { number } = await request('meet-screen-phone', [toBase64(promiseOf(nacl.hash, key, phoneNumber))]);
    showCode(codeOf(nacl.hash, { key, phoneNumber, macNumber: fromBase64(number) }));
    await request('add-screen-phone', [made, toBase64(phoneNumber)], { timeoutMs: ADMINISTRATOR_MS });
  } catch (err) {
    await removeSigningKey(name);
    throw err;
  }
}
