// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// WtDialogParts.tsx: a checkbox line with or without its help, and the capped list.
// Run: npx vitest run src/renderer/views/worktrees/WtDialogParts.test.tsx
import { render } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { WtCheck, WtDialogList } from './WtDialogParts';

describe('WtCheck', () => {
  test('a box with its label and no help', () => {
    const { container } = render(<WtCheck id="a" label="Force" />);
    expect(container.querySelector('.wt-check-help')).toBeNull();
    expect(container.querySelector<HTMLInputElement>('#a')?.checked).toBe(false);
    expect(container.textContent).toBe('Force');
  });

  test('a checked box with help under it', () => {
    const { container } = render(<WtCheck id="b" label="Delete" help="The branch goes too." checked />);
    expect(container.querySelector<HTMLInputElement>('#b')?.checked).toBe(true);
    expect(container.querySelector('.wt-check-help')?.textContent).toBe('The branch goes too.');
  });
});

describe('WtDialogList', () => {
  test('shows every line up to the cap', () => {
    const { container } = render(<WtDialogList lines={['a', 'b']} />);
    expect([...container.querySelectorAll('.np-tree-item')].map((el) => el.textContent)).toEqual(['a', 'b']);
  });

  test('says how many more there are past the cap', () => {
    const { container } = render(<WtDialogList lines={['a', 'b', 'c', 'd']} max={2} />);
    expect([...container.querySelectorAll('.np-tree-item')].map((el) => el.textContent)).toEqual(['a', 'b', '+ 2 more']);
  });
});
