// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window asks of the export and import of agents (src/common/ipc/agents-package-api.d.ts). Every argument comes
// from a page and is checked here; a path to read or write comes from the system's dialog, or from a list made here.

import type { AgentExportScope } from '../../common/ipc/agents-package-api';
import { messageOf } from '../../common/unknown-values';
import type { IpcMainLike } from '../ipc/handler-types';
import { Refusal } from '../session-control-messages';
import type { AgentPackages } from './agent-package-service';

type Run = (event: unknown, ...args: unknown[]) => unknown;

export interface PackageIpcDeps {
  ipcMain: Pick<IpcMainLike, 'handle'>;
  packages: AgentPackages;
  /** The system's dialog over the window that asked: the folder or file chosen, or null. */
  choose: (event: unknown, what: 'destination' | 'folder' | 'file') => Promise<string | null>;
}

function textOf(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 4096) throw new Refusal('This is not a text of the list.');
  return value;
}

function flagOf(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Refusal('This is not a yes or a no.');
  return value;
}

function scopeOf(value: unknown): AgentExportScope {
  return value === 'all' ? value : flagOf(value);
}

function handle(ipcMain: PackageIpcDeps['ipcMain'], channel: string, run: Run): void {
  ipcMain.handle(channel, async (event: unknown, ...args: unknown[]) => {
    try {
      return await run(event, ...args);
    } catch (err) {
      return { error: messageOf(err) };
    }
  });
}

/** The files are made again and must be those that were shown. */
async function save({ packages, choose }: PackageIpcDeps, event: unknown, [id, scope, hash]: unknown[]): Promise<unknown> {
  const preview = packages.shown(textOf(id), scopeOf(scope), textOf(hash));
  const parent = await choose(event, 'destination');
  return parent === null ? { canceled: true } : { ok: true, folder: packages.save(parent, preview) };
}

async function pick({ packages, choose }: PackageIpcDeps, event: unknown, kind: unknown): Promise<unknown> {
  if (kind !== 'folder' && kind !== 'file') throw new Refusal('Choose a folder or a file.');
  const chosen = await choose(event, kind);
  return chosen === null ? { canceled: true } : packages.readChosen(kind, chosen);
}

export function registerAgentPackageIpc(deps: PackageIpcDeps): void {
  const { ipcMain, packages } = deps;
  handle(ipcMain, 'preview-agent-export', (_event, id, scope) => packages.preview(textOf(id), scopeOf(scope)));
  handle(ipcMain, 'save-agent-export', (event, ...args) => save(deps, event, args));
  handle(ipcMain, 'get-importable-subagents', (_event, projectId) => packages.subagents(textOf(projectId)));
  handle(ipcMain, 'pick-agent-import', (event, kind) => pick(deps, event, kind));
  handle(ipcMain, 'read-importable-subagent', (_event, file) => packages.readListed(textOf(file)));
  handle(ipcMain, 'import-agent', (_event, token, asItWas) => packages.import(textOf(token), asItWas === true));
}
