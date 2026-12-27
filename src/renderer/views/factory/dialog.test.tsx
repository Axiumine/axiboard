// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { DialogActions, DialogFrame, openDialog } from './dialog';

let opener: HTMLButtonElement;
const submit = vi.fn();

beforeEach(() => {
  submit.mockReset();
  opener = document.createElement('button');
  opener.textContent = 'Open it';
  document.body.append(opener);
  opener.focus();
});

afterEach(() => {
  fireEvent.keyDown(document, { key: 'Escape' });
  document.body.innerHTML = '';
});

function show(withField: boolean): void {
  openDialog((close) => (
    <DialogFrame title="Allow it" onClose={close} onSubmit={submit}>
      {withField ? <input aria-label="Project name" /> : null}
      <DialogActions label="Allow" disabled={false} onCancel={close} onSubmit={submit} />
    </DialogFrame>
  ));
}

const dialog = (): HTMLElement => screen.getByRole('dialog', { name: 'Allow it' });
const tab = (shiftKey = false): boolean => fireEvent.keyDown(document.activeElement ?? document, { key: 'Tab', shiftKey });

describe('opening', () => {
  test('puts the focus on the first field', () => {
    show(true);
    expect(screen.getByLabelText('Project name')).toHaveFocus();
  });

  test('a dialog with no field takes it on its first button', () => {
    show(false);
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  test('is told to a screen reader as a modal dialog with its title', () => {
    show(true);
    expect(dialog()).toHaveAttribute('aria-modal', 'true');
    expect(dialog().contains(document.activeElement)).toBe(true);
  });
});

describe('Tab', () => {
  test('stays inside: from the last control it goes to the first, and Shift+Tab from the first to the last', () => {
    show(true);
    screen.getByRole('button', { name: 'Allow' }).focus();
    expect(tab()).toBe(false);
    expect(screen.getByLabelText('Project name')).toHaveFocus();
    expect(tab(true)).toBe(false);
    expect(screen.getByRole('button', { name: 'Allow' })).toHaveFocus();
  });

  test('between the controls it is left to the browser', () => {
    show(true);
    expect(tab()).toBe(true);
    expect(screen.getByLabelText('Project name')).toHaveFocus();
    screen.getByRole('button', { name: 'Cancel' }).focus();
    expect(tab(true)).toBe(true);
    expect(tab()).toBe(true);
  });

  test('from outside the dialog it comes in', () => {
    show(true);
    opener.focus();
    expect(tab()).toBe(false);
    expect(screen.getByLabelText('Project name')).toHaveFocus();
  });
});

describe('closing', () => {
  test('gives the focus back to where it was', async () => {
    show(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());
  });

  test('does not look for a button that is gone (the one that opened it was replaced)', async () => {
    show(true);
    opener.remove();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(document.body);
  });

  test('Escape is handled by the dialog: the key is not passed on', () => {
    show(true);
    const key = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.dispatchEvent(key);
    expect(key.defaultPrevented).toBe(true);
  });
});

describe('submitting', () => {
  test('Cmd or Ctrl+Enter submits, Enter alone does not', () => {
    show(true);
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(submit).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'Enter', metaKey: true });
    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true });
    expect(submit).toHaveBeenCalledTimes(2);
  });
});
