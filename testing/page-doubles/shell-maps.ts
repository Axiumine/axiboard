// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The open sessions, the session map, the sessions that want attention and the busy states of the main window
// (app/shell/state.ts), filled from a golden's fixture and emptied after it.
import { attentionSessions, openSessions, sessionBusyState, sessionMap } from '../../src/renderer/app/shell/state';

export interface ShellMapsFixture {
  openSessions: Map<string, unknown>;
  sessionMap: Map<string, unknown>;
  attentionSessions: Set<string>;
  sessionBusyState: Map<string, boolean>;
}

const fill = <K, V>(map: Map<K, V>, from: Map<K, V>): void => { map.clear(); for (const [k, v] of from) map.set(k, v); };

/** Puts the fixture's maps in the app's state; returns what empties them. */
export function fillShellMaps(from: ShellMapsFixture): () => void {
  fill(openSessions as Map<string, unknown>, from.openSessions);
  fill(sessionMap() as Map<string, unknown>, from.sessionMap);
  for (const id of from.attentionSessions) attentionSessions.add(id);
  fill(sessionBusyState, from.sessionBusyState);
  return () => {
    openSessions.clear();
    sessionMap().clear();
    attentionSessions.clear();
    sessionBusyState.clear();
  };
}
