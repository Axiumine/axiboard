// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Application › Updates: the version in use, where an update is, what can be pressed, and the new version's
// notes. A copy that cannot install it gives the command that does.
import { UPDATE_LABELS, releasePage, updateActions, updateLine, updatePages, type UpdateAction, type UpdateState } from '@axiboard/shared/update-text';
import type { SaveNote } from '@axiboard/shared/settings-fields';
import type { Dialogs } from '../../ui/contract';
import type { Link } from '../../link/link';
import { plainText } from '../../ui/plain-text';
import { readVersion, restartToUpdate } from '../../ui/update';
import type { PressDeps, SettingRow } from './rows';
import { noted } from './store';

/** How often it looks, as src/main/app-updates.ts does. */
const CHECKS = 'Looks for a new version after the start and every four hours. AXIBOARD_UPDATES=off switches that off.';

const HELP: Readonly<Record<UpdateAction, string>> = {
  check: 'Looks for a new version now.',
  download: 'Downloads the new version and checks it. Nothing is installed until you say so.',
  install: 'Says what the restart does and asks, then restarts into the new version.',
};

export interface UpdateData {
  readonly state: UpdateState;
  readonly version: string | null;
}

/** null when the engine does not offer its updates. */
export async function readUpdate(link: Link): Promise<UpdateData | null> {
  if (!link.has('updater-state')) return null;
  const [state, version] = await Promise.all([link.request('updater-state'), readVersion(link)]);
  return { state, version };
}

const row = (id: string, title: string, rest: Pick<SettingRow, 'kind' | 'value' | 'help' | 'action' | 'opens' | 'press'>): SettingRow => ({ id, tab: 'application', section: 'Updates', title, ...rest });

/** A copy that cannot install still looks when asked, and has nothing to download. */
function actionsOf(state: UpdateState): UpdateAction[] {
  if (state.mode !== 'manual') return updateActions(state);
  return updateActions({ ...state, mode: 'auto' }).filter((action) => action !== 'download');
}

async function stopDownload({ link, dialogs }: PressDeps): Promise<SaveNote | null> {
  const note = await noted(async () => {
    await link.stopUpdate?.();
    dialogs.notice('The download was stopped: nothing was installed.');
  });
  return 'error' in note ? note : null;
}

/**
 * While it is downloaded, or checked, it can be given up. No `action`: the cursor that stays with the buttons of the
 * updates does not come to this one by itself, so a second Enter on Download stops nothing.
 */
function stopRows({ phase }: UpdateState): SettingRow[] {
  if (phase !== 'downloading') return [];
  return [row('update-stop', 'Stop the download', { kind: 'action', value: '', help: 'Gives up the download and its check: nothing of it is kept.', press: stopDownload })];
}

/** The version in use and where an update is: the shared words, and the server's own for its two waits. */
function versionLine(current: string | null, state: UpdateState): string {
  const { step, version } = state;
  if (step === undefined) return updateLine(current, state);
  const words = step === 'checking' ? `v${String(version)} downloaded, checking where it comes from…` : `v${String(version)} waits for your answer`;
  return `v${current ?? '?'} — ${words}`;
}

/** What a copy that cannot install it says to run. */
function commandRows({ mode, phase, details }: UpdateState): SettingRow[] {
  if (mode !== 'manual' || phase !== 'available' || details === undefined) return [];
  const help = 'This copy does not install a new version by itself: Enter copies the command to run on this server.';
  return [row('update-command', 'Copy the command', { kind: 'info', value: details, help })];
}

function noteRows({ phase, version }: UpdateState): SettingRow[] {
  if (version === undefined || phase === 'installing' || phase === 'failed') return [];
  return [row('update-notes', 'Release notes', { kind: 'open', value: releasePage(version), help: 'What the new version says about itself.', opens: 'updates.notes' })];
}

export function updateRows({ state, version }: UpdateData): SettingRow[] {
  const help = state.mode === 'off' ? '' : CHECKS;
  // The notes of a new version have a row of their own: of the shared pages, the one to download from is left.
  const pages = updatePages(state).filter(({ label }) => label === 'Download page');
  return [
    row('update-version', 'Version', { kind: 'info', value: plainText(versionLine(version, state)), help }),
    ...actionsOf(state).map((action) => row(`update-${action}`, UPDATE_LABELS[action], { kind: 'action', value: '', help: HELP[action], action })),
    ...stopRows(state),
    ...commandRows(state),
    ...noteRows(state),
    ...pages.map(({ label, url }) => row(`update-page:${url}`, label, { kind: 'info', value: url, help: '' })),
  ];
}

/** The restart asks first; null when the user says no. */
async function restart(link: Link, dialogs: Dialogs): Promise<SaveNote | null> {
  const answer = { asked: true };
  const note = await noted(async () => {
    answer.asked = await restartToUpdate({ link, dialogs }, await link.request('updater-state'));
  });
  return answer.asked ? note : null;
}

/** Presses an action. */
export async function runUpdate(action: UpdateAction, link: Link, dialogs: Dialogs): Promise<SaveNote | null> {
  if (action === 'check') return noted(() => link.request('updater-check'));
  if (action === 'download') return noted(() => link.request('updater-download'));
  return restart(link, dialogs);
}
