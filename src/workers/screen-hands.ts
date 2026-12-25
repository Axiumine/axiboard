// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The process of the hands on Linux and Windows (src/main/hands/hand-process.ts
// starts it, as Node). It outlives the app by the moment it takes to let go of
// what is down: a key that a dead program pressed stays pressed. Its arguments
// are the processes of the app, and the keys that hands before it had lent.
import { setTimeout as pause } from 'node:timers/promises';
import { categoriesOfPrograms } from '../main/hands/desktop-entries';
import { HandServer, linesOf } from '../main/hands/hand-server';
import { X11Hands } from '../main/hands/x11-hands';

const [ours = '', lent = ''] = process.argv.slice(2);
const numbers = (list: string): number[] => list.split(',').filter(Boolean).map(Number);

const server = new HandServer({
  open: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- its native part is loaded at the first question, and an error of it is an answer
    const koffi = require('koffi') as typeof import('koffi');
    return new X11Hands(koffi, { lent: numbers(lent), categoriesOf: categoriesOfPrograms(process.env) });
  },
  ours: numbers(ours),
  say: (message) => { process.stdout.write(`${JSON.stringify(message)}\n`); },
  pause: async (ms) => { await pause(ms); },
});

/** It exits once the app was told the last of it, such as how far an act came. */
const end = (): void => { void server.end().finally(() => { process.stdout.write('', () => { process.exit(0); }); }); };
process.stdin.setEncoding('utf8');
process.stdin.on('data', linesOf((line) => { server.hear(line); }));
process.stdin.on('end', end);
// The app that reads it is gone: its input ends too.
process.stdout.on('error', () => {});
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, end);
