// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Generative UI dialog (views/genui/genui-dialog.tsx): it opens with a source, loads a record by id, says so when
// the id is unknown, sends an action to the session it was opened from, copies the source and closes on Escape.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../genui/GenUiView', () => ({
  GenUiView: ({ source, onSend }: { source: string; onSend?: (text: string) => void }) => (
    <div data-testid="genui-view">
      <pre>{source}</pre>
      <button type="button" onClick={() => onSend?.('Approve the plan')}>
        send
      </button>
    </div>
  ),
}));
const sendLine = vi.fn(() => Promise.resolve());
vi.mock('../chat/send-line', () => ({ sendLine: (...args: unknown[]) => (sendLine as (...a: unknown[]) => unknown)(...args) }));

import { GenUiDialog, GenUiStore } from './genui-dialog';
import * as dialog from './genui-dialog';

type Api = { getGenUi: ReturnType<typeof vi.fn>; writeClipboard: ReturnType<typeof vi.fn>; claimPrompt: ReturnType<typeof vi.fn<(id: string, seen: string | null, drop?: boolean) => Promise<{ waiting: { text: string; canDrop: boolean } | null }>>> };
let api: Api;
let store: GenUiStore;

const RECORD = { id: 'aB3dE6gH9j', sessionId: 'session-of-record', projectId: null, title: 'Release plan', source: 'root = Card()', createdAt: 1 };

beforeEach(() => {
  api = { getGenUi: vi.fn(), writeClipboard: vi.fn(() => Promise.resolve()), claimPrompt: vi.fn(() => Promise.resolve({ waiting: null })) };
  Object.assign(window, { api: api });
  sendLine.mockClear();
  store = new GenUiStore();
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'api');
});

const mount = () => render(<GenUiDialog store={store} />);
/** Runs `step` inside an awaited act(), so that what it starts has settled when this resolves. */
const actSettled = (step: () => unknown): Promise<void> =>
  act(() => {
    step();
    return Promise.resolve();
  });

