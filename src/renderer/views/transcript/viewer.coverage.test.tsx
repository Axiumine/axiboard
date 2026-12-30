// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The message viewer (viewer.tsx) and its installation (install.ts): the find shortcut on each platform, the
// title a session gets, a second install of the page.
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const calls = vi.hoisted(() => ({ keys: [] as { id: string; handler: (event: KeyboardEvent) => void }[], active: [] as string[], shown: [] as string[] }));

vi.mock('../../app/keymap/keymap', () => ({
  registerKeys: (binding: { id: string; handler: (event: KeyboardEvent) => void }) => {
    calls.keys.push(binding);
  },
}));
vi.mock('../../app/shell/core', () => ({
  setActiveSession: (id: string) => {
    calls.active.push(id);
  },
}));
vi.mock('../plans/controller', () => ({ hideAllViewers: () => {} }));
vi.mock('../project-page/routing', () => ({
  onMessagesShown: (session: { sessionId: string }) => {
    calls.shown.push(session.sessionId);
  },
}));
vi.mock('../stopped-session/stopped-session', () => ({ hideStoppedSession: () => {} }));
vi.mock('../task-runner/task-runner', () => ({ leaveTaskLogView: () => {} }));

import { must, nth } from '../../../../testing/test-dom';
import { app } from '../../app/shell/state';
import { partly } from '../../../../testing/stand-in';
import { renderToolUse } from './entries';
import { installTranscript } from './install';
import { getJsonlSearch, onJsonlFindKey, openJsonlViewer, showJsonlViewer, viewerSeams } from './viewer';
import * as stoppedSessions from '../stopped-session/stopped-session';
import { setStoppedPanel } from '../stopped-session/stopped-seam';

setStoppedPanel(stoppedSessions);

const IDS = ['placeholder', 'terminal-area', 'jsonl-viewer', 'jsonl-viewer-title', 'jsonl-viewer-session-id', 'jsonl-viewer-body'];
const byId = (id: string): HTMLElement => must(document.getElementById(id));

let opened: string[];

/** The viewer's elements, shown (jsdom has no layout: the viewer's rects are made up). */
function buildPage(): void {
  for (const id of IDS) {
    const element = document.createElement('div');
    element.id = id;
    document.body.append(element);
  }
  byId('jsonl-viewer').getClientRects = () => partly<DOMRectList>({ length: 1 });
}

function pressF(init: KeyboardEventInit, target: EventTarget | null = byId('jsonl-viewer')): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true, ...init });
  Object.defineProperty(event, 'target', { value: target });
  onJsonlFindKey(event);
  return event;
}

const setPlatform = (platform: string): void => {
  Object.defineProperty(navigator, 'platform', { configurable: true, value: platform });
};

beforeEach(() => {
  opened = [];
  calls.keys.length = 0;
  calls.active.length = 0;
  calls.shown.length = 0;
  buildPage();
  viewerSeams.createSearch = () => ({
    open: () => {
      opened.push('open');
    },
    close: () => {},
    refresh: () => {},
  });
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  viewerSeams.createSearch = null;
  installTranscript();
});

