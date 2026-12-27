// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What session-search-messages.test.js and session-search-messages-first-last.test.js share.

const srcPaths = require('../../testing/paths');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { MESSAGE_WINDOW, MESSAGE_TEXT_MAX, pushMessageWindow, parseMessageWindows, matchesMessageWindow, sessionsMatchingMessages, lastMessageText, indexQueryFor, searchMessageWindows } = require(srcPaths.file('message-windows'));

const APP_DIR = path.join(__dirname, '..', '..');
const FOLDER = '-Users-demo-project';
const PROJECT = '/Users/demo/project';

function line(obj) {
  return JSON.stringify(obj) + '\n';
}

/** A transcript of `texts`, user and assistant in turn, padded with records that are not messages. */
function transcript(texts) {
  return texts.map((text, i) => line({ type: i % 2 ? 'assistant' : 'user', cwd: PROJECT, message: { role: i % 2 ? 'assistant' : 'user', content: [{ type: 'text', text }] } }) + line({ type: 'system', content: 'x'.repeat(500) })).join('');
}

function windowsOf(texts) {
  const windows = { head: [], tail: [] };
  for (const text of texts) pushMessageWindow(windows, text);
  return windows;
}

const numbered = (count, word = 'message') => Array.from({ length: count }, (_, i) => `${word} ${i + 1}`);

// better-sqlite3 is compiled for Electron's ABI, so the database runs under
// Electron-as-Node, in a data folder of its own.
function runInElectronNode(code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-message-search-'));
  try {
    const r = spawnSync(require('electron'), ['-e', code], {
      cwd: APP_DIR,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', AXIBOARD_DATA_DIR: dir },
      encoding: 'utf8',
    });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    return JSON.parse(r.stdout.trim().split('\n').pop());
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { MESSAGE_WINDOW, MESSAGE_TEXT_MAX, parseMessageWindows, lastMessageText, matchesMessageWindow, sessionsMatchingMessages, searchMessageWindows, indexQueryFor, FOLDER, PROJECT, line, transcript, windowsOf, numbered, runInElectronNode };
