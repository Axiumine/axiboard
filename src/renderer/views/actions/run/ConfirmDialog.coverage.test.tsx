// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions confirmation dialog where its own test stops: what gets the focus, an action asked for after the dialog went, and
// a click on Cancel in the instant the action starts.
import * as React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { need } from '../../../../../testing/need-value';
import { ConfirmDialog } from './ConfirmDialog';
import type { DialogHandle } from './ConfirmDialog';

afterEach(cleanup);

describe('ConfirmDialog', () => {
  test('takes the focus on what the selector names, and selects its text when it can', () => {
    render(
      <ConfirmDialog title="T" primaryLabel="Go" focusSelector="#field" onSubmit={() => Promise.resolve()} onCancel={() => {}}>
        <input id="field" defaultValue="abc" />
      </ConfirmDialog>,
    );
    const field = screen.getByRole<HTMLInputElement>('textbox');
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 3]);
  });

  test('takes the focus on Cancel by default, a button that has nothing to select', () => {
    render(
      <ConfirmDialog title="T" primaryLabel="Go" onSubmit={() => Promise.resolve()} onCancel={() => {}}>
        <span />
      </ConfirmDialog>,
    );
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
  });

  test('a selector that finds nothing takes no focus', () => {
    render(
      <ConfirmDialog title="T" primaryLabel="Go" focusSelector="#none" onSubmit={() => Promise.resolve()} onCancel={() => {}}>
        <span />
      </ConfirmDialog>,
    );
    expect(document.activeElement).toBe(document.body);
  });

  test('an action asked for through the handle after the dialog went does nothing', () => {
    const handle = React.createRef<DialogHandle>();
    const onSubmit = vi.fn(() => Promise.resolve());
    const view = render(
      <ConfirmDialog title="T" primaryLabel="Go" onSubmit={onSubmit} onCancel={() => {}} ref={handle}>
        <span />
      </ConfirmDialog>,
    );
    const dialogHandle = need(handle.current, 'handle');
    view.unmount();
    dialogHandle.submit();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  test('Cancel clicked in the instant the action starts does not cancel, and an error that is no Error shows as text', async () => {
    const handle = React.createRef<DialogHandle>();
    const onCancel = vi.fn();
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the dialog must show whatever a caller rejects with
    const onSubmit = vi.fn(() => Promise.reject('plain text'));
    render(
      <ConfirmDialog title="T" primaryLabel="Go" onSubmit={onSubmit} onCancel={onCancel} ref={handle}>
        <span />
      </ConfirmDialog>,
    );
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    // The click arrives before React has drawn the busy state, so the button is not disabled yet.
    handle.current?.submit();
    fireEvent.click(cancel);
    expect(onCancel).not.toHaveBeenCalled();
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByRole('alert')).toHaveTextContent('plain text');
  });

  test('an Error with no message shows its name', async () => {
    const onSubmit = vi.fn(() => Promise.reject(new Error('')));
    render(
      <ConfirmDialog title="T" primaryLabel="Go" onSubmit={onSubmit} onCancel={() => {}}>
        <span />
      </ConfirmDialog>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Go' }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Error');
  });
});
