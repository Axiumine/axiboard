// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page's errors in the log (report-error.ts): what an entry says, that a page with no log channel or a channel
// that throws still survives, and the two window listeners that report what nothing caught.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { dropApi, setApi } from '../../../testing/apptest-window';
import { installErrorReports, reportError } from './report-error';

let sent: unknown[];
let consoleError: MockInstance<typeof console.error>;

beforeEach(() => {
  sent = [];
  setApi({ reportPageError: (entry) => { sent.push(entry); } });
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  dropApi();
  vi.restoreAllMocks();
});

describe('reportError', () => {
  test('sends the kind, the place, the message and the stack of an error, and shows it in the console', () => {
    const error = new Error('x is not a function');
    reportError('render', error, 'Panel < Row');
    expect(sent).toEqual([{ kind: 'render', where: 'Panel < Row', message: 'x is not a function', stack: error.stack }]);
    expect(consoleError).toHaveBeenCalledWith('[page] render (Panel < Row)', error);
  });

  test('what is thrown that is not an error is sent as its text, and an error with no message by its name', () => {
    reportError('promise', 'refused');
    reportError('promise', { code: 7 });
    reportError('step', new Error(''));
    expect(sent).toEqual([
      { kind: 'promise', where: '', message: 'refused', stack: undefined },
      { kind: 'promise', where: '', message: '[object Object]', stack: undefined },
      expect.objectContaining({ kind: 'step', message: 'Error' }),
    ]);
    expect(consoleError).toHaveBeenCalledWith('[page] promise', 'refused');
  });

  test('a page with no log channel, or one that throws, still gets to the console and goes on', () => {
    dropApi();
    expect(() => reportError('script', new Error('a'))).not.toThrow();
    setApi({});
    expect(() => reportError('script', new Error('b'))).not.toThrow();
    setApi({ reportPageError: () => { throw new Error('channel closed'); } });
    expect(() => reportError('script', new Error('c'))).not.toThrow();
    expect(consoleError).toHaveBeenCalledWith('[page] the error could not be sent to the log', expect.objectContaining({ message: 'channel closed' }));
  });
});

describe('installErrorReports', () => {
  test('reports a script error with its file, line and column, and a rejection nobody handled; once however often it is installed', () => {
    const add = vi.spyOn(window, 'addEventListener');
    installErrorReports();
    installErrorReports();
    expect(add.mock.calls.map(([type]) => type)).toEqual(['error', 'unhandledrejection']);

    const error = new Error('boom');
    window.dispatchEvent(new ErrorEvent('error', { message: 'boom', error, filename: 'file:///app/out/renderer/islands-index.js', lineno: 12, colno: 5 }));
    window.dispatchEvent(new ErrorEvent('error', { message: 'plain text', filename: '', lineno: 0, colno: 0 }));
    const rejection = new Event('unhandledrejection');
    Object.defineProperty(rejection, 'reason', { value: new Error('nobody caught it') });
    window.dispatchEvent(rejection);
    expect(sent).toEqual([
      expect.objectContaining({ kind: 'script', where: 'islands-index.js:12:5', message: 'boom' }),
      { kind: 'script', where: '', message: 'plain text', stack: undefined },
      expect.objectContaining({ kind: 'promise', message: 'nobody caught it' }),
    ]);
  });

  test('a window with no events is left alone, and is not counted as installed', async () => {
    vi.resetModules();
    const fresh = await import('./report-error');
    const real = window.addEventListener;
    Object.defineProperty(window, 'addEventListener', { configurable: true, value: undefined });
    expect(() => fresh.installErrorReports()).not.toThrow();
    Object.defineProperty(window, 'addEventListener', { configurable: true, value: real });
    const add = vi.spyOn(window, 'addEventListener');
    fresh.installErrorReports();
    expect(add).toHaveBeenCalledTimes(2);
  });

  test('a ResizeObserver that defers a change is not an error', () => {
    installErrorReports();
    window.dispatchEvent(new ErrorEvent('error', { message: 'ResizeObserver loop completed with undelivered notifications.' }));
    expect(sent).toEqual([]);
  });
});
