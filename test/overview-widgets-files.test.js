// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The widgets of the project's files, of its local.sh and of its settings (shared/src/overview/widgets/{files,preload,
// settings}.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { addedRows } = require('../shared/src/overview/widgets/files');
const { RESTART_QUESTION, staleList } = require('../shared/src/overview/widgets/preload');
const { DAY, failed, HOUR, MINUTE, NOW, partOf, ready, rowsOf, SHOP, viewIn, wrongStates } = require('../testing/overview-rig');

const file = (path, ago = HOUR) => ({ path, at: NOW - ago });
const openFile = (path) => ({ op: 'open-file', path });
const recentOf = (files, rest = {}) => viewIn('recentfiles', { recent: { files, isPart: false, ...rest } });
const env = (path, rest = {}) => ({ path, isOwn: false, hasFile: true, isIgnored: true, ...rest });
const stale = (sessionId, rest = {}) => ({ sessionId, title: `Session ${sessionId}`, folder: 'shop', startedAt: NOW - DAY, busy: false, ...rest });
const restartOf = (sessions, rest = {}) => ({ sessions, openCode: 0, unread: [], ...rest });
const attached = (name, rest = {}) => ({ path: `/work/${name}`, name, isWorktree: false, branch: null, ...rest });
const gitState = (rest = {}) => ({ branch: 'main', head: 'abcdef0123', upstream: null, fetchedAt: null, changed: 0, isLeast: false, conflicts: 0, added: 0, removed: 0, files: [], ...rest });
const settings = { op: 'open-tab', tab: 'settings' };

test('all of them say when they are being read, off or failed', () => {
  assert.deepEqual(wrongStates('recentfiles', { recent: { files: [file('a.md')], isPart: false } }), []);
  assert.deepEqual(wrongStates('added', { added: { files: [], total: 1 } }), []);
  assert.deepEqual(wrongStates('pinned', { pinned: { files: [{ path: `${SHOP}/a.ts`, folder: 'shop' }] } }), []);
  assert.deepEqual(wrongStates('memorymd', { memoryFile: { entries: [{ title: 'Taxes', text: '' }], lines: 1 } }), []);
  assert.deepEqual(wrongStates('brief', { brief: { lines: [{ text: 'A shop' }] } }), []);
  assert.deepEqual(wrongStates('preload', { env: { folders: [env(SHOP)] } }), []);
  assert.deepEqual(wrongStates('stale', { restart: restartOf([stale('a')]) }), []);
  assert.deepEqual(wrongStates('lsp', { lsp: { servers: [{ id: 'ts', label: 'TypeScript', state: 'on' }] } }), []);
  assert.deepEqual(wrongStates('folders', { folders: { folders: [attached('api')] }, git: { parts: [] } }, ['folders']), []);
  assert.deepEqual(wrongStates('setup', { setup: { folders: [{ path: SHOP, name: 'shop', files: 1 }] } }), []);
  assert.deepEqual(wrongStates('space', { space: { bytes: 1, actions: 0, sessions: 0, days: 90 } }), []);
});

test('with nothing to show each says so', () => {
  for (const [id, values, text] of [
    ['recentfiles', { recent: { files: [], isPart: false } }, 'No recent files'],
    ['pinned', { pinned: { files: [] } }, 'No pinned files'],
    ['memorymd', { memoryFile: { entries: [], lines: 0 } }, 'No memory yet'],
    ['memorymd', { memoryFile: { entries: [], lines: 12 } }, 'Nothing current in memory.md'],
    ['preload', { env: { folders: [] } }, 'No folders'],
    ['stale', { restart: restartOf([]) }, 'Nothing to restart'],
    ['stale', { restart: restartOf([], { openCode: 2 }) }, 'Nothing to restart but the service of OpenCode'],
    ['lsp', { lsp: { servers: [] } }, 'No language servers for this project'],
    ['folders', { folders: { folders: [] } }, 'No attached folders'],
    ['setup', { setup: { folders: [] } }, 'Nothing changed'],
  ])
    assert.deepEqual(viewIn(id, values), { state: 'empty', text });
  assert.deepEqual(viewIn('brief', { brief: { lines: [] } }), { state: 'empty', text: 'No brief yet', act: { label: 'Write one', action: { op: 'write-file', name: 'CLAUDE.md' } } });
});

