// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import type { ReactElement } from 'react';
import { forgetTabState, resetTabState, useTabState } from './tab-state';

function Probe({ project = 'p1', name = 'a' }: Readonly<{ project?: string; name?: string }>): ReactElement {
  const [value, setValue] = useTabState(project, name, 'start');
  return (
    <>
      <output>{value}</output>
      <button type="button" onClick={() => setValue('typed')}>
        set
      </button>
      <button type="button" onClick={() => setValue((current) => `${current}!`)}>
        grow
      </button>
      <button type="button" onClick={() => setValue('start')}>
        back
      </button>
    </>
  );
}

describe('useTabState', () => {
  test('starts from the initial value and follows what is set, with a value or a function', () => {
    render(<Probe />);
    expect(screen.getByRole('status').textContent).toBe('start');
    fireEvent.click(screen.getByText('set'));
    expect(screen.getByRole('status').textContent).toBe('typed');
    fireEvent.click(screen.getByText('grow'));
    expect(screen.getByRole('status').textContent).toBe('typed!');
  });

  test('a new root for the same project and key starts from what the last one held', () => {
    const first = render(<Probe />);
    fireEvent.click(screen.getByText('set'));
    first.unmount();
    render(<Probe />);
    expect(screen.getByRole('status').textContent).toBe('typed');
  });

  test('another project or another key has its own', () => {
    const first = render(<Probe />);
    fireEvent.click(screen.getByText('set'));
    first.unmount();
    render(
      <>
        <Probe project="p2" />
        <Probe name="b" />
      </>,
    );
    expect(screen.getAllByRole('status').map((node) => node.textContent)).toEqual(['start', 'start']);
  });

  test('a value back at the initial one is not kept, and a forgotten one is gone', () => {
    const first = render(<Probe />);
    fireEvent.click(screen.getByText('set'));
    fireEvent.click(screen.getByText('back'));
    first.unmount();
    const second = render(<Probe />);
    expect(screen.getByRole('status').textContent).toBe('start');
    fireEvent.click(screen.getByText('set'));
    second.unmount();
    forgetTabState('p1', 'a');
    render(<Probe />);
    expect(screen.getByRole('status').textContent).toBe('start');
  });

  test('resetTabState forgets everything', () => {
    const first = render(<Probe />);
    fireEvent.click(screen.getByText('set'));
    first.unmount();
    resetTabState();
    render(<Probe />);
    expect(screen.getByRole('status').textContent).toBe('start');
  });
});
