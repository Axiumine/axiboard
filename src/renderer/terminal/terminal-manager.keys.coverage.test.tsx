// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminal manager's keys and fitting: what the key handler lets xterm do with Enter, Space, Ctrl+C and V, the shortcuts
// that belong to the page, an input method's composition, and the OSC 52 clipboard payload. xterm is a fake.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { apiCalls, FakeTerminal, installTerminalWorld, removeTerminalWorld, xtermOf } from '../../../testing/terminal-world';
import { asked, askedOf, resetNeighbours, state } from '../../../testing/terminal-neighbours';
import { need } from '../../../testing/need-value';

vi.mock('../views/grid/grid-view', async () => (await import('../../../testing/terminal-neighbours')).gridView());
vi.mock('../app/shell/core', async () => (await import('../../../testing/terminal-neighbours')).core());
vi.mock('../app/shell/activity', async () => (await import('../../../testing/terminal-neighbours')).activity());
vi.mock('../views/plans/controller', async () => (await import('../../../testing/terminal-neighbours')).plans());
vi.mock('../app/shell/open-session', async () => (await import('../../../testing/terminal-neighbours')).openSession());
vi.mock('../app/shell/running', async () => (await import('../../../testing/terminal-neighbours')).running());
vi.mock('../views/genui/open', async () => (await import('../../../testing/terminal-neighbours')).genui());
vi.mock('../views/files/file-panel', async () => (await import('../../../testing/terminal-neighbours')).filePanel());
vi.mock('../views/session-window/session-window', async () => (await import('../../../testing/terminal-neighbours')).sessionWindow());
vi.mock('../views/task-runner/task-runner', async () => (await import('../../../testing/terminal-neighbours')).taskRunner());
vi.mock('../views/tiles/tile-view', async () => (await import('../../../testing/terminal-neighbours')).tiles());
vi.mock('../views/project-page/routing', async () => (await import('../../../testing/terminal-neighbours')).routing());
vi.mock('../app/nav/note-screen', async () => (await import('../../../testing/terminal-neighbours')).navBack());
vi.mock('../views/commands/CommandPalette', async () => (await import('../../../testing/terminal-neighbours')).palette());
vi.mock('../views/prompt-improver/PromptImproverMain', async () => (await import('../../../testing/terminal-neighbours')).improver());
vi.mock('../views/projects/helpers-island', async () => (await import('../../../testing/terminal-neighbours')).helpers());

import { app } from '../app/shell/state';
import * as platform from './platform';
import { decodeOsc52Payload, fitAndScroll, isAtBottom, isImeComposing, safeFit, setupTerminalKeyBindings, shouldSendSpaceDirectly } from './terminal-manager';
import type { TerminalEntry } from './terminal-manager';
import type { IBuffer, IBufferNamespace, Terminal } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import { partly } from '../../../testing/stand-in';
import { wireTerminal } from '../app/wire/terminal';

wireTerminal();

let terminal: FakeTerminal;
let container: HTMLElement;
let finds: number;

/** The key handler of a terminal set up for `platformName`, as the manager makes it. */
function setup(
  platformName: string,
  options: { onFind?: () => void } | undefined = {
    onFind: () => {
      finds += 1;
    },
  },
) {
  vi.resetModules();
  installTerminalWorld({ platform: platformName });
  resetNeighbours();
  terminal = new FakeTerminal();
  container = document.createElement('div');
  container.innerHTML = '<textarea class="xterm-helper-textarea"></textarea>';
  setupTerminalKeyBindings(xtermOf(terminal), container, () => 's1', options);
}

beforeEach(() => {
  finds = 0;
  app.gridViewActive = false;
});
afterEach(() => {
  removeTerminalWorld();
  vi.restoreAllMocks();
});

/** Presses Enter on the helper textarea: true when its newline was stopped. */
function pressEnter(area: Element, init: KeyboardEventInit): boolean {
  const e = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, bubbles: true, ...init });
  area.dispatchEvent(e);
  return e.defaultPrevented;
}

describe('what an input method owns', () => {
  test("a composing key, or keyCode 229, is the input method's", () => {
    expect(isImeComposing({ isComposing: true })).toBe(true);
    expect(isImeComposing({ keyCode: 229 })).toBe(true);
    expect(isImeComposing({ keyCode: 13 })).toBe(false);
    expect(isImeComposing({})).toBe(false);
  });

  test('Space goes straight to the PTY only when it is a plain Space outside a composition', () => {
    expect(shouldSendSpaceDirectly({ key: ' ' })).toBe(true);
    for (const modifier of ['ctrlKey', 'altKey', 'metaKey', 'shiftKey', 'isComposing'] as const) expect(shouldSendSpaceDirectly({ key: ' ', [modifier]: true })).toBe(false);
    expect(shouldSendSpaceDirectly({ key: ' ', keyCode: 229 })).toBe(false);
    expect(shouldSendSpaceDirectly({ key: 'a' })).toBe(false);
  });
});

