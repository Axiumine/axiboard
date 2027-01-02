// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the installers views ask of the engine: the list, what changes it, and the install prompt typed into a session.
import { sessionInstallCli } from '@axiboard/shared/installers-text';
import type { DesktopEvent } from '@axiboard/shared/remote/events';
import type { DeviceInstallers, DeviceInstallerSettings } from '@axiboard/shared/remote/dto-installers';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import { sendMessage } from '../../ui/prompt-waiting';
import { insertText, typedLine, type Typist } from '../../ui/session-input';

export type Wait = (ms: number) => Promise<unknown>;

/** The session an install runs in, and its CLI: its id, and its name when it is known. */
export interface InstallSession {
  readonly sessionId: string;
  readonly cli: string;
  readonly label?: string;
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

/** What installs the entry with this CLI, as the computer writes it. */
export async function installPrompt(link: Link, id: string, cli: string): Promise<string> {
  const answer = await act(link, 'get-installer-prompt', id, sessionInstallCli(cli));
  if (!('prompt' in answer)) throw new Error('There is no prompt to type.');
  return answer.prompt;
}

/** Puts the install prompt in the session's input, as one paste, without Enter. False when the session holds it. */
export async function insertPrompt(typist: Typist, id: string, { sessionId, cli, label }: InstallSession): Promise<boolean> {
  const prompt = await installPrompt(typist.link, id, cli);
  return insertText(typist, { current: sessionId, cli: label }, prompt);
}

/** Types the install prompt in the session and sends it. False when the session holds it. */
export async function runPrompt(typist: Typist, id: string, { sessionId, cli, label }: InstallSession, wait: Wait = sleep): Promise<boolean> {
  const prompt = await installPrompt(typist.link, id, cli);
  return sendMessage(typist, { current: sessionId, cli: label }, typedLine(prompt), wait);
}
