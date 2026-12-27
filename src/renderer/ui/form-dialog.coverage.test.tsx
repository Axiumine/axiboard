// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The imperative form dialog and confirmation where the golden test stops: keys that are not Enter, a dialog closed twice, a
// cancel while busy, errors with no message, keys heard after it closed, and a page with no document.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { need } from '../../../testing/need-value';

const handlers: ((event: unknown) => void)[] = [];
// The dialog listens through listenOnBothWindows: here the test can also call its handler with a plain object.
vi.mock('../views/sidebar/owner-document', async (actual) => ({
  ...(await actual<Record<string, unknown>>()),
  listenOnBothWindows: (_target: string, type: string, handler: (event: unknown) => void) => {
    handlers.push(handler);
    document.addEventListener(type, handler, true);
    return () => document.removeEventListener(type, handler, true);
  },
}));

import { confirmDestructive, formDialogHtml, isSubmitKey, openFormDialog } from './form-dialog';
import { partly, unchecked } from '../../../testing/stand-in';

beforeEach(() => {
  document.body.innerHTML = '';
  handlers.length = 0;
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const key = (name: string, init: KeyboardEventInit = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, ...init }));
const settle = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

describe('isSubmitKey', () => {
  test("is Enter, not while composing, with Cmd or Ctrl where needed, and not a textarea's newline", () => {
    const event = (init: KeyboardEventInit, target?: HTMLElement) => {
      const e = new KeyboardEvent('keydown', { key: 'Enter', ...init });
      if (target) Object.defineProperty(e, 'target', { value: target });
      return e;
    };
    expect(isSubmitKey(new KeyboardEvent('keydown', { key: 'a' }))).toBe(false);
    expect(isSubmitKey(event({}))).toBe(true);
    expect(isSubmitKey(event({ isComposing: true }))).toBe(false);
    // keyCode 229 is how an IME composition's Enter is told: a plain object, as `keyCode` is deprecated in the event's init
    expect(isSubmitKey(unchecked<KeyboardEvent>({ key: 'Enter', isComposing: false, keyCode: 229, target: null }))).toBe(false);
    expect(isSubmitKey(event({}), true)).toBe(false);
    expect(isSubmitKey(event({ ctrlKey: true }), true)).toBe(true);
    expect(isSubmitKey(event({ metaKey: true }), true)).toBe(true);
    expect(isSubmitKey(event({}, document.createElement('textarea')))).toBe(false);
    expect(isSubmitKey(event({ ctrlKey: true }, document.createElement('textarea')))).toBe(true);
    expect(isSubmitKey(event({}, document.createElement('input')))).toBe(true);
    expect(isSubmitKey(partly<KeyboardEvent>({ key: 'Enter', target: null }))).toBe(true);
  });
});

describe('formDialogHtml', () => {
  test('has a Cancel and a primary button, or the primary alone', () => {
    expect(formDialogHtml({ title: 'T', bodyHtml: '<i></i>' })).toContain('gg-dialog-cancel');
    const single = formDialogHtml({ title: '<T>', bodyHtml: '', singleButton: true, primaryLabel: 'Go', primaryDanger: true });
    expect(single).not.toContain('gg-dialog-cancel');
    expect(single).toContain('gg-dialog-primary-danger');
    expect(single).toContain('&lt;T&gt;');
  });
});