describe('decodeOsc52Payload', () => {
  test('decodes the text after the selection, with or without it', () => {
    expect(decodeOsc52Payload('c;aGVsbG8=')).toBe('hello');
    expect(decodeOsc52Payload('aGVsbG8=')).toBe('hello');
    expect(decodeOsc52Payload('c;w6g=')).toBe('è');
  });

  test('has nothing to write for an empty payload or a read-back query, and throws on bad base64', () => {
    expect(decodeOsc52Payload('c;')).toBeNull();
    expect(decodeOsc52Payload('')).toBeNull();
    expect(decodeOsc52Payload('c;?')).toBeNull();
    expect(() => decodeOsc52Payload('c;***')).toThrow();
  });
});

describe('fitting', () => {
  const entryOf = (fit: Partial<FitAddon>, connected = true) => {
    const resizes: unknown[][] = [];
    const scrolls: string[] = [];
    const t = { buffer: { active: { viewportY: 5, baseY: 5 } }, resize: (...a: unknown[]) => resizes.push(a), scrollToBottom: () => scrolls.push('bottom') };
    const element = document.createElement('div');
    if (connected) document.body.appendChild(element);
    const terminal = partly<Terminal>({ buffer: partly<IBufferNamespace>({ active: partly<IBuffer>(t.buffer.active) }), resize: t.resize, scrollToBottom: t.scrollToBottom });
    const entry = partly<TerminalEntry>({ terminal, element, fitAddon: partly<FitAddon>(fit) });
    return { entry, resizes, scrolls, t };
  };

  test('isAtBottom compares the viewport with the base', () => {
    expect(isAtBottom({ buffer: { active: { viewportY: 3, baseY: 3 } } })).toBe(true);
    expect(isAtBottom({ buffer: { active: { viewportY: 4, baseY: 3 } } })).toBe(true);
    expect(isAtBottom({ buffer: { active: { viewportY: 2, baseY: 3 } } })).toBe(false);
  });

  test('safeFit resizes to the proposed size when it has more than one row, else asks the add-on to fit', () => {
    const fits: string[] = [];
    const wide = entryOf({ proposeDimensions: () => ({ cols: 90, rows: 20 }), fit: () => fits.push('fit') });
    safeFit(wide.entry);
    expect(wide.resizes).toEqual([[90, 20]]);
    const one = entryOf({ proposeDimensions: () => ({ cols: 90, rows: 1 }), fit: () => fits.push('fit') });
    safeFit(one.entry);
    const none = entryOf({ proposeDimensions: () => undefined, fit: () => fits.push('fit') });
    safeFit(none.entry);
    expect(fits).toEqual(['fit', 'fit']);
    expect(one.resizes).toEqual([]);
  });

  test('fitAndScroll fits in the next frame, scrolls down when it was at the bottom, and skips a closed session', () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
      frames.push(fn);
      return frames.length;
    });
    const fit = { proposeDimensions: () => ({ cols: 80, rows: 24 }), fit: () => {} };
    const open = entryOf(fit);
    fitAndScroll(open.entry);
    expect(open.resizes).toEqual([]);
    frames.splice(0).forEach((fn) => fn(0));
    expect(open.resizes).toEqual([[80, 24]]);
    expect(open.scrolls).toEqual(['bottom']);
    const away = entryOf(fit);
    away.t.buffer.active.viewportY = 1;
    fitAndScroll(away.entry);
    frames.splice(0).forEach((fn) => fn(0));
    expect(away.scrolls).toEqual([]);
    const gone = entryOf(fit, false);
    fitAndScroll(gone.entry);
    frames.splice(0).forEach((fn) => fn(0));
    expect(gone.resizes).toEqual([]);
    const broken = entryOf({
      proposeDimensions: () => {
        throw new Error('no renderer');
      },
      fit: () => {},
    });
    fitAndScroll(broken.entry);
    expect(() => frames.splice(0).forEach((fn) => fn(0))).not.toThrow();
  });
});

