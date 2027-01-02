// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions that made changes in Axiboard with its tools, as a session's menu needs to know.
import { useLoaded, type Loaded } from '../../ui/hooks';

/** None from an engine that does not say. */
export function useChangedSessions(): Loaded<readonly string[]> {
  return useLoaded('changed-sessions', (engine) => (engine.has('get-changed-sessions') ? engine.request('get-changed-sessions') : Promise.resolve([])), ['session-changes-changed']);
}
