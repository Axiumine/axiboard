// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a terminal shows a menu where the prompt of its CLI goes (hides-prompt.ts), and what is dictated then.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { app, openSessions } from '../../app/shell/state';
import type { TerminalEntry } from '../../terminal/terminal-manager';
import { partly, unchecked } from '../../../../testing/stand-in';
import { atPrompt, hidesPrompt } from './hides-prompt';
import { applyToSession } from './PromptImproverMain';

const RULE = '─'.repeat(40);
const CLAUDE = ['  Some answer', RULE, '❯ make it faster', RULE, '  Model: Opus'];
const MENU = ['Do you trust this folder?', '❯ 1. Yes', '  2. No'];
const SHELL = ['someone@computer sunflower % '];

/** A terminal that shows these lines, as rowsFromXterm reads them. */
function terminal(lines: string[], isDim = false): TerminalEntry['terminal'] {
  const cell = (ch: string) => ({ getWidth: () => 1, getChars: () => ch, isDim: () => Number(isDim && ch !== '❯' && ch !== '─'), isBold: () => 0, isInverse: () => 0, isFgDefault: () => true, getFgColor: () => 0 });
  const line = (text: string) => ({ length: text.length, getCell: (x: number) => cell(text.charAt(x)) });
  return unchecked<TerminalEntry['terminal']>({ cols: 40, rows: lines.length, buffer: { active: { baseY: 0, getLine: (y: number) => line(lines[y] ?? '') } } });
}

describe('a menu where the prompt goes', () => {
  test('is there when the box of the CLI is not', () => {
    expect(hidesPrompt({ terminal: terminal(MENU) }, 'claude')).toBe(true);
    expect(hidesPrompt({ session: { type: 'cli' }, terminal: terminal(MENU) }, 'claude')).toBe(true);
    expect(hidesPrompt({ terminal: terminal(CLAUDE) }, 'claude')).toBe(false);
  });

  test('is not known, so no, without a screen to read', () => {
    expect(hidesPrompt(null, 'claude')).toBe(false);
    expect(hidesPrompt({}, 'claude')).toBe(false);
    expect(hidesPrompt({ terminal: {} }, 'claude')).toBe(false);
    expect(hidesPrompt({ terminal: terminal(MENU), shadow: true }, 'claude')).toBe(false);
  });

  test('is never in a plain terminal, which has no CLI whose box could be missing', () => {
    expect(hidesPrompt({ session: { type: 'terminal' }, terminal: terminal(SHELL) }, 'claude')).toBe(false);
  });
});

describe('what is at the prompt', () => {
  const at = (lines: string[], isDim = false) => atPrompt({ terminal: terminal(lines, isDim) }, 'claude');

  test('is a draft whoever wrote it, the user or a CLI that brought back what was sent before', () => {
    expect(at(CLAUDE)).toBe('draft');
    expect(at([RULE, '❯ [Pasted text #1 +20 lines]', RULE])).toBe('draft');
    expect(at([`${RULE} ↑ 3 more ${RULE}`, '  the end of a long one', RULE])).toBe('draft');
  });

  test('is nothing where the box is empty, or has only what the CLI suggests in grey', () => {
    expect(at([RULE, '❯ ', RULE])).toBe('empty');
    expect(at([RULE, '❯ Try "fix the tests"', RULE], true)).toBe('empty');
  });

  test('is not known where there is no box, or no screen to read', () => {
    expect(at(MENU)).toBe('none');
    expect(atPrompt({ terminal: terminal(CLAUDE), shadow: true }, 'claude')).toBe('unread');
    expect(atPrompt(undefined, 'claude')).toBe('unread');
  });
});

describe('what is dictated in a plain terminal', () => {
  const sendInput = vi.fn<(id: string, text: string) => void>();
  beforeEach(() => {
    window.api = partly<typeof window.api>({ sendInput, platform: 'darwin' });
    app.activePtyIds = new Set(['s1']);
    openSessions.set('s1', partly<TerminalEntry>({ session: { sessionId: 's1', type: 'terminal' }, terminal: terminal(SHELL) }));
  });
  afterEach(() => {
    openSessions.clear();
  });

  test('is typed at the prompt of the shell, and nothing sends it', () => {
    const said = { sessionId: 's1', cli: 'claude', how: 'dictate', text: 'Run the tests again.', readText: '', readConfident: false };
    expect(applyToSession(said)).toEqual({ ok: true });
    expect(sendInput.mock.calls).toEqual([['s1', 'Run the tests again. ']]);
  });
});
