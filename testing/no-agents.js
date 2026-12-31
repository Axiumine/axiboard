// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The agent profiles of an app that has none, for the tests that put Axiboard's tools for sessions together over parts of
// their own (app/session-control-wiring.ts): no profile, no session of one, no limit, and nothing to check before a start.

const noAgents = () => ({
  agents: { store: { list: () => [], get: () => null, links: { linkOf: () => null, idsOf: () => [] } } },
  preflight: { refusal: async () => null },
  consult: {},
});

module.exports = { noAgents };
