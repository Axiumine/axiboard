// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of remote-api.test.js.

const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setup, createRemoteApi } = require('./helpers/remote-api-world');
const { DEVICE_ANSWER_BYTES } = require(srcPaths.file('remote-limits'));

test('another module can let phones hear one of its events', () => {
  const { allowEvent } = require(srcPaths.file('remote-api'));
  const { api } = setup({});
  assert.equal(api.forwardsEvent('some-feature-changed'), false);
  allowEvent('some-feature-changed');
  assert.equal(api.forwardsEvent('some-feature-changed'), true);
});

test('a module can run a method itself, with the calling phone first', async () => {
  const { allow } = require(srcPaths.file('remote-api'));
  allow('module-owned-method', [isIdLike], { run: (client, value) => ({ by: client.name, value }) });
  const api = createRemoteApi({ getHandler: () => null });
  assert.deepEqual(await api.call('module-owned-method', ['x1'], { name: 'phone' }), { result: { by: 'phone', value: 'x1' } });
  assert.match((await api.call('module-owned-method', [42], { name: 'phone' })).error, /Wrong parameter 1/);
  assert.ok(api.capabilities().includes('module-owned-method'));
});

function isIdLike(v) {
  return typeof v === 'string';
}

test('a phone can search and replace in a folder, with only the known fields', async () => {
  const calls = [];
  const api = createRemoteApi({
    getHandler: () => null,
    localMethods: {
      'search-project-files': (_client, root, opts) => {
        calls.push(['search', root, opts]);
        return { ok: true, files: [] };
      },
      'replace-in-project-files': (_client, root, opts) => {
        calls.push(['replace', root, opts]);
        return { ok: true, replaced: 1 };
      },
    },
  });
  const phone = { name: 'phone' };
  const query = { query: 'greet', isRegex: false, matchCase: true, wholeWord: false, preserveCase: true };
  assert.deepEqual((await api.call('search-project-files', ['/p/app', { ...query, include: 'src', maxResults: 2000 }], phone)).result, { ok: true, files: [] });
  const match = { line: 3, column: 4, length: 5, text: 'greet' };
  assert.equal((await api.call('replace-in-project-files', ['/p/app', { ...query, replace: 'hello', files: [{ path: 'src/a.js', matches: [match] }, { path: 'b.js' }] }], phone)).result.replaced, 1);
  // A field the desktop does not know, a match out of range, or an absolute path is refused.
  assert.match((await api.call('search-project-files', ['/p/app', { ...query, extra: 1 }], phone)).error, /Wrong parameter 2/);
  assert.match((await api.call('replace-in-project-files', ['/p/app', { ...query, replace: '', files: [{ path: 'a.js', matches: [{ ...match, line: 0 }] }] }], phone)).error, /Wrong parameter 2/);
  assert.match((await api.call('replace-in-project-files', ['/p/app', { ...query, replace: '', files: [{ path: '/etc/hosts' }] }], phone)).error, /Wrong parameter 2/);
  assert.equal(calls.length, 2);
});

test('a phone can stage files and the picked lines of one side of a diff', async () => {
  const { api, calls } = setup({
    'get-project-git-diff': () => ({ ok: true }),
    'stage-project-git-files': () => ({ ok: true }),
    'stage-project-git-lines': () => ({ ok: true }),
  });
  const id = 'a'.repeat(40);
  assert.ok((await api.call('get-project-git-diff', ['p1', '/r', 'a.js', 'staged'])).result.ok);
  assert.ok((await api.call('stage-project-git-files', ['p1', '/r', ['a.js', 'old.js'], false])).result.ok);
  assert.ok((await api.call('stage-project-git-files', ['p1', '/r', null, true])).result.ok);
  assert.ok((await api.call('stage-project-git-lines', ['p1', '/r', 'a.js', 'unstaged', id, [5, 6]])).result.ok);
  assert.match((await api.call('get-project-git-diff', ['p1', '/r', 'a.js', 'both'])).error, /Wrong parameter 4/);
  assert.match((await api.call('stage-project-git-lines', ['p1', '/r', 'a.js', 'unstaged', 'not-a-sha', [5]])).error, /Wrong parameter 5/);
  assert.equal(calls.length, 4);
});

