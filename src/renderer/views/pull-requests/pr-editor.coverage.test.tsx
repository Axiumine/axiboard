// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The message editor (pr-editor.tsx), the cases its golden test does not drive: an action that fails with anything but an error, a
// second press while one runs, a preview with a link, a handler that fires after the editor is gone.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import DOMPurify from 'dompurify';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { PrEditor } from './pr-editor';
import type { PrEditorPreviewResult, PrEditorProps, PrEditorUi } from './pr-editor';
import { queryOf } from '../../../../testing/test-dom';
import { first } from '../../../../testing/must';
import { partly, unchecked } from '../../../../testing/stand-in';
import { fieldsOf } from '../../../common/unknown-values';

const win = fieldsOf(window);
const open = vi.fn<(url: string) => void>();
const BUTTONS = [
  { act: 'save', label: 'Save', primary: true },
  { act: 'draft', label: 'Draft' },
];

beforeEach(() => {
  win.DOMPurify = DOMPurify(window);
  window.api = unchecked<typeof window.api>({ openExternal: open });
});

afterEach(() => {
  cleanup();
  delete win.DOMPurify;
  vi.clearAllMocks();
});

const editor = (props: Partial<PrEditorProps> = {}) => render(<PrEditor editorKey="k" buttons={BUTTONS} {...props} />);
const box = (): HTMLTextAreaElement => screen.getByRole<HTMLTextAreaElement>('textbox', { hidden: true });
const act_ = (name: string): HTMLButtonElement => queryOf(document, `[data-editor-act="${name}"]`, HTMLButtonElement);
const error = (): string => document.querySelector('.pr-editor-error')?.textContent ?? '';
const flush = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve();
  });
};
/** Runs `fn` inside act, then lets the promises it started finish. */
const run = async (fn: () => void): Promise<void> => {
  act(fn);
  await flush();
};
/** The props React holds for an element: its handlers, callable after the editor is gone. */
const propsOf = (el: Element): { onClick: () => unknown } => {
  const entry = Object.entries(fieldsOf(el)).find(([name]) => name.startsWith('__reactProps$'));
  if (!entry) throw new Error('no props');
  return unchecked<{ onClick: () => unknown }>(entry[1]);
};

describe('an action that fails', () => {
  test('with an error that has a message, with a text, with nothing, and with an empty message', async () => {
    const fail = (value: unknown) => () => {
      throw value;
    };
    const { rerender } = editor({ onAction: fail(new Error('boom')) });
    await run(() => {
      fireEvent.click(act_('save'));
    });
    expect(error()).toBe('boom');
    rerender(<PrEditor editorKey="k" buttons={BUTTONS} onAction={fail('plain text')} />);
    await run(() => {
      fireEvent.click(act_('save'));
    });
    expect(error()).toBe('plain text');
    rerender(<PrEditor editorKey="k" buttons={BUTTONS} onAction={fail(null)} />);
    await run(() => {
      fireEvent.click(act_('save'));
    });
    expect(error()).toBe('null');
    rerender(<PrEditor editorKey="k" buttons={BUTTONS} onAction={fail(new Error(''))} />);
    await run(() => {
      fireEvent.click(act_('save'));
    });
    expect(error()).toBe('Error');
    expect(document.activeElement).toBe(box());
  });

  test("the action's own error, or none given", async () => {
    const ui: { current: PrEditorUi | null } = { current: null };
    editor({
      onAction: (_act, _text, handle) => {
        ui.current = handle;
        handle.setError('nope');
      },
    });
    await run(() => {
      fireEvent.click(act_('save'));
    });
    expect(error()).toBe('nope');
    await run(() => {
      ui.current?.setError('');
    });
    expect(error()).toBe('');
    await run(() => {
      ui.current?.setError(unchecked<string>(undefined));
    });
    expect(error()).toBe('');
  });

  test('clear empties the box, and does nothing once the editor is gone', async () => {
    const ui: { current: PrEditorUi | null } = { current: null };
    const view = editor({
      text: 'draft',
      onAction: (_act, _text, handle) => {
        ui.current = handle;
      },
    });
    await run(() => {
      fireEvent.click(act_('save'));
    });
    act(() => {
      ui.current?.clear();
    });
    expect(box().value).toBe('');
    view.unmount();
    expect(() => {
      ui.current?.clear();
    }).not.toThrow();
  });
});

