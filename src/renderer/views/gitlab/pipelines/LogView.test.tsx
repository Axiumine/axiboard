// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The log of a job: colours, sections that fold, the words searched for, the end kept in view, and the lines left out of a very long one.
import { fireEvent, render } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { parseLog } from './ansi';
import { pick } from '../../../../../testing/pipelines-kit';
import { LogView, visibleLines } from './LogView';
import type { LogViewProps } from './LogView';

const ESC = '\u001b';
const LOG = [
  `section_start:1:prepare[collapsed=true]\r${ESC}[0K${ESC}[36;1mPreparing${ESC}[0;m`,
  'inside the prepare section',
  `section_end:2:prepare\r${ESC}[0Ksection_start:2:script\r${ESC}[0K$ make`,
  `${ESC}[1;31mError${ESC}[0m: boom`,
  `section_end:3:script\r${ESC}[0K`,
  'done',
].join('\n');

const draw = (extra: Partial<LogViewProps> = {}) => {
  const props: LogViewProps = { text: LOG, follow: false, search: '', toggled: new Set(), onToggle: vi.fn(), onScrolledUp: vi.fn(), truncated: false, ...extra };
  const view = render(<LogView {...props} />);
  return { ...view, props, lines: () => [...view.container.querySelectorAll('.act-log-line')].map(l => l.textContent) };
};

describe('lines and sections', () => {
  test('a section the runner marked collapsed is closed, the others open, and the colours come with the text', () => {
    const { lines, container } = draw();
    expect(lines()).toEqual(['1▸ Preparing', '3▾ $ make', '4Error: boom', '5done']);
    expect(container.querySelector<HTMLElement>('.act-log--group .act-log-text > span')?.style.color).toBe('rgb(92, 196, 196)');
    expect([...container.querySelectorAll<HTMLElement>('.act-log-text > span')].find(s => s.textContent === 'Error')?.style.fontWeight).toBe('700');
    expect(container.querySelector('.act-log--in-group')?.textContent).toBe('4Error: boom');
  });

  test('dim, italic and underlined text keep their looks', () => {
    const { container } = draw({ text: `${ESC}[2;3;4mfaint${ESC}[0m` });
    const span = container.querySelector<HTMLElement>('.act-log-text > span');
    expect([span?.style.opacity, span?.style.fontStyle, span?.style.textDecoration]).toEqual(['0.7', 'italic', 'underline']);
  });

  test('a header opens and closes its section with a click or Enter or Space; another key does nothing', () => {
    const { container, props } = draw();
    const header = pick(container, '[data-line="0"]');
    fireEvent.click(header);
    expect(props.onToggle).toHaveBeenCalledWith(0);
    fireEvent.keyDown(header, { key: 'Enter' });
    fireEvent.keyDown(header, { key: ' ' });
    fireEvent.keyDown(header, { key: 'a' });
    expect(props.onToggle).toHaveBeenCalledTimes(3);
  });

  test('a toggled section turns over: the collapsed one opens, the open one closes', () => {
    const { lines } = draw({ toggled: new Set([0, 2]) });
    expect(lines()).toEqual(['1▾ Preparing', '2inside the prepare section', '3▸ $ make', '5done']);
  });

  test('a word searched for is marked, and opens the section that holds it', () => {
    const { lines, container } = draw({ search: 'INSIDE' });
    expect(lines()).toContain('2inside the prepare section');
    expect(container.querySelector('mark.act-hit')?.textContent).toBe('inside');
    const two = draw({ search: 'o' }).container;
    expect(two.querySelectorAll('mark').length).toBeGreaterThan(2);
  });

  test('the notes: a truncated log, and the lines left out of a very long one', () => {
    const long = Array.from({ length: 4010 }, (_, i) => `line ${i + 1}`).join('\n');
    const { container } = draw({ text: long, truncated: true });
    const notes = [...container.querySelectorAll('.act-log-note')].map(n => n.textContent);
    expect(notes).toEqual(['Only the end of the log is shown. Download the log for all of it.', 'The first 10 lines are left out. Download the log for all of it.']);
    expect(container.querySelectorAll('.act-log-line')).toHaveLength(4000);
  });
});

describe('the end of a log', () => {
  test('while following, the box goes to its end as the log grows', () => {
    const { container, rerender, props } = draw({ follow: true });
    const box = pick(container, '.act-log');
    Object.defineProperty(box, 'scrollHeight', { configurable: true, value: 900 });
    rerender(<LogView {...props} follow text={`${LOG}\nmore`} />);
    expect(box.scrollTop).toBe(900);
  });

  test('scrolling away from the end while following says so; near the end, or not following, does not', () => {
    const { container, props, rerender } = draw({ follow: true });
    const box = pick(container, '.act-log');
    Object.defineProperties(box, { scrollHeight: { configurable: true, value: 1000 }, clientHeight: { configurable: true, value: 300 } });
    box.scrollTop = 650;
    fireEvent.scroll(box);
    expect(props.onScrolledUp).not.toHaveBeenCalled();
    box.scrollTop = 100;
    fireEvent.scroll(box);
    expect(props.onScrolledUp).toHaveBeenCalledTimes(1);
    rerender(<LogView {...props} follow={false} />);
    fireEvent.scroll(box);
    expect(props.onScrolledUp).toHaveBeenCalledTimes(1);
  });
});

describe('visibleLines', () => {
  test('it keeps the lines no closed section hides, and tells the sections that hold a hit', () => {
    const lines = parseLog(LOG);
    expect(visibleLines(lines, new Set(), '').shown.map(l => l.n)).toEqual([1, 3, 4, 5]);
    const found = visibleLines(lines, new Set(), 'inside');
    expect([...found.holding]).toEqual([0]);
    expect(found.shown.map(l => l.n)).toEqual([1, 2, 3, 4, 5]);
  });
});
