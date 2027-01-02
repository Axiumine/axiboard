// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What quitting stops, said before it is done. A session kept by herdr-core goes on; one that runs inside this program
// (the engine setting, or herdr-core that did not start) is stopped with it. Work handed over for tonight that still
// waits starts only while the program runs, and a new version that is being downloaded is not kept.
import { countOf, whenText } from '@axiboard/shared/agents-away-unattended';
import type { Link } from '../link/link';

const AWAY = 'Schedules, notifications and phone access stop.';

const isList = (value: unknown): value is readonly unknown[] => Array.isArray(value);

const stopped = (count: number): string => {
  if (count === 0) return 'No session is running.';
  return count === 1 ? 'The running session is stopped: it runs inside this program.' : `The ${count} running sessions are stopped: they run inside this program.`;
};

/** Whether the sessions run inside this program, and so stop with it. */
async function runInside(link: Link): Promise<boolean> {
  const { options } = await link.request('get-global-settings');
  return options.terminalEngine.engine === 'inside';
}

const whatPlainQuitDoes = (inside: boolean): string => (inside ? 'Quitting stops them either way.' : 'A plain Quit leaves them running in herdr-core, to pick up on the next start.');

/** What stopping the program does to the sessions that run. */
export async function sessionsText(link: Link): Promise<string> {
  if (!(await runInside(link))) return 'Sessions go on running.';
  const active = await link.request('get-active-sessions');
  return stopped(isList(active) ? active.length : 0);
}

/** What waits in the queue of the night, and from when; '' when nothing does. */
async function nightText(link: Link): Promise<string> {
  const { night } = await link.request('get-unattended-state');
  const waiting = night.filter((item) => item.status === 'queued');
  if (!waiting.length) return '';
  const from = whenText(Math.min(...waiting.map((item) => item.startAt)));
  if (waiting.length === 1) return ` 1 item handed over waits to start, from ${from}: it will not while Axiboard Server is closed.`;
  return ` ${countOf(waiting.length, 'item')} handed over wait to start, the first from ${from}: they will not while Axiboard Server is closed.`;
}

/** A download of a new version, or its check, that the quit stops; '' with none. */
async function downloadText(link: Link): Promise<string> {
  if (!link.has('updater-state')) return '';
  const { phase, version } = await link.request('updater-state');
  return phase === 'downloading' ? ` Axiboard Server ${String(version)} is being downloaded: quitting stops it, and nothing of it is kept.` : '';
}

/** When the engine does not say, nothing is promised. */
export async function quitText(link: Link): Promise<string> {
  // A second window takes nothing with it.
  if (link.second) return 'This window closes. Axiboard Server goes on in the first one.';
  const [sessions, night, download] = await Promise.all([sessionsText(link).catch(() => 'Running sessions may be stopped.'), nightText(link).catch(() => ''), downloadText(link).catch(() => '')]);
  return `${sessions} ${AWAY}${night}${download}`;
}

/** What was written and not saved, which is lost with the program; '' with nothing. */
export const lostText = (lost: readonly string[]): string => (lost.length ? ` Not saved, and lost: ${lost.join(', ')}.` : '');

/** What "Quit and Stop All Sessions" asks, in the desktop app's words (src/main/app/app-menu.ts). */
export async function stopAllText(link: Link, count: number): Promise<string> {
  const question = `Stop ${count} running session${count === 1 ? '' : 's'} and quit?`;
  const [plain, night, download] = await Promise.all([runInside(link).then(whatPlainQuitDoes, () => ''), nightText(link).catch(() => ''), downloadText(link).catch(() => '')]);
  return `${[question, plain, AWAY].filter(Boolean).join(' ')}${night}${download}`;
}
