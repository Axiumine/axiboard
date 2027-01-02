// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// desktop.cjs: every one of its doors into src/main, with the modules behind them replaced.
import assert from 'node:assert/strict';
import Module from 'node:module';
import { test } from 'node:test';
import desktop from '../../src/engine/desktop.cjs';

test('each door loads its module when it is asked for, and passes on what it is given', (t) => {
  const asked = [];
  const note =
    (name, answer) =>
    (...args) => {
      asked.push([name, ...args]);
      return answer;
    };
  const modules = {
    'electron-log': 'the log',
    'data-lock': { dataFolder: note('dataFolder', '/data'), holdDataFolder: note('holdDataFolder', null) },
    'app-paths': { appRoot: '/built' },
    'app/crash-guard': { installCrashGuard: note('installCrashGuard', 'fail'), startFailed: note('startFailed', false) },
    'local-client': { onLocalClient: note('onLocalClient'), onComputerVoice: note('onComputerVoice'), onScreenRows: note('onScreenRows') },
    onboarding: { firstStepsOf: note('firstStepsOf', 'the steps') },
    'bypass-notice': { bypassNoticeOf: note('bypassNoticeOf', 'the notice') },
    db: 'the database',
    main: {},
    'lsp/locate': { readLoginPath: note('readLoginPath', 'path') },
    broadcast: { addSink: note('addSink', 'remove') },
    'ipc-registry': { getHandler: note('getHandler', 'handler') },
    'remote-server-client': { forPhones: note('forPhones', ['shaped']) },
    'preview-assets': { handlePreviewAssetRequest: note('handlePreviewAssetRequest', 'served') },
  };
  const load = Module._load;
  t.mock.method(Module, '_load', function (request, ...rest) {
    const name = request.replace('../../../src/main/', '');
    return Object.hasOwn(modules, name) ? modules[name] : load.call(this, request, ...rest);
  });
  assert.equal(desktop.dataFolder(), '/data');
  assert.equal(desktop.holdDataFolder('server'), null);
  assert.equal(desktop.appRoot(), '/built');
  assert.equal(desktop.log(), 'the log');
  assert.equal(desktop.installCrashGuard('deps'), 'fail');
  assert.equal(desktop.startFailed(), false);
  desktop.onLocalClient('receive');
  desktop.onComputerVoice('hear');
  desktop.onScreenRows('draw');
  assert.equal(desktop.firstSteps(), 'the steps');
  assert.equal(desktop.bypassNotice(), 'the notice');
  desktop.loadMain();
  assert.equal(desktop.readLoginPath('run'), 'path');
  assert.equal(desktop.addSink('sink'), 'remove');
  assert.equal(desktop.getHandler('channel'), 'handler');
  assert.deepEqual(desktop.forPhones('event', [1]), ['shaped']);
  assert.equal(desktop.previewAsset('request'), 'served');
  assert.deepEqual(asked, [
    ['dataFolder'],
    ['holdDataFolder', 'server'],
    ['installCrashGuard', 'deps'],
    ['startFailed'],
    ['onLocalClient', 'receive'],
    ['onComputerVoice', 'hear'],
    ['onScreenRows', 'draw'],
    ['firstStepsOf', 'the database'],
    ['bypassNoticeOf', 'the database'],
    ['readLoginPath', 'run'],
    ['addSink', 'sink'],
    ['getHandler', 'channel'],
    ['forPhones', 'event', [1]],
    ['handlePreviewAssetRequest', 'request'],
  ]);
});