describe('the key handler on Linux', () => {
  beforeEach(() => setup('linux'));

  test('Ctrl+F opens the find bar on keydown only, and is never typed', () => {
    expect(terminal.key({ key: 'f', ctrlKey: true })).toMatchObject({ result: false });
    expect(finds).toBe(1);
    expect(terminal.key({ key: 'f', ctrlKey: true, type: 'keyup' })).toMatchObject({ result: false });
    expect(finds).toBe(1);
    expect(terminal.key({ key: 'f', ctrlKey: true, shiftKey: true }).result).toBe(true);
    expect(terminal.key({ key: 'f', ctrlKey: true, altKey: true }).result).toBe(true);
    expect(terminal.key({ key: 'f', metaKey: true }).result).toBe(true);
  });

  test('Ctrl+F with no find bar to open is still not typed', () => {
    setup('linux', {});
    expect(terminal.key({ key: 'f', ctrlKey: true }).result).toBe(false);
  });

  test('the Commands palette and the prompt improver keep their keys', () => {
    state.commandPaletteKey = true;
    expect(terminal.key({ key: 'k', ctrlKey: true, shiftKey: true }).result).toBe(false);
    state.commandPaletteKey = false;
    state.improverKey = true;
    expect(terminal.key({ key: 'p', ctrlKey: true, shiftKey: true }).result).toBe(false);
  });

  test("Ctrl+Shift+G toggles the grid on keydown, and tells the page's listeners", () => {
    expect(terminal.key({ key: 'g', ctrlKey: true, shiftKey: true })).toEqual({ result: false, prevented: false, handled: true });
    expect(askedOf('toggleGridView')).toHaveLength(1);
    expect(terminal.key({ key: 'g', ctrlKey: true, shiftKey: true, type: 'keyup' })).toMatchObject({ result: false, handled: false });
    expect(askedOf('toggleGridView')).toHaveLength(1);
    expect(terminal.key({ key: 'g', ctrlKey: true, shiftKey: true, altKey: true }).result).toBe(true);
  });

  test("Ctrl+Arrow keeps xterm's word jump, except in the grid where the cards use it", () => {
    state.lineJump = true;
    expect(terminal.key({ key: 'ArrowLeft', ctrlKey: true })).toMatchObject({ result: true, handled: true });
    app.gridViewActive = true;
    expect(terminal.key({ key: 'ArrowLeft', ctrlKey: true })).toMatchObject({ result: true, handled: false });
    expect(apiCalls('sendInput')).toEqual([]);
  });

  test("a session navigation key is the page's, on keydown", () => {
    state.sessionNav = true;
    expect(terminal.key({ key: 'ArrowUp' })).toMatchObject({ result: false, handled: true });
    expect(askedOf('handleSessionNavKey')).toHaveLength(1);
    expect(terminal.key({ key: 'ArrowUp', type: 'keyup' })).toMatchObject({ result: false, handled: false });
    expect(askedOf('handleSessionNavKey')).toHaveLength(1);
  });

  test('Shift+Enter and Ctrl+Enter send a newline, the kitty way, on keydown only', () => {
    expect(terminal.key({ key: 'Enter', shiftKey: true }).result).toBe(false);
    expect(terminal.key({ key: 'Enter', ctrlKey: true }).result).toBe(false);
    expect(terminal.key({ key: 'Enter', shiftKey: true, type: 'keyup' }).result).toBe(false);
    expect(terminal.key({ key: 'Enter', ctrlKey: true, type: 'keyup' }).result).toBe(false);
    expect(apiCalls('sendInput')).toEqual([
      ['s1', '\x1b[13;2u'],
      ['s1', '\x1b[13;2u'],
    ]);
    expect(terminal.key({ key: 'Enter' }).result).toBe(true);
    expect(terminal.key({ key: 'Enter', shiftKey: true, altKey: true }).result).toBe(true);
    expect(terminal.key({ key: 'Enter', ctrlKey: true, shiftKey: true }).result).toBe(true);
  });

  test('Ctrl+V is left to the paste of the edit menu', () => {
    expect(terminal.key({ key: 'v', ctrlKey: true }).result).toBe(false);
  });

  test('Ctrl+Shift+V is left to the paste too, and Ctrl+Shift+C copies a selection and never interrupts', () => {
    expect(terminal.key({ key: 'V', ctrlKey: true, shiftKey: true }).result).toBe(false);
    terminal.selection = 'picked';
    expect(terminal.key({ key: 'C', ctrlKey: true, shiftKey: true }).result).toBe(false);
    expect(terminal.key({ key: 'C', ctrlKey: true, shiftKey: true, type: 'keyup' }).result).toBe(false);
    expect(apiCalls('writeClipboard')).toEqual([['picked']]);
    terminal.selection = '';
    expect(terminal.key({ key: 'C', ctrlKey: true, shiftKey: true }).result).toBe(false);
    expect(apiCalls('writeClipboard')).toEqual([['picked']]);
    expect(terminal.key({ key: 'X', ctrlKey: true, shiftKey: true }).result).toBe(true);
  });

  test('Ctrl+C copies a selection and sends no interrupt; without one it falls through to xterm', () => {
    terminal.selection = 'picked';
    expect(terminal.key({ key: 'c', ctrlKey: true }).result).toBe(false);
    expect(terminal.key({ key: 'c', ctrlKey: true, type: 'keyup' }).result).toBe(false);
    expect(apiCalls('writeClipboard')).toEqual([['picked']]);
    terminal.selection = '';
    expect(terminal.key({ key: 'c', ctrlKey: true }).result).toBe(true);
  });

  test('a plain Space is sent at once on keydown, repeats included, and never during a composition', () => {
    expect(terminal.key({ key: ' ' })).toMatchObject({ result: false, prevented: true });
    expect(terminal.key({ key: ' ', type: 'keyup' })).toMatchObject({ result: false, prevented: false });
    expect(apiCalls('sendInput')).toEqual([['s1', ' ']]);
    expect(terminal.key({ key: ' ', isComposing: true }).result).toBe(true);
    expect(terminal.key({ key: 'a' }).result).toBe(true);
  });

  test('the helper textarea does not insert a newline for Shift+Enter or Ctrl+Enter', () => {
    const area = need(container.querySelector('textarea'), 'textarea');
    const press = (init: KeyboardEventInit) => pressEnter(area, init);
    expect(press({ shiftKey: true })).toBe(true);
    expect(press({ ctrlKey: true })).toBe(true);
    expect(press({})).toBe(false);
    expect(press({ shiftKey: true, altKey: true })).toBe(false);
    expect(press({ shiftKey: true, metaKey: true })).toBe(false);
  });
});

