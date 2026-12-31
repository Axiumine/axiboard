// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The islands bundle of commands.html (out/renderer/islands-commands.js): the
// Commands palette in a window of its own, in place of command-catalog-view.js
// and commands-window.js.
import { installBridge } from '../state/bridge';
import { windowPinAtLoad } from '../ui/tool-window';
import { installCommandsWindow } from '../views/commands/island';
import { installFloatingDictation } from '../views/listening/install-floating';

installBridge();
installCommandsWindow();
installFloatingDictation();
// The pin of the window's #tool-window-pin (what tool-window.js ran when it loaded).
windowPinAtLoad();
