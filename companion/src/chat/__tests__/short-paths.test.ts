// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import type { ChatItem } from '@axiboard/shared/chat/transcript';
import { toolDetailTexts } from '../chat-find';
import { withShortPaths, type ShortenedTool } from '../short-paths';

const tool = (summary: string, input: Record<string, string>): ChatItem => ({ kind: 'tool', id: 't1', name: 'Read', summary, input });
const summaries = (items: ChatItem[]) => items.map((item) => (item.kind === 'tool' ? item.summary : ''));

describe('the path of a tool’s row', () => {
  it('starts at the session’s folder when the file is inside it, and keeps the whole path to show and find', () => {
    const [item] = withShortPaths([tool('/demo/shop/src/cart.ts', { file_path: '/demo/shop/src/cart.ts' })], '/demo/shop/') as ShortenedTool[];
    expect([item.summary, item.wholePath]).toEqual(['src/cart.ts', '/demo/shop/src/cart.ts']);
    expect(toolDetailTexts(item, [])).toEqual([{ key: 't1:path', text: '/demo/shop/src/cart.ts', folds: [] }]);
  });

  it('is written with / for a computer with Windows', () => {
    expect(summaries(withShortPaths([tool('C:\\demo\\shop\\src\\cart.ts', { file_path: 'C:\\demo\\shop\\src\\cart.ts' })], 'C:\\demo\\shop'))).toEqual(['src/cart.ts']);
  });

  it('stays whole outside the folder, for the folder itself, in a command and with no folder', () => {
    const items = [tool('/demo/shop-two/a.ts', { file_path: '/demo/shop-two/a.ts' }), tool('/demo/shop', { path: '/demo/shop' }), tool('/demo/shop/run.sh', { command: '/demo/shop/run.sh' }), tool('toCents', { pattern: 'toCents', path: '/demo/shop/src' })];
    expect(withShortPaths(items, '/demo/shop')).toEqual(items);
    expect(withShortPaths(items, undefined)).toBe(items);
  });

  it('is the same item while its item and folder are the same', () => {
    const items = [tool('/demo/shop/a.ts', { file_path: '/demo/shop/a.ts' })];
    expect(withShortPaths(items, '/demo/shop')[0]).toBe(withShortPaths(items, '/demo/shop')[0]);
  });
});
