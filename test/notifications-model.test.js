// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rules of the notification centre both apps follow (shared/src/notifications-model.ts):
// its three boxes, what can be done in each, and the words for it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const M = require(paths.file('shared/src/notifications-model'));

test('the boxes, in the order they show', () => {
  assert.deepEqual(M.BOXES.map(box => [box.key, box.label]), [['unread', 'Unread'], ['read', 'Read'], ['archived', 'Archived']]);
  for (const box of M.BOXES) assert.ok(box.empty, box.key);
});

test('what each box offers for one notification, and for all of them', () => {
  assert.deepEqual(M.actionsFor('unread').one.map(a => [a.to, a.label]), [['read', 'Mark as read']]);
  assert.deepEqual(M.actionsFor('read').one.map(a => [a.to, a.label]), [['unread', 'Mark as unread'], ['archived', 'Archive']]);
  assert.deepEqual(M.actionsFor('archived').one.map(a => [a.to, a.label]), [['read', 'Mark as read'], ['deleted', 'Delete']]);
  assert.deepEqual(M.actionsFor('unread').all.map(a => [a.to, a.label]), [['read', 'Mark all as read'], ['deleted', 'Delete all']]);
  assert.deepEqual(M.actionsFor('read').all.map(a => [a.to, a.label]), [['unread', 'Mark all as unread'], ['archived', 'Archive all'], ['deleted', 'Delete all']]);
  assert.deepEqual(M.actionsFor('archived').all.map(a => [a.to, a.label]), [['read', 'Mark all as read'], ['deleted', 'Delete all']]);
});

test('a move is allowed only where its button is', () => {
  assert.equal(M.mayMove('unread', 'read'), true);
  assert.equal(M.mayMove('unread', 'archived'), false, 'read first');
  assert.equal(M.mayMove('read', 'unread'), true);
  assert.equal(M.mayMove('read', 'archived'), true);
  assert.equal(M.mayMove('archived', 'read'), true);
  assert.equal(M.mayMove('archived', 'unread'), false);
  for (const box of ['unread', 'read', 'archived']) assert.equal(M.mayMove(box, box), false, box);
});

test('a box and a state are one of the three', () => {
  for (const ok of ['unread', 'read', 'archived']) assert.equal(M.isBox(ok), true, ok);
  for (const bad of ['deleted', '', null, undefined, 1]) assert.equal(M.isBox(bad), false, String(bad));
});

test('a session\'s own alerts share one unread line; what an agent was asked for has its own', () => {
  assert.equal(M.isAutomatic('attention'), true);
  assert.equal(M.isAutomatic('finished'), true);
  assert.equal(M.isAutomatic('agent'), false);
  assert.equal(M.isAutomatic('message'), false);
});

test('how many times, in the icon: nothing for once, 99+ at most', () => {
  assert.deepEqual([0, 1, 2, 12, 99, 100, 4000].map(M.countText), ['', '', '2', '12', '99', '99+', '99+']);
});

test('the number on the tab: nothing when all is read', () => {
  assert.deepEqual([0, 1, 99, 100].map(M.unreadText), ['', '1', '99', '99+']);
});

test('what a notification is about, under its words', () => {
  const base = { title: 'Fix the build', session: 'Fix the build', project: null };
  assert.equal(M.aboutText(base), '');
  assert.equal(M.aboutText({ ...base, project: 'Shop' }), 'Shop');
  assert.equal(M.aboutText({ title: 'Tests pass', session: 'Fix the build', project: 'Shop' }), 'Fix the build · Shop');
  assert.equal(M.aboutText({ title: 'Tests pass', session: 'Fix the build', project: null }), 'Fix the build');
});

test('deleting a whole box asks first, with how many', () => {
  assert.equal(M.deleteAllQuestion('read', 1), 'Delete the read notification? It cannot be undone.');
  assert.equal(M.deleteAllQuestion('read', 12), 'Delete the 12 read notifications? It cannot be undone.');
  assert.equal(M.deleteAllQuestion('unread', 3), 'Delete the 3 unread notifications? It cannot be undone.');
});

test('every kind has a name for who does not see its icon', () => {
  assert.deepEqual(['attention', 'finished', 'agent', 'message'].map(M.kindLabel), ['Needs you', 'Finished', 'From the agent', 'Message']);
});
