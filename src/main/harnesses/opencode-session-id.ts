// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The ids Axiboard starts a new OpenCode session with (harnesses/opencode.ts).

import { randomBytes } from 'node:crypto';

const ID_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
let lastIdMs = 0;
let idCounter = 0;

/**
 * A session id the way OpenCode makes them (packages/schema/src/identifier.ts):
 * 'ses_', twelve hex digits of time that count down, so newer ids sort first,
 * and fourteen random base62 characters.
 */
function newSessionId(now = Date.now()): string {
  if (now !== lastIdMs) {
    lastIdMs = now;
    idCounter = 0;
  }
  idCounter++;
  const time = ~(BigInt(now) * 0x1000n + BigInt(idCounter)) & 0xffffffffffffn;
  return 'ses_' + time.toString(16).padStart(12, '0') + Array.from(randomBytes(14), (b) => ID_CHARS[b % 62]).join('');
}

export { newSessionId };
