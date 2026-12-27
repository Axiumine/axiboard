// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app/open-terminal.ts, the launch of a session, over a fixture of stand-ins (the other tests run a real shell
// or one slice of it). This file: the project's context, the account checks, trusted folders, WSL, and the folder snapshot.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fixture } = require('../testing/open-terminal-fixture');

test("a project's launch context adds its folders and environment, and a project worktree drops the one Claude would make", async () => {
  const f = fixture({ projects: { launchContext: () => ({ addDirs: ['/attached'], env: { PROJECT_VAR: '1' }, worktree: true }) } });
  const result = await f.launch('s1', true, { projectId: 'p', addDirs: '/mine', worktree: true, worktreeName: 'w' });
  assert.equal(result.ok, true);
  assert.equal(f.calls.launchInput.options.addDirs, '/mine,/attached');
  assert.equal('worktree' in f.calls.launchInput.options, false);
  assert.equal('worktreeName' in f.calls.launchInput.options, false);
  assert.equal(f.calls.spawn.options.env.PROJECT_VAR, '1');
});

test('a context with no folders, or no worktree to drop, leaves the options as they were', async () => {
  const empty = fixture({ projects: { launchContext: () => ({ addDirs: [], env: { IGNORED: '1' } }) } });
  await empty.launch('s1', true, { projectId: 'p', worktree: true });
  assert.equal(empty.calls.launchInput.options.worktree, true);
  assert.equal(empty.calls.spawn.options.env.IGNORED, undefined);
  const plain = fixture({ projects: { launchContext: () => ({ addDirs: ['/a'], env: {}, worktree: true }) } });
  await plain.launch('s1', true, { projectId: 'p' });
  assert.equal(plain.calls.launchInput.options.addDirs, '/a');
  const meta = fixture({ deps: { getMeta: () => ({ projectId: 'known' }) }, projects: { launchContext: (id) => ({ addDirs: [id], env: {} }) } });
  await meta.launch('s1', false, {});
  assert.equal(meta.calls.launchInput.options.addDirs, 'known', 'a resumed session finds its project by its assignment');
  const noOptions = fixture({ deps: { getMeta: () => ({ projectId: 'known' }) }, projects: { launchContext: (id) => ({ addDirs: [id], env: {} }) } });
  await noOptions.launch('s1', true, null);
  assert.equal(noOptions.calls.launchInput.options.addDirs, 'known', 'with no options at all');
});

test('a launch context that fails is logged and the session starts without it', async () => {
  const f = fixture({
    projects: {
      launchContext: () => {
        throw new Error('no db');
      },
    },
  });
  assert.equal((await f.launch('s1', true, { projectId: 'p' })).ok, true);
  assert.match(f.calls.logs.error[0], /\[projects] launch context failed/);
});

test('an account of the project that no longer exists stops a new session, unless it is a fork', async () => {
  const f = fixture({ projects: { claudeAccountOf: () => 'gone' } });
  const result = await f.launch('s1', true, { projectId: 'p' });
  assert.equal(result.ok, false);
  assert.match(result.error, /The Claude folder of this project, gone, no longer exists/);
  assert.equal((await f.launch('s2', true, { projectId: 'p', forkFrom: 'parent' })).ok, true, "a fork goes on in its parent's account");
  const chosen = await f.launch('s3', true, { claudeConfigDir: 'elsewhere' });
  assert.match(chosen.error, /The Claude folder elsewhere is not known/);
  const resumed = fixture({ projects: { claudeAccountOf: () => 'gone' }, deps: { getCachedSession: () => ({ runtime: 'claude', folder: null }) } });
  assert.equal((await resumed.launch('s4', false, { projectId: 'p' })).ok, true, 'a resumed session is not refused');
});

test('a folder the user has not trusted is asked about once, from the window that asked', async () => {
  const win = { isDestroyed: () => false };
  const f = fixture({ deps: { BrowserWindow: { fromWebContents: () => win } } });
  await f.launch('s1', true, { addDirs: ' /a, ,/b ' }, { event: { sender: {} } });
  assert.deepEqual(f.calls.trust, [[win, ['/a', '/b']]]);
  const destroyed = fixture({ deps: { BrowserWindow: { fromWebContents: () => ({ isDestroyed: () => true }) } } });
  await destroyed.launch('s1', true, { addDirs: '/a' }, { event: { sender: {} } });
  assert.deepEqual(destroyed.calls.trust[0][0], { main: true }, 'the main window when the asking one is gone');
  const gone = fixture();
  await gone.launch('s1', true, { addDirs: '/a' }, { event: { sender: {} } });
  assert.deepEqual(gone.calls.trust[0][0], { main: true });
  const remote = fixture();
  await remote.launch('s1', true, { addDirs: '/a' });
  assert.equal(remote.calls.trust.length, 1);
  await remote.launch('s2', true, { addDirs: '/a', unattended: true });
  assert.equal(remote.calls.trust.length, 1, 'a phone or a schedule is unattended');
  const codex = fixture({ harness: { id: 'codex', label: 'Codex' } });
  await codex.launch('s1', true, { runtime: 'codex', addDirs: '/a' });
  assert.equal(codex.calls.trust.length, 0, 'only Claude asks');
});

