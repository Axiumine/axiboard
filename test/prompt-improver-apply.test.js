// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Improve prompt window says of the prompt it read, and when it may not type over it
// (shared/src/prompt-improver-apply.ts): the desktop's window and the terminal version's both.
const test = require('node:test');
const assert = require('node:assert/strict');
const { sourceNote, whyNotReplaced } = require('../shared/src/prompt-improver-apply.ts');

const read = { text: 'fix it', confident: true, reason: null };

test('where the prompt on screen came from', () => {
  assert.equal(sourceNote(read), 'Read from the terminal. Correct it here if needed.');
  assert.equal(sourceNote({ ...read, text: '' }), "The terminal's prompt was empty: write the prompt here.");
  assert.equal(sourceNote({ text: '', confident: false, reason: 'Codex is showing a menu.' }), 'Codex is showing a menu. Write or paste the prompt here.');
  assert.equal(sourceNote({ text: '', confident: false }), "Could not read the terminal's prompt. Write or paste the prompt here.");
});

test('the box is typed over only while the session is idle and holds what was read for sure', () => {
  const same = () => read;
  assert.equal(whyNotReplaced('idle', read, same), null);
  assert.equal(whyNotReplaced('attention', read, same), 'The CLI is waiting for your answer.');
  assert.equal(whyNotReplaced('busy', read, same), 'The CLI is working: wait for the turn to end, or insert it.');
  assert.equal(whyNotReplaced('idle', { ...read, confident: false }, same), "The terminal's prompt could not be read for sure: insert or copy it.");
  const changed = "The terminal's prompt changed since it was read: insert or copy it.";
  assert.equal(
    whyNotReplaced('idle', read, () => ({ ...read, text: 'other' })),
    changed,
  );
  assert.equal(
    whyNotReplaced('idle', read, () => ({ ...read, confident: false })),
    changed,
  );
});
