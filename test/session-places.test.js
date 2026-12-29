// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a session is: its folder and its project (shared/src/session-places.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { folderLabel, folderOf, isPathInside, isWorktreePath, projectOf } = require(srcPaths.file('shared/src/session-places'));

const WEB = '/home/demo/shop';
const projects = [{ id: 'p1', name: 'Shop', root: WEB }];
const tree = `${WEB}/.claude/worktrees/cart`;

test('a folder is inside another by its path, on either kind of separator', () => {
  assert.equal(isPathInside(WEB, WEB), true);
  assert.equal(isPathInside(`${WEB}/packages`, WEB), true);
  assert.equal(isPathInside('C:\\shop\\a', 'C:\\shop'), true);
  assert.equal(isPathInside('/home/demo/shopping', WEB), false);
  assert.equal(isPathInside('', WEB), false);
  assert.equal(isPathInside(WEB, ''), false);
});

test('a folder reads as its worktree, its place in a project, or its last two parts', () => {
  assert.equal(folderLabel('', projects), 'No folder');
  assert.equal(folderLabel(tree, projects), 'shop/cart');
  assert.equal(folderLabel(WEB, projects), 'Shop');
  assert.equal(folderLabel(`${WEB}/packages/ui`, projects), 'Shop · packages/ui');
  assert.equal(folderLabel('/home/demo/code/tool', projects), 'code/tool');
  assert.equal(folderLabel('/', projects), '/');
});

test('a worktree is a folder of its own, named after its repository', () => {
  assert.deepEqual(folderOf({ projectPath: tree }, projects), { key: tree, label: 'Shop · worktree cart' });
  assert.deepEqual(folderOf({ projectPath: WEB }, projects), { key: WEB, label: 'Shop' });
  assert.deepEqual(folderOf({ projectPath: '' }, projects), { key: '', label: 'No folder' });
  assert.equal(isWorktreePath(tree), true);
  assert.equal(isWorktreePath(WEB), false);
});

test('a session belongs to the project it was filed in, else to the one whose folder holds it', () => {
  assert.deepEqual(projectOf({ projectPath: '/elsewhere', projectId: 'p1' }, projects), { id: 'p1', name: 'Shop' });
  assert.deepEqual(projectOf({ projectPath: `${WEB}/a`, projectId: 'gone' }, projects), { id: 'p1', name: 'Shop' });
  assert.equal(projectOf({ projectPath: '/elsewhere' }, projects), null);
});

test('a worktree of a repository at the top of the disk keeps that for its name', () => {
  assert.equal(folderLabel('//.claude/worktrees/cart', []), '//cart');
});
