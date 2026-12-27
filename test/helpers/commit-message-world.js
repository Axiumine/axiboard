// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What commit-message.test.js and commit-message-scopes.test.js share.

const srcPaths = require('../../testing/paths');

const { generateCommitMessage, parseStagedChanges, categorize } = require(srcPaths.file('commit-message'));

/**
 * Staged changes as git writes them with -z. Each entry: [status, path,
 * added, deleted] or ['R100', oldPath, newPath, added, deleted]; added '-'
 * for a binary file.
 */
function staged(entries, diff = '') {
  let nameStatus = '';
  let numstat = '';
  for (const entry of entries) {
    const [status] = entry;
    if (status.startsWith('R')) {
      const [, from, to] = entry;
      const added = entry[3] ?? 0;
      const deleted = entry[4] ?? 0;
      nameStatus += `${status}\0${from}\0${to}\0`;
      numstat += `${added}\t${added === '-' ? '-' : deleted}\t\0${from}\0${to}\0`;
    } else {
      const file = entry[1];
      const added = entry[2] ?? 1;
      const deleted = entry[3] ?? 0;
      nameStatus += `${status}\0${file}\0`;
      numstat += `${added}\t${added === '-' ? '-' : deleted}\t${file}\0`;
    }
  }
  return { nameStatus, numstat, diff };
}

const generate = (entries, diff) => generateCommitMessage(staged(entries, diff));
const subject = (entries, diff) => generate(entries, diff).subject;

module.exports = { generateCommitMessage, parseStagedChanges, categorize, staged, generate, subject };
