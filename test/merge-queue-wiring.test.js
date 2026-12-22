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
    const queue = createMergeQueue({
      db,
      ipcMain: { handle: (channel, fn) => ipc.set(channel, fn), on: (channel) => channels.push(channel) },
      projects: {
        onProjectDeleted: hear => { deleted = hear; },
        addBriefSection: add => { section = add; },
        syncProjectBrief: async (id) => {
          if (failSync) throw new Error('read only');
          briefs.push([id, section(id) !== '']);
        },
      },
      emit: (...args) => emitted.push(args), log: { warn: (...args) => warned.push(args) },
      sessions: { queueHost: host, serveQueue: made => { sessions = made; } },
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

    failSync = true;
    warned.length = 0;
    await queue.deactivate('p');
    for (let i = 0; i < 200 && !warned.length; i++) await new Promise(resolve => setTimeout(resolve, 25));
    assert.deepEqual(warned, [['[merge-queue]', 'read only']]);
    failSync = false;
    await queue.activate('p');
    queue.start();
    queue.stop();
    deleted({ projectId: 'p' });
    for (let i = 0; i < 200 && db.getSetting('mergeQueue:p'); i++) await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(db.getSetting('mergeQueue:p'), null);
    assert.equal(fs.existsSync(path.join(repo.root, '.mq.toml')), false);
    warned.length = 0;
    db.deleteSetting = () => { throw new Error('closed'); };
    deleted({ projectId: 'p' });
    for (let i = 0; i < 200 && !warned.length; i++) await new Promise(resolve => setTimeout(resolve, 25));
    assert.deepEqual(warned, [['[merge-queue]', 'closed']]);
  `);
  await assert.doesNotReject(ran);
});
