// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// A check on the app's own database: better-sqlite3 is built for Electron's ABI,
// so the script runs under Electron as Node, with a data folder and a home of its
// own: nothing of the person who runs the tests is read.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const paths = require('./paths');

/** The path of a source file, as a script writes it. */
const file = (/** @type {string} */ name) => JSON.stringify(paths.file(name));

/**
 * Runs `script`, which has `assert`, `fs`, `path`, `db` (db.ts) and `database`; `ALL ASSERTIONS RAN` is what it prints at its end.
 * @param {string} script
 * @returns {Promise<void>}
 */
async function underElectron(script) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-db-'));
  const home = path.join(dir, 'home');
  fs.mkdirSync(home);
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', AXIBOARD_DATA_DIR: path.join(dir, 'data'), HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), XDG_DATA_HOME: path.join(home, '.local', 'share') };
  for (const name of ['CLAUDE_CONFIG_DIR', 'OPENCODE_DB']) delete env[name];
  try {
    /** @type {unknown} */
    const electron = require('electron'); // outside Electron, the path of its program
    if (typeof electron !== 'string') throw new TypeError('this runs outside Electron');
    const child = spawn(
      electron,
      [
        '-e',
        `
      const assert = require('node:assert/strict');
      const fs = require('node:fs');
      const path = require('node:path');
      const db = require(${file('db')});
      const { database } = db;
      // A worker that is only waiting for a request does not keep this process alive.
      const alive = setInterval(() => {}, 1000);
      (async () => {
        ${script}
        clearInterval(alive);
        console.log('ALL ASSERTIONS RAN');
      })().catch(err => { console.error(err); process.exit(1); });
    `,
      ],
      { cwd: path.join(__dirname, '..'), env },
    );
    let out = '';
    for (const stream of [child.stdout, child.stderr])
      stream.on('data', (/** @type {Buffer} */ chunk) => {
        out += chunk;
      });
    /** @type {number | null} */
    const status = await new Promise((resolve) => {
      child.on('close', resolve);
    });
    assert.equal(status, 0, out);
    assert.match(out, /ALL ASSERTIONS RAN/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { file, underElectron };