describe('two presses', () => {
  test('a press while an action runs is ignored, and so is Cmd+Enter', async () => {
    let finish: () => void = () => undefined;
    const onAction = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    editor({ onAction });
    const press = propsOf(act_('save'));
    await run(() => {
      fireEvent.click(act_('save'));
    });
    expect(act_('save').disabled).toBe(true);
    await act(async () => {
      await press.onClick();
    });
    fireEvent.keyDown(box(), { key: 'Enter', metaKey: true });
    expect(onAction).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish();
      await Promise.resolve();
    });
    expect(act_('save').disabled).toBe(false);
  });

  test('Cancel without a handler closes nothing, and an action without a handler does nothing', async () => {
    editor({ cancel: true });
    await run(() => {
      fireEvent.click(act_('cancel'));
    });
    await run(() => {
      fireEvent.click(act_('save'));
    });
    expect(error()).toBe('');
    fireEvent.keyDown(box(), { key: 'Escape' });
    fireEvent.keyDown(box(), { key: 'Enter', ctrlKey: true });
  });

  test('Cmd+Enter with no primary button, and Escape without Cancel, do nothing', async () => {
    const onAction = vi.fn();
    editor({ buttons: [{ act: 'draft', label: 'Draft' }], onAction });
    fireEvent.keyDown(box(), { key: 'Enter', metaKey: true });
    fireEvent.keyDown(box(), { key: 'Escape' });
    await flush();
    expect(onAction).not.toHaveBeenCalled();
  });
});

describe('a handler that fires after the editor is gone', () => {
  test('the preview and the action read the text it started with', async () => {
    const preview = vi.fn((text: string) => ({ ok: text.length > 0, html: '<p>x</p>' }));
    const onAction = vi.fn();
    const view = editor({ text: 'first draft', preview, onAction });
    const previewTab = first(document, '[data-mode="preview"]');
    const previewClick = propsOf(previewTab);
    const actionClick = propsOf(act_('save'));
    view.unmount();
    await act(async () => {
      await previewClick.onClick();
    });
    expect(preview).toHaveBeenCalledWith('first draft');
    await act(async () => {
      await actionClick.onClick();
    });
    expect(onAction).toHaveBeenCalledWith('save', 'first draft', expect.any(Object));
  });

  test('a preview that answers after the editor is gone is dropped, and a failing action leaves it alone', async () => {
    let answer!: (value: PrEditorPreviewResult) => void;
    const view = editor({
      text: 'x',
      preview: () =>
        new Promise<PrEditorPreviewResult>((resolve) => {
          answer = resolve;
        }),
    });
    await run(() => {
      fireEvent.click(first(document, '[data-mode="preview"]'));
    });
    view.unmount();
    await run(() => {
      answer({ ok: true, html: '<p>late</p>' });
    });
    expect(document.querySelector('.pr-editor')).toBeNull();

    const failing = editor({ onAction: () => Promise.reject(new Error('gone')) });
    const click = propsOf(act_('save'));
    const pending = act(async () => {
      await click.onClick();
    });
    failing.unmount();
    await pending;
  });
});

describe('the preview', () => {
  test('a link in it opens in the browser; a click elsewhere, or on a link to another scheme, does nothing more', async () => {
    editor({ text: 'x', preview: () => ({ ok: true, html: '<p>text <a href="https://example.com/p"><b>link</b></a> <a href="mailto:a@example.com">mail</a></p>' }) });
    await run(() => {
      fireEvent.click(first(document, '[data-mode="preview"]'));
    });
    const view = first(document, '.pr-editor-preview');
    fireEvent.click(first(view, 'b'));
    expect(open).toHaveBeenCalledWith('https://example.com/p');
    const mail = new MouseEvent('click', { bubbles: true, cancelable: true });
    act(() => {
      view.querySelectorAll('a').item(1).dispatchEvent(mail);
    });
    expect(mail.defaultPrevented).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
    fireEvent.click(first(view, 'p'));
    expect(open).toHaveBeenCalledTimes(1);
  });

  test('a link the page cannot give an address for is read from its attribute, and opened only when that is a web address', async () => {
    editor({ text: 'x', preview: () => ({ ok: true, html: '<a href="https://example.com/attr">web</a><a href="relative/x">relative</a><a href="">empty</a>' }) });
    await run(() => {
      fireEvent.click(first(document, '[data-mode="preview"]'));
    });
    const [web, relative, empty] = unchecked<[HTMLAnchorElement, HTMLAnchorElement, HTMLAnchorElement]>([...document.querySelectorAll('.pr-editor-preview a')]);
    for (const link of [web, relative, empty]) Object.defineProperty(link, 'href', { value: '' });
    fireEvent.click(relative);
    fireEvent.click(empty);
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(web);
    expect(open).toHaveBeenCalledWith('https://example.com/attr');
  });

  test('a page whose api cannot open links does nothing more', async () => {
    window.api = partly<typeof window.api>({});
    editor({ text: 'x', preview: () => ({ ok: true, html: '<a href="https://example.com">l</a>' }) });
    await run(() => {
      fireEvent.click(first(document, '[data-mode="preview"]'));
    });
    fireEvent.click(first(document, '.pr-editor-preview a'));
    expect(open).not.toHaveBeenCalled();
    delete unchecked<{ api?: unknown }>(window).api;
    fireEvent.click(first(document, '.pr-editor-preview a'));
  });
});
