// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The licences dialog: the list and the text of the picked one, a page opened outside, a failed read, Escape, focus back.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';
import { LicensesDialog, LicensesStore } from './LicensesDialog';
import { unchecked } from '../../../../testing/stand-in';

type Doc = { id: string; title: string; kind: 'text' | 'page' };
const PRODUCT: Doc = { id: 'product', title: 'Axiboard', kind: 'text' };
const THIRD: Doc = { id: 'third-party', title: 'Third-party software', kind: 'text' };
const PAGE: Doc = { id: 'chromium', title: 'Chromium and FFmpeg', kind: 'page' };

type Async = Mock<(...args: never[]) => Promise<unknown>>;
type Api = {
  licenseDocuments: { list: Async; read: Async; open: Async; onShow: Mock };
  getAppVersion: Async;
};

function useApi(docs: Doc[] = [PRODUCT, THIRD, PAGE]): Api {
  const api: Api = {
    licenseDocuments: {
      list: vi.fn().mockResolvedValue(docs),
      read: vi.fn((id: string) => Promise.resolve({ text: `text of ${id}` })),
      open: vi.fn().mockResolvedValue({}),
      onShow: vi.fn(),
    },
    getAppVersion: vi.fn().mockResolvedValue('1.2.3'),
  };
  Reflect.set(window, 'api', api);
  return api;
}

beforeEach(() => {
  useApi();
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'api');
  document.body.innerHTML = '';
});

const text = () => document.querySelector('.licenses-text')?.textContent;

test('closed, the dialog draws nothing', () => {
  const { container } = render(<LicensesDialog store={new LicensesStore()} />);
  expect(container.innerHTML).toBe('');
  expect(document.querySelector('.licenses-dialog')).toBeNull();
});

test('opening lists the documents with the version and shows the first text one, the page marked as outside', async () => {
  const store = new LicensesStore();
  render(<LicensesDialog store={store} />);
  await act(() => store.open());
  await waitFor(() => expect(text()).toBe('text of product'));
  expect(screen.getByText('Axiboard v1.2.3')).toBeTruthy();
  const items = [...document.querySelectorAll('.licenses-item')];
  expect(items.map((item) => item.textContent)).toEqual(['Axiboard', 'Third-party software', 'Chromium and FFmpeg ↗']);
  expect(items.map((item) => item.getAttribute('aria-current'))).toEqual(['true', 'false', 'false']);
  expect(items[2]?.getAttribute('title')).toBe('Opens outside the app');
  expect(items[0]?.getAttribute('title')).toBeNull();
  expect(document.activeElement).toBe(document.querySelector('.licenses-close'));
});

test('picking another document shows its text; a page opens outside and leaves the text as it was', async () => {
  const api = useApi();
  const store = new LicensesStore();
  render(<LicensesDialog store={store} />);
  await act(() => store.open());
  await waitFor(() => expect(text()).toBe('text of product'));
  fireEvent.click(screen.getByRole('button', { name: 'Third-party software' }));
  await waitFor(() => expect(text()).toBe('text of third-party'));
  fireEvent.click(screen.getByRole('button', { name: 'Chromium and FFmpeg ↗' }));
  await waitFor(() => expect(api.licenseDocuments.open).toHaveBeenCalledWith('chromium'));
  expect(text()).toBe('text of third-party');
});

test('a page that cannot be opened says why in the text pane', async () => {
  const api = useApi();
  api.licenseDocuments.open.mockResolvedValue({ error: 'No browser.' });
  const store = new LicensesStore();
  render(<LicensesDialog store={store} />);
  await act(() => store.open());
  await waitFor(() => expect(text()).toBe('text of product'));
  fireEvent.click(screen.getByRole('button', { name: 'Chromium and FFmpeg ↗' }));
  await waitFor(() => expect(text()).toBe('No browser.'));
});

test('a read that fails shows its error, an empty one shows nothing', async () => {
  const api = useApi();
  api.licenseDocuments.read.mockImplementation((id: string) => Promise.resolve(id === 'product' ? { error: 'Gone.' } : {}));
  const store = new LicensesStore();
  render(<LicensesDialog store={store} />);
  await act(() => store.open());
  await waitFor(() => expect(text()).toBe('Gone.'));
  fireEvent.click(screen.getByRole('button', { name: 'Third-party software' }));
  await waitFor(() => expect(api.licenseDocuments.read).toHaveBeenCalledWith('third-party'));
  await waitFor(() => expect(text()).toBe(''));
});

