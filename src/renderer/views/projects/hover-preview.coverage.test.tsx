// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hover-preview.ts, the cases the golden scenarios of the helpers do not reach: a row of a document with no window, an answer that comes
// late (after the pointer left), and an answer that is an error.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { first } from '../../../../testing/must';
import { createHoverPreview } from './hover-preview';
import type { HelpersEnv } from './env';
import type { PSession } from './types';
import { partly, unchecked } from '../../../../testing/stand-in';

const api = { getSessionLastMessage: vi.fn() };
const win = unchecked<{ api: typeof api }>(window);
const session = partly<PSession>({ sessionId: 's1' });
const env = partly<HelpersEnv>({ sessionBusyState: new Map<string, boolean>(), sessionEventTime: () => 7, sidebarBridge: undefined, renderJsonlText: undefined });
let row: HTMLElement;

const flush = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

beforeEach(() => {
  vi.clearAllMocks();
  document.body.replaceChildren();
  win.api = api;
  row = document.createElement('div');
  row.dataset.sessionId = 's1';
  document.body.append(row);
  vi.spyOn(row, 'matches').mockReturnValue(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('positionSessionHoverPreview', () => {
  test('uses the window of the page for a row of a document that has none', () => {
    const preview = createHoverPreview(env);
    const detached = document.implementation.createHTMLDocument('').createElement('div');
    expect(detached.ownerDocument.defaultView).toBeNull();
    preview.positionSessionHoverPreview(detached);
    const box = first(document.body, '.session-turn-preview');
    expect(box.style.width).toBe('360px');
    expect(box.style.left).toBe('12px');
    expect(box.style.top).toBe('12px');
  });
});

describe('showSessionHoverPreview', () => {
  test('an answer that comes after the pointer left is dropped, and asked for again the next time', async () => {
    const preview = createHoverPreview(env);
    const late: { answer: (value: unknown) => void } = { answer: () => undefined };
    api.getSessionLastMessage.mockReturnValueOnce(
      new Promise((resolve) => {
        late.answer = resolve;
      }),
    );
    const shown = preview.showSessionHoverPreview(row, session);
    preview.hideSessionHoverPreview();
    late.answer({ text: 'late words' });
    await shown;
    expect(document.querySelector('.session-turn-preview.visible')).toBeNull();
    api.getSessionLastMessage.mockResolvedValue({ text: 'words' });
    await preview.showSessionHoverPreview(row, session);
    expect(api.getSessionLastMessage).toHaveBeenCalledTimes(2);
    expect(first(document.body, '.session-turn-preview').classList.contains('visible')).toBe(true);
  });

  test('an answer that is an error shows nothing and is not kept', async () => {
    const preview = createHoverPreview(env);
    api.getSessionLastMessage.mockResolvedValue({ error: 'no transcript' });
    await preview.showSessionHoverPreview(row, session);
    await preview.showSessionHoverPreview(row, session);
    expect(api.getSessionLastMessage).toHaveBeenCalledTimes(2);
    expect(document.querySelector('.session-turn-preview')).toBeNull();
  });

  test('an answer with no text, or a call that throws, shows nothing', async () => {
    const preview = createHoverPreview(env);
    api.getSessionLastMessage.mockResolvedValue(null);
    await preview.showSessionHoverPreview(row, session);
    api.getSessionLastMessage.mockRejectedValue(new Error('offline'));
    await preview.showSessionHoverPreview(row, { sessionId: 's2' });
    await flush();
    expect(document.querySelector('.session-turn-preview.visible')).toBeNull();
  });
});
