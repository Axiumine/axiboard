// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The first script of a helper process (utility-process.ts). The desktop's workers are written for Electron's
// utilityProcess: this gives Node's channel to the parent as `process.parentPort`, then loads the file it is given.
import { pathToFileURL } from 'node:url';

const file = process.argv[2];
const send: ((message: unknown) => boolean) | undefined = process.send?.bind(process);
if (!send || file === undefined) throw new Error('utility-host is started by utility-process, with the file to load');

Object.assign(process, {
  parentPort: {
    postMessage: (message: unknown): void => {
      send(message);
    },
    // What came before the file listens is kept by Node until it does.
    on: (event: 'message', listener: (event: { data: unknown }) => void): void => {
      process.on(event, (data: unknown) => {
        listener({ data });
      });
    },
  },
});
// Whoever started it is gone: there is nobody left to hear or to answer.
process.on('disconnect', () => process.exit(0));
// eslint-disable-next-line no-unsanitized/method -- the file utility-process.ts was asked to run: a worker of the build
void import(pathToFileURL(file).href);
