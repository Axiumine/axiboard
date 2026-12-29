// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the installers views ask of the engine: the list, what changes it, and the install prompt typed into a session.
import { paste } from '@axiboard/shared/chat/answer-keys';
import { runCommand } from '@axiboard/shared/command-catalog-use';
import { sessionInstallCli } from '@axiboard/shared/installers-text';
import type { DesktopEvent } from '@axiboard/shared/remote/events';
import type { DeviceInstallers, DeviceInstallerSettings } from '@axiboard/shared/remote/dto-installers';
import type { Link } from '../../link/link';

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

/** The answer of a method that says its failure in it: the failure as a rejection. */
export function answered<T extends object>(answer: T, failed: string): T {
  if ('error' in answer && typeof answer.error === 'string' && answer.error) throw new Error(answer.error);
  if ('ok' in answer && answer.ok === false) throw new Error(failed);
  return answer;
}

export const readInstallers = (link: Link): Promise<DeviceInstallers> => link.request('get-installers');

export async function runInBackground(link: Link, id: string, { sessionId, cli }: InstallSession): Promise<void> {
  answered(await link.request('run-installer', id, { sessionId, cli: sessionInstallCli(cli) }), 'Not started');
}

export async function cancelInstall(link: Link, id: string): Promise<void> {
  answered(await link.request('cancel-installer', id), 'Not cancelled');
}

export async function deleteInstaller(link: Link, id: string): Promise<void> {
  answered(await link.request('delete-installer', id), 'Not deleted');
}

export async function restoreInstallers(link: Link): Promise<void> {
  answered(await link.request('restore-default-installers'), 'Not restored');
}

export async function saveInstallerSettings(link: Link, changes: Partial<DeviceInstallerSettings>): Promise<void> {
  answered(await link.request('set-installer-settings', changes), 'Not saved');
}

async function installPrompt(link: Link, id: string, cli: string): Promise<string> {
  const answer = await link.request('get-installer-prompt', id, sessionInstallCli(cli));
  if ('prompt' in answer) return answer.prompt;
  throw new Error(answer.error);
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
