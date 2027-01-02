// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { describe, expect, it, jest } from '@jest/globals';
import { StyleSheet } from 'react-native';
import { createRoot } from 'test-renderer';

import { pressLabel } from '@/activity/testing/press';
import { TabBar } from '../TabBar';

// A page's tabs, with the button that opens one in a window of its own.

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));

describe('the button that opens a tab in a window', () => {
  it('is reached from around it, and never over the word of its tab', async () => {
    const pop = jest.fn();
    const renderer = createRoot();
    await act(async () => renderer.render(<TabBar tabs={[{ key: 'git', label: 'Git' }]} active="git" onChange={() => {}} onPopOut={pop} popOut={['git']} />));
    const find = (role: string) => renderer.container.queryAll((node) => node.props.accessibilityRole === role)[0]!;
    const { gap } = StyleSheet.flatten(find('tab').props.style);
    const { left } = find('button').props.hitSlop as { left: number };
    // What is between the word and the icon is all the target may take on that side.
    expect(left).toBeLessThan(gap as number);
    expect(await pressLabel(renderer, 'Open Git in a window')).toBe(true);
    expect(pop).toHaveBeenCalledWith('git');
    await act(async () => renderer.unmount());
  });
});
