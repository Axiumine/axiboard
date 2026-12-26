// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The port a server listens on, read from what its address() answers.

import { fieldsOf } from '../common/unknown-values';

/** The port of a TCP server that listens. A TypeError for one that does not, or that listens on a pipe. */
function listeningPort(server: { address(): unknown }): number {
  const { port } = fieldsOf(server.address());
  if (typeof port !== 'number') throw new TypeError('Not a TCP address');
  return port;
}

export { listeningPort };
