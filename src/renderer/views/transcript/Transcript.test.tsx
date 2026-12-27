// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The message viewer's body: a collapsible's toggle, and the full screen image.
import { fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Transcript, openScreenshot } from './Transcript';
import type { EntryView } from './entries';

const collapsed: EntryView = {
  kind: 'message',
  visual: 'assistant',
  items: [{ kind: 'collapsible', className: 'jsonl-thinking', header: 'Thinking', body: 'hmm', expanded: false }],
};

afterEach(() => {
  document.body.replaceChildren();
});

describe('a collapsible', () => {
  it('opens and closes with its header', () => {
    const { container } = render(<Transcript entries={[collapsed]} />);
    const header = container.querySelector<HTMLElement>('.jsonl-toggle');
    const body = container.querySelector<HTMLElement>('.jsonl-tool-body');
    if (!header || !body) throw new Error('no collapsible');
    expect([body.style.display, header.classList.contains('expanded')]).toEqual(['none', false]);
    fireEvent.click(header);
    expect([body.style.display, header.classList.contains('expanded')]).toEqual(['', true]);
    fireEvent.click(header);
    expect([body.style.display, header.classList.contains('expanded')]).toEqual(['none', false]);
  });

  it('a header with no body after it does nothing', () => {
    const { container } = render(<Transcript entries={[collapsed]} />);
    const header = container.querySelector<HTMLElement>('.jsonl-toggle');
    if (!header) throw new Error('no header');
    container.querySelector('.jsonl-tool-body')?.remove();
    fireEvent.click(header);
    expect(header.classList.contains('expanded')).toBe(false);
  });
});

describe('a screenshot', () => {
  it('opens over the page, and a click on it takes it away', () => {
    const { container } = render(<Transcript entries={[{ kind: 'tool', block: { color: '#fff', label: 'Click', summary: null, content: [{ kind: 'screenshot', src: 'data:image/png;base64,AAA', alt: 'The page' }] } }]} />);
    const image = container.querySelector<HTMLImageElement>('img.jsonl-tool-screenshot');
    expect(image?.alt).toBe('The page');
    if (image) fireEvent.click(image);
    const overlay = document.querySelector<HTMLElement>('.jsonl-screenshot-fullscreen');
    expect(overlay?.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,AAA');
    if (overlay) fireEvent.click(overlay);
    expect(document.querySelector('.jsonl-screenshot-fullscreen')).toBeNull();
  });

  it('openScreenshot shows the image it is given', () => {
    openScreenshot('file:///tmp/a.png');
    expect(document.querySelector('.jsonl-screenshot-fullscreen img')?.getAttribute('src')).toBe('file:///tmp/a.png');
  });
});
