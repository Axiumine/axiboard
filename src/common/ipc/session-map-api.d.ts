// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { SessionMapAnswer } from '../../../shared/src/session-map/types';
import type { HandoffApi } from './handoff-answers';

/** What the map of the sessions asks of the main process (src/main/ipc/session-map.ts). */
export interface SessionMapApi {
  /** `sessionIds`: the sessions on the map; `missing`: those that started others and are in no list. */
  getSessionMap(sessionIds: readonly string[], missing: readonly string[]): Promise<SessionMapAnswer>;
}

/** All the windows ask about where sessions come from: what each continues, and their map. */
export interface SessionLinksApi extends HandoffApi, SessionMapApi {}

/** What a project's own window is opened on: a session in its Sessions tab, or a file in its Files. */
export type ShownInWindow = { session: string } | { file: string };