test("a session started by another one, or by a schedule that came due, has the trust of its project's folders renewed", async () => {
  const window = { event: { sender: {} } };
  const f = fixture();
  await f.launch('s1', true, { projectId: 'p', unattended: true, renewTrust: true });
  await f.launch('s2', true, { projectId: 'p', unattended: true, scheduleId: 'nightly' }, window);
  assert.deepEqual(f.calls.renewed, ['p', 'p']);
  // A phone's start and its "run now" of a schedule keep Claude's own question, and the user at the window is asked.
  await f.launch('s3', true, { projectId: 'p', unattended: true });
  await f.launch('s4', true, { projectId: 'p', unattended: true, scheduleId: 'nightly' });
  await f.launch('s5', true, { projectId: 'p', scheduleId: 'nightly' }, window);
  await f.launch('s6', true, { projectId: 'p', unattended: true }, window);
  assert.equal(f.calls.renewed.length, 2);
  const codex = fixture({ harness: { id: 'codex', label: 'Codex' } });
  await codex.launch('s1', true, { runtime: 'codex', projectId: 'p', renewTrust: true });
  assert.deepEqual(codex.calls.renewed, [], 'only Claude keys trust this way');
});

const wsl = { id: 'wsl', path: 'wsl.exe', args: ['-d', 'Ubuntu'] };
const bash = { id: 'bash', path: '/bin/bash', args: [] };

test('a Claude session does not use a WSL shell unless the automatic one is WSL too', async () => {
  const f = fixture({ deps: { resolveShell: (id) => (id === 'auto' ? bash : wsl), isWslShell: (p) => p === 'wsl.exe', windowsToWslPath: () => '/mnt/c/p' } });
  await f.launch('s1', true, {});
  assert.equal(f.calls.spawn.file, '/bin/bash');
  assert.equal(f.calls.spawn.options.cwd, os.tmpdir());
  const all = fixture({ deps: { resolveShell: () => wsl, isWslShell: () => true, windowsToWslPath: () => '/mnt/c/p', os: { homedir: () => '/home/wsl' } } });
  await all.launch('s1', true, {});
  assert.equal(all.calls.spawn.file, 'wsl.exe');
  assert.equal(all.calls.spawn.args.includes('--cd'), true);
  assert.equal(all.calls.spawn.args.includes('/mnt/c/p'), true);
  assert.equal(all.calls.spawn.options.cwd, '/home/wsl', 'the spawn folder stays a path of the host');
});

test('a plain terminal in WSL starts in the home folder, and gets no environment files', async () => {
  const f = fixture({
    deps: { resolveShell: () => wsl, isWslShell: () => true, windowsToWslPath: () => '/mnt/c/p', os: { homedir: () => '/home/wsl' } },
    projects: { envFilesFor: async () => ['/p/local.sh'], claudeAccountOf: () => 'acc' },
  });
  const result = await f.launch('t1', true, { type: 'terminal', projectId: 'p' });
  assert.equal(result.ok, true);
  assert.equal(f.calls.spawn.options.cwd, '/home/wsl');
  assert.equal(f.calls.spawn.args.includes('--cd'), true);
  assert.equal(f.calls.spawn.labels.kind, 'terminal');
});

test('a resumed Claude session reads its folder and its slug, and a folder or head it cannot read is let be', async () => {
  const projects = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-ot-'));
  try {
    const folder = path.join(projects, '-work');
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, 'a.jsonl'), '');
    const rows = { s1: { runtime: 'claude', folder: null } };
    const base = { PROJECTS_DIR: projects, getCachedSession: (id) => rows[id] ?? null, encodeProjectPath: () => '-work' };
    const slugged = fixture({ deps: { ...base, readHead: () => '{"type":"user"}\n{"slug":"calm-fox"}\n' } });
    await slugged.launch('s1', false, {});
    assert.equal(slugged.sessions.get('s1').sessionSlug, 'calm-fox');
    assert.deepEqual([...slugged.sessions.get('s1').knownJsonlFiles], ['a.jsonl']);
    const broken = fixture({
      deps: {
        ...base,
        readHead: () => 'not json',
        fs: {
          existsSync: fs.existsSync,
          readdirSync: () => {
            throw new Error('denied');
          },
        },
      },
    });
    await broken.launch('s1', false, {});
    assert.equal(broken.sessions.get('s1').sessionSlug, null);
    assert.equal(broken.sessions.get('s1').knownJsonlFiles.size, 0);
    const fresh = fixture({ deps: { ...base, readHead: () => assert.fail('a new session has no head') } });
    await fresh.launch('s2', true, {});
    assert.deepEqual([...fresh.sessions.get('s2').knownJsonlFiles], ['a.jsonl']);
  } finally {
    fs.rmSync(projects, { recursive: true, force: true });
  }
});
