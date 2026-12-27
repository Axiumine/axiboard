// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The confirmation dialog of the Actions pages (ConfirmDialog.tsx): Escape cancels, Enter submits unless an input
// method owns the key or it is a plain Enter in a text area, the primary button spins while its action runs, and a
// failure shows its message and leaves the dialog open.
// Run: npx vitest run src/renderer/views/actions/run/ConfirmDialog
import * as React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { ConfirmDialog } from './ConfirmDialog';
import type { DialogHandle } from './ConfirmDialog';

afterEach(cleanup);

function open(onSubmit: (dialog: HTMLElement) => Promise<void> = () => Promise.resolve(), ref?: React.Ref<DialogHandle>) {
  const onCancel = vi.fn();
  render(
    <ConfirmDialog title="Cancel the run?" primaryLabel="Cancel run" danger onSubmit={onSubmit} onCancel={onCancel} ref={ref}>
      <textarea aria-label="reason" />
    </ConfirmDialog>,
  );
  return { onCancel, dialog: screen.getByRole('dialog') };
}

describe('ConfirmDialog keys', () => {
  test('Escape cancels the dialog', () => {
    const { onCancel, dialog } = open();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  test('Enter runs the action with the dialog, and the primary button is busy until it ends', async () => {
    let finish: () => void = () => {};
    const onSubmit = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const { onCancel, dialog } = open(onSubmit);
    expect(dialog.hasAttribute('aria-busy')).toBe(false);
    fireEvent.keyDown(dialog, { key: 'Enter' });
    await waitFor(() => expect(dialog.getAttribute('aria-busy')).toBe('true'));
    expect(onSubmit).toHaveBeenCalledWith(dialog);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Cancel run' }).disabled).toBe(true);
    // While it runs, a second Enter and Escape do nothing, and the Cancel button is off.
    fireEvent.keyDown(dialog, { key: 'Enter' });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
    finish();
    await waitFor(() => expect(dialog.getAttribute('aria-busy')).toBe('false'));
  });

  test('an input method owns its Enter: composing, or keyCode 229', () => {
    const onSubmit = vi.fn(() => Promise.resolve());
    const { dialog } = open(onSubmit);
    fireEvent.keyDown(dialog, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(dialog, { key: 'Enter', keyCode: 229 });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  test('a plain Enter in a text area adds a line, with Ctrl or Cmd it submits', async () => {
    const onSubmit = vi.fn(() => Promise.resolve());
    open(onSubmit);
    const field = screen.getByLabelText('reason');
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    fireEvent.keyDown(field, { key: 'Enter', metaKey: true });
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2));
  });

  test('another key does nothing', () => {
    const onSubmit = vi.fn(() => Promise.resolve());
    const { onCancel, dialog } = open(onSubmit);
    fireEvent.keyDown(dialog, { key: 'a' });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });
});

describe('ConfirmDialog action', () => {
  test('the primary button runs it, and a failure shows its message and leaves the dialog open', async () => {
    const onSubmit = vi.fn(() => Promise.reject(new Error('GitHub said no')));
    const { onCancel } = open(onSubmit);
    const alert = screen.getByRole('alert', { hidden: true });
    expect(alert.hidden).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel run' }));
    await waitFor(() => expect(alert.textContent).toBe('GitHub said no'));
    expect(alert.hidden).toBe(false);
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Cancel run' }).disabled).toBe(false);
  });

  test('a failure that is not an Error is shown as text, and a new try clears it', async () => {
    const onSubmit = vi.fn().mockRejectedValueOnce('plain text').mockResolvedValueOnce(undefined);
    open(onSubmit);
    const alert = screen.getByRole('alert', { hidden: true });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel run' }));
    await waitFor(() => expect(alert.textContent).toBe('plain text'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel run' }));
    await waitFor(() => expect(alert.textContent).toBe(''));
  });

  test('the Cancel button cancels, and the handle submits like the primary button', async () => {
    const onSubmit = vi.fn(() => Promise.resolve());
    const handle = React.createRef<DialogHandle>();
    const { onCancel } = open(onSubmit, handle);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    act(() => {
      handle.current?.submit();
    });
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
  });
});
