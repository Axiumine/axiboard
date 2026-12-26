// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main page's entry hands the Sessions tab the loader of its Chat host chunk.
import { afterAll, describe, expect, test } from 'vitest';
import { chatHostSource } from '../views/sessions-tab/sessions-tab';
import { byName } from '../../../testing/must';

const w = byName(window);

describe('islands-index entry: the Chat host chunk', () => {
  afterAll(() => {
    delete w.__ax;
    document.body.innerHTML = '';
  });

  test('the entry sets chatHostSource.load to the import of views/chat/chat-host', { timeout: 30_000 }, async () => {
    document.body.innerHTML = '<div id="app-container"></div>';
    await import('./index');
    const load = chatHostSource.load;
    if (!load) throw new Error('the entry did not set the loader');
    const chat = await load();
    expect(chat.mountChatHost).toBeTypeOf('function');
  });
});
