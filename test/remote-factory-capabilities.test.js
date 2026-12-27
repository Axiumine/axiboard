// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the hello tells a phone about the factory: the methods this computer has, so that a new phone shows the full Factory tab only
// where the computer can serve it. The methods that remote-factory.ts answers itself (four of them new) are there once the module is loaded; the
// list of OpenRouter's models is answered by the Factory tab's handler, so it is there only once that handler is registered.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { fakeIpc, wrappers } = require('../testing/fake-ipc');

const { createRemoteApi } = require(paths.file('remote-api'));
const { registerFactory } = require(paths.file('src/main/factory/ipc'));
require(paths.file('remote-factory'));

/** The methods this change adds: a new phone reads them in the hello before it draws the full tab. */
const NEW_METHODS = ['factory-models', 'factory-preflight', 'get-factory-work-items', 'read-factory-job-file', 'save-factory-settings'];
const OWN_METHODS = ['factory-action', 'factory-preflight', 'get-factory-state', 'get-factory-work-items', 'read-factory-job-file', 'save-factory-settings'];
const factoryOf = (api) => api.capabilities().filter((method) => method.includes('factory'));

/** The API over the handlers a Factory tab registered on a fake ipcMain, or over none. */
function apiWith(register) {
  const ipc = fakeIpc();
  if (register) register(ipc);
  return createRemoteApi({
    getHandler: (channel) => {
      const fn = ipc.handlers.get(channel);
      return fn ? { fn } : null;
    },
  });
}

test('with no Factory tab registered the hello lists the methods the module answers itself, and neither the model list nor Ask the factory', () => {
  const methods = factoryOf(apiWith(null));
  assert.deepEqual(methods, OWN_METHODS);
  assert.equal(methods.includes('factory-models'), false);
  assert.equal(methods.includes('ask-factory'), false);
});

test('once the Factory tab registers its handlers the hello lists every new method, and Ask the factory', () => {
  const methods = factoryOf(apiWith((ipc) => registerFactory(ipc.ipcMain, wrappers, () => ({ engine: {}, files: {}, projectIds: () => [] }))));
  assert.deepEqual(methods, ['ask-factory', 'factory-action', 'factory-models', ...OWN_METHODS.filter((method) => method !== 'factory-action')].sort());
  for (const method of NEW_METHODS) assert.ok(methods.includes(method), method);
});

test('the model list follows its own handler: another handler of the tab does not make a phone think the list is there', () => {
  const methods = factoryOf(apiWith((ipc) => ipc.ipcMain.handle('ask-factory', () => ({}))));
  assert.deepEqual(methods, ['ask-factory', ...OWN_METHODS].sort());
  assert.equal(methods.includes('factory-models'), false);
});
