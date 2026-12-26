// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/stopped-session/install.ts (stopped-session.js's names), for the tests that drive a page
// by them (testing/page-names/README.md).
import {
  hideStoppedSession, loadEarlierMessages, selectSession, showStoppedSession, stoppedSessionShown, syncStoppedSession,
} from '../../../../src/renderer/views/stopped-session/stopped-session';
import { pageWindow } from '../../publish';

export function installStoppedSession(target: Record<string, unknown> = pageWindow()): void {
  target.selectSession = selectSession;
  target.stoppedSessionShown = stoppedSessionShown;
  target.showStoppedSession = showStoppedSession;
  target.hideStoppedSession = hideStoppedSession;
  target.syncStoppedSession = syncStoppedSession;
  target.loadEarlierMessages = loadEarlierMessages;
}
