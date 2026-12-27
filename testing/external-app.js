// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The tools of the apps outside Axiboard (src/main/external) over the world of
// manage-app.js, with one app in a store of its own. The store, the control and
// everything under them are the real ones.
const srcPaths = require('./paths');
const { createManageApp, createWorld } = require('./manage-app');
const { memoryDatabase } = require('./memory-sqlite');

/** @type {typeof import('../src/main/external/client-store')} */
const { ExternalClients } = require(srcPaths.file('src/main/external/client-store'));
/** @type {typeof import('../src/main/external/external-control')} */
const { ExternalControl } = require(srcPaths.file('src/main/external/external-control'));

/** @typedef {import('../src/common/external-apps').ClientSpec} ClientSpec */

/** An app that may do everything in the project "App", and does not see "Shop". */
const SPEC = Object.freeze(/** @type {ClientSpec} */ ({ name: 'Claude web', level: 'start', readsContent: true, everyProject: false, projectIds: ['app'] }));

/** `spec`: what differs from SPEC. `given`: parts of what the core is given. */
function createExternalApp(/** @type {Partial<ClientSpec>} */ spec = {}, { world = createWorld(), given = {} } = {}) {
  const app = createManageApp(world, given);
  const clients = new ExternalClients(memoryDatabase());
  const { client, token } = clients.add({ ...SPEC, ...spec });
  const logged = /** @type {string[]} */ ([]);
  const log = {
    info: (/** @type {unknown[]} */ ...args) => {
      logged.push(args.map(String).join(' '));
    },
    error: (/** @type {unknown[]} */ ...args) => {
      world.errors.push(args);
    },
  };
  const control = new ExternalControl({ host: app.host, core: app.control.shared, clients, log });
  const call = (/** @type {string} */ name, /** @type {object} */ args = {}, /** @type {{ signal?: AbortSignal }} */ options = {}) => control.call(client.id, name, args, options);
  return {
    ...app,
    clients,
    client,
    token,
    control,
    logged,
    call,
    /** A tool's answer as the app gets it: what went out as JSON. */
    async use(/** @type {string} */ name, /** @type {object | undefined} */ args) {
      const outcome = await call(name, args);
      if (!outcome.ok) throw new Error(`${name}: ${outcome.error}`);
      return JSON.parse(JSON.stringify('value' in outcome ? outcome.value : undefined));
    },
    async refused(/** @type {string} */ name, /** @type {object | undefined} */ args) {
      const outcome = await call(name, args);
      if (outcome.ok) throw new Error(`${name} was not refused: ${JSON.stringify(outcome)}`);
      return outcome.error;
    },
    /** Changes what the app may do, as Settings does. */
    change: (/** @type {Partial<ClientSpec>} */ patch) => clients.change(client.id, { ...SPEC, ...spec, ...patch }),
  };
}

module.exports = { SPEC, createExternalApp };
