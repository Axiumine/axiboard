// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What knowledge.coverage-e.test.js and knowledge-sessions.coverage-e.test.js share.

const { afterEach } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { registrations } = require('../../testing/knowledge-rig');
const roots = [];
function tempDir() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-e-')));
  roots.push(dir);
  return dir;
}
afterEach(() => {
  registrations.claude = null;
  registrations.codex = false;
  registrations.opencode = false;
  for (const dir of roots.splice(0)) {
    try {
      fs.chmodSync(dir, 0o700);
    } catch {
      /* the folder is gone already */
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

module.exports = { tempDir };
