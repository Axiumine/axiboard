// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The comments on a diff on their way to a session (src/main/checks/comments-draft.ts): which sessions are offered,
// what is given back, what is typed, and who takes none.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { tempDir } = require('./helpers/checks-repo');

const { registerDiffComments } = require(paths.file('src/main/checks/comments-draft.ts'));

const REQUEST = { repo: '/srv/shop', comments: [{ path: 'a.ts', where: 'unstaged', old: null, new: [3, 3], code: '+a', more: 0, text: 'Why?', isOutdated: false }] };
const live = (sessionId, more = {}) => ({ sessionId, title: sessionId, cli: 'claude', projectId: 'p1', folder: '/srv/board', isBusy: false, isWaiting: false, at: 0, ...more });

function setup(sessions = [live('s1', { folder: '/srv/shop' })], put = 'put') {
  const handlers = new Map();
  const drafts = [];
  registerDiffComments(
    { handle: (channel, run) => handlers.set(channel, run) },
    {
      sessions: () => sessions,
      draft: async (id, text) => {
        drafts.push([id, text]);
        return put;
      },
      randomId: () => '0123456789',
    },
  );
  return { drafts, draft: (...args) => handlers.get('draft-diff-comments')({}, ...args), offered: (...args) => handlers.get('get-diff-comment-sessions')({}, ...args) };
}

test('the message is typed in the session, and what came of it is said', async () => {
  const { draft, drafts } = setup();
  const answer = await draft('s1', 'type', REQUEST);
  assert.match(answer.text, /^Review comments on the code \(1\)[\s\S]*BEGIN QUOTE 012345 /);
  assert.deepEqual(answer, { ok: true, text: answer.text, isAdded: false });
  assert.deepEqual(drafts, [['s1', answer.text]]);
  assert.equal((await setup(undefined, 'added').draft('s1', 'type', REQUEST)).isAdded, true);
});

test('for the Chat and the clipboard the text is given back and nothing is typed', async () => {
  const { draft, drafts } = setup([live('s1'), live('o1', { cli: 'opencode' })]);
  for (const [id, how] of [
    ['s1', 'draft'],
    ['s1', 'copy'],
    ['o1', 'draft'],
    ['o1', 'copy'],
  ])
    assert.match((await draft(id, how, REQUEST)).text, /^In the repository \/srv\/shop:\nReview/, `${id} ${how}`);
  // Before a session is chosen it can be read and copied all the same.
  assert.match((await draft(null, 'copy', REQUEST)).text, /^Review/);
  assert.deepEqual(drafts, []);
});

test('a refusal says why, and OpenCode, a shell and a session that is not there are typed nothing', async () => {
  for (const [put, why] of [
    ['not-ready', /working, waits for your answer or is not running/],
    ['typing', /being typed/],
  ])
    assert.match((await setup(undefined, put).draft('s1', 'type', REQUEST)).error, why);
  const { draft, drafts } = setup([live('o1', { cli: 'opencode' }), live('sh', { cli: 'terminal' })]);
  assert.match((await draft('o1', 'type', REQUEST)).error, /OpenCode/);
  for (const how of ['type', 'draft']) {
    assert.match((await draft('sh', how, REQUEST)).error, /not running/);
    assert.match((await draft('gone', how, REQUEST)).error, /not running/);
    assert.match((await draft(null, how, REQUEST)).error, /not running/);
  }
  assert.match((await draft('s1', 'send', REQUEST)).error, /not a way to insert/);
  assert.match((await draft(7, 'copy', REQUEST)).error, /not a valid request/);
  assert.match((await draft('s1', 'copy', {})).error, /not a valid request/);
  assert.deepEqual(drafts, []);
});

test('the sessions of the project are offered, those in the repository first, then the last used; no shell', async () => {
  const shop = tempDir();
  fs.mkdirSync(path.join(shop, '.git'));
  const inside = path.join(shop, 'src');
  const worktree = path.join(shop, '.worktrees', 'x');
  for (const folder of [inside, worktree]) fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(worktree, '.git'), 'gitdir: elsewhere');
  const { offered } = setup([
    live('old', { at: 1 }),
    live('tree', { folder: worktree, at: 3 }),
    live('new', { at: 2, isBusy: true }),
    live('here', { folder: inside }),
    live('later', { folder: shop, at: 1, isWaiting: true, cli: 'codex' }),
    live('other', { projectId: 'p2' }),
    live('sh', { cli: 'terminal' }),
    live('nowhere', { folder: null }),
  ]);
  const found = await offered('p1', shop);
  assert.deepEqual(
    found.map((one) => one.sessionId),
    ['later', 'here', 'tree', 'new', 'old', 'nowhere'],
  );
  assert.deepEqual(found[0], { sessionId: 'later', title: 'later', cli: 'codex', isHere: true, state: 'waiting', at: 1 });
  assert.deepEqual([found[3].state, found[4].state, found[2].isHere], ['working', 'idle', false]);
  // A repository of Mercurial has no .git to look for: the folder alone says it.
  const hg = tempDir();
  assert.equal((await setup([live('m', { folder: path.join(hg, 'src') })]).offered('p1', hg))[0].isHere, true);
  assert.match((await offered('', shop)).error, /not a valid request/);
});
