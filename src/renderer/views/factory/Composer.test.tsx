// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { Composer } from './Composer';

describe('Composer', () => {
  test('sends the trimmed text, only when there is some and it is not busy; Cancel calls back', () => {
    const onSubmit = vi.fn();
    const onCancel = vi.fn();
    const { rerender } = render(<Composer label="Your answer" submitLabel="Send" busy={false} onSubmit={onSubmit} onCancel={onCancel} />);
    const send = screen.getByRole('button', { name: 'Send' });
    expect(send).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Your answer' }), { target: { value: '  yes, archived too ' } });
    expect(send).toBeEnabled();
    fireEvent.click(send);
    expect(onSubmit).toHaveBeenCalledWith('yes, archived too');
    rerender(<Composer label="Your answer" submitLabel="Send" busy onSubmit={onSubmit} onCancel={onCancel} />);
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
