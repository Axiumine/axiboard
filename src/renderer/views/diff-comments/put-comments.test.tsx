// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The way of the comments to a session: the box of its Chat in this window, or in the main one, else its terminal; what is
// said after, and a refusal.
// Run: npx vitest run src/renderer/views/diff-comments/put-comments.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { DiffCommentsRequest } from '../../../common/diff-comments';
import { chatModeSource } from '../chat/chat-insert';
import { getChatDraft, setChatDraft } from '../chat/chat-drafts';
import { putComments } from './put-comments';

const TO = { sessionId: 's1', title: 'Fix the cart' };
const REQUEST: DiffCommentsRequest = { repo: '/work/shop', comments: [] };
const draftDiffComments = vi.fn<(...asked: unknown[]) => Promise<unknown>>();
const insertInChat = vi.fn();
const original = { ...chatModeSource };

beforeEach(() => {
  draftDiffComments.mockReset().mockResolvedValue({ ok: true, text: 'Review comments', isAdded: false });
  insertInChat.mockReset().mockResolvedValue(false);
  Object.assign(window, { api: { draftDiffComments, insertInChat } });
  setChatDraft('s1', '');
});
afterEach(() => {
  Object.assign(chatModeSource, original);
});

test('in a terminal the main process types them, and it is told when the prompt had text already', async () => {
  expect(await putComments(TO, REQUEST)).toEqual({ isPut: true, said: 'It is in the prompt of “Fix the cart”, not sent.' });
  expect(insertInChat).toHaveBeenCalledWith('s1', 'Review comments', 'text');
  expect(draftDiffComments.mock.calls).toEqual([
    ['s1', 'draft', REQUEST],
    ['s1', 'type', REQUEST],
  ]);
  draftDiffComments.mockResolvedValue({ ok: true, text: 'Review comments', isAdded: true });
  expect(await putComments(TO, REQUEST)).toEqual({ isPut: true, said: 'Added after what was already in the prompt of “Fix the cart”. Not sent.' });
});

test('the main window that shows the session as a Chat takes them, and nothing is typed in its terminal', async () => {
  insertInChat.mockResolvedValue(true);
  expect(await putComments(TO, REQUEST)).toEqual({ isPut: true, said: 'It is in the Chat of “Fix the cart”, not sent.' });
  expect(draftDiffComments.mock.calls).toEqual([['s1', 'draft', REQUEST]]);
});

test('a Chat of this window gets them after what was being written there', async () => {
  const show = vi.fn();
  Object.assign(chatModeSource, { holds: (id: string) => id === 's1', show });
  expect(await putComments(TO, REQUEST)).toEqual({ isPut: true, said: 'It is in the prompt of “Fix the cart”, not sent.' });
  expect(getChatDraft('s1')).toBe('Review comments');
  setChatDraft('s1', 'Wait, ');
  expect(await putComments(TO, REQUEST)).toEqual({ isPut: true, said: 'Added after what was already in the prompt of “Fix the cart”. Not sent.' });
  expect(getChatDraft('s1')).toBe('Wait,\nReview comments');
  expect(insertInChat).not.toHaveBeenCalled();
  expect(draftDiffComments).not.toHaveBeenCalledWith('s1', 'type', REQUEST);
});

test('a refusal is said with its reason, whoever makes it', async () => {
  draftDiffComments.mockResolvedValueOnce({ error: 'This session is not running any more.' });
  expect(await putComments(TO, REQUEST)).toEqual({ isPut: false, said: 'This session is not running any more.' });
  expect(insertInChat).not.toHaveBeenCalled();
  draftDiffComments.mockResolvedValueOnce({ ok: true, text: 'x', isAdded: false }).mockResolvedValueOnce({ error: 'The session is working.' });
  expect(await putComments(TO, REQUEST)).toEqual({ isPut: false, said: 'The session is working.' });
  draftDiffComments.mockRejectedValueOnce(new Error('gone'));
  expect(await putComments(TO, REQUEST)).toEqual({ isPut: false, said: 'gone' });
});
