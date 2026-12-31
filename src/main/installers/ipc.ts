// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The installers as the windows ask for them: the Installers tab of the
// Commands palette (src/renderer/views/commands) and its page of Settings. The
// list is store.ts's, the runs in the background runner.ts's, the settings are
// `installers` in the global ones. Every change is told to all the windows with
// installers-changed, the whole state. What a paired device may do with them is
// remote-installers.ts's.
import type { WebContents } from 'electron';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { installersFile, readInstallersFile } from '../../common/installers/list-file';
import { nameOf } from '../../common/installers/model';
import type { Installer } from '../../common/installers/model';
import { changeSettings, DEFAULT_TEMPLATE, installPrompt, settingsFrom } from '../../common/installers/prompt';
import type { InstallerCli, InstallerSettings } from '../../common/installers/prompt';
import type { InstallerRun, InstallersState } from '../../common/installers/state';
import type { IpcMainLike } from '../ipc/handler-types';
import type { SentNotification } from '../notification-center-types';
import type { InstallersDeps, Started } from './types';
import { saidBy } from '../../common/unknown-values';

const MAX_FILE = 2 * 1024 * 1024;
const NOTICE_LENGTH = 300;
const FILTERS = [{ name: 'JSON', extensions: ['json'] }];

type Asked = { sender: WebContents };
type Failed = { ok: false; error: string };

const failed = (err: unknown): Failed => ({ ok: false, error: saidBy(err) });
const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
/** One of the CLIs that can install, of those the command catalog knows. */
const isInstallerCli = (cli: string): cli is InstallerCli => cli === 'claude' || cli === 'codex' || cli === 'opencode';

function installerSettings(getSetting: InstallersDeps['getSetting']): InstallerSettings {
  return settingsFrom(getSetting('global')?.installers);
}

function stateOf({ store, getSetting, clis }: InstallersDeps): InstallersState {
  return { installers: store.list(), runs: store.runs(), settings: installerSettings(getSetting), changedDefaults: store.changedDefaults(), clis: clis() };
}

/** The window a page is in: the system's dialogs open over it. */
const windowOf = ({ BrowserWindow, mainWindow }: InstallersDeps, page: WebContents) => BrowserWindow.fromWebContents(page) ?? mainWindow;

function tellInstallers(deps: InstallersDeps): void {
  deps.emit('installers-changed', stateOf(deps));
}

const TITLES: Partial<Record<InstallerRun['status'], (name: string) => string>> = {
  installed: (name) => `Installed ${name}`,
  already: (name) => `${name} was already installed`,
};

type Added = { ok: true; added: number; duplicates: number; invalid: number };
const TOO_LARGE = 'This file is too large for a list of installers.';

/** How an install in the background ended, for whoever started it and went on with something else. */
function installNotice(installer: Installer, { status, summary }: InstallerRun): SentNotification {
  const { name } = nameOf(installer.url);
  return { kind: 'agent', title: TITLES[status]?.(name) ?? `Could not install ${name}`, body: summary.slice(0, NOTICE_LENGTH) };
}

/** The user's own entries, in a file they choose. */
async function exportTo(deps: InstallersDeps, page: WebContents): Promise<Failed | { canceled: true } | { ok: true; count: number }> {
  const own = deps.store.own();
  if (own.length === 0) return { ok: false, error: 'You have no installers of your own to export.' };
  const { canceled, filePath } = await deps.dialog.showSaveDialog(windowOf(deps, page), { title: 'Export installers', defaultPath: 'installers.json', filters: FILTERS });
  if (canceled || !filePath) return { canceled: true };
  try {
    await writeFile(filePath, installersFile(own));
    return { ok: true, count: own.length };
  } catch (err) {
    return failed(err);
  }
}

/** The entries of a file's text, those the list does not have yet. */
function addFromText(deps: InstallersDeps, text: string): Failed | Added {
  const read = readInstallersFile(text, deps.store.list());
  if (!read.ok) return read;
  const { fields, duplicates, invalid } = read;
  if (fields.length > 0) {
    deps.store.addAll(fields);
    tellInstallers(deps);
  }
  return { ok: true, added: fields.length, duplicates, invalid };
}