test('a phone can discard changes and add paths to .gitignore, with or without leaving Git', async () => {
  const { api, calls } = setup({
    'discard-project-git-files': () => ({ ok: true }),
    'ignore-project-git-paths': () => ({ ok: true }),
  });
  assert.ok((await api.call('discard-project-git-files', ['p1', '/r', ['src', 'a.js']])).result.ok);
  assert.ok((await api.call('discard-project-git-files', ['p1', '/r', null])).result.ok);
  assert.ok((await api.call('ignore-project-git-paths', ['p1', '/r', ['dist'], true])).result.ok);
  assert.match((await api.call('discard-project-git-files', ['p1', '/r', 'a.js'])).error, /Wrong parameter 3/);
  assert.match((await api.call('ignore-project-git-paths', ['p1', '/r', null, false])).error, /Wrong parameter 3/);
  assert.match((await api.call('ignore-project-git-paths', ['p1', '/r', ['dist'], 'yes'])).error, /Wrong parameter 4/);
  // The folders a newer phone asked about; an older one sends none.
  assert.ok((await api.call('ignore-project-git-paths', ['p1', '/r', ['dist/'], false, ['dist/']])).result.ok);
  assert.match((await api.call('ignore-project-git-paths', ['p1', '/r', ['dist/'], false, true])).error, /Wrong parameter 5/);
  assert.equal(calls.length, 4);
});

test('a phone can read a changed file to edit and save it, against its version', async () => {
  const { api, calls } = setup({
    'read-project-git-edit-file': () => ({ ok: true, content: 'a', base: '', version: 'f'.repeat(40) }),
    'save-project-git-edit-file': () => ({ ok: true, version: 'e'.repeat(40) }),
  });
  assert.ok((await api.call('read-project-git-edit-file', ['p1', '/r', 'src/a.js'])).result.ok);
  assert.ok((await api.call('save-project-git-edit-file', ['p1', '/r', 'src/a.js', 'text', 'f'.repeat(40)])).result.ok);
  assert.ok((await api.call('save-project-git-edit-file', ['p1', '/r', 'src/a.js', 'text'])).result.ok);
  assert.match((await api.call('save-project-git-edit-file', ['p1', '/r', 'src/a.js', 'text', 'v1'])).error, /Wrong parameter 5/);
  assert.match((await api.call('save-project-git-edit-file', ['p1', '/r', 'src/a.js', 42])).error, /Wrong parameter 4/);
  assert.equal(calls.length, 3);
});

test('the phone can start any CLI the desktop has, and nothing else', async () => {
  const { api } = setup({ 'launch-session': (spec) => ({ sessionId: 'id', spec }) });
  for (const runtime of ['claude', 'codex', 'opencode', 'terminal']) {
    const reply = await api.call('launch-session', [{ mode: 'new', projectPath: '/p/app', runtime }]);
    assert.equal(reply.result?.sessionId, 'id', runtime);
  }
  assert.match((await api.call('launch-session', [{ mode: 'new', projectPath: '/p/app', runtime: 'gemini' }])).error, /Wrong parameter 1/);
});

test('a phone asks for the command catalog of a session by its id, and nothing else', async () => {
  const { api, calls } = setup({ 'get-command-catalog': (id, options) => ({ id, cli: options?.cli || 'claude' }), 'get-command-catalog-clis': () => ['claude'] });
  assert.deepEqual(await api.call('get-command-catalog-clis', []), { result: ['claude'] });
  assert.deepEqual(await api.call('get-command-catalog', ['s1']), { result: { id: 's1', cli: 'claude' } });
  assert.deepEqual(await api.call('get-command-catalog', ['s1', { cli: 'codex' }]), { result: { id: 's1', cli: 'codex' } });
  assert.match((await api.call('get-command-catalog', ['s1', { cli: 'codex', cwd: '/etc' }])).error, /Wrong parameter 2/);
  assert.deepEqual(await api.call('get-command-catalog', ['s1', { runtime: 'codex' }]), { result: { id: 's1', cli: 'claude' } });
  assert.match((await api.call('get-command-catalog', [{ path: '/etc' }])).error, /Wrong parameter 1/);
  assert.equal(calls.filter((c) => c[0] === 'get-command-catalog').length, 3);
  // Phones hear when newer docs were read, to ask again.
  assert.equal(api.forwardsEvent('command-catalog-updated'), true);
});

test("a phone reads the Env tab's list, makes a local.sh and keeps it out of Git, with checked parameters", async () => {
  const { api, calls } = setup({
    'project-env-files': () => ({ ok: true, fileName: 'local.sh', entries: [{ path: '/work/p', kind: 'project', exists: true, gitIgnored: null }] }),
    'create-project-env-file': (id, folder) => ({ ok: true, filePath: `${folder}/local.sh` }),
    'exclude-project-env-file': () => ({ ok: true, pattern: '/local.sh' }),
  });
  assert.equal((await api.call('project-env-files', ['p1'])).result.entries[0].kind, 'project');
  assert.deepEqual((await api.call('create-project-env-file', ['p1', '/work/app'])).result, { ok: true, filePath: '/work/app/local.sh' });
  assert.equal((await api.call('exclude-project-env-file', ['p1', '/work/app'])).result.pattern, '/local.sh');
  assert.match((await api.call('create-project-env-file', ['p1', 'relative/app'])).error, /Wrong parameter 2/);
  assert.match((await api.call('exclude-project-env-file', ['p1'])).error, /Wrong parameter 2/, 'the folder is required');
  assert.equal(calls.length, 3);
  assert.ok(api.capabilities().includes('project-env-files'));
});

