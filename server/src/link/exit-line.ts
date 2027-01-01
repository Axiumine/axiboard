// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line the desktop's terminal writes under the last output of a session that died on its own (app/shell/ipc.ts).
// The engine's side and the interface's both write it.
import { wasIntentionalExit } from '../../../src/common/session-exit';

/**
 * Of what 'process-exited' says after the session: null for one the user ended, whose terminal goes. A signal is a
 * number, or its name where herdr-core keeps the session.
 */
export function exitLineOf([exitCode, signal, userStopped]: readonly unknown[]): string | null {
  const ended = { exitCode: typeof exitCode === 'number' ? exitCode : null, signal, userStopped: userStopped === true };
  if (wasIntentionalExit(ended)) return null;
  const named = typeof signal === 'string' || typeof signal === 'number' ? signal : '';
  const reason = named ? `signal ${named}` : `code ${String(exitCode)}`;
  return `\r\n\u001b[33m── session exited (${reason}) ──\u001b[0m\r\n`;
}
