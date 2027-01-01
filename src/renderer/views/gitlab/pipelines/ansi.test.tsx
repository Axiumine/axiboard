// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ansi.ts: the colour codes of a job log, the carriage return, and the sections of GitLab's runner.
import { describe, expect, test } from 'vitest';
import { applyCodes, parseLog, spansOf, xterm256 } from './ansi';

const ESC = '\u001b';

describe('colour codes', () => {
  test('a colour, bold and a reset make spans', () => {
    expect(spansOf(`${ESC}[32;1mRunning${ESC}[0;m now`)).toEqual([
      { text: 'Running', style: { color: '#59c46d', bold: true } },
      { text: ' now', style: {} },
    ]);
  });

  test('the codes of a style: bright, background, dim, italic, underline, and each of them off', () => {
    expect(applyCodes({}, [91, 44, 2, 3, 4])).toEqual({ color: '#ec8a9e', background: '#6f8be8', dim: true, italic: true, underline: true });
    expect(applyCodes({ bold: true, dim: true, italic: true, underline: true, color: 'x', background: 'y' }, [22, 23, 24, 39, 49])).toEqual({ bold: false, dim: false, italic: false, underline: false, color: undefined, background: undefined });
    expect(applyCodes({ bold: true }, [102, 999])).toEqual({ bold: true, background: '#7fd98f' });
    expect(applyCodes({ bold: true }, [])).toEqual({ bold: true });
  });

  test('the 256 colours and the true colours', () => {
    expect(applyCodes({}, [38, 5, 2, 1])).toEqual({ color: '#59c46d', bold: true });
    expect(applyCodes({}, [48, 5, 196])).toEqual({ background: '#ff0000' });
    expect(applyCodes({}, [38, 2, 10, 20, 30])).toEqual({ color: '#0a141e' });
    expect(applyCodes({}, [38, 2])).toEqual({ color: '#000000' });
    expect(applyCodes({}, [38, 5])).toEqual({ color: undefined });
    expect(applyCodes({ bold: true }, [38, 9, 1])).toEqual({ bold: true, color: undefined });
    expect(xterm256(232)).toBe('#080808');
    expect(xterm256(255)).toBe('#eeeeee');
    expect(xterm256(16)).toBe('#000000');
    expect(xterm256(231)).toBe('#ffffff');
    expect(xterm256(300)).toBeUndefined();
    expect(xterm256(-1)).toBeUndefined();
  });

  test('other escape codes vanish, a lone escape too, and a carriage return keeps what comes after it', () => {
    expect(
      spansOf(`${ESC}[0Kclean${ESC}[2K${ESC}x`)
        .map((span) => span.text)
        .join(''),
    ).toBe('cleanx');
    expect(spansOf('10%\r20%\r30%')).toEqual([{ text: '30%', style: {} }]);
    expect(spansOf(`abc\r${ESC}[0K`)).toEqual([]);
    expect(spansOf(`${ESC}[1m${ESC}[m${ESC}[1;mx`)).toEqual([{ text: 'x', style: {} }]);
    // Not a sequence without a letter at its end: only the escape character goes.
    expect(
      spansOf(`a${ESC}[12~b${ESC}[3`)
        .map((span) => span.text)
        .join(''),
    ).toBe('a[12~b[3');
  });
});

describe('lines and sections', () => {
  const LOG = [
    `section_start:1700000000:prepare[collapsed=true]\r${ESC}[0K${ESC}[36;1mPreparing${ESC}[0;m`,
    'line inside',
    `section_end:1700000001:prepare\r${ESC}[0Ksection_start:1700000001:script\r${ESC}[0K$ make`,
    `${ESC}[31merror${ESC}[0m: boom\r`,
    `section_end:1700000002:script\r${ESC}[0K`,
    'after the sections',
    '',
  ].join('\n');

  test('a header opens a section its lines are in, which a new header after the end of the first starts again', () => {
    const lines = parseLog(LOG);
    expect(lines.map((l) => [l.n, l.text, l.header?.name ?? null, l.inside])).toEqual([
      [1, 'Preparing', 'prepare', []],
      [2, 'line inside', null, [0]],
      [3, '$ make', 'script', []],
      [4, 'error: boom', null, [2]],
      [5, 'after the sections', null, []],
    ]);
    expect(lines[0]?.header).toEqual({ name: 'prepare', collapsed: true });
    expect(lines[2]?.header).toEqual({ name: 'script', collapsed: false });
    expect(lines[0]?.spans[0]).toEqual({ text: 'Preparing', style: { color: '#5cc4c4', bold: true } });
  });

  test('a header with no text shows its name, a section that is never closed runs to the end, and an end without a start is passed over', () => {
    const lines = parseLog('section_start:1:empty\r\nsection_end:2:nobody\r\nsection_start:3:outer\rOuter\nsection_start:4:inner[a=b,collapsed=true,c=d]\rIn\nplain\n');
    expect(lines.map((l) => [l.text, l.header?.name ?? null, l.inside])).toEqual([
      ['empty', 'empty', []],
      ['Outer', 'outer', [0]],
      ['In', 'inner', [0, 1]],
      ['plain', null, [0, 1, 2]],
    ]);
    expect(lines[2]?.header?.collapsed).toBe(true);
    expect(lines[0]?.header?.collapsed).toBe(false);
    expect(parseLog('section_start:1:onlyname\r\n')[0]?.spans).toEqual([{ text: 'onlyname', style: {} }]);
    expect(parseLog('')).toEqual([{ n: 1, spans: [], text: '', header: null, inside: [] }]);
    expect(parseLog('x\r\ny\r\n').map((l) => l.text)).toEqual(['x', 'y']);
  });

  test('a long line of section marks that never end is read in a blink, and kept as text', () => {
    // A hostile pipeline writes the log: a pattern that scans to the end of the line from every mark takes minutes at this size.
    for (const unit of ['section_start:1:a[', 'section_end:1:', 'section_start:1:a']) {
      const line = unit.repeat(30_000);
      const begun = performance.now();
      expect(parseLog(line)[0]?.text).toBe(line);
      expect(performance.now() - begun).toBeLessThan(2000);
    }
    // The options of a mark are short: past 200 characters it is no mark, and only the text after the last carriage return shows.
    expect(parseLog(`section_start:1:a[${'x'.repeat(300)}]\rA`)[0]).toMatchObject({ text: 'A', header: null });
  });

  test('a section closed by its name closes the ones inside it too', () => {
    const lines = parseLog('section_start:1:a\rA\nsection_start:2:b\rB\nsection_end:3:a\r\nafter');
    expect(lines.map((l) => l.inside)).toEqual([[], [0], []]);
  });
});
