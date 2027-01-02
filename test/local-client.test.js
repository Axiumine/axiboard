// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/local-client.ts: the remote API handed to a client in this process, when one asked for it.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { offerComputerVoice, offerLocalClient, onComputerVoice, onLocalClient, onScreenRows, originOfClient, screenRows } = require(srcPaths.file('src/main/local-client.ts'));
const { originOf, originWords } = require(srcPaths.file('shared/src/session-origin.ts'));

test('the parts go to whoever asked for them, and nowhere in the desktop app', () => {
  offerLocalClient({ desktopName: 'nobody asked' });
  const got = [];
  onLocalClient((parts) => got.push(parts.desktopName));
  offerLocalClient({ desktopName: 'server' });
  onLocalClient(null);
  offerLocalClient({ desktopName: 'gone' });
  assert.deepEqual(got, ['server']);
});

test('a session the terminal of Axiboard Server starts is told apart from one of a phone', () => {
  assert.equal(originOfClient({ device: { id: 'desktop' } }), 'terminal');
  for (const phone of [null, undefined, 'x', {}, { device: null }, { device: 'desktop' }, { device: {} }, { device: { id: 'p1' } }]) assert.equal(originOfClient(phone), 'phone', JSON.stringify(phone));
  assert.equal(originOf('user:terminal'), 'terminal');
  assert.deepEqual(originWords('terminal'), { name: 'terminal', how: 'from the terminal' });
  // An app that does not know it says nothing of it.
  assert.equal(originWords('tablet'), null);
});

test('the door to the voice goes to whoever asked for it, and nowhere in the desktop app', () => {
  offerComputerVoice('nobody asked');
  const got = [];
  onComputerVoice((voice) => got.push(voice));
  offerComputerVoice('server');
  onComputerVoice(null);
  offerComputerVoice('gone');
  assert.deepEqual(got, ['server']);
});

test('what reads the screen of a session is what was given last, and nothing until one is', () => {
  assert.equal(screenRows(), null);
  const draw = async () => [];
  onScreenRows(draw);
  assert.equal(screenRows(), draw);
  onScreenRows(null);
  assert.equal(screenRows(), null);
});
