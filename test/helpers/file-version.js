// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the app calls the version of a file's content, for the tests of what it answers a phone.
const crypto = require('node:crypto');

/** The SHA-1 of `data` (a string or a Buffer), which names a content and secures nothing. */
// eslint-disable-next-line sonarjs/hashing -- the app's file version is this hash: the test computes what the app answers, to compare
const sha1 = (data) => crypto.createHash('sha1').update(data).digest('hex'); // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_sha1 -- SHA-1 only names a file's content, as the app's file version does, and secures nothing

module.exports = { sha1 };
