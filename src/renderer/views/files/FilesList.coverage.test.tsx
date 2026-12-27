// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar's Files list (FilesList.tsx) beyond its golden: a pinned row or a pinned project's group moved by
// dragging, with the marks that say where it would land, and a row with no path to show.
import { cleanup, createEvent, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/page-doubles/cov12-dom';
import { FilesList } from './FilesList';
import type { FilesListActions, FilesListHelpers, FilesListProps, GroupModel, PinnedDrag, Pins, RowModel } from './FilesList';

const PIN_TYPE = 'application/x-test-pin';
const PROJECT_TYPE = 'application/x-test-project';
const PATHS = ['/p/a.md', '/p/b.md', '/p/c.md'];
/** The path at `index` (a drag carries a string). */
const path = (index: number): string => must(PATHS[index]);
const PINS: Pins = { type: PIN_TYPE, paths: PATHS };

const helpers: FilesListHelpers = {
  starIconSvg: (on) => `<i class="star-${on}"></i>`,
  fileIconHtml: () => '<i class="file"></i>',
  scheduleIcon: () => '<i class="schedule"></i>',
  closeIcon: () => '<i class="close"></i>',
  formatDate: (date) => `date:${date.getUTCFullYear()}`,
};

const move = vi.fn<(id: string, index: number | null) => void>();
const moveProject = vi.fn<(id: string, index: number | null) => void>();
const make = (): FilesListActions => ({
  clickRow: vi.fn(),
  contextRow: vi.fn(),
  toggleFilePinned: vi.fn(),
  closeListed: vi.fn(),
  removeFromList: vi.fn(),
  toggleProjectPinned: vi.fn(),
  contextProject: vi.fn(),
  toggleGroup: vi.fn(),
  fileDrag: (pins): PinnedDrag => ({ type: pins.type, ids: () => pins.paths, move }),
  projectDrag: (): PinnedDrag => ({ type: PROJECT_TYPE, ids: () => ['one', 'two', 'three'], move: moveProject }),
  openSelected: vi.fn(),
  clearSelection: vi.fn(),
});

const rowOf = (filePath: string, over: object = {}): RowModel => ({
  file: { filePath, filename: filePath.split('/').pop() ?? filePath, displayPath: `~${filePath}`, modified: Date.UTC(2026, 0, 1), ...over },
  kind: { agent: false, opened: true, pinned: true, pins: PINS },
});
const GROUP: GroupModel = {
  key: 'one',
  label: 'One',
  className: 'g',
  project: { key: 'one', pinned: true, shownPinned: PATHS },
  rows: PATHS.map((p) => rowOf(p)),
};

function show(group: GroupModel = GROUP, over: Partial<FilesListProps> = {}) {
  const actions = make();
  const view = render(<FilesList view={{ empty: null, groups: [group] }} selection={new Set()} active={null} collapsed={new Map()} helpers={helpers} actions={actions} {...over} />);
  const rows = Array.from(view.container.querySelectorAll<HTMLElement>('.memory-item'));
  return { ...view, actions, rows, header: must(view.container.querySelector<HTMLElement>('.project-header')), group: must(view.container.querySelector<HTMLElement>('.project-group')) };
}

/** A drag event as a browser makes it: with a data transfer, and where the pointer is. */
function drag(type: 'dragStart' | 'dragOver' | 'dragLeave' | 'drop' | 'dragEnd', target: Element, init: { types?: string[]; data?: string; y?: number; related?: Node | null } = {}) {
  const dataTransfer = { types: init.types ?? [], setData: vi.fn(), getData: vi.fn(() => init.data ?? ''), effectAllowed: '', dropEffect: '' };
  const event = createEvent[type](target, { dataTransfer });
  Object.defineProperty(event, 'clientY', { value: init.y ?? 0 });
  Object.defineProperty(event, 'relatedTarget', { value: init.related ?? null });
  fireEvent(target, event);
  return { dataTransfer, event };
}

afterEach(() => {
  cleanup();
  move.mockReset();
  moveProject.mockReset();
});

describe('moving a pinned row', () => {
  test('dragging a row marks it, and the data carries its path', () => {
    const { rows } = show();
    const first = must(rows[0]);
    const { dataTransfer } = drag('dragStart', first);
    expect(dataTransfer.setData).toHaveBeenCalledWith(PIN_TYPE, PATHS[0]);
    expect(dataTransfer.effectAllowed).toBe('move');
    expect(first).toHaveClass('is-dragging');
    drag('dragEnd', first);
    expect(first).not.toHaveClass('is-dragging');
  });

  test('over the upper half of a row the drop would land before it, over the lower half after it', () => {
    const { rows } = show();
    const target = must(rows[1]);
    const over = drag('dragOver', target, { types: [PIN_TYPE], y: 0 });
    expect(over.event.defaultPrevented).toBe(true);
    expect(over.dataTransfer.dropEffect).toBe('move');
    expect(target).toHaveClass('drop-before');
    drag('dragOver', target, { types: [PIN_TYPE], y: 0 });
    expect(target).toHaveClass('drop-before');
    drag('dragOver', target, { types: [PIN_TYPE], y: 5 });
    expect(target).toHaveClass('drop-after');
    expect(target).not.toHaveClass('drop-before');
    drag('dragOver', must(rows[2]), { types: [PIN_TYPE], y: 5 });
    expect(target).not.toHaveClass('drop-after');
    expect(must(rows[2])).toHaveClass('drop-after');
    drag('dragEnd', target);
  });

  test('something else dragged over a row is not accepted; nor is a drag with no data transfer', () => {
    const { rows } = show();
    const target = must(rows[1]);
    expect(drag('dragOver', target, { types: ['text/plain'] }).event.defaultPrevented).toBe(false);
    fireEvent.dragOver(target);
    expect(target).not.toHaveClass('drop-before');
    expect(target).not.toHaveClass('drop-after');
  });

  test("leaving the row takes the mark away, moving inside it does not; another row's mark is left alone", () => {
    const { rows } = show();
    const target = must(rows[1]);
    drag('dragOver', target, { types: [PIN_TYPE], y: 5 });
    drag('dragLeave', target, { related: must(target.querySelector('.session-row')) });
    expect(target).toHaveClass('drop-after');
    drag('dragLeave', must(rows[0]), { related: document.body });
    expect(target).toHaveClass('drop-after');
    drag('dragLeave', target, { related: document.body });
    expect(target).not.toHaveClass('drop-after');
  });

  test('a drop moves the dragged row to where it would land, and clears the marks', () => {
    const { rows } = show();
    const target = must(rows[2]);
    drag('dragOver', target, { types: [PIN_TYPE], y: 5 });
    const dropped = drag('drop', target, { types: [PIN_TYPE], data: path(0), y: 5 });
    expect(dropped.event.defaultPrevented).toBe(true);
    expect(move).toHaveBeenCalledWith(PATHS[0], 2);
    expect(target).not.toHaveClass('drop-after');
    drag('drop', must(rows[0]), { types: [PIN_TYPE], data: path(2), y: 0 });
    expect(move).toHaveBeenLastCalledWith(PATHS[2], 0);
  });

  test('a drop onto the row itself, or of something else, moves nothing', () => {
    const { rows } = show();
    drag('drop', must(rows[1]), { types: [PIN_TYPE], data: path(1), y: 5 });
    drag('drop', must(rows[1]), { types: ['text/plain'], data: path(0) });
    drag('drop', must(rows[1]), { types: [PIN_TYPE], data: '/elsewhere.md' });
    expect(move).not.toHaveBeenCalled();
  });

  test('a row that is not pinned, or has no group of pins, cannot be dragged', () => {
    const loose = {
      ...GROUP,
      rows: [
        { ...rowOf('/p/a.md'), kind: { agent: false, opened: true, pinned: false } },
        { ...rowOf('/p/b.md'), kind: { agent: false, opened: true, pinned: true } },
      ],
    };
    const { rows } = show(loose);
    expect(rows.map((row) => row.getAttribute('draggable'))).toEqual([null, null]);
    drag('drop', must(rows[0]), { types: [PIN_TYPE], data: path(1) });
    expect(move).not.toHaveBeenCalled();
  });
});

describe('moving a pinned project', () => {
  test('its header is the handle, and the group takes the drop', () => {
    const { header, group } = show();
    const { dataTransfer } = drag('dragStart', header);
    expect(dataTransfer.setData).toHaveBeenCalledWith(PROJECT_TYPE, 'one');
    expect(group).toHaveClass('is-dragging');
    drag('dragOver', group, { types: [PROJECT_TYPE], y: 0 });
    expect(group).toHaveClass('drop-before');
    drag('dragOver', group, { types: [PROJECT_TYPE], y: 9 });
    expect(group).toHaveClass('drop-after');
    drag('drop', group, { types: [PROJECT_TYPE], data: 'three', y: 9 });
    expect(moveProject).toHaveBeenCalledWith('three', 1);
    drag('dragEnd', header);
    expect(group).not.toHaveClass('is-dragging');
  });

  test('a group that is not pinned has no drag and no marks', () => {
    const { group, header } = show({ ...GROUP, project: { key: 'one', pinned: false, shownPinned: [] }, rows: [] });
    expect(header.getAttribute('draggable')).toBeNull();
    drag('dragOver', group, { types: [PROJECT_TYPE] });
    expect(group).not.toHaveClass('drop-before');
  });
});

describe('a row', () => {
  test('without a path to show, the line is empty', () => {
    const { container } = show({ ...GROUP, rows: [rowOf('/p/a.md', { displayPath: undefined })] });
    expect(must(container.querySelector('.session-id')).textContent).toBe('');
  });
});
