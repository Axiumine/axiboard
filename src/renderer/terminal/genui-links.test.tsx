// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminal link to a show_ui interface (terminal/genui-links.ts): the pure matcher, the OSC 8 URI, and the
// provider over a fake xterm buffer (plain, wrapped and several links on a row).
import { describe, expect, test, vi } from 'vitest';
import { findGenUiLinks } from '../../../shared/src/terminal-text-links';
import { createGenUiLinkProvider, genUiIdOfUri, GENUI_LINK_HINT } from './genui-links';
import { must } from '../../../testing/must';

const ID = 'aB3dE6gH9j';

describe('findGenUiLinks', () => {
  test("finds the link of show_ui's result line", () => {
    const text = `Shown to the user in Axiboard: axiboard-ui://${ID} (Release plan)`;
    const start = text.indexOf('axiboard-ui://');
    expect(findGenUiLinks(text)).toEqual([{ id: ID, start, end: start + 'axiboard-ui://'.length + 10 }]);
  });

  test('finds several links in one line, in order', () => {
    const text = `axiboard-ui://${ID} and axiboard-ui://Zz09Zz09Zz, (axiboard-ui://abcdefghij).`;
    expect(findGenUiLinks(text).map((m) => m.id)).toEqual([ID, 'Zz09Zz09Zz', 'abcdefghij']);
  });

  test('ignores an id of 9 or 11 characters, a missing id and other schemes', () => {
    expect(findGenUiLinks('axiboard-ui://abcdefghi')).toEqual([]);
    expect(findGenUiLinks('axiboard-ui://abcdefghijk')).toEqual([]);
    expect(findGenUiLinks('axiboard-ui://')).toEqual([]);
    expect(findGenUiLinks('axiboard-ui://abc-defghij')).toEqual([]);
    expect(findGenUiLinks(`https://example.test/axiboard-uix://${ID}`)).toEqual([]);
    expect(findGenUiLinks('')).toEqual([]);
  });

  test('stops at punctuation after the id', () => {
    expect(findGenUiLinks(`see axiboard-ui://${ID}.`).map((m) => m.id)).toEqual([ID]);
    expect(findGenUiLinks(`<axiboard-ui://${ID}>`).map((m) => m.id)).toEqual([ID]);
  });
});

describe('genUiIdOfUri', () => {
  test('reads the id of an OSC 8 URI and nothing else', () => {
    expect(genUiIdOfUri(`axiboard-ui://${ID}`)).toBe(ID);
    expect(genUiIdOfUri(`axiboard-ui://${ID}x`)).toBeNull();
    expect(genUiIdOfUri(`https://example.test/${ID}`)).toBeNull();
    expect(genUiIdOfUri('axiboard-ui://short')).toBeNull();
  });
});

/** A fake xterm: `rows` are screen rows; a row marked wrapped (`true` after it) continues the previous one. */
function fakeTerminal(rows: [string, boolean][], cols: number) {
  // getCell fills the cell it is given, as xterm's does.
  type Cell = { chars: string; getWidth(): number; getChars(): string };
  const nullCell = (): Cell => ({
    chars: '',
    getWidth() {
      return 1;
    },
    getChars() {
      return this.chars;
    },
  });
  const lines = rows.map(([text, isWrapped]) => ({
    isWrapped,
    length: cols,
    getCell: (x: number, cell: Cell = nullCell()) => {
      cell.chars = text[x] ?? '';
      return cell;
    },
  }));
  return {
    cols,
    buffer: { active: { length: lines.length, getLine: (y: number) => lines[y], getNullCell: nullCell } },
  };
}

const provide = (provider: ReturnType<typeof createGenUiLinkProvider>, y: number) => {
  let got: Parameters<Parameters<typeof provider.provideLinks>[1]>[0];
  provider.provideLinks(y, (links) => {
    got = links;
  });
  return got;
};

