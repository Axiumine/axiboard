// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, jest } from '@jest/globals';

import { prepareSharedImage } from '@/sessions/attachments';

const mockResized: unknown[] = [];
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: {
    manipulate: () => ({
      resize: (to: unknown) => mockResized.push(to),
      release: () => {},
      renderAsync: async () => ({ width: 2048, height: 1024, release: () => {}, saveAsync: async () => ({ uri: 'file:///cache/small.jpg' }) }),
    }),
  },
}));
jest.mock('expo-file-system', () => ({
  File: class {
    size = 7;
  },
}));
jest.mock('expo-image-picker', () => ({}));
jest.mock('expo-document-picker', () => ({}));
jest.mock('@/store/connection', () => ({ request: jest.fn() }));

describe('an image another app shared', () => {
  it("goes as a picked photo does: a smaller JPEG, under a name that is not the other app's", async () => {
    const ready = await prepareSharedImage({ uri: 'file:///cache/shared/abc', width: 8000, height: 4000 });
    expect(mockResized).toEqual([{ width: 2048, height: null }]);
    expect(ready).toMatchObject({ uri: 'file:///cache/small.jpg', mimeType: 'image/jpeg', size: 7 });
    expect(ready.name).toMatch(/\.jpg$/);
    expect(ready.name).not.toContain('abc');
  });
});
