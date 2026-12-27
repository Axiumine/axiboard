// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What factory-engine-providers.test.js and factory-engine-providers-sessions.test.js share.

const { createRig } = require('../../testing/factory-engine-rig');

const AT = '2026-12-18T09:00:00.000Z';
const CODEX_READY = { available: true, version: '0.177.4', auth: 'chatgpt', supported: true };
const STATUS = { codex: CODEX_READY, opencode: { available: false, version: null }, openrouterKey: false };

/** Settings that give `providers` to Codex, with the consent. */
const onCodex = (...stages) => ({
  providers: Object.fromEntries(stages.map((stage) => [stage, 'codex'])),
  providerConsents: { codex: AT },
});

/** A failure of a stage the way stage-run.ts throws it. */
function stageFailure(kind, cost = 0.2, provider = 'codex') {
  return Object.assign(new Error(`The intake stage failed: ${kind === 'quota' ? 'Quota exceeded.' : 'Not signed in.'}`), { costUsd: cost, errorKind: kind, provider });
}

const rig = (over = {}, patch = {}) => {
  const h = createRig({ providerStatus: () => STATUS, ...over });
  h.enable(patch);
  return h;
};

module.exports = { AT, CODEX_READY, STATUS, onCodex, stageFailure, rig };
