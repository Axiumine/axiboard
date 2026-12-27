// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the main window's improver reads and does (PromptImproverMain.tsx): the prompt in a session's terminal, how a session
// is named, and typing the improved prompt into it, with each reason it cannot.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { wrapShowSession } from '../../terminal/terminal-manager';
import { app, openSessions, sessionMap } from '../../app/shell/state';
import { applyToSession, paletteCalls, readSessionPrompt, sessionLabel } from './PromptImproverMain';
import type { TerminalEntry } from '../../terminal/terminal-manager';
import { partly, unchecked } from '../../../../testing/stand-in';

const RULE = '─'.repeat(100);

/** An xterm stand-in whose screen is `lines` (plain text), as rowsFromXterm reads it. */
function terminal(lines: string[]): TerminalEntry['terminal'] {
  const cell = (ch: string) => ({ getWidth: () => 1, getChars: () => ch, isDim: () => 0, isBold: () => 0, isInverse: () => 0, isFgDefault: () => true, getFgColor: () => 0 });
  return unchecked<TerminalEntry['terminal']>({
    cols: 100,
    rows: lines.length,
    focus: vi.fn(),
    buffer: {
      active: {
        baseY: 0,
        getLine: (y: number) => {
          const text = lines.at(y);
          if (text === undefined) return undefined;
          const chars = Array.from(text);
          return { length: chars.length, getCell: (x: number) => cell(chars[x] ?? ' ') };
        },
      },
    },
  });
}

const claudeScreen = (prompt: string): string[] => ['  Some answer', '', RULE, `❯ ${prompt}`, RULE, '  Model: Opus'];
const sendInput = vi.fn<(id: string, text: string) => void>();
const saved = { show: paletteCalls.showSession, target: paletteCalls.commandCatalogTarget, state: paletteCalls.commandCatalogState, focus: paletteCalls.focusCommandTerminal };
let state: string;
const shown: string[] = [];
const focused: string[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  state = 'idle';
  shown.length = 0;
  focused.length = 0;
  app.activeSessionId = 's1';
  app.activePtyIds = new Set(['s1', 's2']);
  openSessions.clear();
  sessionMap().clear();
  paletteCalls.showSession = (id) => {
    shown.push(id);
  };
  paletteCalls.commandCatalogState = () => state;
  paletteCalls.focusCommandTerminal = (id) => {
    focused.push(id);
  };
  window.api = partly<typeof window.api>({ sendInput, platform: 'linux' });
});

