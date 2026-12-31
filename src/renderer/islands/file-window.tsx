// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The islands entry of file-window.html (out/renderer/islands-file-window.js,
// built by Vite since R24: the page's one module script, run once the page is
// parsed): a file in a window of its own. In place of viewer-toolbar.js,
// json-reader.js, viewer-panel.js, file-actions.js and file-window.js (R4). It
// publishes the viewers' globals, then what the page's later tags did (the
// window pin; the editor: app/install-page-vendors.ts), then
// opens the file: file-window.js was the page's last script and ran at
// DOMContentLoaded (a module script runs before it fires: the file opens at
// once, as the classic bundle the tests build still waits for it).
import { installBridge } from '../state/bridge';
import { windowPinAtLoad } from '../ui/tool-window';
import { installPageVendors } from '../app/install-page-vendors';
import { installFloatingDictation } from '../views/listening/install-floating';
import { installViewer } from '../views/viewer/install';
import { startFileWindow } from '../views/viewer/file-window';

installBridge();
installViewer();
// The pin of the window's #tool-window-pin (what tool-window.js ran when it loaded).
windowPinAtLoad();
// R24: the page's vendor tags: the editor (codemirror-bundle.js) in the registry the views ask; DOMPurify and the JSONC parser are imported.
installPageVendors();
installFloatingDictation();
const start = () => {
  void startFileWindow();
};
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
else start();
