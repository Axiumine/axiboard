// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab's island: installing the repository tabs publishes nothing; installing the tab starts the window's focus refresh.
// Run: npx vitest run src/renderer/views/worktrees/island.test.tsx
import { afterEach, describe, expect, test, vi } from 'vitest';

const refresh = vi.hoisted(() => vi.fn());
vi.mock('./worktrees-tab', () => ({ installWorktreesFocusRefresh: refresh }));

import { installRepoTabs, installWorktreesTab } from './island';

describe('worktrees island', () => {
  afterEach(() => refresh.mockClear());

  test('installRepoTabs publishes nothing', () => {
    expect(() => {
      installRepoTabs();
    }).not.toThrow();
    expect(refresh).not.toHaveBeenCalled();
  });

  test('installWorktreesTab starts the focus refresh', () => {
    installWorktreesTab();
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
