// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file that is not UTF-8 is never written over from a text that showed its bytes as marks, and a change the app makes
// by itself (an ignore list, a managed block, a template) leaves every byte it does not change as it was.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { haveGit, makeRepo } = require('./helpers/git-actions-rig');
// Loading it keeps Mercurial off the computer's own settings, for this whole test process.
const { skip: noHg, hg } = require('../testing/hg-fixtures');

const git = require(srcPaths.file('git'));
const { savePanelFile } = require(srcPaths.file('panel-save'));
const { writeBrief } = require(srcPaths.file('brief-save'));
const { writeFileEdits } = require(srcPaths.file('src/main/lsp/apply-edits'));
const { registerMemories } = require(srcPaths.file('ipc/app-memories'));
const { registerPlans } = require(srcPaths.file('ipc/app-plans'));
const { applyTemplate } = require(srcPaths.file('projects-templates'));
const { installGuards } = require(srcPaths.file('src/main/merge-queue/guards'));

const latin = (text) => Buffer.from(text, 'latin1');
const NOT_UTF8 = /not UTF-8 text/;

function folder(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-file-bytes-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function latinFile(t, name, text = 'caf\xe9\n') {
  const file = path.join(folder(t), name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, latin(text));
  return file;
}

/** The handlers a register() puts on a stand-in for ipcMain, called as a window calls them. */
function handlers(register, ctx) {
  const table = new Map();
  register({ handle: (channel, run) => table.set(channel, run) }, ctx);
  return (channel, ...args) => table.get(channel)(undefined, ...args);
}

test('a panel that sends no version does not write over a file that is not UTF-8', (t) => {
  const file = latinFile(t, 'a.txt');
  const answer = savePanelFile({ path, fs }, file, 'caf\uFFFD!\n', null);
  assert.equal(answer.ok, false);
  assert.match(answer.error, NOT_UTF8);
  assert.deepEqual(fs.readFileSync(file), latin('caf\xe9\n'));
});

test('a memory and a plan that are not UTF-8 are not written over', (t) => {
  const memory = latinFile(t, 'CLAUDE.md');
  const memories = handlers(registerMemories, { fs, path, console });
  assert.match(memories('save-memory', memory, 'mine').error, NOT_UTF8);
  assert.deepEqual(fs.readFileSync(memory), latin('caf\xe9\n'));
  const plan = latinFile(t, 'plan.md');
  const dirs = path.dirname(plan);
  const plans = handlers(registerPlans, { fs, path, console, PLANS_DIR: dirs, claudeAccounts: { each: (of) => [{ path: of('default') }] } });
  assert.match(plans('save-plan', plan, 'mine').error, NOT_UTF8);
  assert.deepEqual(fs.readFileSync(plan), latin('caf\xe9\n'));
  assert.deepEqual(plans('save-plan', path.join(dirs, 'new.md'), 'mine'), { ok: true });
});

test('the brief is not saved over one of its two files that is not UTF-8', (t) => {
  const file = latinFile(t, 'AGENTS.md');
  const root = path.dirname(file);
  assert.deepEqual(writeBrief(root, 'mine'), { error: 'AGENTS.md is not UTF-8 text: saving the brief here would damage it' });
  assert.deepEqual(fs.readFileSync(file), latin('caf\xe9\n'));
  assert.equal(fs.existsSync(path.join(root, 'CLAUDE.md')), false, 'neither of the two is written');
});

test('a rename writes no file when one of them is not UTF-8', (t) => {
  const bad = latinFile(t, 'b.js', 'const name = "caf\xe9";\n');
  const good = path.join(path.dirname(bad), 'a.js');
  fs.writeFileSync(good, 'const name = 1;\n');
  const edit = { range: { start: { line: 0, character: 6 }, end: { line: 0, character: 10 } }, newText: 'other' };
  const answer = writeFileEdits({ [good]: [edit], [bad]: [edit] }, { folderOf: () => path.dirname(bad) });
  assert.match(answer.error, /Could not read .*b\.js: This file is not UTF-8 text/);
  assert.equal(fs.readFileSync(good, 'utf8'), 'const name = 1;\n');
  assert.deepEqual(fs.readFileSync(bad), latin('const name = "caf\xe9";\n'));
});

test('lines added to an ignore list leave the bytes it had', { skip: !haveGit }, async (t) => {
  const repo = fs.realpathSync(await makeRepo('axiboard-file-bytes-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const file = path.join(repo, '.gitignore');
  fs.writeFileSync(file, latin('r\xe9sum\xe9/'));
  fs.writeFileSync(path.join(repo, 'out.log'), 'x\n');
  await git.ignorePaths(repo, ['out.log']);
  assert.deepEqual(fs.readFileSync(file).subarray(0, 8), latin('r\xe9sum\xe9/\n'));
  assert.match(fs.readFileSync(file, 'latin1'), /\/out\.log\n$/);
});

test('a template file that is not UTF-8 is filled in with its other bytes as they were, and its brief keeps its accents', (t) => {
  const dir = path.dirname(latinFile(t, 'notes.md', '{{name}}: d\xe9j\xe0\n'));
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), latin('R\xe8gles de {{name}}\n'));
  const root = folder(t);
  const header = applyTemplate({ dir }, root, { name: 'Zo\u00eb', slug: 'zoe', root });
  assert.equal(header, 'R\u00e8gles de Zo\u00eb\n');
  // The project's name goes in as UTF-8.
  assert.deepEqual(fs.readFileSync(path.join(root, 'notes.md')), Buffer.concat([Buffer.from('Zo\u00eb'), latin(': d\xe9j\xe0\n')]));
});

test('a hook the merge queue program writes over is put back byte for byte', async (t) => {
  const commonDir = folder(t);
  const hook = path.join(commonDir, 'hooks', 'pre-commit');
  fs.mkdirSync(path.dirname(hook));
  const before = latin('#!/bin/sh\n# managed-by: git-mq\n# caf\xe9\n');
  fs.writeFileSync(hook, before);
  const deps = {
    git: async () => ({ code: 1, stdout: '', stderr: '' }),
    run: async () => {
      fs.writeFileSync(hook, '#!/bin/sh\nexec git-mq\n');
      return { code: 0 };
    },
    program: () => null,
  };
  await installGuards(deps, { root: commonDir, commonDir });
  assert.deepEqual(fs.readFileSync(hook), before);
});

/** A Mercurial repository whose hgrc is not UTF-8. */
function hgRepo(t, hgrc) {
  const repo = folder(t);
  hg(repo, ['init']);
  fs.writeFileSync(path.join(repo, '.hg', 'hgrc'), latin(hgrc));
  return repo;
}

test('an hgrc that is not UTF-8 is changed with its other bytes as they were', { skip: noHg }, async (t) => {
  const { CONFIG_ACTIONS } = require(srcPaths.file('src/main/hg-actions-config'));
  const { excludeLocally } = require(srcPaths.file('local-ignore'));
  const repo = hgRepo(t, '[ui]\nusername = Ren\xe9 <r@example.com>\n');
  const ctx = { dir: repo, signal: new AbortController().signal };
  await CONFIG_ACTIONS.addRemote(ctx, { name: 'up', url: 'https://example.com/r' });
  await CONFIG_ACTIONS.setUserDetails(ctx, { email: 'rene@example.com' });
  await excludeLocally(repo, 'local.sh');
  const written = fs.readFileSync(path.join(repo, '.hg', 'hgrc'), 'latin1');
  assert.ok(written.includes('username = Ren\xe9 <rene@example.com>'), written);
  assert.ok(written.includes('up = https://example.com/r'), written);
  await CONFIG_ACTIONS.editRemote(ctx, { oldName: 'up', newName: 'origin' });
  await CONFIG_ACTIONS.deleteRemote(ctx, { name: 'origin' });
  assert.ok(fs.readFileSync(path.join(repo, '.hg', 'hgrc'), 'latin1').includes('Ren\xe9'));
});
