// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A secret box in system mode over a fake safeStorage, for the tests of what the app keeps sealed: the bytes it stores are the
// fake's own, in base64, as the app stores them on Windows, Linux and in a release build.
'use strict';
const crypto = require('node:crypto');
const srcPaths = require('./paths');

/** @param {() => object} safeStorage  the fake, got when the box first needs it */
function systemSecrets(safeStorage) {
  const { createSecretBox } = require(srcPaths.file('secret-box'));
  return () => createSecretBox({ mode: 'system', safeStorage, toolKey: null, random: crypto.randomBytes });
}

module.exports = { systemSecrets };
