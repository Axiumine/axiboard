// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The islands bundle of task-manager.html (out/renderer/islands-task-manager.js):
// the Task Manager window in React, in place of process-viewer.js and
// task-manager-window.js.
import { installBridge } from '../state/bridge';
import { windowPinAtLoad } from '../ui/tool-window';
import { installTaskManagerWindow } from '../views/task-manager/island';

installBridge();
installTaskManagerWindow();
// The pin of the window's #tool-window-pin (what tool-window.js ran when it loaded).
windowPinAtLoad();
