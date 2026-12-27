// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The window a prompt is written in (TemplateEditor.tsx), in the app's Markdown
// editor: a stand-in here, as it is made and read through the page's functions.
// The textarea it falls back to is in InstallersSection.test.tsx and the goldens.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { TemplateEditor } from './TemplateEditor';

const view = { text: '', focus: vi.fn() };
const made = vi.fn((_host: HTMLElement, { doc }: { doc: string }) => {
  view.text = doc;
  return view;
});
const save = vi.fn<(text: string | null) => Promise<string | null>>(() => Promise.resolve(null));
const onClose = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('createCodeEditor', made);
  vi.stubGlobal('cmGetText', (from: typeof view) => from.text);
  vi.stubGlobal('cmSetText', (into: typeof view, text: string) => {
    into.text = text;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const open = () =>
  render(
    <TemplateEditor title="Install prompt" text="Mine" usual="Usual" max={10} save={save} onClose={onClose}>
      <div>Placeholders</div>
    </TemplateEditor>,
  );
const click = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
    await Promise.resolve();
  });

test('the editor has the prompt, once, wrapped and with the focus', async () => {
  open();
  expect(made).toHaveBeenCalledTimes(1);
  expect(made).toHaveBeenCalledWith(document.querySelector('.pi-template-host'), { doc: 'Mine', language: 'markdown', wrap: true });
  expect(view.focus).toHaveBeenCalled();
  expect(screen.queryByRole('textbox')).toBeNull();
  await click('Save');
  expect(save).toHaveBeenCalledWith('Mine');
  expect(onClose).toHaveBeenCalled();
  expect(made).toHaveBeenCalledTimes(1);
});

test('the default prompt is saved as none of your own', async () => {
  open();
  await click('Reset to default');
  expect(view.text).toBe('Usual');
  await click('Save');
  expect(save).toHaveBeenCalledWith(null);
});

test('an empty prompt, and one too long, are not saved', async () => {
  open();
  view.text = ' ';
  await click('Save');
  expect(screen.getByRole('alert')).toHaveTextContent('The install prompt is empty: Reset to default to start again.');
  view.text = 'a'.repeat(11);
  await click('Save');
  expect(screen.getByRole('alert')).toHaveTextContent('Longer than 10 characters.');
  expect(save).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

test("the editor's own Save saves, Escape leaves, any other key does neither", async () => {
  open();
  await act(async () => {
    document.querySelector('.pi-template-host')?.dispatchEvent(new Event('cm-save'));
    await Promise.resolve();
  });
  expect(save).toHaveBeenCalledTimes(1);
  onClose.mockClear();
  fireEvent.keyDown(document.body, { key: 'a' });
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
});
