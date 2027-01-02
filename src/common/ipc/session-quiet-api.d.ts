// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { SessionAwaiting, SessionBackground, SessionQuiet } from '../../../shared/src/remote/dto';

/** What the windows hear of a session whose terminal says nothing: at work and quiet, or waiting for something else than the user. */
export interface SessionQuietApi {
  /** src/main/session-quiet.ts */
  onSessionQuiet(callback: (sessionId: string, quiet: SessionQuiet | null) => void): () => void;
  /** src/main/session-awaiting.ts, and for what runs in the background src/main/background-tasks.ts. */
  onSessionAwaiting(callback: (sessionId: string, awaiting: SessionAwaiting | null, background: SessionBackground | null) => void): () => void;
}
