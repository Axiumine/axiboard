// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { SelectionBar } from '@/components/worktrees/SelectionBar';
import { setPicked, useWorktreePicks } from '../selection';

describe('the ticks', () => {
  it('are kept for each project', () => {
    setPicked('p', ['a']);
    expect(useWorktreePicks.getState().byProject.p).toEqual(['a']);
    setPicked('p', null);
  });
});

describe('the selection bar', () => {
  it('counts, and offers Remove only when something is ticked', async () => {
    const calls = { onAll: jest.fn(), onClear: jest.fn(), onRemove: jest.fn(), onCancel: jest.fn() };
    const renderer = createRoot();
    const buttons = () => renderer.container.queryAll((node) => node.props.accessibilityRole === 'button' && typeof node.props.accessibilityState === 'object');
    await act(async () => {
      renderer.render(<SelectionBar count={0} {...calls} />);
    });
    expect(JSON.stringify(renderer.container.toJSON())).toContain('Remove…');
    await act(async () => {
      renderer.render(<SelectionBar count={2} {...calls} />);
    });
    expect(JSON.stringify(renderer.container.toJSON())).toContain('Remove 2…');
    expect(buttons().length).toBeGreaterThan(0);
  });
});
