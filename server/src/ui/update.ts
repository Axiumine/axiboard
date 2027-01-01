// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard Server's own updates as the interface shows them: the chip of the status line, the command of the palette and
// what a press does, and the restart that Settings asks too. The engine says where an update is (updater-state,
// updater-event); nothing is downloaded or installed by itself.
//
//   const update = useUpdate();                       // null where this copy does not update
//   await restartToUpdate({ link, dialogs }, state);  // asks, then restarts into the version named
import type { Result } from '@axiboard/shared/remote/contract';
import { releasePage, updateLine } from '@axiboard/shared/update-text';
import { useEffect, useRef } from 'react';
import type { Link } from '../link/link';
import { attempt } from './attempt';
import { useCopy } from './clipboard';
import type { Dialogs } from './contract';
import { useLoaded, useShell, type Shell } from './hooks';
import { plainText } from './plain-text';
import { sessionsText } from './quit-text';

export type UpdateState = Result<'updater-state'>;

export const UPDATE_EVENTS = ['updater-event'] as const;

const readState = async (link: Link): Promise<UpdateState | null> => (link.has('updater-state') ? link.request('updater-state') : null);

/** The version that runs; null where the engine does not say it. */
export async function readVersion(link: Link): Promise<string | null> {
  const version = await link.request('get-app-version');
  return typeof version === 'string' ? version : null;
}

interface Asks {
  readonly link: Link;
  readonly dialogs: Dialogs;
}

/** What the restart into the ready version does, and what the engine says of the download and of the way back. */
async function restartText(link: Link, { details }: UpdateState): Promise<string> {
  const where = link.second ? 'its first window' : 'this terminal';
  const sessions = await sessionsText(link).catch(() => 'Running sessions may be stopped.');
  const others = 'A second window closes: open it again. Paired phones lose the connection for a moment and come back.';
  const does = `Axiboard Server stops and starts again in ${where}. ${sessions} ${others}`;
  return [does, plainText(details ?? '')].join('\n\n').trimEnd();
}

/** Restarts into the ready version, after a yes that names it. False when nothing was asked of the engine. */
export async function restartToUpdate(asks: Asks, shown: UpdateState): Promise<boolean> {
  const { link, dialogs } = asks;
  const said = await restartText(link, shown);
  const version = String(shown.version);
  if (!(await dialogs.confirm({ title: `Restart into Axiboard Server ${version}?`, text: said, yes: 'Restart', allows: true, danger: true }))) return false;
  const now = await link.request('updater-state');
  if (now.phase !== 'ready' || now.version !== shown.version) {
    dialogs.notice(`${version} is no longer ready: nothing was restarted`, 'error');
    return false;
  }
  // A session may have started meanwhile: what the restart would stop is asked again.
  if ((await restartText(link, now)) !== said) return restartToUpdate(asks, now);
  await link.request('updater-install', true);
  return true;
}

/** What a copy that cannot install it says to run, copied on yes. */
async function sayCommand(dialogs: Dialogs, copy: (text: string) => void, { version, details }: UpdateState): Promise<void> {
  const command = String(details);
  const yes = await dialogs.confirm({ title: `Axiboard Server ${String(version)} is out`, text: `To install it, run on this server:\n\n${command}\n\n${releasePage(version)}`, yes: 'Copy the command' });
  if (yes) copy(command);
}

async function offerDownload({ link, dialogs }: Asks, { version }: UpdateState): Promise<void> {
  const text = 'Download it now? Nothing is installed until you say so. Its notes are in Settings, under Updates.';
  if (!(await dialogs.confirm({ title: `Axiboard Server ${String(version)} is out`, text, yes: 'Download' }))) return;
  // A newer one may have come out while the question waited.
  const now = await link.request('updater-state');
  if (now.version === version) await link.request('updater-download');
  else dialogs.notice(`${String(version)} is no longer the one offered: nothing was downloaded`, 'error');
}

async function checkNow({ link, dialogs }: Asks): Promise<void> {
  await link.request('updater-check');
  const [state, version] = await Promise.all([link.request('updater-state'), link.request('get-app-version')]);
  dialogs.notice(plainText(updateLine(String(version), state)));
}

export interface Update {
  /** The chip of the status line; '' when there is nothing new to say. */
  readonly news: string;
  /** The command of the palette. */
  readonly label: string;
  readonly show: () => void;
}

function stepOf(state: UpdateState, shell: Shell, copy: (text: string) => void): Update {
  const { dialogs, navigation } = shell;
  const version = String(state.version);
  const out = `↑ ${version} is out`;
  const settings = (): void => navigation.open('settings.settings', { focusOn: { tab: 'application', row: 'update-version' } });
  const run = (work: () => Promise<unknown>) => (): void => void attempt(dialogs, work);
  switch (state.phase) {
    case 'available':
      return state.mode === 'manual' ? { news: out, label: `Update to ${version}: the command`, show: run(() => sayCommand(dialogs, copy, state)) } : { news: out, label: `Download Axiboard Server ${version}`, show: run(() => offerDownload(shell, state)) };
    case 'downloading':
      return { news: `↓ ${version} ${Math.round(state.percent ?? 0)}%`, label: 'Updates…', show: settings };
    case 'ready':
      return { news: `↑ ${version} ready: restart`, label: `Restart to update to ${version}`, show: run(() => restartToUpdate(shell, state)) };
    case 'installing':
      return { news: `installing ${version}…`, label: 'Updates…', show: settings };
    default:
      return { news: '', label: 'Check for Updates', show: run(() => checkNow(shell)) };
  }
}

/** Says by itself that a version is out and that it is ready, once each, and why a step of it failed. */
function useNotices(state: UpdateState | null | undefined): void {
  const { dialogs } = useShell();
  const phase = state?.phase;
  const version = state?.version;
  const problem = state?.problem;
  // Each check finds the same version again.
  const told = useRef(new Set<string>());
  useEffect(() => {
    if (version === undefined) return;
    const once = (text: string): void => {
      if (told.current.has(text)) return;
      told.current.add(text);
      dialogs.notice(text);
    };
    if (phase === 'available') once(`Axiboard Server ${version} is out: the status line says how to have it`);
    if (phase === 'ready') once(`Axiboard Server ${version} is ready: restart to update, from the status line`);
    if (phase === 'failed') dialogs.notice(`Update failed. ${plainText(String(problem))}`, 'error');
  }, [dialogs, phase, version, problem]);
}

/** null where this copy does not look for new versions. */
export function useUpdate(): Update | null {
  const shell = useShell();
  const copy = useCopy();
  const { data } = useLoaded('update', readState, UPDATE_EVENTS);
  useNotices(data);
  return data && data.mode !== 'off' ? stepOf(data, shell, copy) : null;
}
