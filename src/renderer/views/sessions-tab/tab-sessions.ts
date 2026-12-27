// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The window's sessions as the Sessions tab's parts read them.
import { openSessions, sessionMap } from '../../app/shell/state';
import type { TabSession, TerminalEntry } from './sessions-tab-types';

export const openTabSessions = (): Map<string, TerminalEntry> => openSessions;

/** The session's record: the window's, else the one of its open terminal. */
export const knownSession = (id: string): TabSession | undefined => sessionMap().get(id) || openTabSessions().get(id)?.session;
