// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rules of the notification center both apps follow (shared/src/notifications-model.ts):
// its three boxes, what can be done in each, and the words for it.
import { expect, test } from 'vitest';
import {
  BOXES, aboutText, actionsFor, countText, deleteAllQuestion, isAutomatic, isBox, kindLabel, mayMove, unreadText,
} from '../../../../shared/src/notifications-model';
import type { NotificationAction, NotificationBox, NotificationKind } from '../../../../shared/src/notifications-model';

const KEYS: NotificationBox[] = ['unread', 'read', 'archived'];
const KINDS: NotificationKind[] = ['attention', 'finished', 'agent', 'message', 'sent'];
const said = (actions: readonly NotificationAction[]): string[] => actions.map(action => `${action.to}: ${action.label}`);

test('the boxes, in the order they show', () => {
  expect(BOXES.map(box => `${box.key}: ${box.label}`)).toEqual(['unread: Unread', 'read: Read', 'archived: Archived']);
  expect(BOXES.every(box => box.empty !== '')).toBe(true);
});

test('what each box offers for one notification, and for all of them', () => {
  expect(KEYS.map(box => said(actionsFor(box).one))).toEqual([
    ['read: Mark as read'],
    ['unread: Mark as unread', 'archived: Archive'],
    ['read: Mark as read', 'deleted: Delete'],
  ]);
  expect(KEYS.map(box => said(actionsFor(box).all))).toEqual([
    ['read: Mark all as read', 'archived: Archive all', 'deleted: Delete all'],
    ['unread: Mark all as unread', 'archived: Archive all', 'deleted: Delete all'],
    ['read: Mark all as read', 'deleted: Delete all'],
  ]);
});

test('a move is allowed only where its button is', () => {
  const allowed = KEYS.flatMap(from => KEYS.filter(to => mayMove(from, to)).map(to => `${from} → ${to}`));
  expect(allowed).toEqual(['unread → read', 'read → unread', 'read → archived', 'archived → read']);
});

test('a box is one of the three', () => {
  expect(KEYS.every(isBox)).toBe(true);
  expect(['deleted', '', null, undefined, 1].some(isBox)).toBe(false);
});

test("a session's own alerts share one unread line; what an agent sends has its own", () => {
  expect(KINDS.filter(isAutomatic)).toEqual(['attention', 'finished']);
});

test('how many times, in the icon: nothing for once, 99+ at most', () => {
  expect([0, 1, 2, 12, 99, 100, 4000].map(countText)).toEqual(['', '', '2', '12', '99', '99+', '99+']);
});

test('the number in the bell: nothing when all is read', () => {
  expect([0, 1, 99, 100].map(unreadText)).toEqual(['', '1', '99', '99+']);
});

test('where a notification comes from, under its words', () => {
  const own = { title: 'Fix the build', session: 'Fix the build', project: null };
  expect(aboutText(own)).toBe('');
  expect(aboutText({ ...own, project: 'Shop' })).toBe('Shop');
  expect(aboutText({ title: 'Tests pass', session: 'Fix the build', project: 'Shop' })).toBe('Fix the build · Shop');
  expect(aboutText({ title: 'Tests pass', session: 'Fix the build', project: null })).toBe('Fix the build');
});

test('deleting a whole box asks first, with how many', () => {
  expect(deleteAllQuestion('read', 1)).toBe('Delete the read notification? It cannot be undone.');
  expect(deleteAllQuestion('read', 12)).toBe('Delete the 12 read notifications? It cannot be undone.');
});

test('every kind has a name for who does not see its icon', () => {
  expect(KINDS.map(kindLabel)).toEqual(['Needs you', 'Finished', 'From the agent', 'Message', 'Sent to you']);
});
