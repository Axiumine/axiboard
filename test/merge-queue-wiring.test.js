// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue as main.ts puts it together (src/main/app/merge-queue-wiring.ts), on the app's own database.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { file, underElectron: run } = require('../testing/electron-db');

test('the queue follows the projects of the database, serves the sessions, and a deleted project takes its queue with it', async () => {
  const ran = run(`
    const { ownGitConfig, makeRepo, git, worktree, commit } = require(${file('testing/merge-queue-repo')});
    const { fakeHost } = require(${file('testing/merge-queue-sessions')});
    ownGitConfig();
    const { createMergeQueue } = require(${file('src/main/app/merge-queue-wiring')});
    const { FactoryStore } = require(${file('src/main/factory/store')});
    const repo = makeRepo();
    const program = path.join(repo.base, 'git-mq');
    fs.writeFileSync(program, '#!/bin/sh\\nexit 1\\n', { mode: 0o700 });
    process.env.AXIBOARD_GIT_MQ = program;
    db.insertProject({ id: 'p', name: 'P', slug: 'p', root: path.join(repo.base, 'notes'), created: 'c', modified: 'c' });
    db.upsertProjectFolder({ projectId: 'p', path: repo.root, mode: 'in-place', sortOrder: 0 });
    const factory = new FactoryStore(database);
    const emitted = [];
    const warned = [];
    const briefs = [];
    let section;
    let failSync = false;
    let deleted;
    const host = fakeHost();
    let sessions;
    const channels = [];
    const ipc = new Map();
    const fixerHost = {
      ready: async () => {}, running: () => [], settingsFor: () => ({ agentSessions: true }), isCliEnabled: () => true, runtimeOf: () => null,
      createWorktree: async () => ({ worktree: { path: path.join(repo.base, 'fix'), branch: 'fix/e1', mainPath: repo.root } }),
      carryAnswers: async () => {}, launcher: { launch: async () => ({ sessionId: 'f1' }) }, notify: () => ({ id: 1 }),
    };
    const queue = createMergeQueue({
      db,
      claudeAccounts: { has: () => false, configDir: () => null },
      usage: { claude: async () => ({ five_hour: { utilization: 1 } }), codex: async () => null, codexAuthMode: () => null },
      ipcMain: { handle: (channel, fn) => ipc.set(channel, fn), on: (channel) => channels.push(channel) },
      projects: {
        claudeAccountOf: () => null,
        onProjectDeleted: hear => { deleted = hear; },
        addBriefSection: add => { section = add; },
        syncProjectBrief: async (id) => {
          if (failSync) throw new Error('read only');
          briefs.push([id, section(id) !== '']);
        },
      },
      emit: (...args) => emitted.push(args), log: { warn: (...args) => warned.push(args) },
      sessions: { queueHost: host, fixerHost, serveQueue: made => { sessions = made; } },
    });
    assert.deepEqual(await queue.repositories('p'), [repo.root]);
    // What the Queue tab asks is served, over the same queue.
    assert.equal((await ipc.get('get-merge-queue')({}, 'p')).enabled, false);
    assert.equal((await ipc.get('get-merge-queue-setup')({}, 'p')).repositories.length, 1);
    assert.equal(channels.length, 3);
    // Nothing checks this repository until a command is set for it.
    assert.equal((await queue.activate('p')).ok, false);
    factory.saveSettings('p', { ...factory.settings('p'), folders: { [repo.root]: { checkCommand: 'sh check.sh' } } });
    emitted.length = 0;
    const answer = await queue.activate('p');
    assert.equal(answer.ok, true, JSON.stringify(answer));
    assert.ok(fs.readFileSync(path.join(repo.root, '.mq.toml'), 'utf8').includes('sh check.sh'));
    assert.deepEqual(emitted, [['merge-queue-changed', 'p']]);
    assert.deepEqual(briefs, [['p', false], ['p', true]]);
    await queue.tick();
    assert.equal(queue.view('p').enabled, true);
    assert.ok(queue.view('p').problem);
    assert.equal(briefs.length, 2, 'the block is written only when what it says changes');

    // The sessions of the project get the tools, over the same queue.
    const folder = worktree(repo, 'one');
    host.open('s1', folder);
    assert.equal(await sessions.isFor({ callerId: 's1' }), true);
    const landed = await sessions.call('s1', 'land', {});
    assert.equal(landed.ok, false);
    const updated = await sessions.call('s1', 'update_from_main', {});
    assert.equal(updated.ok, false);
    const waited = await sessions.call('s1', 'wait_for_landing', {});
    assert.equal(waited.ok, false);
    assert.ok(warned.length === 0 || warned.every(([tag]) => tag === '[merge-queue]'));

    // A rejected commit nobody sent from a session: the tab offers a fixer, and starting one works.
    const head = git(repo.root, 'rev-parse', 'HEAD').trim();
    const state = { target_branch: 'main', items: [{ id: 'e1', slug: 'e1', sha: head, state: { state: 'quarantined', reason: 'gate_failed' } }] };
    fs.writeFileSync(program, [
      '#!/bin/sh', 'case "$1" in',
      "  status) echo '" + JSON.stringify(state) + "' ;;",
      "  doctor) echo '" + JSON.stringify({ common_dir: path.join(repo.root, '.git') }) + "' ;;",
      "  failures) echo '[]' ;;",
      '  *) exit 1 ;;', 'esac', '',
    ].join('\\n'), { mode: 0o700 });
    fs.mkdirSync(path.join(repo.root, '.git', 'mq'), { recursive: true });
    fs.writeFileSync(path.join(repo.root, '.git', 'mq', 'state.json'), '{}');
    await queue.tick();
    const action = ipc.get('merge-queue-action');
    assert.deepEqual(await action({}, 'p', { op: 'auto-fixer', on: false }), { ok: true });
    assert.deepEqual((await ipc.get('get-merge-queue')({}, 'p')).items[0].fix, { sessionId: null, offered: true });
    assert.deepEqual(await action({}, 'p', { op: 'start-fixer', entryId: 'e1' }), { ok: true });

    // Turned off with a commit still waiting: its sender would be told.
    state.paused = true;
    state.items.push({ id: 'e2', slug: 'e2', sha: head, state: { state: 'queued' } });
    fs.writeFileSync(program, "#!/bin/sh\\ncase \\"$1\\" in status) echo '" + JSON.stringify(state) + "' ;; *) exit 1 ;; esac\\n", { mode: 0o700 });
    fs.writeFileSync(path.join(repo.root, '.git', 'mq', 'state.json'), '{ }');
    await queue.tick();

    failSync = true;
    warned.length = 0;
    await queue.deactivate('p');
    for (const end = performance.now() + 60_000; !warned.length && performance.now() < end; ) await new Promise(resolve => setTimeout(resolve, 25));
    assert.deepEqual(warned, [['[merge-queue]', 'read only']]);
    failSync = false;
    await queue.activate('p');
    queue.start();
    queue.stop();
    deleted({ projectId: 'p' });
    for (const end = performance.now() + 60_000; db.getSetting('mergeQueue:p') && performance.now() < end; ) await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(db.getSetting('mergeQueue:p'), null);
    assert.equal(fs.existsSync(path.join(repo.root, '.mq.toml')), false);
    warned.length = 0;
    db.deleteSetting = () => { throw new Error('closed'); };
    deleted({ projectId: 'p' });
    for (const end = performance.now() + 60_000; !warned.length && performance.now() < end; ) await new Promise(resolve => setTimeout(resolve, 25));
    assert.deepEqual(warned, [['[merge-queue]', 'closed']]);
  `);
  await assert.doesNotReject(ran);
});
