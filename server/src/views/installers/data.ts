// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the installers views ask of the engine: the list, what changes it, and the install prompt typed into a session.
import { paste } from '@axiboard/shared/chat/answer-keys';
import { runCommand } from '@axiboard/shared/command-catalog-use';
import { sessionInstallCli } from '@axiboard/shared/installers-text';
import type { DesktopEvent } from '@axiboard/shared/remote/events';
import type { DeviceInstallers, DeviceInstallerSettings } from '@axiboard/shared/remote/dto-installers';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';

export type Wait = (ms: number) => Promise<unknown>;

/** The session an install runs in, and its CLI. */
export interface InstallSession {
  readonly sessionId: string;
  readonly cli: string;
}

/** The events after which the list is read again. */
export const INSTALLER_EVENTS: readonly DesktopEvent[] = ['installers-changed'];

export const sleep: Wait = (ms) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

export const readInstallers = (link: Link): Promise<DeviceInstallers> => link.request('get-installers');

export async function runInBackground(link: Link, id: string, { sessionId, cli }: InstallSession): Promise<void> {
  await act(link, 'run-installer', id, { sessionId, cli: sessionInstallCli(cli) });
}

export async function cancelInstall(link: Link, id: string): Promise<void> {
  await act(link, 'cancel-installer', id);
}

export async function deleteInstaller(link: Link, id: string): Promise<void> {
  await act(link, 'delete-installer', id);
}

export async function restoreInstallers(link: Link): Promise<void> {
  await act(link, 'restore-default-installers');
}

export async function saveInstallerSettings(link: Link, changes: Partial<DeviceInstallerSettings>): Promise<void> {
  await act(link, 'set-installer-settings', changes);
}

async function installPrompt(link: Link, id: string, cli: string): Promise<string> {
  const answer = await act(link, 'get-installer-prompt', id, sessionInstallCli(cli));
  if (!('prompt' in answer)) throw new Error('There is no prompt to type.');
  return answer.prompt;
}

/** Puts the install prompt in the session's input, as one paste, without Enter. */
export async function insertPrompt(link: Link, id: string, { sessionId, cli }: InstallSession): Promise<void> {
  const prompt = await installPrompt(link, id, cli);
  await link.request('terminal-input', sessionId, paste(prompt));
}

/** Types the install prompt in the session and sends it. */
export async function runPrompt(link: Link, id: string, { sessionId, cli }: InstallSession, wait: Wait = sleep): Promise<void> {
  const prompt = await installPrompt(link, id, cli);
  await runCommand((data) => link.request('terminal-input', sessionId, data), prompt, wait);
}
