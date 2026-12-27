// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// WtFormDialog.tsx: what submit may return or throw, onReady's changes while the dialog commits, Escape, the focus,
// and the buttons' own guards against a second press while a submit runs.
// Run: npx vitest run src/renderer/views/worktrees/WtFormDialog.coverage.test.tsx
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { must, pick, pickOf } from '../../../../testing/cov24-helpers';
import { WtFormDialog, wtFormDialog } from './WtFormDialog';
import type { WtFormUi } from './WtFormDialog';
import { reactHandler } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

afterEach(() => {
  document.body.innerHTML = '';
});

const dialog = (): HTMLElement => pick('.wt-dialog');
const confirmButton = (): HTMLButtonElement => pickOf(HTMLButtonElement, '.add-project-add-btn');
const cancelButton = (): HTMLButtonElement => pickOf(HTMLButtonElement, '.add-project-cancel-btn');
const errorText = (): string => pick('.wt-dialog-error').textContent;

/** The click handler React holds for `el`, called as a press that got past the disabled attribute. */
function pressAnyway(el: HTMLElement): void {
  const press = reactHandler(el, 'onClick');
  act(() => {
    press();
  });
}

const settle = () =>
  act(async () => {
    await Promise.resolve();
  });

describe('wtFormDialog', () => {
  test('a submit that throws an Error shows its message and stays open; the label comes back', async () => {
    const result = wtFormDialog({
      title: 'T',
      html: '<p id="x">hi</p>',
      confirm: 'Go',
      submit: () => {
        throw new Error('disk full');
      },
    });
    expect(document.querySelector('#x')?.textContent).toBe('hi');
    expect(confirmButton().textContent).toBe('Go');
    fireEvent.click(confirmButton());
    await settle();
    expect(errorText()).toBe('disk full');
    expect(confirmButton().textContent).toBe('Go');
    expect(confirmButton().disabled).toBe(false);
    fireEvent.click(cancelButton());
    expect(await result).toBeNull();
  });

  test('a submit that throws a string or an object without a message shows it as text', async () => {
    let n = 0;
    const result = wtFormDialog({
      title: 'T',
      submit: () => {
        n += 1;
        // A caller's submit may throw anything, not only an Error.
        throw unchecked<Error>(n === 1 ? 'nope' : {}); // thrown values that are no Error, on purpose
      },
    });
    fireEvent.click(confirmButton());
    await settle();
    expect(errorText()).toBe('nope');
    fireEvent.click(confirmButton());
    await settle();
    expect(errorText()).toBe('[object Object]');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(await result).toBeNull();
  });

  test('what submit returns: an error stays open, false stays silently, undefined resolves true, a value resolves with it', async () => {
    const answers: unknown[] = [{ error: 'bad name' }, false, { error: '' }];
    const result = wtFormDialog({ title: 'T', submit: () => answers.shift() });
    fireEvent.click(confirmButton());
    await settle();
    expect(errorText()).toBe('bad name');
    fireEvent.click(confirmButton());
    await settle();
    expect(errorText()).toBe('');
    expect(dialog()).not.toBeNull();
    fireEvent.click(confirmButton());
    expect(await result).toEqual({ error: '' });

    const done = wtFormDialog({ title: 'T', submit: () => undefined });
    fireEvent.click(confirmButton());
    expect(await done).toBe(true);
    const empty = wtFormDialog<null>({ title: 'T', submit: () => null });
    fireEvent.click(confirmButton());
    expect(await empty).toBeNull();
  });

  test('onReady reaches the dialog, the confirm button and the error line once the dialog is in the page', async () => {
    const seen: WtFormUi[] = [];
    const result = wtFormDialog({
      title: 'T',
      body: <input id="name" />,
      danger: true,
      wide: true,
      onReady: (ui) => {
        seen.push(ui);
        ui.setError('heads up');
        ui.setConfirm('Delete', false);
      },
      submit: (ui) => {
        expect(ui.confirmBtn).toBe(confirmButton());
        expect(ui.dialog).toBe(dialog());
        return 'ok';
      },
    });
    expect(seen.length).toBeGreaterThanOrEqual(1);
    expect(dialog().classList.contains('wt-dialog--wide')).toBe(true);
    expect(confirmButton().classList.contains('wt-danger')).toBe(true);
    expect(errorText()).toBe('heads up');
    expect(confirmButton().textContent).toBe('Delete');
    expect(confirmButton().disabled).toBe(true);
    // setConfirm with no label keeps the label and only enables.
    act(() => {
      must(seen[0]).setConfirm(undefined, true);
      must(seen[0]).setError();
    });
    expect(confirmButton().textContent).toBe('Delete');
    expect(confirmButton().disabled).toBe(false);
    expect(errorText()).toBe('');
    fireEvent.click(confirmButton());
    expect(await result).toBe('ok');
  });

  test('the first field takes the focus, or Cancel when there is none', async () => {
    const first = wtFormDialog({
      title: 'T',
      body: (
        <>
          <input type="hidden" />
          <input type="checkbox" />
          <input id="field" />
        </>
      ),
      submit: () => true,
    });
    expect(document.activeElement?.id).toBe('field');
    fireEvent.click(cancelButton());
    await first;
    const none = wtFormDialog({ title: 'T', body: <p>text</p>, submit: () => true });
    expect(document.activeElement).toBe(cancelButton());
    fireEvent.click(cancelButton());
    await none;
  });

  test('a field that onReady focused keeps the focus', () => {
    render(
      <WtFormDialog
        title="T"
        body={
          <>
            <input id="a" />
            <input id="b" />
          </>
        }
        submit={() => true}
        onFinish={() => {}}
        onReady={(ui: WtFormUi) => {
          ui.dialog.querySelector<HTMLElement>('#b')?.focus();
        }}
      />,
    );
    expect(document.activeElement?.id).toBe('b');
  });
});

describe('WtFormDialog', () => {
  test('a second finish is ignored: Escape twice resolves once', () => {
    const onFinish = vi.fn();
    render(<WtFormDialog title="T" submit={() => true} onFinish={onFinish} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.keyDown(document, { key: 'x' });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(onFinish).toHaveBeenCalledWith(null);
  });

  test('while a submit runs Escape, Cancel and a second Save do nothing; then the dialog closes with the value', async () => {
    const onFinish = vi.fn();
    let release: (value: string) => void = () => {};
    const submit = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          release = resolve;
        }),
    );
    render(<WtFormDialog title="T" submit={submit} onFinish={onFinish} />);
    fireEvent.click(confirmButton());
    expect(confirmButton().textContent).toBe('Working…');
    expect(cancelButton().disabled).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    pressAnyway(cancelButton());
    pressAnyway(confirmButton());
    expect(submit).toHaveBeenCalledTimes(1);
    expect(onFinish).not.toHaveBeenCalled();
    release('saved');
    await settle();
    expect(onFinish).toHaveBeenCalledWith('saved');
    expect(confirmButton().textContent).toBe('Save');
  });

  test('a Save pressed while the confirm button is off does nothing', () => {
    const submit = vi.fn(() => true);
    render(
      <WtFormDialog
        title="T"
        submit={submit}
        onFinish={() => {}}
        onReady={(ui: WtFormUi) => {
          ui.setConfirm(undefined, false);
        }}
      />,
    );
    expect(confirmButton().disabled).toBe(true);
    pressAnyway(confirmButton());
    expect(submit).not.toHaveBeenCalled();
  });
});
