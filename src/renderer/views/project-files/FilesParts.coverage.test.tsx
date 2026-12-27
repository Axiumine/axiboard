// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Files tab's pieces (FilesParts.tsx) on their own: the Timeline's rows and their keys, the diff header with and
// without a close handler, the editor message, and the string markup of the root tabs and the head.
// Run: npx vitest run src/renderer/views/project-files/FilesParts.coverage.test.tsx
import { must } from '../../../../testing/must';
import { fireEvent, render } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { DiffHead, DiffShell, EditorMessage, FilesHead, TimelineView, filesHeadMarkup, rootTabsMarkup } from './FilesParts';
import type { FilesHeadProps, TimelineRowView } from './FilesParts';

const row = (over: Partial<TimelineRowView> = {}): TimelineRowView => ({
  key: 'c1',
  working: false,
  title: 'abc',
  subject: 'Fix it',
  meta: 'Ada, now',
  onOpen: vi.fn(),
  onContextMenu: vi.fn(),
  ...over,
});
const timeline = (over: { note?: string | null; rows?: TimelineRowView[] } = {}) => ({
  rel: 'a/b.ts',
  name: 'b.ts',
  refreshIcon: '<i class="r"></i>',
  closeIcon: '<i class="x"></i>',
  onRefresh: vi.fn(),
  onClose: vi.fn(),
  note: null,
  rows: [],
  ...over,
});

describe('the Timeline', () => {
  test('a row opens on a click, on Enter and on Space, and not on another key', () => {
    const first = row({ working: true });
    const { container } = render(<TimelineView {...timeline({ rows: [first] })} />);
    const item = must(container.querySelector('.ws-timeline-row'));
    expect(item.classList.contains('is-working')).toBe(true);
    fireEvent.click(item);
    fireEvent.keyDown(item, { key: 'Enter' });
    fireEvent.keyDown(item, { key: ' ' });
    expect(first.onOpen).toHaveBeenCalledTimes(3);
    fireEvent.keyDown(item, { key: 'a' });
    expect(first.onOpen).toHaveBeenCalledTimes(3);
    fireEvent.contextMenu(item);
    expect(first.onContextMenu).toHaveBeenCalledTimes(1);
  });

  test('a note takes the place of the rows, and the head buttons call back', () => {
    const props = timeline({ note: 'No commits.', rows: [row()] });
    const { container } = render(<TimelineView {...props} />);
    expect(must(container.querySelector('.ws-timeline-note')).textContent).toBe('No commits.');
    expect(container.querySelector('.ws-timeline-row')).toBeNull();
    fireEvent.click(must(container.querySelector('[data-act="refresh"]')));
    fireEvent.click(must(container.querySelector('[data-act="close"]')));
    expect(props.onRefresh).toHaveBeenCalledTimes(1);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});

describe('the diff view', () => {
  test('the header closes through its handler, and does nothing without one', () => {
    const onClose = vi.fn();
    const withHandler = render(<DiffHead icon="<i/>" title="a.ts" detail="2 changes" closeIcon="<i/>" onClose={onClose} />);
    expect(must(withHandler.container.querySelector('.ws-diff-detail')).textContent).toBe('2 changes');
    fireEvent.click(must(withHandler.container.querySelector('.ws-diff-close')));
    expect(onClose).toHaveBeenCalledTimes(1);
    const bare = render(<DiffHead icon="<i/>" title="a.ts" detail="" closeIcon="<i/>" />);
    expect(bare.container.querySelector('.ws-diff-detail')).toBeNull();
    fireEvent.click(must(bare.container.querySelector('.ws-diff-close')));
  });

  test('the shell says there are no differences, or leaves the body to the viewer', () => {
    const same = render(<DiffShell same icon="<i/>" title="a.ts" detail="" closeIcon="<i/>" />);
    expect(must(same.container.querySelector('.ws-diff-body')).textContent).toBe('No differences.');
    const differs = render(<DiffShell same={false} icon="<i/>" title="a.ts" detail="" closeIcon="<i/>" />);
    expect(must(differs.container.querySelector('.ws-diff-body')).textContent).toBe('');
  });

  test('the editor message is its text', () => {
    expect(
      render(
        <div>
          <EditorMessage text="Nothing to show" />
        </div>,
      ).container.textContent,
    ).toBe('Nothing to show');
  });
});

describe('the markup helpers', () => {
  const head: FilesHeadProps = {
    viewButtons: [
      { name: 'files', label: 'Files', icon: '<i class="f"></i>', on: true },
      { name: 'search', label: 'Search', icon: '<i class="s"></i>', on: false },
    ],
    title: 'demo',
    root: '/work/demo',
    actions: [
      { act: 'collapse', label: 'Collapse', icon: '<i class="c"></i>' },
      { act: 'new', label: 'New', icon: '<i class="n"></i>', fold: true },
    ],
    search: false,
    moreIcon: '<i class="m"></i>',
    find: { label: 'Go to File (⌘P)', icon: '<i class="g"></i>' },
  };

  test('the root tabs and the head are strings of the same markup', () => {
    const tabs = rootTabsMarkup([
      { path: '/work/demo', label: 'demo', icon: '<i class="d"></i>', active: true },
      { path: '/work/libs', label: 'libs', icon: '', active: false },
    ]);
    expect(tabs).toContain('class="ws-files-root active"');
    expect(tabs).toContain('data-root="/work/libs"');
    const html = filesHeadMarkup(head);
    expect(html).toContain('class="ws-files-view on" data-view="files"');
    expect(html.indexOf('data-act="more"')).toBeGreaterThan(html.indexOf('data-act="collapse"'));
    expect(html.indexOf('data-act="more"')).toBeLessThan(html.indexOf('data-act="new"'));
    expect(html).toContain('is-foldable');
  });

  test('on the search view the More button comes last, and the head buttons call back', () => {
    const onView = vi.fn();
    const onAct = vi.fn();
    const { container } = render(<FilesHead {...head} search onView={onView} onAct={onAct} />);
    const acts = [...container.querySelectorAll('[data-act]')].map((b) => b.getAttribute('data-act'));
    expect(acts).toEqual(['go-to-file', 'collapse', 'new', 'more']);
    const find = must(container.querySelector('[data-view="search"]')).parentElement?.nextElementSibling;
    expect(find?.getAttribute('aria-label')).toBe('Go to File (⌘P)');
    fireEvent.click(must(find));
    expect(onAct).toHaveBeenCalledWith('go-to-file', expect.anything());
    fireEvent.click(must(container.querySelector('[data-view="search"]')));
    expect(onView).toHaveBeenCalledWith('search');
    fireEvent.click(must(container.querySelector('[data-act="more"]')));
    expect(onAct).toHaveBeenCalledWith('more', expect.anything());
  });
});
