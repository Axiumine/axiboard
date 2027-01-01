// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A list of the computer as a JSON file of this device: written and shared, and read from the one picked.
import { beforeEach, expect, it, jest } from '@jest/globals';

import { pickJson, shareJson } from '../json-file';

const mockWritten: string[][] = [];
const mockShared: unknown[][] = [];
let mockResult: unknown;
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'cache:' },
  File: class {
    uri: string;
    constructor(...parts: string[]) {
      this.uri = parts.join('/');
    }
    write(text: string) {
      mockWritten.push([this.uri, text]);
    }
    async text() {
      return `text of ${this.uri}`;
    }
  },
}));
jest.mock('expo-sharing', () => ({ shareAsync: async (...args: unknown[]) => void mockShared.push(args) }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: async () => mockResult }));
jest.mock('@/terminal/app-active', () => ({ whilePicking: (run: () => unknown) => run() }));

beforeEach(() => {
  mockWritten.length = 0;
  mockShared.length = 0;
});

it('writes the file and shares it under its title', async () => {
  await shareJson('squads.json', '{}', 'Export squads');
  expect(mockWritten).toEqual([['cache:/squads.json', '{}']]);
  expect(mockShared).toEqual([['cache:/squads.json', { mimeType: 'application/json', dialogTitle: 'Export squads' }]]);
});

it('reads the file picked, nothing when none was, and refuses one that is too large', async () => {
  mockResult = { canceled: true };
  expect(await pickJson(10, 'Too large')).toBeNull();
  mockResult = { canceled: false, assets: [{ uri: 'a.json', size: 10 }] };
  expect(await pickJson(10, 'Too large')).toBe('text of a.json');
  mockResult = { canceled: false, assets: [{ uri: 'a.json', size: 11 }] };
  await expect(pickJson(10, 'Too large')).rejects.toThrow('Too large');
});