/** The entries of a file the user chooses, those the list does not have yet. */
async function importFrom(deps: InstallersDeps, page: WebContents): Promise<Failed | { canceled: true } | Added> {
  const {
    filePaths: [file],
  } = await deps.dialog.showOpenDialog(windowOf(deps, page), { title: 'Import installers', properties: ['openFile'], filters: FILTERS });
  if (!file) return { canceled: true };
  try {
    if ((await stat(file)).size > MAX_FILE) return { ok: false, error: TOO_LARGE };
    return addFromText(deps, await readFile(file, 'utf8'));
  } catch (err) {
    return failed(err);
  }
}

/** What registerInstallers was given, for the devices' calls below. */
let registered: () => InstallersDeps;

/** The user's own entries as a file's text, for a device to save where it is. */
function exportTextForDevice(): Failed | { ok: true; text: string; count: number } {
  const own = registered().store.own();
  if (own.length === 0) return { ok: false, error: 'You have no installers of your own to export.' };
  return { ok: true, text: installersFile(own), count: own.length };
}

/** A file picked on a device. */
function importTextFromDevice(text: string): Failed | Added {
  return text.length > MAX_FILE ? { ok: false, error: TOO_LARGE } : addFromText(registered(), text);
}

/** The state a paired device reads, each entry with its name and owner, as the desktop's list shows them. */
function installersForDevice(): unknown {
  const state = stateOf(registered());
  return { ...state, installers: state.installers.map((entry) => ({ ...entry, ...nameOf(entry.url) })), defaultTemplate: DEFAULT_TEMPLATE };
}

/** What Insert and Run type in a session, for a listed entry only: a device never writes the prompt itself. */
function installerPrompt(id: string, cli: string): { prompt: string } | Failed {
  const { store, getSetting } = registered();
  const entry = store.list().find((one) => one.id === id);
  return entry ? { prompt: installPrompt(entry, installerSettings(getSetting), cli) } : { ok: false, error: 'This entry is not in the list any more.' };
}

function registerInstallers(ipcMain: Pick<IpcMainLike, 'handle'>, get: () => InstallersDeps): void {
  registered = get;
  ipcMain.handle('get-installers', () => stateOf(get()));
  ipcMain.handle('save-installer', (_event: unknown, id: unknown, fields: unknown) => {
    const deps = get();
    const saved = deps.store.save(id === null || isText(id) ? id : '', fields);
    if (saved.ok) tellInstallers(deps);
    return saved;
  });
  ipcMain.handle('delete-installer', (_event: unknown, id: unknown) => {
    const deps = get();
    deps.runner.cancel(String(id));
    const ok = deps.store.remove(String(id));
    if (ok) tellInstallers(deps);
    return { ok };
  });
  ipcMain.handle('restore-default-installers', () => {
    const deps = get();
    deps.store.restoreDefaults();
    tellInstallers(deps);
    return { ok: true };
  });
  ipcMain.handle('set-installer-settings', (_event: unknown, changes: unknown) => {
    const deps = get();
    const changed = changeSettings(installerSettings(deps.getSetting), changes);
    if (!changed.ok) return changed;
    deps.setSetting('global', { ...deps.getSetting('global'), installers: changed.settings });
    tellInstallers(deps);
    return changed;
  });
  ipcMain.handle('import-installers', ({ sender }: Asked) => importFrom(get(), sender));
  ipcMain.handle('export-installers', ({ sender }: Asked) => exportTo(get(), sender));
  ipcMain.handle('run-installer', (_event: unknown, id: unknown, from: unknown): Promise<Started> | Started => {
    const { sessionId, cli } = (from ?? {}) as { sessionId?: unknown; cli?: unknown };
    if (!isText(id) || !isText(sessionId) || !isText(cli)) return { ok: false, error: 'No session to install it for.' };
    return get().runner.start(id, { sessionId, cli });
  });
  ipcMain.handle('cancel-installer', (_event: unknown, id: unknown) => ({ ok: get().runner.cancel(String(id)) }));
}

Object.assign(module, { exports: { installersForDevice, installerPrompt, exportTextForDevice, importTextFromDevice, registerInstallers, tellInstallers, installerSettings, installNotice, isInstallerCli } }); // module.exports itself would be untyped (`any`)
