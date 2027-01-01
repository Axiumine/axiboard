// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the phone and the terminal work out themselves for Node Knowledge (shared/knowledge-view, knowledge-hubs).
const test = require('node:test');
const assert = require('node:assert/strict');
const View = require('../shared/src/knowledge-view.ts');
const { HUBS_QUERY, MAP_SIZE, hubs } = require('../shared/src/knowledge-hubs.ts');

const { agentGraphNote, chooseFolder, countText, folderLabel, impactArgs, linkableFolders, worktreeNote } = View;

test('Impact asks for uncommitted work against HEAD, a branch against its base, or since a ref', () => {
  const uncommitted = impactArgs({ against: 'uncommitted' });
  assert.equal(uncommitted.since, 'HEAD');
  assert.equal(uncommitted.scope, 'impact');
  assert.equal(uncommitted.via, true);
  assert.equal(impactArgs({ against: 'branch', ref: ' main ' }).base_branch, 'main');
  assert.equal(impactArgs({ against: 'branch' }).base_branch, undefined);
  assert.equal(impactArgs({ against: 'since' }).since, undefined);
  const other = impactArgs({ against: 'other', ref: 'v1' });
  assert.deepEqual([other.since, other.base_branch], [undefined, undefined]);
  const tests = impactArgs({ against: 'since', ref: 'v1.0.0', scope: 'tests', depth: 50 });
  assert.deepEqual([tests.since, tests.scope, tests.depth], ['v1.0.0', 'tests', 8]);
  assert.equal(impactArgs({ against: 'uncommitted', depth: 0 }).depth, 1);
  const next = impactArgs({ against: 'uncommitted', fixpoint: true, cursor: 'c1' });
  assert.deepEqual([next.fixpoint, next.impact_cursor], [true, 'c1']);
  assert.equal(impactArgs({ against: 'uncommitted', cursor: null }).impact_cursor, undefined);
  assert.deepEqual(
    View.IMPACT_AGAINST.map((a) => a.key),
    ['uncommitted', 'branch', 'since'],
  );
});

test('the folder shown: the one picked while attached, else the first indexed, else the first', () => {
  const folders = [
    { path: '/work/web', indexed: false },
    { path: '/work/api', indexed: true },
  ];
  assert.equal(chooseFolder(folders, '/work/web'), '/work/web');
  assert.equal(chooseFolder(folders, '/gone'), '/work/api');
  assert.equal(chooseFolder([{ path: '/work/web' }], undefined), '/work/web');
  assert.equal(chooseFolder([], undefined), null);
});

test('the project folder is listed as such, the tab opens on the code, and Link now leaves it out', () => {
  const root = { path: '/work/proj', mode: 'project', indexed: true };
  const api = { path: '/work/api', mode: 'in-place', indexed: false };
  const web = { path: '/work/web', mode: 'in-place', indexed: true };
  assert.equal(folderLabel(root), 'Project folder');
  assert.equal(chooseFolder([root, api, web], undefined), '/work/web');
  assert.equal(chooseFolder([root, api], undefined), '/work/proj');
  assert.equal(chooseFolder([{ ...root, indexed: false }, api], undefined), '/work/api');
  assert.equal(chooseFolder([{ ...root, indexed: false }], undefined), '/work/proj');
  assert.deepEqual(
    linkableFolders([root, api, web]).map((f) => f.path),
    ['/work/api', '/work/web'],
  );
  assert.equal(worktreeNote(root), null);
});

test('a worktree is named as one, with its repository and branch; other folders are not', () => {
  const wt = { path: '/work/api.worktrees/feat-login', mode: 'worktree', sourcePath: '/work/api', branch: 'feat/login' };
  assert.equal(folderLabel(wt), 'feat-login · worktree');
  assert.equal(folderLabel({ path: '/work/api/', mode: 'in-place' }), 'api');
  assert.equal(worktreeNote(wt), 'Worktree of api, branch feat/login. Its code graph is its own, deleted when it leaves the project.');
  assert.equal(worktreeNote({ path: '/w', mode: 'worktree' }), 'Worktree. Its code graph is its own, deleted when it leaves the project.');
  assert.equal(worktreeNote({ path: '/work/api', mode: 'in-place' }), null);
});

test('how Claude Code, Codex and OpenCode get the graph, in its three states', () => {
  for (const id of ['claude', 'codex', 'opencode']) {
    assert.equal(agentGraphNote(id, 'global'), 'has it in its own config');
    assert.equal(agentGraphNote(id, null), 'needs codebase-memory-mcp');
  }
  assert.equal(agentGraphNote('claude', 'session'), 'gets it per session from the computer');
  assert.equal(agentGraphNote('opencode', 'session'), 'gets it per session from the computer. Needs OpenCode 2.4.1 or newer.');
});

test('a list cut short says how many of them are listed', () => {
  assert.equal(countText(410, 410), '410');
  assert.equal(countText(1345, 500), '500 of 1,345 listed');
});

test('the most called functions: what tests call is left out, and there are fifty at most', () => {
  assert.match(HUBS_QUERY, /^MATCH/);
  const rows = [
    ['a.parse', 'parse', 'src/parse.ts', 9],
    ['a.fake', 'fake', 'test/fake.ts', 8],
    ['', 'nameless', 'src/x.ts', 7],
    [null, null, null, null],
    ['a.load', undefined, null, 'many'],
  ];
  assert.deepEqual(hubs(rows), [
    { qn: 'a.parse', name: 'parse', file: 'src/parse.ts', calls: 9 },
    { qn: 'a.load', name: '', file: '', calls: 0 },
  ]);
  assert.equal(hubs(Array.from({ length: 80 }, (_, i) => [`a.f${i}`, `f${i}`, 'src/a.ts', 1])).length, MAP_SIZE);
});

test('a folder of a Windows computer is named as it writes it, and a backslash of another is a letter', () => {
  const { baseName, isWindowsPath, pathParts } = require('../shared/src/computer-path.ts');
  assert.equal(isWindowsPath('D:\\'), true);
  assert.equal(baseName('D:\\'), 'D:\\');
  assert.equal(baseName('C:\\work\\app'), 'app');
  assert.equal(baseName('/home/demo/a\\b'), 'a\\b');
  assert.equal(baseName('/'), '/');
  assert.deepEqual(pathParts('/home/demo/'), ['home', 'demo']);
});

test('a new decision record starts from a template that fits in one', () => {
  assert.match(View.ADR_TEMPLATE, /^# Architecture decisions\n[\s\S]*## Decision[\s\S]*## Status\nAccepted\n$/);
  assert.equal(View.ADR_MAX_BYTES, 8000);
  assert.ok(Buffer.byteLength(View.ADR_TEMPLATE) < View.ADR_MAX_BYTES);
});
