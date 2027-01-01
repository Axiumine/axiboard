// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What quitting stops, said before it is done. A session kept by herdr-core goes on; one that runs inside this program
// (the engine setting, or herdr-core that did not start) is stopped with it.
import type { Link } from '../link/link';

const AWAY = 'Schedules, notifications and phone access stop.';

const isList = (value: unknown): value is readonly unknown[] => Array.isArray(value);

const stopped = (count: number): string => {
  if (count === 0) return 'No session is running.';
  return count === 1 ? 'The running session is stopped: it runs inside this program.' : `The ${count} running sessions are stopped: they run inside this program.`;
};

async function sessionsText(link: Link): Promise<string> {
  const { options } = await link.request('get-global-settings');
  if (options.terminalEngine.engine !== 'inside') return 'Sessions go on running.';
  const active = await link.request('get-active-sessions');
  return stopped(isList(active) ? active.length : 0);
}

/** When the engine does not say, nothing is promised. */
export async function quitText(link: Link): Promise<string> {
  // A second window takes nothing with it.
  if (link.second) return 'This window closes. Axiboard Server goes on in the first one.';
  const sessions = await sessionsText(link).catch(() => 'Running sessions may be stopped.');
  return `${sessions} ${AWAY}`;
}
