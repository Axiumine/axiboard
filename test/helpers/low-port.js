// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A port a test may let go and take again.
const net = require('node:net');
const { once } = require('node:events');

/**
 * A free port below the ones the system gives to whoever asks for any one (from 32768 on Linux, from 49152 on macOS):
 * let go, it is not handed to another test on the computer. The process id keeps apart the tests that run side by side.
 */
async function lowPort() {
  for (let step = 0; step < 20; step += 1) {
    const server = net.createServer();
    server.listen(10_000 + ((process.pid + step * 1_009) % 20_000), '127.0.0.1');
    try {
      await once(server, 'listening');
    } catch {
      continue; // another program holds it
    }
    const { port } = server.address();
    await once(server.close(), 'close');
    return port;
  }
  throw new Error('no port is free below the ephemeral range');
}

module.exports = { lowPort };
