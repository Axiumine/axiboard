// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { describe, expect, it, jest } from '@jest/globals';
import { StyleSheet } from 'react-native';
import { createRoot } from 'test-renderer';

import { ComposerField } from '../ComposerField';

let mockHeight = 914;
jest.mock('@/layout/size', () => ({ ...jest.requireActual<typeof import('@/layout/size')>('@/layout/size'), useWindowHeight: () => mockHeight }));

/** How tall the field may grow in a window `height` dp high. */
async function mostHeight(height: number) {
  mockHeight = height;
  const renderer = createRoot();
  await act(async () => renderer.render(<ComposerField value="" placeholder="Type a command" />));
  const field = renderer.container.queryAll((node) => node.props.placeholder === 'Type a command')[0]!;
  const { maxHeight } = StyleSheet.flatten(field.props.style);
  await act(async () => renderer.unmount());
  return maxHeight;
}

describe('the field of a composer', () => {
  it('does not take the screen over on Android, as on a phone on its side it would', async () => {
    const renderer = createRoot();
    await act(async () => renderer.render(<ComposerField value="" placeholder="Type a command" />));
    const field = renderer.container.queryAll((node) => node.props.placeholder === 'Type a command')[0];
    expect(field?.props.disableFullscreenUI).toBe(true);
    await act(async () => renderer.unmount());
  });

  it('grows to five lines, and to two on a phone on its side, where the terminal needs the room', async () => {
    expect(await mostHeight(914)).toBe(129);
    expect(await mostHeight(385)).toBe(66);
  });
});
