// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard Server: the engine of the desktop app and the terminal interface, in one process.
import { createCliRenderer } from '@opentui/core';
import { version } from '../package.json';
import { startEngine } from './engine/start';
import { watchUpdates } from './engine/updates';
import { run } from './ui/run';
import { ALL_VIEWS } from './views/index';

await run({ proc: process, version, startEngine, createRenderer: createCliRenderer, views: ALL_VIEWS, watchUpdates });
