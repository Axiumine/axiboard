// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// `npm run demo`: the whole interface with no engine, on the made-up data of demo-data.ts.
import { createCliRenderer } from '@opentui/core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run } from '../../src/ui/run';
import { ALL_VIEWS } from '../../src/views/index';
import { createDemoLink } from './demo-data';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-demo-'));
const link = createDemoLink();

await run({
  proc: process,
  version: 'demo',
  createRenderer: createCliRenderer,
  views: ALL_VIEWS,
  watchUpdates: () => () => undefined,
  attach: () => Promise.reject(new Error('The demo has no second window')),
  startEngine: () => {
    const stop = (): Promise<void> => {
      fs.rmSync(dataDir, { recursive: true, force: true });
      return Promise.resolve();
    };
    return Promise.resolve({ link, version: 'demo', dataDir, stop });
  },
});
