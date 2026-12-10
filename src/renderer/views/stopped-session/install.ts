// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The stopped session panel's installation (R15), run by the islands bundle of index.html in place of
// stopped-session.js: its state starts clean. (The names that script declared, as page globals, are the tests':
// testing/page-names/views/stopped-session/install.ts.)
import { resetStoppedSession } from './stopped-session';

/** Reset the panel's state. */
export function installStoppedSession(): void {
  resetStoppedSession();
}