test('a file is told by its name, with its folder and how long it is there', () => {
  assert.deepEqual(recentOf([file('note.md', MINUTE), file('docs/plan/costs.md'), file('docs\\old.md')]), {
    state: 'ready',
    total: 3,
    body: {
      kind: 'rows',
      rows: [
        { key: 'note.md', icon: 'file', text: 'note.md', meta: '1m', open: openFile('note.md') },
        { key: 'docs/plan/costs.md', icon: 'file', text: 'costs.md', detail: 'docs/plan', meta: '1h', open: openFile('docs/plan/costs.md') },
        { key: 'docs\\old.md', icon: 'file', text: 'old.md', detail: 'docs', meta: '1h', open: openFile('docs\\old.md') },
      ],
    },
  });
});

test('that there are more files than those listed is said, and not how many', () => {
  const about = ({ total, isLeast, note }) => [total, isLeast, note];
  assert.deepEqual(about(recentOf([file('a'), file('b')], { hasMore: true })), [3, true, undefined]);
  assert.deepEqual(about(recentOf([file('a'), file('b')], { isPart: true })), [2, true, 'Too many files to look at all of them']);
});

test('the place for new files is there with none too, and its files are listed without their folder', () => {
  assert.deepEqual(viewIn('added', { added: { files: [], total: 0 } }), { state: 'ready', body: { kind: 'own' } });
  assert.equal(viewIn('added', { added: { files: [], total: 12 } }).count, '12 files');
  assert.deepEqual(addedRows({ files: [file('files/invoice.pdf')], total: 1 }, NOW), [{ key: 'files/invoice.pdf', icon: 'file', text: 'invoice.pdf', meta: '1h', open: openFile('files/invoice.pdf') }]);
});

test('a pinned file says where it is, and when its disk does not answer', () => {
  const view = viewIn('pinned', {
    pinned: {
      files: [
        { path: `${SHOP}/src/cart.ts`, folder: 'shop/src' },
        { path: '/disk/a.ts', folder: '', isAway: true },
      ],
    },
  });
  assert.deepEqual(rowsOf(view), [
    { key: `${SHOP}/src/cart.ts`, icon: 'file', text: 'cart.ts', detail: 'shop/src', open: openFile(`${SHOP}/src/cart.ts`) },
    { key: '/disk/a.ts', icon: 'file', text: 'a.ts', state: 'out of reach', tone: 'warn', open: openFile('/disk/a.ts') },
  ]);
  assert.deepEqual([view.count, view.total], ['2', 2]);
});

test('the memory shows its titles strong with how each begins, the brief its first lines', () => {
  const entries = [
    { title: 'Taxes', text: 'Rounded per line' },
    { title: 'Names', text: '' },
  ];
  assert.deepEqual(viewIn('memorymd', { memoryFile: { entries, lines: 1240 } }), {
    state: 'ready',
    count: 'memory.md · 1,240 lines',
    body: { kind: 'text', lines: [{ text: 'Taxes', strong: true }, { text: 'Rounded per line' }, { text: 'Names', strong: true }] },
  });
  assert.equal(viewIn('memorymd', { memoryFile: { entries, lines: null } }).count, 'memory.md');
  const lines = [{ text: 'Shop', strong: true }, { text: 'It sells tea' }];
  assert.deepEqual(viewIn('brief', { brief: { lines } }), { state: 'ready', body: { kind: 'text', lines }, count: 'CLAUDE.md' });
});