describe('the key handler on the Mac', () => {
  beforeEach(() => {
    setup('darwin');
    vi.spyOn(platform, 'isMac').mockReturnValue(true);
  });

  test('Cmd+F opens the find bar, and Ctrl+F does not', () => {
    expect(terminal.key({ key: 'f', metaKey: true }).result).toBe(false);
    expect(finds).toBe(1);
    expect(terminal.key({ key: 'f', ctrlKey: true }).result).toBe(true);
  });

  test('Cmd+Left and Cmd+Right go to the start and the end of the line, on keydown only', () => {
    state.lineJump = true;
    expect(terminal.key({ key: 'ArrowLeft', metaKey: true })).toMatchObject({ result: false, handled: true });
    expect(terminal.key({ key: 'ArrowRight', metaKey: true }).result).toBe(false);
    expect(terminal.key({ key: 'ArrowRight', metaKey: true, type: 'keyup' }).result).toBe(false);
    expect(apiCalls('sendInput')).toEqual([
      ['s1', '\x01'],
      ['s1', '\x05'],
    ]);
  });

  test('Cmd+Shift+G toggles the grid, and Ctrl+Enter is not a newline here', () => {
    expect(terminal.key({ key: 'g', metaKey: true, shiftKey: true }).result).toBe(false);
    expect(askedOf('toggleGridView')).toHaveLength(1);
    expect(terminal.key({ key: 'Enter', ctrlKey: true }).result).toBe(true);
    expect(terminal.key({ key: 'v', ctrlKey: true }).result).toBe(true);
    terminal.selection = 'x';
    expect(terminal.key({ key: 'c', ctrlKey: true }).result).toBe(true);
    expect(asked.length).toBeGreaterThan(0);
  });

  test('the helper textarea still stops the newline of Shift+Enter, and not of Ctrl+Enter', () => {
    const area = need(container.querySelector('textarea'), 'textarea');
    const press = (init: KeyboardEventInit) => pressEnter(area, init);
    expect(press({ shiftKey: true })).toBe(true);
    expect(press({ ctrlKey: true })).toBe(false);
  });
});

describe('a container with no helper textarea', () => {
  test('sets up the key handler all the same', () => {
    setup('linux');
    const bare = document.createElement('div');
    const other = new FakeTerminal();
    expect(() => setupTerminalKeyBindings(xtermOf(other), bare, () => 's2')).not.toThrow();
    expect(other.keyHandler).not.toBeNull();
  });
});
