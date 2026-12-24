// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The credits of the speech models, which About & licenses shows: the app does not carry them, and says so.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { ENGINES, VOICE_DETECTOR_LICENSE } = require(srcPaths.file('src/main/speech/catalog'));
const { modelNotices } = require(srcPaths.file('src/main/speech/notices'));

test('every model is named with its licence, its authors and its page', () => {
  const text = modelNotices();
  for (const { name, license } of ENGINES) {
    assert.ok(text.includes(`${name}\nLicense: ${license.name}, ${license.url}\n${license.credit}\n${license.page}\n`), name);
  }
  assert.ok(text.includes(VOICE_DETECTOR_LICENSE.credit));
});

test('it says that the models are downloaded, and are no part of the app', () => {
  assert.match(modelNotices(), /^The speech models of dictation\n\nAxiboard does not include them/);
});
