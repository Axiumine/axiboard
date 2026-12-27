// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The process of the dictation engine (Electron's utilityProcess, started by
// src/main/speech/engine-process.ts). It is a process and not a thread, because
// the native library it runs can fail, and must not take the app with it.
import os from 'node:os';
import type { ParentPort } from 'electron';
import { serveEngine } from '../main/speech/engine-server';
import { openNative, speechLibrary } from '../main/speech/library';

// Electron declares it as always there; a process that is not its own has none.
const portOf = (owner: { parentPort?: ParentPort }): ParentPort | undefined => owner.parentPort;
const parentPort = portOf(process);
if (!parentPort) throw new Error('speech-engine must run in a utility process');

serveEngine(
  {
    postMessage: (message) => {
      parentPort.postMessage(message);
    },
    onMessage: (listener) => {
      parentPort.on('message', ({ data }: { data: unknown }) => {
        listener(data);
      });
    },
  },
  speechLibrary({ open: () => openNative(), env: process.env, platform: process.platform, cores: os.availableParallelism() }),
);
