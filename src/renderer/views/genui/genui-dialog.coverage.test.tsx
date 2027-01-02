// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Generative UI dialog (genui-dialog.tsx), the cases genui-dialog.test.tsx leaves out: an open with no source and no
// id, a title that is empty, Escape and other keys, the Copy label that goes back, a failing clipboard, a click on the
// backdrop, and the island that mounts the dialog in the page.
// Run: npx vitest run src/renderer/views/genui/genui-dialog.coverage.test.tsx
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('../../genui/GenUiView', () => ({
  GenUiView: ({ source }: { source: string }) => <div data-testid="genui-view">{source}</div>,
}));
vi.mock('../chat/send-line', () => ({ sendLine: () => Promise.reject(new Error('no session')) }));

import { GenUiDialog, GenUiStore, genUiStore } from './genui-dialog';
import { installGenUiDialog } from './island';
import { openGenUiDialog } from './open';
import { instance, must } from '../../../../testing/must';

interface Api {
  getGenUi: ReturnType<typeof vi.fn>;
  writeClipboard: ReturnType<typeof vi.fn>;
  claimPrompt: ReturnType<typeof vi.fn>;
}
const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
let api: Api;
let store: GenUiStore;

beforeEach(() => {
  api = { getGenUi: vi.fn(), writeClipboard: vi.fn(() => Promise.resolve()), claimPrompt: vi.fn(() => Promise.resolve({ waiting: null })) };
  Object.assign(window, { api });
  store = new GenUiStore();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  document.body.replaceChildren();
});

test('an open with no source and no id says the interface is not available, under a default title', () => {
  render(<GenUiDialog store={store} />);
  act(() => {
    store.open({ sessionId: 's1' });
  });
  expect(screen.getByRole('heading', { name: 'Interface' })).toBeInTheDocument();
  expect(screen.getByText('This interface is no longer available.')).toBeInTheDocument();
  expect(api.getGenUi).not.toHaveBeenCalled();
});

test('a source with no title gets the default one', () => {
  render(<GenUiDialog store={store} />);
  act(() => {
    store.open({ source: 'root = Card()', sessionId: null });
  });
  expect(screen.getByRole('dialog', { name: 'Interface' })).toBeInTheDocument();
});

test('a loaded interface takes the title it was opened with, else its own, and the session of the opener, else its own', async () => {
  const record = { id: 'x', sessionId: 'record-session', projectId: null, title: 'Own title', source: 'src', createdAt: 1 };
  api.getGenUi.mockResolvedValue(record);
  render(<GenUiDialog store={store} />);
  await act(() => {
    store.open({ id: 'x', title: 'Given', sessionId: 'opener' });
    return settle();
  });
  expect(screen.getByRole('heading', { name: 'Given' })).toBeInTheDocument();
  await act(() => {
    store.open({ id: 'x', sessionId: null });
    return settle();
  });
  expect(screen.getByRole('heading', { name: 'Own title' })).toBeInTheDocument();
  api.getGenUi.mockResolvedValue({ ...record, sessionId: undefined });
  await act(() => {
    store.open({ id: 'x', sessionId: null });
    return settle();
  });
  expect(store.snap).toMatchObject({ open: true, sessionId: null });
});

test('an interface that is missing keeps the title it was opened with, or the default one', async () => {
  api.getGenUi.mockResolvedValue(null);
  render(<GenUiDialog store={store} />);
  await act(() => {
    store.open({ id: 'gone', title: 'Plan', sessionId: 's' });
    return settle();
  });
  expect(screen.getByRole('heading', { name: 'Plan' })).toBeInTheDocument();
  await act(() => {
    store.open({ id: 'gone', sessionId: 's' });
    return settle();
  });
  expect(screen.getByRole('heading', { name: 'Interface' })).toBeInTheDocument();
});

test('a load that ends after the dialog was closed changes nothing', async () => {
  const gate: { resolve: (value: unknown) => void } = { resolve: () => undefined };
  api.getGenUi.mockReturnValue(
    new Promise((r) => {
      gate.resolve = r;
    }),
  );
  render(<GenUiDialog store={store} />);
  act(() => {
    store.open({ id: 'x', sessionId: 's' });
  });
  act(() => {
    store.close();
  });
  await act(() => {
    gate.resolve({ id: 'x', sessionId: 's', projectId: null, title: 't', source: 'late', createdAt: 1 });
    return settle();
  });
  expect(store.snap).toEqual({ open: false });
});