test('a slow read of the document left behind does not replace the one picked since', async () => {
  const api = useApi();
  let late: (value: unknown) => void = () => {};
  api.licenseDocuments.read.mockImplementation((id: string) =>
    id === 'product'
      ? new Promise((resolve) => {
          late = resolve;
        })
      : Promise.resolve({ text: 'second' }),
  );
  const store = new LicensesStore();
  render(<LicensesDialog store={store} />);
  await act(() => store.open());
  fireEvent.click(screen.getByRole('button', { name: 'Third-party software' }));
  await waitFor(() => expect(text()).toBe('second'));
  await act(async () => {
    late({ text: 'first' });
    await Promise.resolve();
  });
  expect(text()).toBe('second');
});

test('a read that ends after the dialog closed shows nothing', async () => {
  const api = useApi([PRODUCT]);
  let late: (value: unknown) => void = () => {};
  api.licenseDocuments.read.mockImplementation(
    () =>
      new Promise((resolve) => {
        late = resolve;
      }),
  );
  const store = new LicensesStore();
  render(<LicensesDialog store={store} />);
  await act(() => store.open());
  await act(async () => {
    store.close();
    await Promise.resolve();
  });
  await act(async () => {
    late({ text: 'too late' });
    await Promise.resolve();
  });
  expect(store.snap).toEqual({ open: false });
  expect(document.querySelector('.licenses-dialog')).toBeNull();
});

test('picking while closed changes nothing, and neither does the error of a page opened after the dialog closed', async () => {
  const api = useApi();
  const store = new LicensesStore();
  await store.pick(THIRD);
  expect(store.snap).toEqual({ open: false });
  api.licenseDocuments.open.mockResolvedValue({ error: 'late' });
  await store.pick(PAGE);
  expect(store.snap).toEqual({ open: false });
});

test('an opener that cannot take the focus back is left alone', async () => {
  vi.spyOn(document, 'activeElement', 'get').mockReturnValue(unchecked({}));
  const store = new LicensesStore();
  render(<LicensesDialog store={store} />);
  await act(() => store.open());
  await act(async () => {
    store.close();
    await Promise.resolve();
  });
  expect(store.snap).toEqual({ open: false });
  vi.restoreAllMocks();
});

test('a second open while one is under way is ignored; documents without text open to an empty pane', async () => {
  const api = useApi([PAGE]);
  const store = new LicensesStore();
  render(<LicensesDialog store={store} />);
  await act(async () => {
    await Promise.all([store.open(), store.open()]);
  });
  expect(api.licenseDocuments.list).toHaveBeenCalledTimes(1);
  expect(api.licenseDocuments.read).not.toHaveBeenCalled();
  expect(text()).toBe('');
});

test('an open that was closed and opened again before the first finished leaves one Escape listener', async () => {
  const api = useApi();
  let first: (value: Doc[]) => void = () => {};
  api.licenseDocuments.list.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        first = resolve;
      }),
  );
  const store = new LicensesStore();
  render(<LicensesDialog store={store} />);
  const slow = store.open();
  store.close();
  const fast = store.open();
  await act(async () => {
    await fast;
  });
  await act(async () => {
    first([PRODUCT]);
    await slow;
  });
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => expect(store.snap).toEqual({ open: false }));
  await act(() => store.open());
  expect(store.snap.open).toBe(true);
});

test('if the list cannot be read the dialog stays closed and can be opened again', async () => {
  const api = useApi();
  api.licenseDocuments.list.mockRejectedValueOnce(new Error('offline'));
  const store = new LicensesStore();
  render(<LicensesDialog store={store} />);
  await act(() => store.open());
  expect(store.snap).toEqual({ open: false });
  await act(() => store.open());
  await waitFor(() => expect(text()).toBe('text of product'));
});

test('Escape closes the dialog and gives the focus back to what opened it; other keys do nothing', async () => {
  const opener = document.createElement('button');
  document.body.appendChild(opener);
  opener.focus();
  const store = new LicensesStore();
  render(<LicensesDialog store={store} />);
  await act(() => store.open());
  await waitFor(() => expect(text()).toBe('text of product'));
  fireEvent.keyDown(document, { key: 'a' });
  expect(document.querySelector('.licenses-dialog')).not.toBeNull();
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => expect(document.querySelector('.licenses-dialog')).toBeNull());
  expect(document.activeElement).toBe(opener);
  // The listener went with the dialog: another Escape finds nothing to close.
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(store.snap).toEqual({ open: false });
});

test('the Close button closes it, and with nothing to give the focus back to that is all it does', async () => {
  document.activeElement?.closest<HTMLElement>('*')?.blur();
  const store = new LicensesStore();
  render(<LicensesDialog store={store} />);
  await act(() => store.open());
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(document.querySelector('.licenses-dialog')).toBeNull());
  await act(() => store.open());
  await waitFor(() => expect(document.querySelector('.licenses-dialog')).not.toBeNull());
});
