// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The islands bundle of prompt-improver.html (out/renderer/islands-prompt-improver.js):
// the Improve prompt window in React, in place of prompt-improver-view.js,
// prompt-improver-window.js and tui-prompt-reader.js.
import { installBridge } from '../state/bridge';
import { installFloatingDictation } from '../views/listening/install-floating';
import { installPromptImproverWindow } from '../views/prompt-improver/island';

installBridge();
installPromptImproverWindow();
installFloatingDictation();
