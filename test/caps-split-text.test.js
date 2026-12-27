// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Small answers of the main process modules: the text they trim, order and clean, and a part or a read with nothing in it.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { trimNewlines } = require(srcPaths.file('git-common'));
const { withoutTrailing, byText } = require(srcPaths.file('worktree-text'));
const { refFolderName } = require(srcPaths.file('worktree-create'));
const { cleanGhText } = require(srcPaths.file('pull-requests-errors'));
const { toViewerEntries } = require(srcPaths.file('harnesses/opencode-viewer'));
const { createSquadTools } = require(srcPaths.file('session-control-squad'));

test('a record loses the line breaks it opens and closes with, and keeps those inside', () => {
  assert.equal(trimNewlines('\n\na\nb\n\n'), 'a\nb');
  assert.equal(trimNewlines('\n\n'), '');
  assert.equal(trimNewlines('a'), 'a');
});

test('the closing characters asked for are taken off, and a text without them is kept whole', () => {
  assert.equal(withoutTrailing('a/b//', '/'), 'a/b');
  assert.equal(withoutTrailing('a/b', '/'), 'a/b');
});

test('texts are ordered by their code units: before, after, the same', () => {
  assert.equal(byText('a', 'b'), -1);
  assert.equal(byText('b', 'a'), 1);
  assert.equal(byText('a', 'a'), 0);
});

test('a branch name that opens with dashes or dots makes a folder name without them', () => {
  assert.equal(refFolderName('-.fix/it-'), 'fix-it');
  assert.equal(refFolderName('..hidden'), 'hidden');
});

test('an escape that starts no colour sequence stays in what gh said', () => {
  assert.equal(cleanGhText('a\x1bb \x1b[31mred\x1b[0m'), 'a\x1bb red');
});

test('a tool part with no state is shown as a call with no outcome', () => {
  const entries = toViewerEntries([{ type: 'assistant', seq: 1, time_created: 0, data: { content: [{ type: 'tool', id: 'c1', name: 'bash' }] } }]);
  assert.deepEqual(
    entries.map((e) => e.message.content),
    [[{ type: 'tool_use', id: 'c1', name: 'bash', input: '' }]],
  );
});

test('the messages are read with the peek that was asked, and with none when none was', () => {
  const asked = [];
  const deps = {
    db: { getMeta: () => ({ squadId: 's1', squadName: 'dev' }) },
    squads: {
      unread: (...args) => {
        asked.push(args);
        return [];
      },
    },
  };
  const tools = createSquadTools(deps, {});
  tools.readMessages({ id: 'a' }, {});
  tools.readMessages({ id: 'a' }, { peek: true });
  assert.deepEqual(asked, [
    ['s1', 'dev', {}],
    ['s1', 'dev', { peek: true }],
  ]);
});
