// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of Settings about the CLIs and their sessions: its name is "CLIs & sessions", and the words that opened it
// when it was called "Agents" still do.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { talkingTo } = require('../testing/voice-immediate');

const SENTENCES = ['Open the agents settings', 'Open agent settings', 'Apri le impostazioni degli agenti', 'Open CLI settings', 'Open the CLIs and sessions settings', 'Apri le impostazioni CLI e sessioni'];

test('the page of the CLIs and sessions is opened by its name and by the one it had', async () => {
  for (const sentence of SENTENCES) {
    const app = talkingTo();
    await app.say(sentence);
    assert.equal(app.turn().action, 'Open Settings, CLIs & sessions', sentence);
  }
});
