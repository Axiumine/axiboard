// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What remote-api.test.js and remote-api-phone.test.js share.

const srcPaths = require('../../testing/paths');

const { createRemoteApi } = require(srcPaths.file('remote-api'));

/** An API over a few fake handlers, recording how they were called. */
function setup(handlers) {
  const calls = [];
  const registry = new Map(
    Object.entries(handlers).map(([channel, fn]) => [
      channel,
      {
        kind: 'handle',
        fn: (...args) => {
          calls.push([channel, ...args]);
          return fn(...args.slice(1));
        },
      },
    ]),
  );
  return { api: createRemoteApi({ getHandler: (channel) => registry.get(channel) || null }), calls };
}

module.exports = { createRemoteApi, setup };
