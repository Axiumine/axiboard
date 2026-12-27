// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitLab's Pipelines view channels (src/main/gitlab/pipeline*.ts): the list, a pipeline, a job and its log,
// the CI file and the run form, the Manage lists, every change, and the two downloads, whose destination comes only
// from the system's own dialog shown here, never from the renderer. Every handler first checks the folder against
// the project (gitlab-common.ts).

import type { BrowserWindow, Shell, WebContents } from 'electron';
import { ciFile, runForm } from '../gitlab/pipeline-files';
import { detail } from '../gitlab/pipeline-detail';
import { edit } from '../gitlab/pipeline-edits';
import { saveArtifacts, saveLog } from '../gitlab/pipeline-downloads';
import type { Saved } from '../gitlab/pipeline-downloads';
import { jobDetail, jobLog } from '../gitlab/pipeline-job';
import { manage } from '../gitlab/pipeline-manage';
import { list } from '../gitlab/pipelines';
import { rec } from '../gitlab/pipelines-common';
import type { Failed } from '../gitlab/pipelines-common';
import { folderChecker, remoteOf } from './gitlab-common';
import type { GitlabDeps } from './gitlab-common';
import type { Dialogs, IpcMainLike, Wrappers } from './handler-types';

/** What the downloads need besides the project: the system's dialogs, the window that asked, the file manager. */
export interface PipelinesDeps extends GitlabDeps {
  dialog: Pick<Dialogs, 'showOpenDialog' | 'showSaveDialog'>;
  BrowserWindow: Pick<typeof BrowserWindow, 'fromWebContents'>;
  mainWindow: BrowserWindow | null;
  shell: Pick<Shell, 'showItemInFolder'>;
}

interface IpcEvent {
  sender: WebContents;
}

/** What a caller sent, with its remote kept only when it is a plain name. */
const optsOf = (opts: unknown): Record<string, unknown> => ({ ...rec(opts), remote: remoteOf(opts) });

/** A file name for a download: the one asked for without what a file system refuses. */
export function fileNameOf(name: unknown, fallback: string): string {
  const plain =
    typeof name === 'string'
      ? Array.from(name)
          .filter((ch) => ch.charCodeAt(0) > 0x1f)
          .join('')
      : '';
  const cleaned = plain
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 120);
  return cleaned || fallback;
}

export function register(ipcMain: IpcMainLike, wrappers: Pick<Wrappers, 'guarded' | 'guardedEvent'>, get: () => PipelinesDeps): void {
  const folderOf = folderChecker(get);
  const { guarded, guardedEvent } = wrappers;
  ipcMain.handle(
    'get-gitlab-pipelines',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => list(folderOf(id, folderPath), optsOf(opts))),
  );
  ipcMain.handle(
    'get-gitlab-pipeline',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => detail(folderOf(id, folderPath), optsOf(opts))),
  );
  ipcMain.handle(
    'get-gitlab-job',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => jobDetail(folderOf(id, folderPath), optsOf(opts))),
  );
  ipcMain.handle(
    'get-gitlab-job-log',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => jobLog(folderOf(id, folderPath), optsOf(opts))),
  );
  ipcMain.handle(
    'get-gitlab-ci-file',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => ciFile(folderOf(id, folderPath), optsOf(opts))),
  );
  ipcMain.handle(
    'get-gitlab-run-form',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => runForm(folderOf(id, folderPath), optsOf(opts))),
  );
  ipcMain.handle(
    'get-gitlab-pipelines-manage',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => manage(folderOf(id, folderPath), optsOf(opts))),
  );
  ipcMain.handle(
    'edit-gitlab-pipelines',
    guarded((id: unknown, folderPath: unknown, params: unknown) => edit(folderOf(id, folderPath), optsOf(params))),
  );
  // The downloads: like Create Archive, the destination comes only from the system's own dialog shown here.
  ipcMain.handle('save-gitlab-job-log', guardedEvent(download(get, folderOf, LOG)));
  ipcMain.handle('save-gitlab-job-artifacts', guardedEvent(download(get, folderOf, ARTIFACTS)));
}

/** One download: the dialog that asks where, and the module that saves there. */
interface Download {
  title: string;
  name: string;
  extension: string;
  filter: string;
  save: (dir: string, opts: unknown) => Promise<Saved | Failed>;
}

const LOG: Download = { title: 'Download log', name: 'job-log', extension: 'log', filter: 'Text', save: saveLog };
const ARTIFACTS: Download = { title: 'Download artifacts', name: 'artifacts', extension: 'zip', filter: 'Zip Archive', save: saveArtifacts };

/** The folder first, then the system's save dialog, then the file it named; the file manager shows what was saved. */
function download(get: () => PipelinesDeps, folderOf: (id: unknown, folderPath: unknown) => string, spec: Download) {
  return async (event: IpcEvent, id: unknown, folderPath: unknown, opts: unknown): Promise<unknown> => {
    const folder = folderOf(id, folderPath);
    const { dialog, BrowserWindow, mainWindow, shell } = get();
    const picked = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender) ?? mainWindow, {
      title: spec.title,
      defaultPath: `${fileNameOf(rec(opts).suggestedName, spec.name)}.${spec.extension}`,
      filters: [{ name: spec.filter, extensions: spec.extension === 'log' ? ['log', 'txt'] : [spec.extension] }],
    });
    if (picked.canceled || !picked.filePath) return { cancelled: true };
    const result = await spec.save(folder, { ...optsOf(opts), filePath: picked.filePath });
    if ('ok' in result && result.ok) shell.showItemInFolder(result.path);
    return result;
  };
}
