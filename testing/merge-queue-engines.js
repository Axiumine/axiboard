// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two merge queue engines by name, for the contract test and the processes it starts.
const { createGitMqEngine } = require('../src/main/merge-queue/git-mq-engine');
const { createRunner } = require('../src/main/merge-queue/git-mq-program');
const { createNativeEngine } = require('../src/main/merge-queue/native/native-engine');

const createEngine = (/** @type {string} */ name) => (name === 'native' ? createNativeEngine() : createGitMqEngine({ run: createRunner({ graceMs: 500 }) }));

module.exports = { createEngine };
