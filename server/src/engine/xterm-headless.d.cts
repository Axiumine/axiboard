// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What xterm-headless.cjs gives.
import type { Terminal } from '@xterm/headless';

declare const headless: { Terminal: typeof Terminal };
export default headless;
