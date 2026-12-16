// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/check-node.mjs run as a command: it passes on a Node that fits
// engines.node, and says what to install on one that does not.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'check-node.mjs');

/** Runs the script as a Node that says it is `version`, or the real one. */
function run(version) {
  const args = [];
  let dir = null;
  if (version) {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-node-'));
    const preload = path.join(dir, 'version.cjs');
    fs.writeFileSync(preload, `Object.defineProperty(process, 'version', { value: ${JSON.stringify(version)} });\n`);
    args.push('--require', preload);
  }
  try {
    return spawnSync(process.execPath, [...args, SCRIPT], { encoding: 'utf8' });
  } finally {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('the Node that runs the tests passes, with nothing said', () => {
  const result = run(null);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
});

test('a Node that is too old stops, and says which one to install', () => {
  const result = run('v22.1.0');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^Axiboard needs Node >=24\.23\.0 <25; this is Node 22\.1\.0\./);
  assert.match(result.stderr, /Install Node 24 \(nvm install 24, fnm install 24, or nodejs\.org\)/);
});

test('a Node that is too new stops too', () => {
  const result = run('v26.13.1');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /this is Node 26\.13\.1\./);
});
