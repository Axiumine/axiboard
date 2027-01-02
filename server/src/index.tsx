// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard Server: the engine of the desktop app and the terminal interface, in one process. With --attach, a second
// window on the one that runs: the interface alone, on its engine.
import { createCliRenderer } from '@opentui/core';
import { version } from '../package.json';
import { startEngine } from './engine/start';
import { tmuxPrefix } from './engine/tmux-prefix';
import { attachWindow } from './link/window-client';
import { run } from './ui/run';
import { ALL_VIEWS } from './views/index';

await run({ proc: process, version, startEngine, attach: attachWindow, createRenderer: createCliRenderer, views: ALL_VIEWS, outerPrefix: tmuxPrefix });
