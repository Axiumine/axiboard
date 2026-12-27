// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The start of the main process, before main.ts is loaded, in the order it needs:
// the handlers for errors nobody caught, the answers to --help and --version,
// the data folder (the single-instance lock is kept per Electron profile, and
// that is under it), the lock itself, and only then main.ts, which opens and
// migrates the database. A second launch stops at the lock: it loads nothing,
// and the first copy is told of it ('second-instance', in main.ts).
import type { App, Dialog } from 'electron';
import { applyDataDir } from '../app-paths';
import { answerCliFlags } from '../cli-flags';
import { installCrashGuard } from './crash-guard';

export interface EntryDeps {
  app: Pick<App, 'exit' | 'quit' | 'isReady' | 'whenReady' | 'requestSingleInstanceLock' | 'getName' | 'getVersion' | 'setPath' | 'getPath' | 'isPackaged' | 'name'>;
  dialog: Pick<Dialog, 'showErrorBox'>;
  log: { error(...args: unknown[]): void; transports: { file: { getFile(): { path: string } } } };
  process: Pick<NodeJS.Process, 'on' | 'argv'>;
  /** Loads main.ts, which starts the app. */
  loadMain: () => unknown;
}

export function runEntry({ app, dialog, log, process: proc, loadMain }: EntryDeps): void {
  // Left alone, Node answers it by opening its inspector: any program of the user could then act as Axiboard, with the permissions they gave it.
  if (app.isPackaged)
    proc.on('SIGUSR1', () => {
      /* Nothing opens. */
    });
  const failStartup = installCrashGuard({ process: proc, app, dialog, log, logFile: () => log.transports.file.getFile().path });
  // A throw of any step ends the app and says why: left to the handlers, it would go on hidden, with no window.
  try {
    if (answerCliFlags(proc.argv, app)) return;
    applyDataDir(app);
    if (app.requestSingleInstanceLock()) loadMain();
    else app.quit();
  } catch (err) {
    failStartup(err);
  }
}
