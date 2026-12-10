// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The islands bundle of stats.html (out/renderer/islands-stats.js): the Stats
// window in React, in place of stats-view.js and stats-window.js.
import { installBridge } from '../state/bridge';
import { windowPinAtLoad } from '../ui/tool-window';
import { installStatsWindow } from '../views/stats/island';

installBridge();
installStatsWindow();
// The pin of the window's #tool-window-pin (what tool-window.js ran when it loaded).
windowPinAtLoad();