test('a phone asks for the messages before a place in a conversation, up to 100 at a time', async () => {
  const { api, calls } = setup({ 'read-session-before': () => ({ entries: [], before: 0, earlier: 0 }) });
  assert.deepEqual(await api.call('read-session-before', ['s1', 40, 10]), { result: { entries: [], before: 0, earlier: 0 } });
  assert.deepEqual(calls, [['read-session-before', null, 's1', 40, 10, DEVICE_ANSWER_BYTES]]);
  assert.match((await api.call('read-session-before', ['s1', -1, 10])).error, /Wrong parameter 2/);
  assert.match((await api.call('read-session-before', ['s1', 40, 0])).error, /Wrong parameter 3/);
  assert.match((await api.call('read-session-before', ['s1', 40, 101])).error, /Wrong parameter 3/);
  assert.equal(calls.length, 1);
});

test('a conversation is read for a device with the size of its answers, which the device cannot choose', async () => {
  const { api, calls } = setup({ 'read-session-tail': () => ({}), 'read-session-entries': () => ({}) });
  assert.equal(DEVICE_ANSWER_BYTES, 4 * 1024 * 1024);
  await api.call('read-session-tail', ['s1', 500]);
  await api.call('read-session-entries', ['s1', 7]);
  await api.call('read-session-entries', ['s1']);
  assert.deepEqual(calls, [
    ['read-session-tail', null, 's1', 500, DEVICE_ANSWER_BYTES],
    ['read-session-entries', null, 's1', 7, DEVICE_ANSWER_BYTES],
    ['read-session-entries', null, 's1', undefined, DEVICE_ANSWER_BYTES],
  ]);
  assert.match((await api.call('read-session-tail', ['s1', 500, 10 ** 9])).error, /Wrong parameters/);
  assert.equal(calls.length, 3);
});

test('the usage is asked for a phone with how long it waits, which it cannot choose; the terminal interface of this process waits for it', async () => {
  const { api, calls } = setup({ 'get-usage': () => ({}), 'get-codex-usage': () => ({}) });
  const phone = { device: { id: 'a-phone' } };
  await api.call('get-usage', ['/work'], phone);
  await api.call('get-usage', [], phone);
  await api.call('get-codex-usage', [], phone);
  const { DESKTOP } = require(srcPaths.file('shared/src/send-model'));
  await api.call('get-usage', ['/work'], { device: { id: DESKTOP } });
  await api.call('get-codex-usage', [], { device: { id: DESKTOP } });
  assert.deepEqual(calls, [
    ['get-usage', null, '/work', false, 15_000],
    ['get-usage', null, undefined, false, 15_000],
    ['get-codex-usage', null, false, 15_000],
    ['get-usage', null, '/work'],
    ['get-codex-usage', null],
  ]);
  assert.match((await api.call('get-usage', ['/work', true], phone)).error, /Wrong parameters/);
});

test("the Sessions tab's search in messages and previews take only what the window would send", async () => {
  const { api, calls } = setup({ 'search-sessions': () => ['s1'], 'get-session-previews': () => ({ s1: 'Done' }) });
  assert.ok(api.capabilities().includes('search-sessions'));
  assert.ok(api.capabilities().includes('get-session-previews'));
  assert.deepEqual(await api.call('search-sessions', ['login', { which: 'last', n: 3 }]), { result: ['s1'] });
  assert.deepEqual(await api.call('search-sessions', ['login', { which: 'all' }]), { result: ['s1'] });
  assert.deepEqual(await api.call('get-session-previews', [['s1', 's2']]), { result: { s1: 'Done' } });
  assert.deepEqual(
    calls.map(([channel]) => channel),
    ['search-sessions', 'search-sessions', 'get-session-previews'],
  );

  for (const options of [{ which: 'middle' }, { which: 'first', n: 0 }, { which: 'first', n: 21 }, { n: 1.5 }, { which: 'all', extra: true }, 'first']) {
    assert.match((await api.call('search-sessions', ['login', options])).error, /Wrong parameter 2/, JSON.stringify(options));
  }
  assert.match((await api.call('search-sessions', ['x'.repeat(501)])).error, /Wrong parameter 1/);
  assert.match((await api.call('get-session-previews', [Array.from({ length: 201 }, (_, i) => `s${i}`)])).error, /Wrong parameter 1/);
  assert.match((await api.call('get-session-previews', ['s1'])).error, /Wrong parameter 1/);
  assert.equal(calls.length, 3);
});

