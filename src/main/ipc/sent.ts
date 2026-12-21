// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Send, for the computer's own windows (sent-center.ts): whom to send to, the
// files chosen in the system's dialog or dropped on the page, the send, and a
// copy of a file that was sent here where the user wants it. A file that came
// from another device is never opened from here.

import type { BrowserWindow, Dialog, IpcMainInvokeEvent } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { PickedFile, SavedSentFile } from '../../common/ipc/sent-api';
import { DESKTOP, fileProblem } from '../../../shared/src/send-model';
import type { SendAnswer, SendTarget, SendTo } from '../../../shared/src/send-model';
import type { SentCenter } from '../sent-center';
import type { SentFiles } from '../sent-files';
import type { IpcMainLike } from './handler-types';
import { isList, saidBy } from '../../common/unknown-values';

export interface SentIpcDeps {
  sent: Pick<SentCenter, 'targets' | 'sendFromHere'>;
  files: Pick<SentFiles, 'find'>;
  dialog: Pick<Dialog, 'showOpenDialog' | 'showSaveDialog'>;
  /** Electron's, for the window a page is in: the dialog belongs to it. */
  BrowserWindow: Pick<typeof BrowserWindow, 'fromWebContents'>;
  downloads: () => string;
}

/** What no system takes in a file's name: one from a phone may have it. */
// eslint-disable-next-line no-control-regex -- the control characters are what Windows refuses
const REFUSED = /[<>:"/\\|?*\u0000-\u001f]/g;

async function describe(file: string): Promise<PickedFile> {
  const name = path.basename(file);
  try {
    const stat = await fs.promises.stat(file);
    const problem = stat.isFile() ? fileProblem({ name, size: stat.size }) : `${name} is a folder: send its files, or a zip of it`;
    return { path: file, name, size: stat.size, problem };
  } catch {
    return { path: file, name, size: 0, problem: `${name} cannot be read` };
  }
}

const pathsOf = (value: unknown): string[] => (isList(value) ? value.filter((one): one is string => typeof one === 'string' && path.isAbsolute(one)) : []);

async function choose({ dialog, BrowserWindow: windows }: SentIpcDeps, page: IpcMainInvokeEvent['sender']): Promise<PickedFile[]> {
  const win = windows.fromWebContents(page);
  if (!win) return [];
  const { filePaths } = await dialog.showOpenDialog(win, { title: 'Choose files to send', buttonLabel: 'Add', properties: ['openFile', 'multiSelections'] });
  return Promise.all(filePaths.map(describe));
}

async function save({ files, dialog, BrowserWindow: windows, downloads }: SentIpcDeps, page: IpcMainInvokeEvent['sender'], id: string): Promise<SavedSentFile> {
  const found = files.find(id, DESKTOP);
  if (!found) return { error: 'This file is no longer available' };
  const win = windows.fromWebContents(page);
  if (!win) return { canceled: true };
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    defaultPath: path.join(downloads(), found.name.replace(REFUSED, '_')), properties: ['createDirectory', 'showOverwriteConfirmation'],
  });
  if (canceled || !filePath) return { canceled: true };
  try {
    await fs.promises.copyFile(found.file, filePath, fs.constants.COPYFILE_FICLONE);
    return { saved: filePath };
  } catch (err) {
    return { error: `${found.name} was not saved: ${saidBy(err)}` };
  }
}

export function registerSent(ipcMain: IpcMainLike, deps: SentIpcDeps): void {
  ipcMain.handle('get-send-targets', (): SendTarget[] => deps.sent.targets(DESKTOP));
  ipcMain.handle('choose-files-to-send', (event: IpcMainInvokeEvent): Promise<PickedFile[]> => choose(deps, event.sender));
  ipcMain.handle('describe-files-to-send', (_event: unknown, paths: unknown): Promise<PickedFile[]> => Promise.all(pathsOf(paths).map(describe)));
  ipcMain.handle('send-notification', (_event: unknown, { to, text, paths }: { to: SendTo; text: string; paths: unknown }): Promise<SendAnswer> => (
    deps.sent.sendFromHere({ to, text, paths: pathsOf(paths) })));
  ipcMain.handle('save-sent-file', (event: IpcMainInvokeEvent, id: unknown): Promise<SavedSentFile> => save(deps, event.sender, String(id)));
}
