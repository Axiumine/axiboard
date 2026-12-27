// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rules of Send both apps follow (shared/src/send-model.ts).
import { expect, test } from 'vitest';
import { MAX_SENT_FILE_BYTES, MAX_SENT_TEXT, fileProblem, filesText, pickTarget, sendProblem, sentSummary, sentTitle, targetNote } from '../../../../shared/src/send-model';
import { countsFor } from '../../../../shared/src/notifications-model';

const file = (name: string, size = 1) => ({ name, size });

test('who it is from, and what it is, in a few words', () => {
  expect(sentTitle('iPhone')).toBe('From iPhone');
  expect(filesText([])).toBe('');
  expect(filesText([file('a.pdf')])).toBe('a.pdf');
  expect(filesText([file('a.pdf'), file('b.pdf')])).toBe('2 files');
  expect(sentSummary(' Look at\n\nthis ', [file('a.pdf')])).toBe('Look at this · a.pdf');
  expect(sentSummary('', [file('a.pdf')])).toBe('a.pdf');
  expect(sentSummary('x'.repeat(300), [])).toBe(`${'x'.repeat(199)}…`);
});

test('what stops a send, the first thing first', () => {
  const why = (outgoing: Partial<Parameters<typeof sendProblem>[0]>): string => sendProblem({ to: 'all', text: 'Hi', files: [], ...outgoing });
  expect(why({})).toBe('');
  expect(why({ text: '', files: [file('a.pdf')] })).toBe('');
  expect(why({ text: ' \n' })).toBe('Write something or add a file');
  expect(why({ text: 'x'.repeat(MAX_SENT_TEXT + 1) })).toBe('The text is longer than 10,000 characters');
  expect(why({ files: Array.from({ length: 21 }, () => file('a')) })).toBe('No more than 20 files at a time');
  expect(why({ files: [file('a'), file('film.mp4', MAX_SENT_FILE_BYTES + 1)] })).toBe('film.mp4 is larger than 500 MB');
  expect(why({ to: [] })).toBe('Choose who to send it to');
  expect(fileProblem(file('film.mp4', MAX_SENT_FILE_BYTES))).toBe('');
});

test('a click on a device: alone after everyone, then added or taken away', () => {
  expect(pickTarget('all', 'a')).toEqual(['a']);
  expect(pickTarget(['a'], 'b')).toEqual(['a', 'b']);
  expect(pickTarget(['a', 'b'], 'a')).toEqual(['b']);
});

test('what is said of a device that does not get it at once', () => {
  const device = { id: 'a', name: 'Phone', online: true, ready: true };
  expect(targetNote(device)).toBe('');
  expect(targetNote({ ...device, online: false })).toBe('Offline: gets it when it connects');
  expect(targetNote({ ...device, online: false, ready: false })).toBe('Update the app to receive');
});

test('a device counts what all of them show, and its own', () => {
  const shared = { unread: 1, read: 2, archived: 3 };
  const own = { phone: { unread: 10, read: 0, archived: 1 } };
  expect(countsFor(shared, own, 'phone')).toEqual({ unread: 11, read: 2, archived: 4 });
  for (const [mine, device] of [
    [own, 'tablet'],
    [own, undefined],
    [undefined, 'phone'],
  ] as const)
    expect(countsFor(shared, mine, device)).toBe(shared);
});
