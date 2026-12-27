// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The changes tab of a merge request's page: the files, their diffs opened and closed, and a diff GitLab did not send.
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { ctxOf, file, makeCtl, renderLive, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-mrs-kit';
import type { World } from '../../../../../testing/gitlab-mrs-kit';
import { Changes, noDiffWords } from './Changes';
import * as controller from './mr-controller';
import type { FileView } from './model';
import { first } from '../../../../../testing/must';

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(() => {
  tearDownWorld();
  vi.restoreAllMocks();
});

function draw(files: FileView[]) {
  const ctx = ctxOf(makeCtl().ctl);
  ctx.detail.changes.data = files;
  const view = renderLive(ctx.ctl, () => <Changes ctx={ctx} />);
  return { ...view, ctx };
}

describe('the files', () => {
  test('says how many changed and what they add and remove, and lists each with its status', () => {
    const { container } = draw([file('a.go'), file('b.go', { status: 'added', insertions: 4, deletions: 0 }), file('c.go', { status: 'renamed', oldPath: 'old.go' })]);
    expect(container.querySelector('.pr-files-head')?.textContent).toContain('3 files changed');
    expect(container.querySelector('.pr-files-head .pr-add')?.textContent).toBe('+6');
    expect(container.querySelector('.pr-files-head .pr-del')?.textContent).toBe('-2');
    expect([...container.querySelectorAll('.pr-file-name')].map((name) => name.textContent)).toEqual(['a.go', 'b.go', 'c.go']);
    expect(container.querySelector('.pr-file-from')?.textContent).toBe('from old.go');
    expect(container.querySelectorAll('.pr-file-diff')).toHaveLength(0);
  });

  test('a file opens to its diff, and closes', () => {
    const { container } = draw([file('a.go')]);
    const line = first(container, '.pr-file-line');
    fireEvent.click(line);
    expect(container.querySelector('.pr-file-diff [data-file="a.go"]')).not.toBeNull();
    expect(line.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(line);
    expect(container.querySelector('.pr-file-diff')).toBeNull();
  });

  test('Expand all and Collapse all open and close every file', () => {
    const { container } = draw([file('a.go'), file('b.go')]);
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(container.querySelectorAll('.pr-file-diff')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(container.querySelectorAll('.pr-file-diff')).toHaveLength(0);
  });

  test('one file is said in the singular, none is said', () => {
    expect(draw([file('a.go')]).container.querySelector('.pr-files-head')?.textContent).toContain('1 file changed');
    expect(draw([]).container.querySelector('.pr-files-empty')?.textContent).toBe('No files changed.');
  });
});

describe('a diff that is not there', () => {
  test('too large or collapsed, it says so and points to GitLab', () => {
    const { container, ctx } = draw([file('big.go', { diff: '', tooLarge: true }), file('wide.go', { diff: '', collapsed: true })]);
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    expect([...container.querySelectorAll('.pr-file-note span')].map((note) => note.textContent)).toEqual(['This diff is too large for GitLab to send here.', 'GitLab left this diff out to keep the page small.']);
    fireEvent.click(first(container, '.pr-file-note button'));
    expect(world.api.openExternal).toHaveBeenCalledWith(`${ctx.head.url}/diffs`);
  });

  test('a rename or a binary file says so, with no link', () => {
    const { container } = draw([file('r.go', { diff: '', status: 'renamed' }), file('b.png', { diff: '' })]);
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    expect([...container.querySelectorAll('.pr-file-note')].map((note) => note.textContent)).toEqual(['Renamed, nothing else changed.', 'No text changed: a binary file, or an empty one.']);
    expect(container.querySelector('.pr-file-note button')).toBeNull();
    expect(noDiffWords(file('x', { diff: '' }))).toContain('binary');
  });
});

describe('the part', () => {
  test('reading, a failure that can be tried again, and a cut list that points to GitLab', () => {
    const reading = ctxOf(makeCtl().ctl);
    expect(render(<Changes ctx={reading} />).container.textContent).toContain('Reading changed files…');
    const load = vi.spyOn(controller, 'loadPart').mockResolvedValue(undefined);
    const failed = ctxOf(makeCtl().ctl);
    failed.detail.changes.error = 'Gone';
    render(<Changes ctx={failed} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(load).toHaveBeenCalledWith(failed.ctl, 12, 'changes');
    const cut = ctxOf(makeCtl().ctl);
    Object.assign(cut.detail.changes, { data: [file('a.go')], truncated: true });
    render(<Changes ctx={cut} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open all on GitLab' }));
    expect(world.api.openExternal).toHaveBeenCalledWith(`${cut.head.url}/diffs`);
  });
});