test('whether each folder has a local.sh is told, what git would commit first, and never what is in it', () => {
  const view = viewIn('preload', { env: { folders: [env(SHOP, { isOwn: true, hasFile: false, isIgnored: null }), env('/work/api'), env('/work/lab', { isIgnored: null }), env('/work/web', { hasFile: false, isIgnored: null, unread: 'No access.' }), env('/work/pay', { isIgnored: false })] } });
  const row = (path, ...[text, state, tone, rest]) => ({ key: path, icon: 'folder', text, state, tone, open: { op: 'open-tab', tab: 'env', repoPath: path }, ...rest });
  assert.deepEqual(rowsOf(view), [row('/work/pay', 'pay', 'not ignored by Git', 'warn'), row('/work/web', 'web', 'cannot be read', 'warn', { detail: 'No access.' }), row('/work/api', 'api', 'present', 'good'), row('/work/lab', 'lab', 'present', 'good'), row(SHOP, 'Project folder', 'not present', 'neutral')]);
  assert.deepEqual([view.count, view.total], ['local.sh', 5]);
});

test('a session that started before local.sh changed is restarted from here, after a question while it works', () => {
  const view = viewIn('stale', { restart: restartOf([stale('a'), stale('b', { title: '', busy: true, startedAt: NOW - HOUR })], { openCode: 1 }) });
  const button = (id, busy) => ({ label: 'Restart', action: { op: 'restart-session', id, busy }, ...(busy && { confirm: RESTART_QUESTION }) });
  assert.deepEqual(rowsOf(view), [
    { key: 'a', icon: 'session', text: 'Session a', detail: 'shop · started at Dec 22, 14:05', tone: 'warn', open: { op: 'open-session', id: 'a' }, buttons: [button('a', false)] },
    { key: 'b', icon: 'session', text: 'New session', detail: 'shop · started at 13:05', state: 'working', tone: 'busy', open: { op: 'open-session', id: 'b' }, buttons: [button('b', true)] },
  ]);
  assert.deepEqual([view.count, view.total, view.isLeast, view.note], ['2', 2, undefined, 'OpenCode loads local.sh when its service starts: its sessions are not listed']);
});

test('a folder that could not be looked at leaves the sessions to restart uncertain', () => {
  const act = { label: 'Retry', action: { op: 'read-again', sources: ['restart'] } };
  const unread = [{ folder: SHOP, message: 'No access.' }];
  const one = { text: 'Could not look at a folder', why: 'No access.', act };
  const view = viewIn('stale', { restart: restartOf([stale('a')], { unread }) });
  assert.deepEqual([view.count, view.isLeast, view.trouble, view.note], ['1+', true, one, undefined]);
  assert.deepEqual(viewIn('stale', { restart: restartOf([], { unread }) }), { state: 'error', ...one });
  const both = [...unread, { folder: '/work/api', message: 'It is gone.' }];
  assert.deepEqual(viewIn('stale', { restart: restartOf([], { unread: both }) }), { state: 'error', text: 'Could not look at 2 folders', why: 'No access.\nIt is gone.', act });
});

test('the Preload tab has the same sessions, with what it cannot tell', () => {
  const openCode = "OpenCode sessions are not listed: their tools run in OpenCode's shared service, which gets the new variables only after the service itself restarts.";
  assert.deepEqual(staleList({}), { sessions: [], notes: [] });
  assert.deepEqual(
    staleList({
      restart: ready(
        restartOf([stale('a')], {
          openCode: 1,
          unread: [
            { folder: SHOP, message: 'No access.' },
            { folder: 'b', message: 'Gone.' },
          ],
        }),
      ),
    }),
    {
      sessions: [stale('a')],
      notes: [openCode, 'Could not tell every session to restart: No access. Gone.'],
    },
  );
  // What was last read stays, with why it is not of now.
  assert.deepEqual(staleList({ restart: failed('Slow.', restartOf([stale('a')])) }), { sessions: [stale('a')], notes: ['Could not tell every session to restart: Slow.'] });
});

test('a language server is on, off or not installed: nobody knows whether it answers', () => {
  const servers = [
    ['ts', 'on'],
    ['py', 'off'],
    ['go', 'missing'],
  ].map(([id, state]) => ({ id, label: id, state }));
  const view = viewIn('lsp', { lsp: { servers } });
  assert.deepEqual(
    rowsOf(view),
    [
      ['ts', 'on', 'good'],
      ['py', 'off', 'neutral'],
      ['go', 'not installed', 'warn'],
    ].map(([id, state, tone]) => ({ key: id, icon: 'server', text: id, state, tone, open: settings })),
  );
  assert.deepEqual([view.count, view.total], ['1 of 3 on', 3]);
});

