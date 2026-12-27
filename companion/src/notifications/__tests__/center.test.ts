// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import type { UserNotification } from '@axiboard/shared/notifications-model';

import { alertOf, missedSent, placeOf, readSent, readShown, sentId, sentOf } from '../center';

const item = (id: number, extra: Partial<UserNotification> = {}): UserNotification => ({
  id,
  sessionId: 's1',
  kind: 'agent',
  title: 'Tests pass',
  body: 'All 120',
  session: 'Fix the build',
  project: null,
  count: 1,
  box: 'unread',
  createdAt: id,
  lastAt: id,
  ...extra,
});

describe('what an agent sent, on the phone', () => {
  it('has a system notification of its own', () => {
    expect(sentOf(sentId(7))).toBe(7);
    expect([sentOf('session:s1'), sentOf('notification:x'), sentOf('')]).toEqual([null, null, null]);
  });

  it('says which session it is from when it has no message', () => {
    expect(alertOf(item(7))).toEqual({ sessionId: 's1', kind: 'attention', title: 'Tests pass', body: 'All 120', at: 7, notificationId: 7 });
    expect(alertOf(item(7, { body: '' })).body).toBe('Fix the build');
  });

  it("is told after a reconnect, oldest first, once, and never the sessions' own", () => {
    const unread = [item(9, { kind: 'message' }), item(8, { kind: 'finished' }), item(7), item(3)];
    const { missed, last } = missedSent(unread, 5);
    expect(missed.map((alert) => alert.notificationId)).toEqual([7, 9]);
    expect(last).toBe(9);
    expect(missedSent(unread, last).missed).toEqual([]);
  });

  it('is no news the first time the phone meets the computer', () => {
    expect(missedSent([item(7)], null)).toEqual({ missed: [], last: 7 });
    expect(missedSent([], null)).toEqual({ missed: [], last: 0 });
    expect(missedSent([], 4).last).toBe(4);
  });
});

describe('a tap on a notification', () => {
  it('opens the change it asks to review while that waits, else the session', () => {
    const waiting = (id: string) => id === 'd1';
    expect(placeOf({ sessionId: 's1', diffId: 'd1' }, waiting)).toEqual({ pathname: '/ide-diff', params: { diffId: 'd1' } });
    expect(placeOf({ sessionId: 's1', diffId: 'd2' }, waiting)).toEqual({ pathname: '/session/[id]', params: { id: 's1' } });
    expect(placeOf({ sessionId: 's1' }, waiting)).toEqual({ pathname: '/session/[id]', params: { id: 's1' } });
  });
});

describe('what another device sent, on the phone', () => {
  const sent = item(7, { sessionId: '', kind: 'sent', title: 'From Studio', body: 'Look at\nthis', session: 'From Studio', files: [{ id: 'f1', name: 'a.pdf', size: 5 }] });

  it('is told with its words and its files, and carries all of it', () => {
    expect(alertOf(sent)).toEqual({ sessionId: '', kind: 'attention', title: 'From Studio', body: 'Look at this · a.pdf', at: 7, notificationId: 7, sent });
    expect(alertOf({ ...sent, files: undefined }).body).toBe('Look at this');
    expect(missedSent([sent], 5).missed).toEqual([alertOf(sent)]);
  });

  it('is found again in the system notification that was shown for it', () => {
    expect(readShown({ ...alertOf(sent) })).toEqual(alertOf(sent));
    expect(readShown({ sessionId: 's1', kind: 'finished', title: 'Fix', body: 'Finished' })).toEqual({ sessionId: 's1', kind: 'finished', title: 'Fix', body: 'Finished' });
    expect([readShown(null), readShown({ sent: 'x' })]).toEqual([null, null]);
  });

  it('is nothing else', () => {
    expect(readSent(sent)).toBe(sent);
    for (const other of [null, 'sent', item(7), { ...sent, id: '7' }, { ...sent, title: 1 }, { ...sent, body: null }, { ...sent, files: 'a.pdf' }]) expect(readSent(other)).toBeNull();
  });
});
