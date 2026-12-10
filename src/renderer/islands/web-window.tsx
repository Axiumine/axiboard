// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The islands bundle of web-window.html (out/renderer/islands-web-window.js):
// a pull request's page in a window of its own, in place of web-page-view.js
// and web-window.js.
import { installBridge } from '../state/bridge';
import { windowPinAtLoad } from '../ui/tool-window';
import { installWebWindow } from '../views/web/island';

installBridge();
installWebWindow();
// The pin of the window's #tool-window-pin (what tool-window.js ran when it loaded).
windowPinAtLoad();