test('an attached folder says how it is worked in, its branch, and what is not committed in it', () => {
  const git = {
    parts: [
      partOf([gitState({ changed: 3 })], { key: '/work/api', repoPath: '/work/api' }),
      partOf([gitState({ branch: null })], { key: '/work/mono', repoPath: '/work/mono' }),
      partOf([gitState({ branch: 'fix' })], { key: '/work/tree', repoPath: '/work/tree' }),
      partOf([gitState({ conflicts: 1 })], { key: '/work/bad', repoPath: '/work/bad', failed: { message: 'No' } }),
      partOf([], { key: '/work/empty', repoPath: '/work/empty' }),
    ],
  };
  const long = 'feat/a-branch-with-a-very-long-name';
  const folders = [
    attached('api'),
    attached('mono/packages/ui', { name: 'ui' }),
    attached('tree', { isWorktree: true, branch: 'old' }),
    attached('bad', { isWorktree: true, branch: 'mend' }),
    attached('long', { isWorktree: true, branch: long }),
    attached('docs'),
    attached('empty', { isWorktree: true }),
    attached('gone', { isWorktree: true, trouble: { isGone: true, message: '' } }),
    attached('locked', { trouble: { isGone: false, message: '' } }),
  ];
  const view = viewIn('folders', { folders: { folders }, git });
  assert.deepEqual(
    rowsOf(view).map(({ text, icon, detail, state, tone }) => [text, icon, detail, state, tone]),
    [
      ['gone', 'branch', 'worktree', 'not there', 'bad'],
      ['locked', 'folder', 'in place', 'cannot be opened', 'bad'],
      ['api', 'folder', 'main', 'in place · 3 changed', 'warn'],
      ['ui', 'folder', 'detached at abcdef0', 'in place', undefined],
      ['tree', 'branch', undefined, 'worktree · fix', undefined],
      // Git could not be read there: the branch the worktree was made for.
      ['bad', 'branch', undefined, 'worktree · mend', undefined],
      ['long', 'branch', long, 'worktree', undefined],
      ['docs', 'folder', undefined, 'in place', undefined],
      ['empty', 'branch', undefined, 'worktree', undefined],
    ],
  );
  assert.deepEqual([view.count, view.total, rowsOf(view)[0].key, rowsOf(view)[0].open], ['9', 9, '/work/gone', { op: 'open-tab', tab: 'files', repoPath: '/work/gone' }]);
  assert.equal(rowsOf(viewIn('folders', { folders: { folders: [attached('api')] } }))[0].state, 'in place', 'it does not wait for Git');
});

test('what changed in the setup of the agents is counted by folder, with a button to look at it', () => {
  const view = viewIn('setup', {
    setup: {
      folders: [
        { path: SHOP, name: 'shop', files: 1 },
        { path: '/work/api', name: 'api', files: 4 },
      ],
    },
  });
  const look = { op: 'open-agent-setup' };
  assert.deepEqual(rowsOf(view)[0], { key: SHOP, icon: 'shield', text: 'shop', state: '1 file changed', tone: 'warn', open: look, buttons: [{ label: 'Look', action: look }] });
  assert.deepEqual([rowsOf(view)[1].state, view.count, view.total], ['4 files changed', '5 files', 2]);
});

test('the room the project takes is told, with how much of it is old', () => {
  const view = viewIn('space', { space: { bytes: 42 * 1024 * 1024, actions: 12_400, sessions: 1, days: 90 } });
  const hint = 'Older than 90 days';
  assert.deepEqual(view, {
    state: 'ready',
    note: 'Old is more than 90 days ago',
    body: {
      kind: 'figures',
      figures: [
        { key: 'bytes', value: '42 MB', label: 'in the database', hint: 'About: the texts of its sessions are not counted', open: settings },
        { key: 'actions', value: '12,400', label: 'old actions', hint, open: settings },
        { key: 'sessions', value: '1', label: 'old session', hint, open: settings },
      ],
    },
  });
});