/** A provider with one link on its first row and spy tooltips, the link, and a mouse event over it. */
const hoverFixture = () => {
  const showTooltip = vi.fn();
  const hideTooltip = vi.fn();
  const provider = createGenUiLinkProvider(fakeTerminal([[`axiboard-ui://${ID}`, false]], 40), vi.fn(), { showTooltip, hideTooltip });
  const link = must(provide(provider, 1)?.[0]);
  const event = new MouseEvent('mousemove', { clientX: 1, clientY: 2 });
  return { showTooltip, hideTooltip, provider, link, event };
};

describe('createGenUiLinkProvider', () => {
  test('gives the link of a row with its range, and opens the id on activate', () => {
    const open = vi.fn();
    const line = `Shown: axiboard-ui://${ID} (Plan)`;
    const provider = createGenUiLinkProvider(fakeTerminal([[line, false]], 60), open);
    const links = must(provide(provider, 1));
    expect(links).toHaveLength(1);
    const link = must(links[0]);
    expect(link.text).toBe(`axiboard-ui://${ID}`);
    // 1-based cells, end inclusive.
    expect(link.range).toEqual({ start: { x: 8, y: 1 }, end: { x: 8 + 'axiboard-ui://'.length + 10 - 1, y: 1 } });
    link.activate(new MouseEvent('click'), link.text);
    expect(open).toHaveBeenCalledWith(ID);
  });

  test('finds a link wrapped over two rows, from either row', () => {
    const open = vi.fn();
    const cols = 20;
    const full = `Shown: axiboard-ui://${ID}`; // 7 + 24 = 31 cells
    const provider = createGenUiLinkProvider(
      fakeTerminal(
        [
          [full.slice(0, cols), false],
          [full.slice(cols), true],
        ],
        cols,
      ),
      open,
    );
    for (const y of [1, 2]) {
      const links = must(provide(provider, y));
      expect(links).toHaveLength(1);
      const { range } = must(links[0]);
      expect(range.start).toEqual({ x: 8, y: 1 });
      expect(range.end.y).toBe(2);
    }
  });

  test('gives only the links that touch the asked row', () => {
    const provider = createGenUiLinkProvider(
      fakeTerminal(
        [
          [`axiboard-ui://${ID}`, false],
          ['nothing here', false],
          [`axiboard-ui://Zz09Zz09Zz`, false],
        ],
        40,
      ),
      vi.fn(),
    );
    expect(provide(provider, 1)).toHaveLength(1);
    expect(provide(provider, 2)).toBeUndefined();
    expect(must(provide(provider, 3)?.[0]).text).toBe('axiboard-ui://Zz09Zz09Zz');
  });

  test('two links on a row, and none for a junk id', () => {
    const provider = createGenUiLinkProvider(fakeTerminal([[`axiboard-ui://${ID} axiboard-ui://Zz09Zz09Zz axiboard-ui://short`, false]], 80), vi.fn());
    expect(must(provide(provider, 1)).map((l) => l.text)).toEqual([`axiboard-ui://${ID}`, 'axiboard-ui://Zz09Zz09Zz']);
  });

  test('shows the hint on hover and hides it on leave, and gives nothing once disposed', () => {
    const { showTooltip, hideTooltip, provider, link, event } = hoverFixture();
    link.hover?.(event, link.text);
    expect(showTooltip).toHaveBeenCalledWith(event, GENUI_LINK_HINT);
    expect(GENUI_LINK_HINT).toBe('Open the interface');
    link.leave?.(event, link.text);
    expect(hideTooltip).toHaveBeenCalled();
    provider.dispose();
    expect(provide(provider, 1)).toBeUndefined();
  });

  test('a hover after the click (a slower provider answering late) shows no hint, until the mouse leaves', () => {
    const { showTooltip, hideTooltip, link, event } = hoverFixture();
    link.hover?.(event, link.text);
    link.activate(new MouseEvent('click'), link.text);
    expect(hideTooltip).toHaveBeenCalled();
    showTooltip.mockClear();
    link.hover?.(event, link.text);
    expect(showTooltip).not.toHaveBeenCalled();
    link.leave?.(event, link.text);
    link.hover?.(event, link.text);
    expect(showTooltip).toHaveBeenCalledTimes(1);
  });
});
