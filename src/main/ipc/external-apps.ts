// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › CLIs › Apps outside Axiboard: the switch, the apps and their
// tokens. A paired device asks the same (remote-external-apps.ts). A token is in
// the answer to whoever asked for it, and nowhere else: no event and no log has it.

import type { ClientSpec, ExternalAppsState, ExternalClient, NewClient } from '../../common/external-apps';
import { isClientLevel, NAME_MAX } from '../../common/external-apps';
import { fieldsOf, isList } from '../../common/unknown-values';
import type { IpcMainLike } from './handler-types';

export interface ExternalAppsIpcDeps {
  state: () => ExternalAppsState;
  setOn: (isOn: boolean) => void;
  clients: {
    list(): ExternalClient[];
    get(id: string): ExternalClient | null;
    add(spec: ClientSpec): NewClient;
    change(id: string, spec: ClientSpec): boolean;
    renew(id: string): string | null;
    remove(id: string): boolean;
  };
  projectIds: () => string[];
  /** Ends what an app is doing, and its question to the user. */
  end: (id: string) => void;
}

const GONE = { error: 'This app is not in the list any more.' };

/** What a window asks for an app, checked, or why it cannot be. `id` is the app's own, null for a new one. */
function specOf(asked: unknown, { clients, projectIds }: ExternalAppsIpcDeps, id: string | null): ClientSpec | { error: string } {
  const { name: given, level, readsContent, everyProject, projectIds: chosen } = fieldsOf(asked);
  const name = (typeof given === 'string' ? given : '').replace(/\s+/g, ' ').trim();
  if (!name) return { error: 'Give the app a name.' };
  if (name.length > NAME_MAX) return { error: `The name can have ${NAME_MAX} characters at most.` };
  if (clients.list().some((other) => other.id !== id && other.name.toLowerCase() === name.toLowerCase())) return { error: 'Another app has this name.' };
  if (!isClientLevel(level)) return { error: 'Choose what the app may do.' };
  const projects = projectIds().filter((projectId) => isList(chosen) && chosen.includes(projectId));
  if (everyProject !== true && projects.length === 0) return { error: 'Choose at least one project.' };
  return { name, level, readsContent: readsContent === true, everyProject: everyProject === true, projectIds: everyProject === true ? [] : projects };
}

export function registerExternalApps(ipcMain: Pick<IpcMainLike, 'handle'>, deps: ExternalAppsIpcDeps): void {
  const { state, setOn, clients, end } = deps;
  ipcMain.handle('external-apps-state', () => state());
  ipcMain.handle('external-apps-set-on', (_event: unknown, isOn: unknown) => {
    setOn(isOn === true);
    return state();
  });
  ipcMain.handle('external-apps-add', (_event: unknown, asked: unknown) => {
    const spec = specOf(asked, deps, null);
    return 'error' in spec ? spec : clients.add(spec);
  });
  ipcMain.handle('external-apps-update', (_event: unknown, id: unknown, asked: unknown) => {
    const spec = specOf(asked, deps, String(id));
    if ('error' in spec) return spec;
    return clients.change(String(id), spec) ? { ok: true } : GONE;
  });
  ipcMain.handle('external-apps-renew', (_event: unknown, id: unknown) => {
    const token = clients.renew(String(id));
    const client = clients.get(String(id));
    if (!token || !client) return GONE;
    end(client.id);
    return { client, token };
  });
  ipcMain.handle('external-apps-remove', (_event: unknown, id: unknown) => {
    const ok = clients.remove(String(id));
    end(String(id));
    return { ok };
  });
}
