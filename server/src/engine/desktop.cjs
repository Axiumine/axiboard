// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The only file of the server that reaches into src/main (desktop.d.cts says what it gives). It is CommonJS so that the
// server's type check does not take in the desktop app's sources, and that each module is loaded when it is first asked for:
// the database reads the data folder as it loads.
module.exports = {
  dataFolder: () => require('../../../src/main/data-lock').dataFolder(),
  holdDataFolder: (app) => require('../../../src/main/data-lock').holdDataFolder(app),
  appRoot: () => require('../../../src/main/app-paths').appRoot,
  log: () => require('electron-log'),
  installCrashGuard: (deps) => require('../../../src/main/app/crash-guard').installCrashGuard(deps),
  startFailed: () => require('../../../src/main/app/crash-guard').startFailed(),
  onLocalClient: (receive) => require('../../../src/main/local-client').onLocalClient(receive),
  onComputerVoice: (receive) => require('../../../src/main/local-client').onComputerVoice(receive),
  onScreenRows: (draw) => require('../../../src/main/local-client').onScreenRows(draw),
  // Over the settings main.ts keeps: asked once it is loaded.
  firstSteps: () => require('../../../src/main/onboarding').firstStepsOf(require('../../../src/main/db')),
  bypassNotice: () => require('../../../src/main/bypass-notice').bypassNoticeOf(require('../../../src/main/db')),
  loadMain: () => {
    require('../../../src/main/main');
  },
  readLoginPath: (options) => require('../../../src/main/lsp/locate').readLoginPath(options),
  addSink: (sink) => require('../../../src/main/broadcast').addSink(sink),
  getHandler: (channel) => require('../../../src/main/ipc-registry').getHandler(channel),
  forPhones: (channel, args) => require('../../../src/main/remote-server-client').forPhones(channel, args),
  previewAsset: (request) => require('../../../src/main/preview-assets').handlePreviewAssetRequest(request),
};
