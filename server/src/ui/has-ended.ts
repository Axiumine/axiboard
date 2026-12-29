// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Waits for a session that was stopped to be gone, before it is resumed. One copy, for the session menu and the Overview.
import type { Link } from '../link/link';

/** How long a stopped session is waited for before giving up: STEPS times this. */
export const STEP_MS = 500;
const STEPS = 20;

const isList = (value: unknown): value is readonly unknown[] => Array.isArray(value);

export async function hasEnded(link: Link, sessionId: string, wait: number): Promise<boolean> {
  for (let tries = 0; tries < STEPS; tries += 1) {
    const active = await link.request('get-active-sessions');
    if (!isList(active) || !active.includes(sessionId)) return true;
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  return false;
}