test("the agent files and the Files tab's files are local methods with checked parameters", async () => {
  // Local: a phone's pins are checked, its list does not reindex, and a file is opened off the main thread first.
  const names = ['get-memories', 'read-listed-file', 'save-listed-file', 'set-file-pinned', 'get-opened-files', 'remove-opened-file'];
  const calls = [];
  const api = createRemoteApi({
    getHandler: () => null,
    localMethods: Object.fromEntries(
      names.map((n) => [
        n,
        (client, ...args) => {
          calls.push([n, ...args]);
          return { ok: true };
        },
      ]),
    ),
  });
  assert.deepEqual(await api.call('get-memories', [], {}), { result: { ok: true } });
  assert.deepEqual(await api.call('read-listed-file', ['/docs/a.md'], {}), { result: { ok: true } });
  assert.deepEqual(await api.call('save-listed-file', ['/docs/a.md', '# A', 'a'.repeat(40)], {}), { result: { ok: true } });
  assert.deepEqual(await api.call('save-listed-file', ['/docs/a.md', '# A'], {}), { result: { ok: true } });
  assert.deepEqual(await api.call('read-listed-file', ['docs/a.md'], {}), { error: 'Wrong parameter 1 for read-listed-file' });
  assert.match((await api.call('save-listed-file', ['/docs/a.md', '# A', 'not-a-version'], {})).error, /Wrong parameter 3/);
  assert.deepEqual(await api.call('set-file-pinned', ['/docs/a.md', true], {}), { result: { ok: true } });
  assert.match((await api.call('set-file-pinned', ['/docs/a.md', 'yes'], {})).error, /Wrong parameter 2/);
  assert.deepEqual(await api.call('get-opened-files', [], {}), { result: { ok: true } });
  assert.deepEqual(await api.call('remove-opened-file', ['/docs/a.md'], {}), { result: { ok: true } });
  assert.match((await api.call('remove-opened-file', ['docs/a.md'], {})).error, /Wrong parameter 1/);
  assert.deepEqual(await api.call('get-opened-files', [], {}), { result: { ok: true } });
  assert.equal(calls.length, 8);
});

test("a phone may list Claude's plans", async () => {
  const plans = [{ filename: 'a-plan.md', title: 'A plan', modified: '2026-01-01T00:00:00.000Z' }];
  const { api, calls } = setup({ 'get-plans': () => plans });
  assert.deepEqual(await api.call('get-plans'), { result: plans });
  assert.match((await api.call('get-plans', ['extra'])).error, /Wrong parameters/);
  assert.equal(calls.length, 1);
});

test('a phone only stops a session that may use the screen, and asks everything else of it as before', async () => {
  const typed = [];
  const open = new Set(['s1']);
  const api = createRemoteApi({
    getHandler: (channel) => ({
      kind: 'handle',
      fn: (_event, ...args) => {
        typed.push([channel, ...args]);
        return true;
      },
    }),
    localMethods: {
      'mcp-diff-accept-edited': (_client, ...args) => {
        typed.push(['edited', ...args]);
      },
    },
    isScreenOpenTo: (id) => open.has(id),
  });
  const refused = await api.call('terminal-input', ['s1', 'yes\r']);
  assert.match(refused.error, /it can only be stopped, with Escape/);
  assert.match((await api.call('terminal-input', ['s1', 7])).error, /Wrong parameter 2/);
  assert.deepEqual(typed, []);
  assert.deepEqual(await api.call('terminal-input', ['s1', '\x1b']), { result: true });
  assert.deepEqual(typed.splice(0), [['terminal-input', 's1', '\x1b']]);
  assert.match((await api.call('mcp-diff-accept-edited', ['s1', 'd1', 'edited'])).error, /Accept or reject it as it is/);
  await api.call('terminal-input', ['s2', 'a']);
  await api.call('stop-session', ['s1']);
  open.clear();
  await api.call('terminal-input', ['s1', 'b']);
  const { api: withoutScreen, calls } = setup({ 'terminal-input': () => true });
  await withoutScreen.call('terminal-input', ['s1', 'c']);
  assert.equal(calls.length, 1, 'an app that shows no session its screen');
  assert.deepEqual(
    typed.map(([channel, id]) => [channel, id]),
    [
      ['terminal-input', 's2'],
      ['stop-session', 's1'],
      ['terminal-input', 's1'],
    ],
  );
});