afterEach(() => {
  Object.assign(paletteCalls, { showSession: saved.show, commandCatalogTarget: saved.target, commandCatalogState: saved.state, focusCommandTerminal: saved.focus });
  openSessions.clear();
  sessionMap().clear();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('the palette seams', () => {
  test("showing a session goes through the terminal manager's chain", () => {
    const seen = vi.fn();
    wrapShowSession(() => seen);
    saved.show('s9');
    expect(seen).toHaveBeenCalledWith('s9');
  });
});

describe('the prompt read from a terminal', () => {
  test('no entry or no terminal: the terminal is not open', () => {
    expect(readSessionPrompt(null, 'claude')).toEqual({ text: '', confident: false, reason: 'The terminal is not open.' });
    expect(readSessionPrompt({ session: { sessionId: 's1' } }, 'claude').reason).toBe('The terminal is not open.');
  });

  test('a session in a window of its own is not read', () => {
    const result = readSessionPrompt({ terminal: terminal([]), shadow: true }, 'claude');
    expect(result.confident).toBe(false);
    expect(result.reason).toContain('window of its own');
  });

  test('the box of the CLI, read from the screen', () => {
    expect(readSessionPrompt({ terminal: terminal(claudeScreen('make it faster')) }, 'claude')).toMatchObject({ text: 'make it faster', confident: true });
    expect(readSessionPrompt({ terminal: terminal(['$ ls']) }, 'claude').confident).toBe(false);
    expect(readSessionPrompt({ terminal: terminal(claudeScreen('x')) }, 'unknown-cli').reason).toBe('The input box was not found.');
  });
});

describe('how a session is named', () => {
  test('its name, then its title, then its summary, else New session', () => {
    expect(sessionLabel({ name: 'Fix it', aiTitle: 'A', summary: 'S' }).title).toBe('Fix it');
    expect(sessionLabel({ aiTitle: 'A', summary: 'S' }).title).toBe('A');
    expect(sessionLabel({ summary: 'S' }).title).toBe('S');
    expect(sessionLabel({}).title).toBe('New session');
    expect(sessionLabel(null)).toEqual({ title: 'New session', folder: '' });
  });

  test('a name that is nothing once cleaned is shown as it is', () => {
    expect(sessionLabel({ name: ' ' }).title).toBe(' ');
  });

  test('the folder is the last two parts of the project path, with either slash', () => {
    expect(sessionLabel({ projectPath: '/home/user/demo-shop' }).folder).toBe('user/demo-shop');
    expect(sessionLabel({ projectPath: 'C:\\work\\shop' }).folder).toBe('work/shop');
    expect(sessionLabel({ projectPath: 'shop' }).folder).toBe('shop');
  });
});

describe('typing the prompt into a session', () => {
  const request = (extra: Record<string, unknown> = {}) => ({ sessionId: 's1', cli: 'claude', how: 'insert', readText: 'make it faster', readConfident: true, text: 'Better prompt', ...extra });
  const open = (screen: string[] = claudeScreen('make it faster'), extra: Record<string, unknown> = {}): void => {
    openSessions.set('s1', partly<TerminalEntry>({ session: { sessionId: 's1', runtime: 'claude' }, terminal: terminal(screen), ...extra }));
  };

  test('a session whose terminal is not open here cannot be typed into', () => {
    expect(applyToSession(request()).error).toContain('not open in the main window');
    open(undefined, { closed: true });
    expect(applyToSession(request()).error).toContain('not open in the main window');
    openSessions.set('s1', partly<TerminalEntry>({ terminal: terminal([]) }));
    app.activePtyIds = new Set(['s2']);
    expect(applyToSession(request()).error).toContain('not open in the main window');
  });

  test('an empty prompt is nothing to put in', () => {
    open();
    expect(applyToSession(request({ text: '  ' })).error).toBe('There is nothing to put in the session.');
    expect(applyToSession(request({ text: undefined })).error).toBe('There is nothing to put in the session.');
    expect(sendInput).not.toHaveBeenCalled();
  });

  test('insert types the lines, shows the session if another one is in front, and focuses its terminal', () => {
    open();
    app.activeSessionId = 's2';
    expect(applyToSession(request({ text: 'one\ntwo' }))).toEqual({ ok: true });
    expect(sendInput).toHaveBeenCalledWith('s1', 'one\x1b[13;2utwo');
    expect(shown).toEqual(['s1']);
    expect(focused).toEqual(['s1']);
  });

  test('what is dictated is typed and followed by a space, and moves neither the page nor the focus', () => {
    open();
    app.activeSessionId = 's2';
    expect(applyToSession(request({ how: 'dictate', text: 'Fix the test.' }))).toEqual({ ok: true });
    expect(sendInput).toHaveBeenCalledWith('s1', 'Fix the test. ');
    expect([shown, focused]).toEqual([[], []]);
  });

  test('what is dictated is never the answer to a question or a menu', () => {
    open();
    state = 'attention';
    expect(applyToSession(request({ how: 'dictate', text: '1' })).error).toBe('The CLI is waiting for your answer.');
    state = 'idle';
    open(['Do you trust this folder?', '❯ 1. Yes', '  2. No']);
    expect(applyToSession(request({ how: 'dictate', text: '1' })).error).toContain('not its prompt');
    expect(sendInput).not.toHaveBeenCalled();
  });

  test('what is at the prompt is told without a key typed, and only one that is there and empty is ok', () => {
    const look = () => applyToSession(request({ how: 'look', text: '' }));
    expect(look()).toEqual({ ok: false, error: 'unread' });
    open(['─'.repeat(40), '❯ ', '─'.repeat(40)]);
    expect(look()).toEqual({ ok: true });
    Object.assign(openSessions.get('s1') ?? {}, { closed: true });
    expect(look()).toEqual({ ok: false, error: 'unread' });
    open();
    expect(look()).toEqual({ ok: false, error: 'draft' });
    open(['Do you trust this folder?', '❯ 1. Yes', '  2. No']);
    expect(look()).toEqual({ ok: false, error: 'none' });
    expect(sendInput).not.toHaveBeenCalled();
  });

  test('nothing is dictated where the screen cannot be read', () => {
    open();
    Object.assign(openSessions.get('s1') ?? {}, { shadow: true });
    expect(applyToSession(request({ how: 'dictate', text: '1' })).error).toContain('could not be read');
    expect(sendInput).not.toHaveBeenCalled();
  });

  test('the session already in front is not shown again', () => {
    open();
    applyToSession(request());
    expect(shown).toEqual([]);
    Reflect.set(app, 'activeSessionId', undefined);
    applyToSession(request());
    expect(shown).toEqual([]);
  });

  test('replace is refused while the CLI waits for an answer or works, and when the prompt is not known for sure', () => {
    open();
    state = 'attention';
    expect(applyToSession(request({ how: 'replace' })).error).toBe('The CLI is waiting for your answer.');
    state = 'busy';
    expect(applyToSession(request({ how: 'replace' })).error).toContain('The CLI is working');
    state = 'idle';
    expect(applyToSession(request({ how: 'replace', readConfident: false })).error).toContain('could not be read for sure');
    expect(sendInput).not.toHaveBeenCalled();
  });

  test('replace is refused when the prompt changed since it was read', () => {
    open(claudeScreen('something else'));
    expect(applyToSession(request({ how: 'replace' })).error).toContain('changed since it was read');
    open(['$ ls']);
    expect(applyToSession(request({ how: 'replace' })).error).toContain('changed since it was read');
  });

  test('replace clears the box, then types the new prompt a moment later', () => {
    open();
    expect(applyToSession(request({ how: 'replace' }))).toEqual({ ok: true });
    expect(sendInput).toHaveBeenCalledTimes(1);
    expect(sendInput.mock.calls.at(0)?.at(1)?.startsWith('\x05')).toBe(true);
    vi.advanceTimersByTime(60);
    expect(sendInput).toHaveBeenCalledTimes(2);
    expect(sendInput).toHaveBeenLastCalledWith('s1', 'Better prompt');
  });

  test('replace into an empty box types at once', () => {
    open(claudeScreen(''));
    expect(applyToSession(request({ how: 'replace', readText: '' }))).toEqual({ ok: true });
    expect(sendInput).toHaveBeenCalledTimes(1);
    expect(sendInput).toHaveBeenCalledWith('s1', 'Better prompt');
  });
});
