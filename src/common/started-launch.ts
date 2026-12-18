// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni

/**
 * The options a session that main has spawned once is started with again: what main records once, when it starts a
 * session (its plan item, its schedule), is already recorded, so it is not given a second time. Null when nothing is
 * left. Main (open-terminal.ts) and the window (launch-record.ts, startedLaunch) both start a session again this way.
 */
export function startedOptions(options: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!options) return null;
  const again = { ...options };
  delete again.planItem;
  delete again.scheduleId;
  return Object.keys(again).length ? again : null;
}
