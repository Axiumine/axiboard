// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The agents as they are offered outside the windows (src/main/external/offered-agents.ts): the real profiles on a
// database in memory, with a check before a start whose answer the test chooses.
const srcPaths = require('../../testing/paths');
const { profilesWorld } = require('./agent-profiles-world');

/** @type {typeof import('../../src/main/external/offered-agents')} */
const { offerAgents } = require(srcPaths.file('src/main/external/offered-agents'));

/** @typedef {import('../../src/main/agents/preflight').AgentStartCheck['check']} Check */
/** @param {{ check?: Check }} [given] */
function offeredWorld({ check = async () => ({ ok: true, cli: 'claude', account: null, billing: 'subscription', problems: [], notes: [] }) } = {}) {
  const world = profilesWorld();
  offerAgents({ agents: world.agents, preflight: { check } });
  return world;
}

module.exports = { offeredWorld };
