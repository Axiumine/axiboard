// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The preload of every window: window.api, the page's only way to the main
// process. Sandboxed, it can load nothing but electron (build-main.mjs bundles
// it into one file and stops on any Node built-in).
//
// Most members come from common/ipc/api-table.ts: one ipcRenderer call or
// listener each, forwarding the arguments the table names. The few that do
// more (a default, a cast, webUtils, the platform, the licence documents) are
// written below. Every on* returns the function that removes the listener it
// added, which React effects need (useIpcEvent).
import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { IpcRendererEvent } from 'electron';
import { API_TABLE } from '../common/ipc/api-table';
import type { IpcMember, TableMemberName } from '../common/ipc/api-table';
import type { LicenseDocumentsApi, Unsubscribe, WindowApi } from '../common/ipc/types';

type Forwarded = (...args: unknown[]) => unknown;
type Callback = (...args: unknown[]) => void;

const isCallback = (value: unknown): value is Callback => typeof value === 'function';
const isMemberName = (name: string): name is TableMemberName => Object.hasOwn(API_TABLE, name);

/** The first `count` arguments, undefined where the caller gave fewer: what named parameters forwarded. */
const take = (args: unknown[], count: number): unknown[] => Array.from({ length: count }, (_, i) => args[i]);

/** Listen on `channel`; the returned function removes exactly this listener. */
function listen(channel: string, handler: (event: IpcRendererEvent, ...args: unknown[]) => void): Unsubscribe {
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

function fromTable(entry: IpcMember): Forwarded {
  const { channel } = entry;
  const count = entry.args.length;
  switch (entry.kind) {
    case 'invoke':
      return (...args) => ipcRenderer.invoke(channel, ...take(args, count));
    case 'send':
      return (...args) => ipcRenderer.send(channel, ...take(args, count));
    case 'sendSync':
      return (...args): unknown => ipcRenderer.sendSync(channel, ...take(args, count));
    case 'on':
      return (callback) =>
        listen(channel, (_event, ...args) => {
          if (!isCallback(callback)) throw new TypeError('callback is not a function');
          callback(...take(args, count));
        });
  }
}

const table = Object.fromEntries(
  Object.keys(API_TABLE)
    .filter(isMemberName)
    .map((name): [string, Forwarded] => [name, fromTable(API_TABLE[name])]),
);

const licenseDocuments: LicenseDocumentsApi = {
  list: () => ipcRenderer.invoke('license-documents-list'),
  read: (id) => ipcRenderer.invoke('license-documents-read', id),
  open: (id) => ipcRenderer.invoke('license-documents-open', id),
  onShow: (callback) => listen('show-licenses', () => callback()),
};

/** The members that do more than forward their arguments. */
const byHand = {
  getProjectDiskUsage: (force?: unknown) => ipcRenderer.invoke('get-project-disk-usage', force === true),
  revealMainFromSidebar: (takeFocus?: unknown) => ipcRenderer.invoke('sidebar-window-reveal-main', !!takeFocus),
  setSidebarWindowOnTop: (onTop?: unknown) => ipcRenderer.invoke('sidebar-window-set-on-top', !!onTop),
  onSidebarWindowCloseRequested: (callback: () => void) => listen('sidebar-window-close-requested', () => callback()),
  onKnowledgeChanged: (callback: (payload: unknown) => void) => listen('knowledge-changed', (_event, payload) => callback(payload || {})),
  onHarnessesChanged: (callback: () => void) => listen('harnesses-changed', () => callback()),
  onProjectsChanged: (callback: (reason: unknown) => void) => listen('projects-changed', (_event, reason) => callback(reason || 'project')),
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  platform: process.platform,
  licenseDocuments,
};

// Every member of WindowApi is built, and nothing else: with one missing or extra, `api` is not of the type below.
type Built = TableMemberName | keyof typeof byHand;
type Missing = Exclude<keyof WindowApi, Built>;
type Extra = Exclude<Built, keyof WindowApi>;

const api = { ...table, ...byHand };

const complete: [Missing, Extra] extends [never, never] ? typeof api : { missing: Missing; extra: Extra } = api;

contextBridge.exposeInMainWorld('api', complete);