test('Escape closes the dialog and is kept from the page; any other key is left alone', () => {
  render(<GenUiDialog store={store} />);
  act(() => {
    store.open({ title: 'T', source: 's', sessionId: 's1' });
  });
  const other = new KeyboardEvent('keydown', { key: 'a', cancelable: true, bubbles: true });
  document.dispatchEvent(other);
  expect(other.defaultPrevented).toBe(false);
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true });
  act(() => {
    document.dispatchEvent(escape);
  });
  expect(escape.defaultPrevented).toBe(true);
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('opening again while open keeps one Escape listener, and closing a dialog that had no opener does not fail', () => {
  render(<GenUiDialog store={store} />);
  act(() => {
    store.open({ title: 'A', source: 'a', sessionId: 's' });
  });
  act(() => {
    store.open({ title: 'B', source: 'b', sessionId: 's' });
  });
  expect(screen.getByRole('heading', { name: 'B' })).toBeInTheDocument();
  act(() => {
    store.close();
  });
  expect(() => {
    store.close();
  }).not.toThrow();
});

test('a click on the backdrop closes the dialog, a click inside it does not', () => {
  render(<GenUiDialog store={store} />);
  act(() => {
    store.open({ title: 'T', source: 's', sessionId: 's1' });
  });
  fireEvent.mouseDown(screen.getByRole('dialog'));
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  fireEvent.mouseDown(must(document.querySelector<HTMLElement>('.genui-overlay')));
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('Copied goes back to Copy source after a moment, and a second copy starts the moment again', async () => {
  vi.useFakeTimers();
  render(<GenUiDialog store={store} />);
  act(() => {
    store.open({ title: 'T', source: 'src', sessionId: 's1' });
  });
  await act(async () => {
    await store.copy();
  });
  expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  await act(async () => {
    await store.copy();
  });
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
  act(() => {
    vi.advanceTimersByTime(600);
  });
  expect(screen.getByRole('button', { name: 'Copy source' })).toBeInTheDocument();
});

test('closing while Copied is shown drops the timer', async () => {
  vi.useFakeTimers();
  render(<GenUiDialog store={store} />);
  act(() => {
    store.open({ title: 'T', source: 'src', sessionId: 's1' });
  });
  await act(async () => {
    await store.copy();
  });
  act(() => {
    store.close();
  });
  act(() => {
    vi.advanceTimersByTime(5000);
  });
  expect(store.snap).toEqual({ open: false });
});

test('copying does nothing while closed or loading, and a clipboard that fails leaves the label as it was', async () => {
  render(<GenUiDialog store={store} />);
  await act(async () => {
    await store.copy();
  });
  expect(api.writeClipboard).not.toHaveBeenCalled();
  api.getGenUi.mockReturnValue(new Promise(() => undefined));
  act(() => {
    store.open({ id: 'x', sessionId: 's' });
  });
  await act(async () => {
    await store.copy();
  });
  expect(api.writeClipboard).not.toHaveBeenCalled();
  act(() => {
    store.open({ title: 'T', source: 'src', sessionId: 's' });
  });
  api.writeClipboard.mockRejectedValueOnce(new Error('denied'));
  await act(async () => {
    await store.copy();
  });
  expect(screen.getByRole('button', { name: 'Copy source' })).toBeInTheDocument();
});

test('a clipboard that answers after the dialog closed leaves it closed', async () => {
  const gate: { release: () => void } = { release: () => undefined };
  api.writeClipboard.mockReturnValue(
    new Promise<void>((resolve) => {
      gate.release = resolve;
    }),
  );
  render(<GenUiDialog store={store} />);
  act(() => {
    store.open({ title: 'T', source: 'src', sessionId: 's' });
  });
  const copying = store.copy();
  act(() => {
    store.close();
  });
  gate.release();
  await act(async () => {
    await copying;
  });
  expect(store.snap).toEqual({ open: false });
});

test('an action with a session and a text goes to it, and one that fails is let go', async () => {
  render(<GenUiDialog store={store} />);
  act(() => {
    store.open({ title: 'T', source: 's', sessionId: 'sess' });
  });
  expect(() => {
    store.send('hello');
  }).not.toThrow();
  store.send('');
  await act(async () => {
    await Promise.resolve();
  });
  act(() => {
    store.close();
  });
  expect(() => {
    store.send('hello');
  }).not.toThrow();
});

test('the island mounts the dialog in a hidden host of the page, and the page-wide opener opens it', () => {
  installGenUiDialog();
  const host = instance(
    [...document.body.children].find((el) => instance(el, HTMLElement).hidden),
    HTMLElement,
  );
  expect(host).toBeDefined();
  act(() => {
    openGenUiDialog({ title: 'From the page', source: 'x', sessionId: null });
  });
  expect(screen.getByRole('heading', { name: 'From the page' })).toBeInTheDocument();
  act(() => {
    genUiStore.close();
  });
  expect(screen.queryByRole('dialog')).toBeNull();
});