describe('the find shortcut', () => {
  test('is Cmd+F on a Mac and opens a search made once', () => {
    setPlatform('MacIntel');
    installTranscript();
    expect(pressF({ ctrlKey: true }).defaultPrevented).toBe(false);
    expect(pressF({ metaKey: true }).defaultPrevented).toBe(true);
    pressF({ metaKey: true });
    expect(opened).toEqual(['open', 'open']);
    expect(getJsonlSearch()).not.toBeNull();
  });

  test('is Ctrl+F elsewhere, and only plain F while the viewer shows', () => {
    setPlatform('Linux x86_64');
    installTranscript();
    expect(pressF({ metaKey: true }).defaultPrevented).toBe(false);
    expect(pressF({ ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(false);
    expect(pressF({ ctrlKey: true, altKey: true }).defaultPrevented).toBe(false);
    expect(pressF({ ctrlKey: true, key: 'g' }).defaultPrevented).toBe(false);
    expect(pressF({ ctrlKey: true, key: 'F' }).defaultPrevented).toBe(true);
    byId('jsonl-viewer').getClientRects = () => partly<DOMRectList>({ length: 0 });
    expect(pressF({ ctrlKey: true }).defaultPrevented).toBe(false);
    expect(opened).toEqual(['open']);
  });

  test('leaves the find of an editor beside the messages alone, but not inside the viewer', () => {
    setPlatform('Linux x86_64');
    installTranscript();
    const editor = document.createElement('div');
    editor.className = 'cm-editor';
    document.body.append(editor);
    expect(pressF({ ctrlKey: true }, editor).defaultPrevented).toBe(false);
    const inside = document.createElement('div');
    inside.className = 'cm-editor';
    byId('jsonl-viewer').append(inside);
    expect(pressF({ ctrlKey: true }, inside).defaultPrevented).toBe(true);
    const plain = document.createElement('p');
    document.body.append(plain);
    expect(pressF({ ctrlKey: true }, plain).defaultPrevented).toBe(true);
    expect(pressF({ ctrlKey: true }, document).defaultPrevented).toBe(true);
    expect(pressF({ ctrlKey: true }, null).defaultPrevented).toBe(true);
  });
});

test('a Read range written as text goes one after the other', () => {
  const view = renderToolUse({ type: 'tool_use', name: 'Read', input: { file_path: '/d.ts', offset: '10', limit: '5' } });
  expect(view.summary).toBe('<code>/d.ts:10-105</code>');
});

describe('installTranscript', () => {
  test('binds the find shortcut once per document and starts clean each time', async () => {
    setPlatform('Linux x86_64');
    vi.resetModules();
    const fresh = await import('./install');
    const freshViewer = await import('./viewer');
    fresh.installTranscript();
    expect(calls.keys.map((binding) => binding.id)).toEqual(['transcript-find']);
    freshViewer.viewerSeams.createSearch = () => ({ open: () => {}, close: () => {}, refresh: () => {} });
    nth(calls.keys, 0).handler(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, cancelable: true }));
    expect(freshViewer.getJsonlSearch()).not.toBeNull();
    fresh.installTranscript();
    expect(calls.keys).toHaveLength(1);
    expect(freshViewer.getJsonlSearch()).toBeNull();
  });
});

describe('opening the viewer', () => {
  test.each([
    [{ sessionId: 's1', name: 'Named', aiTitle: 'Ai', summary: 'Sum' }, 'Named'],
    [{ sessionId: 's2', aiTitle: 'Ai', summary: 'Sum' }, 'Ai'],
    [{ sessionId: 's3', summary: 'Sum' }, 'Sum'],
    [{ sessionId: 's4' }, 's4'],
  ])('titles %j as %s', (session, title) => {
    const request = openJsonlViewer(session);
    expect(byId('jsonl-viewer-title').textContent).toBe(title);
    expect(byId('jsonl-viewer-session-id').textContent).toBe(session.sessionId);
    expect(byId('jsonl-viewer').style.display).toBe('flex');
    expect(request).toBeGreaterThan(0);
    expect(calls.active.at(-1)).toBe(session.sessionId);
    expect(calls.shown.at(-1)).toBe(session.sessionId);
  });
});

describe('a conversation opened at one of its calls', () => {
  const entries = ['a', 'b'].map((id) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command: `echo ${id}` } }] } }));
  const before = window.api;
  const shown: string[] = [];

  beforeEach(() => {
    shown.length = 0;
    app.activeSessionId = 's1';
    Object.assign(window, { api: { readSessionJsonl: () => Promise.resolve({ entries }) } });
    Element.prototype.scrollIntoView = function (this: Element) {
      shown.push(this.textContent);
    };
    Object.defineProperty(byId('jsonl-viewer-body'), 'scrollHeight', { configurable: true, value: 900 });
  });
  afterEach(() => {
    Object.assign(window, { api: before });
    app.activeSessionId = null;
  });

  test('brings the call into view and marks it', async () => {
    await showJsonlViewer({ sessionId: 's1' }, { id: 'a', at: '' });
    const marked = [...document.querySelectorAll('.jsonl-tool-found')];
    expect(marked.map((one) => one.textContent)).toEqual(shown);
    expect(shown[0]).toContain('echo a');
    expect(byId('jsonl-viewer-body').scrollTop).toBe(0);
  });

  test('keeps the call in view as the pictures load, until the user scrolls or opens another conversation', async () => {
    const body = byId('jsonl-viewer-body');
    const load = (): void => {
      must(body.firstElementChild).dispatchEvent(new Event('load'));
    };
    await showJsonlViewer({ sessionId: 's1' }, { id: 'a', at: '' });
    load();
    expect(shown).toHaveLength(2);
    body.dispatchEvent(new Event('wheel'));
    load();
    expect(shown).toHaveLength(2);
    await showJsonlViewer({ sessionId: 's1' }, { id: 'b', at: '' });
    expect(shown).toHaveLength(3);
    await showJsonlViewer({ sessionId: 's1' });
    load();
    expect(shown).toHaveLength(3);
  });

  test('shows its end when it has no such call, or none is asked for', async () => {
    for (const wanted of [{ id: 'gone', at: '' }, undefined]) {
      byId('jsonl-viewer-body').scrollTop = 0;
      await showJsonlViewer({ sessionId: 's1' }, wanted);
      expect(document.querySelector('.jsonl-tool-found')).toBeNull();
      expect(byId('jsonl-viewer-body').scrollTop).toBe(900);
    }
    expect(shown).toEqual([]);
  });
});
