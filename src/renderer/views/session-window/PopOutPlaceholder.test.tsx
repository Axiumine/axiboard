// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The placeholder of a session popped out into its own window: a button's click goes no further than the placeholder.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { PopOutPlaceholder } from './PopOutPlaceholder';

afterEach(cleanup);

test('says where the session is and offers Bring back and Show window', () => {
  const { container } = render(<PopOutPlaceholder onBringBack={() => {}} onShowWindow={() => {}} />);
  expect(container.querySelector('.session-popout-text')?.textContent).toBe('In its own window');
  expect(screen.getByRole('button', { name: 'Bring back' }).className).toBe('session-popout-back tile-resume-btn');
  expect(screen.getByRole('button', { name: 'Show window' }).className).toBe('session-popout-show tile-resume-btn');
});

test('each button calls its own handler and its click goes no further', () => {
  const onBringBack = vi.fn();
  const onShowWindow = vi.fn();
  const outer = vi.fn();
  render(
    <div onClick={outer}>
      <PopOutPlaceholder onBringBack={onBringBack} onShowWindow={onShowWindow} />
    </div>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Bring back' }));
  expect(onBringBack).toHaveBeenCalledTimes(1);
  expect(onShowWindow).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Show window' }));
  expect(onShowWindow).toHaveBeenCalledTimes(1);
  expect(outer).not.toHaveBeenCalled();
});
