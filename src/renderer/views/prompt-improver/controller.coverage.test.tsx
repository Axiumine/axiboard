// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Improve prompt window's state and actions (controller.ts), over a stand-in for the page it is in and for
// window.api: the dialog it builds, its keys, a run with each kind of answer, the window of its own, and the ways to use the result.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { PromptImproverSettings } from '../../../../shared/src/prompt-improver-model';
import * as ImproverModel from '../../../../shared/src/prompt-improver-model';
import { PromptImproverController, improverExpanded } from './controller';
import type { Dialog, ImproverHost, ImproverState } from './controller';
import { partly } from '../../../../testing/stand-in';

const api = {
  improvePrompt: vi.fn<typeof window.api.improvePrompt>(),
  cancelPromptImprovement: vi.fn<(id: string) => Promise<unknown>>(() => Promise.resolve({ ok: true })),
  writeClipboard: vi.fn<(text: string) => Promise<unknown>>(() => Promise.resolve(undefined)),
  openPromptImproverWindow: vi.fn<typeof window.api.openPromptImproverWindow>(),
};

/** A promise a test settles when it says so. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const state: ImproverState = { sessionId: 's1', cli: 'claude', title: 'Fix it', folder: 'user/demo', read: { text: 'make it faster', confident: true }, original: 'make it faster' };

type Host = { [K in keyof ImproverHost]: Mock<ImproverHost[K]> };

function makeHost(overrides: Partial<Host> = {}): Host {
  return {
    replaceBlocker: vi.fn<ImproverHost['replaceBlocker']>(() => null),
    apply: vi.fn<ImproverHost['apply']>(() => Promise.resolve({ ok: true })),
    closed: vi.fn<ImproverHost['closed']>(),
    ...overrides,
  };
}

const key = (init: KeyboardEventInit): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  document.dispatchEvent(event);
  return event;
};

let host: ReturnType<typeof makeHost>;
let controller: PromptImproverController;

beforeEach(() => {
  localStorage.clear();
  host = makeHost();
  controller = new PromptImproverController(host);
  window.api = partly<typeof window.api>(api);
});

afterEach(() => {
  controller.close();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('the dialog and its snapshots', () => {
  test('a new dialog takes the settings of the page, or the defaults before they are read', () => {
    const plain = controller.newDialog(state);
    expect(plain).toMatchObject({ windowMode: false, entry: null, sessionId: 's1', improved: null, ms: 0, running: false, error: null, expanded: false });
    expect(plain.mode).toBe('recent');
    controller.settings = partly<PromptImproverSettings>({ enabled: true, engine: 'codex', context: 'none' });
    const set = controller.newDialog({ ...state, improved: 'better', ms: 12, mode: 'recent', engine: 'claude' }, { windowMode: true, entry: { session: { sessionId: 's9' } } });
    expect(set).toMatchObject({ windowMode: true, improved: 'better', ms: 12, mode: 'recent', engine: 'claude', expanded: false });
    expect(controller.newDialog({ ...state, improved: '' }).improved).toBe('');
    expect(controller.newDialog(state).mode).toBe('none');
  });

  test("the expanded size is kept in the window's storage", () => {
    expect(improverExpanded()).toBe(false);
    const d = controller.newDialog(state);
    controller.show(d);
    controller.toggleExpanded(d);
    expect(d.expanded).toBe(true);
    expect(improverExpanded()).toBe(true);
    expect(controller.newDialog(state).expanded).toBe(true);
    expect(controller.newDialog(state, { windowMode: true }).expanded).toBe(false);
    controller.toggleExpanded(d);
    expect(improverExpanded()).toBe(false);
  });

  test('storage that cannot be used reads as not expanded and is not written', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(improverExpanded()).toBe(false);
    const d = controller.newDialog(state);
    controller.show(d);
    controller.toggleExpanded(d);
    controller.toggleExpanded(d);
    expect(d.expanded).toBe(false);
  });

  test('every draw is a new snapshot for the listeners, until they stop listening', () => {
    const listener = vi.fn();
    const stop = controller.subscribe(listener);
    const d = controller.newDialog(state);
    controller.show(d);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().seq).toBe(1);
    expect(controller.getSnapshot().dialog).toEqual(d);
    expect(controller.getSnapshot().dialog).not.toBe(d);
    stop();
    controller.render();
    expect(listener).toHaveBeenCalledTimes(1);
    controller.close();
    expect(controller.getSnapshot().dialog).toBeNull();
  });

  test('a dialog with a result asks the page whether Replace can act', () => {
    const d = controller.newDialog({ ...state, improved: 'better' });
    host.replaceBlocker.mockReturnValue('no terminal');
    controller.show(d);
    expect(controller.getSnapshot().dialog?.canReplace).toBe(false);
    host.replaceBlocker.mockReturnValue(null);
    controller.render();
    expect(controller.getSnapshot().dialog?.canReplace).toBe(true);
  });

  test("the session id is the entry's now, or the one the window opened with", () => {
    expect(controller.sessionId(controller.newDialog(state))).toBe('s1');
    expect(controller.sessionId(controller.newDialog(state, { entry: {} }))).toBe('s1');
    expect(controller.sessionId(controller.newDialog(state, { entry: { session: {} } }))).toBe('s1');
    expect(controller.sessionId(controller.newDialog(state, { entry: { session: { sessionId: 's7' } } }))).toBe('s7');
  });
});

describe('the keys of the open dialog', () => {
  test('Escape closes the overlay and focuses the terminal, and nothing else hears it', () => {
    const d = controller.newDialog(state);
    controller.show(d);
    const event = key({ key: 'Escape' });
    expect(event.defaultPrevented).toBe(true);
    expect(controller.dialog).toBeNull();
    expect(host.closed).toHaveBeenCalledWith(d, true);
  });

  test('Escape in a window of its own is left to the window', () => {
    const d = controller.newDialog(state, { windowMode: true });
    controller.show(d);
    expect(key({ key: 'Escape' }).defaultPrevented).toBe(false);
    expect(controller.dialog).toBe(d);
  });

  test('Escape while it runs stops the run, not the window', () => {
    const d = controller.newDialog(state);
    d.running = true;
    controller.show(d);
    expect(key({ key: 'Escape' }).defaultPrevented).toBe(true);
    expect(api.cancelPromptImprovement).toHaveBeenCalledWith('s1');
    expect(controller.dialog).toBe(d);
  });

  test('a key after the dialog changed is not for it, and other keys are ignored', () => {
    const d = controller.newDialog(state);
    controller.show(d);
    expect(key({ key: 'a' }).defaultPrevented).toBe(false);
    expect(key({ key: 'Enter' }).defaultPrevented).toBe(false);
    expect(key({ key: 'Enter', ctrlKey: true, isComposing: true }).defaultPrevented).toBe(false);
    controller.dialog = null;
    expect(key({ key: 'Escape' }).defaultPrevented).toBe(false);
  });

  test('Ctrl or Cmd+Enter improves, then replaces or inserts, and does nothing while it runs', async () => {
    api.improvePrompt.mockResolvedValue({ ok: true, text: 'better', engine: 'codex', ms: 5 });
    const d = controller.newDialog(state);
    controller.show(d);
    expect(key({ key: 'Enter', metaKey: true }).defaultPrevented).toBe(true);
    await vi.waitFor(() => {
      expect(d.improved).toBe('better');
    });
    key({ key: 'Enter', ctrlKey: true });
    await vi.waitFor(() => {
      expect(host.apply).toHaveBeenCalledWith(expect.objectContaining({ how: 'replace', text: 'better' }));
    });

    const blocked = controller.newDialog({ ...state, improved: 'better' });
    controller.show(blocked);
    blocked.canReplace = false;
    host.apply.mockClear();
    host.replaceBlocker.mockReturnValue('no terminal');
    key({ key: 'Enter', ctrlKey: true });
    await vi.waitFor(() => {
      expect(host.apply).toHaveBeenCalledWith(expect.objectContaining({ how: 'insert' }));
    });

    const running = controller.newDialog(state);
    running.running = true;
    controller.show(running);
    api.improvePrompt.mockClear();
    key({ key: 'Enter', ctrlKey: true });
    expect(api.improvePrompt).not.toHaveBeenCalled();
  });

  test('showing a second dialog stops listening for the first one', () => {
    const first = controller.newDialog(state);
    controller.show(first);
    const second = controller.newDialog(state);
    controller.show(second);
    key({ key: 'Escape' });
    expect(host.closed).toHaveBeenCalledTimes(1);
    expect(host.closed).toHaveBeenCalledWith(second, true);
  });
});

describe('closing', () => {
  test('closing with nothing open does nothing', () => {
    controller.close();
    expect(host.closed).not.toHaveBeenCalled();
  });

  test('closing a run in progress cancels it, even when the cancel fails', async () => {
    api.cancelPromptImprovement.mockRejectedValueOnce(new Error('late'));
    const d = controller.newDialog(state);
    d.running = true;
    controller.show(d);
    controller.close({ focus: false });
    expect(api.cancelPromptImprovement).toHaveBeenCalledWith('s1');
    expect(host.closed).toHaveBeenCalledWith(d, false);
    await Promise.resolve();
  });

  test('a window of its own closes itself', () => {
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined);
    controller.show(controller.newDialog(state, { windowMode: true }));
    controller.close();
    expect(close).toHaveBeenCalledTimes(1);
    expect(host.closed).not.toHaveBeenCalled();
  });

  test('stopping a run that cannot be cancelled is not an error', async () => {
    api.cancelPromptImprovement.mockRejectedValueOnce(new Error('late'));
    controller.stop(controller.newDialog(state));
    await Promise.resolve();
    expect(api.cancelPromptImprovement).toHaveBeenCalledWith('s1');
  });
});

describe('improving', () => {
  const open = (extra: Partial<ImproverState> = {}): Dialog => {
    const d = controller.newDialog({ ...state, ...extra });
    controller.show(d);
    return d;
  };

  test('a check that fails without saying why leaves no error text', async () => {
    const d = open();
    vi.spyOn(ImproverModel, 'checkPrompt').mockReturnValueOnce({ ok: false });
    await controller.run(d);
    expect(d.error).toBeNull();
    expect(api.improvePrompt).not.toHaveBeenCalled();
  });

  test('a prompt that cannot be improved says why, without asking main', async () => {
    const d = open({ original: '   ' });
    await controller.run(d);
    expect(d.error).toEqual(expect.any(String));
    expect(d.error).not.toBe('');
    expect(api.improvePrompt).not.toHaveBeenCalled();
  });

  test('an improved prompt, with the engine and the time main says', async () => {
    api.improvePrompt.mockResolvedValue({ ok: true, text: 'better', engine: 'codex', ms: 40 });
    const d = open();
    await controller.run(d);
    expect(api.improvePrompt).toHaveBeenCalledWith('s1', 'make it faster', { mode: 'recent', runtime: 'claude' });
    expect(d).toMatchObject({ running: false, improved: 'better', engine: 'codex', ms: 40, error: null });
  });

  test('an answer with no text, engine or time keeps what the dialog had', async () => {
    api.improvePrompt.mockResolvedValue({ ok: true });
    const d = open({ engine: 'claude' });
    await controller.run(d);
    expect(d).toMatchObject({ improved: '', engine: 'claude', ms: 0 });
  });

  test('a refusal shows its error, or a general one; a cancel shows none', async () => {
    const d = open();
    api.improvePrompt.mockResolvedValueOnce({ ok: false, error: 'rate limit' });
    await controller.run(d);
    expect(d.error).toBe('rate limit');
    api.improvePrompt.mockResolvedValueOnce({ ok: false });
    await controller.run(d);
    expect(d.error).toBe('The prompt could not be improved.');
    api.improvePrompt.mockResolvedValueOnce(null);
    await controller.run(d);
    expect(d.error).toBe('The prompt could not be improved.');
    api.improvePrompt.mockResolvedValueOnce({ cancelled: true });
    await controller.run(d);
    expect(d.error).toBeNull();
    expect(d.running).toBe(false);
  });

  test('a call that fails shows the message of the failure, or the failure as text', async () => {
    const d = open();
    api.improvePrompt.mockRejectedValueOnce(new Error('offline'));
    await controller.run(d);
    expect(d.error).toBe('offline');
    api.improvePrompt.mockRejectedValueOnce('boom');
    await controller.run(d);
    expect(d.error).toBe('boom');
    api.improvePrompt.mockRejectedValueOnce(null);
    await controller.run(d);
    expect(d.error).toBe('null');
  });

  test('a run that ends after the dialog was closed changes nothing', async () => {
    const run = deferred<{ ok: boolean; text: string }>();
    api.improvePrompt.mockReturnValue(run.promise);
    const d = open();
    const running = controller.run(d);
    expect(d.running).toBe(true);
    await controller.run(d);
    expect(api.improvePrompt).toHaveBeenCalledTimes(1);
    controller.close();
    run.resolve({ ok: true, text: 'late' });
    await running;
    expect(d.improved).toBeNull();
  });

  test('a dialog that is not the open one does not run', async () => {
    open();
    await controller.run(controller.newDialog(state));
    expect(api.improvePrompt).not.toHaveBeenCalled();
  });

  test('again clears the result and runs again', async () => {
    api.improvePrompt.mockResolvedValue({ ok: true, text: 'second' });
    const d = open({ improved: 'first' });
    controller.again(d);
    expect(d.improved).toBeNull();
    await vi.waitFor(() => {
      expect(d.improved).toBe('second');
    });
  });
});

describe('a window of its own', () => {
  const open = (): Dialog => {
    const d = controller.newDialog({ ...state, improved: 'better' });
    controller.show(d);
    return d;
  };

  test('it takes what the dialog holds and the dialog closes without focusing the terminal', async () => {
    api.openPromptImproverWindow.mockResolvedValue({ ok: true });
    const d = open();
    await controller.openWindow(d);
    expect(api.openPromptImproverWindow).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 's1', improved: 'better', original: 'make it faster', mode: 'recent' }));
    expect(host.closed).toHaveBeenCalledWith(d, false);
  });

  test('a window that cannot open says why, or says so', async () => {
    const d = open();
    api.openPromptImproverWindow.mockResolvedValueOnce({ ok: false, error: 'too many windows' });
    await controller.openWindow(d);
    expect(d.error).toBe('too many windows');
    api.openPromptImproverWindow.mockResolvedValueOnce(null);
    await controller.openWindow(d);
    expect(d.error).toBe('The window could not open.');
    api.openPromptImproverWindow.mockRejectedValueOnce(new Error('gone'));
    await controller.openWindow(d);
    expect(d.error).toBe('gone');
    api.openPromptImproverWindow.mockRejectedValueOnce(null);
    await controller.openWindow(d);
    expect(d.error).toBe('The window could not open.');
    expect(controller.dialog).toBe(d);
  });

  test('a run in progress is not handed over', async () => {
    const d = open();
    d.running = true;
    await controller.openWindow(d);
    expect(api.openPromptImproverWindow).not.toHaveBeenCalled();
  });
});

describe('using the result', () => {
  const open = (improved: string | null = 'better'): Dialog => {
    const d = controller.newDialog({ ...state, improved });
    controller.show(d);
    return d;
  };

  test('nothing to use, nothing done', async () => {
    await controller.apply(open(null), 'copy');
    await controller.apply(open('  '), 'insert');
    expect(api.writeClipboard).not.toHaveBeenCalled();
    expect(host.apply).not.toHaveBeenCalled();
  });

  test('copy puts the text on the clipboard, and the button says so', async () => {
    const button = document.createElement('button');
    await controller.apply(open(' better '), 'copy', button);
    expect(api.writeClipboard).toHaveBeenCalledWith('better');
    expect(button.textContent).toBe('Copied');
    await controller.apply(open(), 'copy');
  });

  test('insert and replace ask the page, and the dialog closes when it is done', async () => {
    const d = open();
    await controller.apply(d, 'insert');
    expect(host.apply).toHaveBeenCalledWith({ sessionId: 's1', cli: 'claude', how: 'insert', readText: 'make it faster', readConfident: true, text: 'better' });
    expect(host.closed).toHaveBeenCalledWith(d, false);
  });

  test('a refusal of the page shows its error, or Not done; a failure shows its message', async () => {
    const d = open();
    host.apply.mockResolvedValueOnce({ ok: false, error: 'the terminal moved' });
    await controller.apply(d, 'replace');
    expect(d.error).toBe('the terminal moved');
    host.apply.mockResolvedValueOnce(null);
    await controller.apply(d, 'replace');
    expect(d.error).toBe('Not done.');
    host.apply.mockRejectedValueOnce(new Error('pty closed'));
    await controller.apply(d, 'replace');
    expect(d.error).toBe('pty closed');
    host.apply.mockRejectedValueOnce(null);
    await controller.apply(d, 'replace');
    expect(d.error).toBe('Not done.');
    expect(controller.dialog).toBe(d);
  });

  test('an answer after the dialog was closed changes nothing', async () => {
    const answer = deferred<{ ok: boolean; error?: string }>();
    host.apply.mockReturnValue(answer.promise);
    const d = open();
    const applying = controller.apply(d, 'insert');
    controller.close();
    answer.resolve({ ok: false, error: 'late' });
    await applying;
    expect(d.error).toBeNull();
  });
});