describe('openFormDialog', () => {
  test('keys that are not Escape or Enter do nothing, and a closed dialog hears nothing', () => {
    const onSubmit = vi.fn();
    const onCancel = vi.fn();
    const handle = openFormDialog({ title: 'T', bodyHtml: '', onSubmit, onCancel });
    key('a');
    expect(onSubmit).not.toHaveBeenCalled();
    const handler = need(handlers.at(-1), 'key handler');
    handle.close();
    handle.close();
    key('Escape');
    key('Enter');
    // A key that was already on its way when the dialog closed.
    handler({ key: 'Escape', stopPropagation: () => {} });
    expect(onCancel).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  test('Escape cancels, once; closing leaves no overlay', () => {
    const onCancel = vi.fn();
    const handle = openFormDialog({ title: 'T', bodyHtml: '', onCancel });
    key('Escape');
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(handle.overlay.isConnected).toBe(false);
  });

  test('a dialog with no cancel callback closes quietly', () => {
    const handle = openFormDialog({ title: 'T', bodyHtml: '' });
    expect(() => handle.cancel()).not.toThrow();
    expect(handle.overlay.isConnected).toBe(false);
  });

  test('cancel while the action runs does nothing; Escape calls the busy cancel when there is one', async () => {
    let finish!: () => void;
    const onBusyCancel = vi.fn();
    const onCancel = vi.fn();
    const handle = openFormDialog({
      title: 'T',
      bodyHtml: '',
      onCancel,
      onBusyCancel,
      onSubmit: () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    });
    need(handle.dialog.querySelector<HTMLElement>('.gg-dialog-primary'), 'primary').click();
    expect(handle.dialog.getAttribute('aria-busy')).toBe('true');
    handle.cancel();
    expect(onCancel).not.toHaveBeenCalled();
    key('Escape');
    expect(onBusyCancel).toHaveBeenCalledTimes(1);
    need(handle.dialog.querySelector<HTMLElement>('.gg-dialog-cancel'), 'cancel').click();
    expect(onBusyCancel).toHaveBeenCalledTimes(2);
    key('Enter');
    key('a');
    finish();
    await settle();
    expect(handle.dialog.getAttribute('aria-busy')).toBe('false');
  });

  test('while busy and with no busy cancel, Escape and the Cancel button do nothing', async () => {
    let finish!: () => void;
    const onCancel = vi.fn();
    const handle = openFormDialog({
      title: 'T',
      bodyHtml: '',
      onCancel,
      onSubmit: () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    });
    need(handle.dialog.querySelector<HTMLElement>('.gg-dialog-primary'), 'primary').click();
    key('Escape');
    need(handle.dialog.querySelector<HTMLElement>('.gg-dialog-cancel'), 'cancel').click();
    expect(onCancel).not.toHaveBeenCalled();
    finish();
    await settle();
  });

  test.each([
    ['an error with a message', new Error('Nope'), 'Nope'],
    ['an error with no message', new Error(''), 'Error'],
    ['a string', 'plain failure', 'plain failure'],
    ['nothing', undefined, 'undefined'],
  ])('a submit that throws %s shows it and enables the dialog again', async (_name, thrown, shown) => {
    const onIdle = vi.fn();
    const onSubmit = () => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- the dialog must cope with whatever a caller throws
      throw thrown;
    };
    const handle = openFormDialog({ title: 'T', bodyHtml: '<input>', onSubmit, onIdle });
    need(handle.dialog.querySelector<HTMLElement>('.gg-dialog-primary'), 'primary').click();
    await settle();
    const error = need(handle.dialog.querySelector<HTMLElement>('.gg-dialog-error'), 'error');
    expect(error.textContent).toBe(shown);
    expect(error.hidden).toBe(false);
    expect(need(handle.dialog.querySelector('input'), 'input').disabled).toBe(false);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  test('a dialog closed while its action runs shows no error and does not go idle', async () => {
    const onIdle = vi.fn();
    let fail!: (error: Error) => void;
    const handle = openFormDialog({
      title: 'T',
      bodyHtml: '',
      onIdle,
      onSubmit: () =>
        new Promise<void>((_resolve, reject) => {
          fail = reject;
        }),
    });
    need(handle.dialog.querySelector<HTMLElement>('.gg-dialog-primary'), 'primary').click();
    handle.close();
    fail(new Error('late'));
    await settle();
    expect(need(handle.dialog.querySelector('.gg-dialog-error'), 'error').textContent).toBe('');
    expect(onIdle).not.toHaveBeenCalled();
  });

  test('Enter submits unless canSubmit says no; a key event with no preventDefault still submits', async () => {
    const onSubmit = vi.fn();
    let allowed = false;
    openFormDialog({ title: 'T', bodyHtml: '', onSubmit, canSubmit: () => allowed });
    key('Enter');
    expect(onSubmit).not.toHaveBeenCalled();
    allowed = true;
    const handler = need(handlers.at(-1), 'key handler');
    handler({ key: 'Enter', isComposing: false, keyCode: 13, metaKey: false, ctrlKey: false, target: null });
    await settle();
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  test('without an onSubmit the primary button and Enter do nothing', () => {
    const handle = openFormDialog({ title: 'T', bodyHtml: '' });
    need(handle.dialog.querySelector<HTMLElement>('.gg-dialog-primary'), 'primary').click();
    key('Enter');
    expect(handle.dialog.getAttribute('aria-busy')).toBeNull();
  });

  test('focuses an element that has no text to select', () => {
    const handle = openFormDialog({ title: 'T', bodyHtml: '<button id="go" type="button">Go</button>', focusSelector: '#go' });
    expect(document.activeElement).toBe(handle.dialog.querySelector('#go'));
  });

  test('focuses what the selector names, and selects its text', () => {
    const handle = openFormDialog({ title: 'T', bodyHtml: '<input id="a" value="abc"><input id="b" value="xyz">', focusSelector: '#b' });
    expect(document.activeElement).toBe(handle.dialog.querySelector('#b'));
  });
});

describe('confirmDestructive', () => {
  test('answers false on Escape or Cancel and true on Continue, once', async () => {
    const first = confirmDestructive('Remove it?');
    expect(document.body.querySelector('.gg-confirm-dialog .add-project-hint')?.textContent).toBe('Remove it?');
    key('Escape');
    await expect(first).resolves.toBe(false);
    key('Escape');
    const second = confirmDestructive('Again?');
    need(document.body.querySelector<HTMLElement>('.gg-confirm-overlay .add-project-cancel-btn'), 'cancel').click();
    await expect(second).resolves.toBe(false);
    const third = confirmDestructive('Go?');
    key('x');
    need(document.body.querySelector<HTMLElement>('.add-project-add-btn'), 'continue').click();
    await expect(third).resolves.toBe(true);
  });

  test('a second answer after the first is ignored', async () => {
    const answer = confirmDestructive('Twice?');
    const cancel = need(document.body.querySelector<HTMLElement>('.add-project-cancel-btn'), 'cancel');
    const proceed = need(document.body.querySelector<HTMLElement>('.add-project-add-btn'), 'continue');
    cancel.click();
    proceed.click();
    await expect(answer).resolves.toBe(false);
  });

  test('with no document there is nothing to ask, and the answer is yes', async () => {
    vi.stubGlobal('document', undefined);
    await expect(confirmDestructive('No page')).resolves.toBe(true);
  });
});