describe('GenUiDialog', () => {
  test('renders nothing while closed', () => {
    mount();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('opens with a source and shows the title and the view', () => {
    mount();
    act(() => store.open({ title: 'Release plan', source: 'root = Card()', sessionId: 's1' }));
    expect(screen.getByRole('dialog', { name: 'Release plan' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Release plan' })).toBeInTheDocument();
    expect(screen.getByTestId('genui-view')).toHaveTextContent('root = Card()');
    expect(api.getGenUi).not.toHaveBeenCalled();
    expect(document.querySelector('.genui-overlay')).not.toBeNull();
  });

  test('with only an id it says Loading, then shows the loaded record', async () => {
    let resolve!: (value: typeof RECORD) => void;
    api.getGenUi.mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    mount();
    act(() => {
      store.open({ id: RECORD.id, sessionId: 's1' });
    });
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    expect(api.getGenUi).toHaveBeenCalledWith(RECORD.id);
    await actSettled(() => resolve(RECORD));
    expect(screen.queryByText('Loading…')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Release plan' })).toBeInTheDocument();
    expect(screen.getByTestId('genui-view')).toHaveTextContent('root = Card()');
  });

  test('an unknown id says the interface is no longer available', async () => {
    api.getGenUi.mockResolvedValue(null);
    mount();
    await actSettled(() => store.open({ id: 'zzzzzzzzzz', sessionId: 's1' }));
    expect(screen.getByText('This interface is no longer available.')).toBeInTheDocument();
    expect(screen.queryByTestId('genui-view')).toBeNull();
    expect(screen.getByRole('button', { name: 'Copy source' })).toBeDisabled();
  });

  test('a failing load is the same as an unknown id', async () => {
    api.getGenUi.mockRejectedValue(new Error('boom'));
    mount();
    await actSettled(() => store.open({ id: 'zzzzzzzzzz', sessionId: 's1' }));
    expect(screen.getByText('This interface is no longer available.')).toBeInTheDocument();
  });

  test('a load that finishes after another open does not replace it', async () => {
    let resolveFirst!: (value: typeof RECORD) => void;
    api.getGenUi.mockReturnValue(
      new Promise((r) => {
        resolveFirst = r;
      }),
    );
    mount();
    act(() => {
      store.open({ id: RECORD.id, sessionId: 's1' });
    });
    act(() => {
      store.open({ title: 'Other', source: 'other', sessionId: 's1' });
    });
    await actSettled(() => resolveFirst(RECORD));
    expect(screen.getByTestId('genui-view')).toHaveTextContent('other');
  });

  test('an action goes to the session it was opened from', async () => {
    mount();
    act(() => {
      store.open({ title: 'T', source: 's', sessionId: 'terminal-session' });
    });
    await actSettled(() => fireEvent.click(screen.getByRole('button', { name: 'send' })));
    expect(sendLine).toHaveBeenCalledWith('terminal-session', 'Approve the plan');
  });

  test('with text in the prompt that was not sent, it is shown and the action is sent only on Continue', async () => {
    api.claimPrompt.mockImplementation((_id: string, seen: string | null) => Promise.resolve({ waiting: seen === null ? { text: 'the review', canDrop: true } : null }));
    mount();
    act(() => {
      store.open({ title: 'T', source: 's', sessionId: 's1' });
    });
    await actSettled(() => fireEvent.click(screen.getByRole('button', { name: 'send' })));
    expect(screen.getByText(/not sent: “the review”/)).toBeInTheDocument();
    await actSettled(() => fireEvent.click(screen.getByRole('button', { name: 'Cancel' })));
    expect(sendLine).not.toHaveBeenCalled();
    await actSettled(() => fireEvent.click(screen.getByRole('button', { name: 'send' })));
    await actSettled(() => fireEvent.click(screen.getByRole('button', { name: 'Continue' })));
    expect(api.claimPrompt).toHaveBeenLastCalledWith('s1', 'the review', false);
    expect(sendLine).toHaveBeenCalledWith('s1', 'Approve the plan');
  });

  test("an action falls back to the record's session when the opener has none", async () => {
    api.getGenUi.mockResolvedValue(RECORD);
    mount();
    await actSettled(() => store.open({ id: RECORD.id, sessionId: null }));
    await actSettled(() => fireEvent.click(screen.getByRole('button', { name: 'send' })));
    expect(sendLine).toHaveBeenCalledWith('session-of-record', 'Approve the plan');
  });

  test('an action with no session at all sends nothing', () => {
    mount();
    act(() => store.open({ title: 'T', source: 's', sessionId: null }));
    fireEvent.click(screen.getByRole('button', { name: 'send' }));
    expect(sendLine).not.toHaveBeenCalled();
  });

  test('Copy source puts the source on the clipboard', async () => {
    mount();
    act(() => {
      store.open({ title: 'T', source: 'root = Card()', sessionId: 's1' });
    });
    await actSettled(() => fireEvent.click(screen.getByRole('button', { name: 'Copy source' })));
    expect(api.writeClipboard).toHaveBeenCalledWith('root = Card()');
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
  });

  test('Escape closes it and gives the focus back to the opener', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    mount();
    act(() => store.open({ title: 'T', source: 's', sessionId: 's1' }));
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
    // The listener is gone: a later Escape does nothing.
    const later = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true });
    document.dispatchEvent(later);
    expect(later.defaultPrevented).toBe(false);
    opener.remove();
  });

  test('the Close button closes it', () => {
    mount();
    act(() => store.open({ title: 'T', source: 's', sessionId: 's1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test("openGenUiDialog opens the page's one store", () => {
    render(<GenUiDialog />);
    act(() => dialog.openGenUiDialog({ title: 'Page', source: 'x', sessionId: 's1' }));
    expect(screen.getByRole('heading', { name: 'Page' })).toBeInTheDocument();
    act(() => dialog.genUiStore.close());
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('open.ts', () => {
  test('openGenUiDialog reaches the store registered by genui-dialog, and warns when none is', async () => {
    const open = await import('./open');
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    open.setGenUiOpener(null);
    open.openGenUiDialog({ id: 'aB3dE6gH9j', sessionId: 's1' });
    expect(spy).toHaveBeenCalled();
    const received = vi.fn();
    open.setGenUiOpener(received);
    open.openGenUiDialog({ id: 'aB3dE6gH9j', sessionId: 's1' });
    expect(received).toHaveBeenCalledWith({ id: 'aB3dE6gH9j', sessionId: 's1' });
    open.setGenUiOpener((opts) => dialog.genUiStore.open(opts));
    spy.mockRestore();
  });
});
