// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The show_ui link provider where genui-links.test.tsx stops: no tooltip callbacks, a row that is not in the buffer,
// and a link used after its terminal went.
import { describe, expect, test, vi } from 'vitest';
import { need } from '../../../testing/need-value';
import { createGenUiLinkProvider } from './genui-links';

const ID = 'aB3dE6gH9j';

/** A one-row xterm that holds `text`. */
function oneRow(text: string) {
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
  const line = {
    isWrapped: false,
    length: 80,
    getCell: (x: number, cell: Cell = nullCell()) => {
      cell.chars = text[x] ?? '';
      return cell;
    },
  };
  return { cols: 80, buffer: { active: { length: 1, getLine: (y: number) => (y === 0 ? line : undefined), getNullCell: nullCell } } };
}

const links = (provider: ReturnType<typeof createGenUiLinkProvider>, y: number) => {
  let got: Parameters<Parameters<typeof provider.provideLinks>[1]>[0];
  provider.provideLinks(y, (found) => {
    got = found;
  });
  return got;
};

describe('createGenUiLinkProvider without tooltip callbacks', () => {
  test('hover, leave, activate and dispose of a link work without them', () => {
    const open = vi.fn();
    const provider = createGenUiLinkProvider(oneRow(`axiboard-ui://${ID}`), open);
    const link = need(links(provider, 1)?.[0], 'link');
    const event = new MouseEvent('mouseover');
    expect(() => {
      link.hover?.(event, link.text);
      link.leave?.(event, link.text);
      link.dispose?.();
      provider.dispose();
    }).not.toThrow();
    link.activate(event, link.text);
    expect(open).not.toHaveBeenCalled();
  });
});

describe('createGenUiLinkProvider', () => {
  test('a row that is not in the buffer has no links', () => {
    const provider = createGenUiLinkProvider(oneRow(`axiboard-ui://${ID}`), vi.fn());
    expect(links(provider, 7)).toBeUndefined();
  });

  test('disposing a link hides the hint', () => {
    const hideTooltip = vi.fn();
    const provider = createGenUiLinkProvider(oneRow(`axiboard-ui://${ID}`), vi.fn(), { hideTooltip });
    const link = need(links(provider, 1)?.[0], 'link');
    link.dispose?.();
    expect(hideTooltip).toHaveBeenCalledTimes(1);
  });

  test('a link of a disposed provider hides the hint and opens nothing, and shows no hint on hover', () => {
    const open = vi.fn();
    const showTooltip = vi.fn();
    const hideTooltip = vi.fn();
    const provider = createGenUiLinkProvider(oneRow(`axiboard-ui://${ID}`), open, { showTooltip, hideTooltip });
    const link = need(links(provider, 1)?.[0], 'link');
    provider.dispose();
    expect(hideTooltip).toHaveBeenCalledTimes(1);
    link.hover?.(new MouseEvent('click'), link.text);
    link.activate(new MouseEvent('click'), link.text);
    expect(showTooltip).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(hideTooltip).toHaveBeenCalledTimes(2);
  });
});
