// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The process that reads which windows are on the screen (Electron's
// utilityProcess, started by src/main/app/screen-wiring.ts). It is a process and
// not a thread: Xlib ends the process it runs in when its server goes.
import type { ParentPort } from 'electron';
import { categoriesOfPrograms } from '../main/hands/desktop-entries';
import { readerFor, serveWindows } from '../main/screen/window-server';

// Electron declares it as always there; a process that is not its own has none.
const portOf = (owner: { parentPort?: ParentPort }): ParentPort | undefined => owner.parentPort;
const parentPort = portOf(process);
if (!parentPort) throw new Error('window-list must run in a utility process');

serveWindows(
  {
    postMessage: (message) => {
      parentPort.postMessage(message);
    },
    onMessage: (hear) => {
      parentPort.on('message', ({ data }: { data: unknown }) => {
        hear(data);
      });
    },
  },
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- its native part is loaded at the first question, and an error of it is an answer
  readerFor(process.platform, () => require('koffi') as typeof import('koffi'), categoriesOfPrograms(process.env)),
);
