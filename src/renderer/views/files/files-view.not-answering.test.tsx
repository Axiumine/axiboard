// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Files tab (files-view.tsx, not-answering.ts) over files that do not answer: not told as gone, no removal offered
// for it, a click and the menu look again before they open, and the drafts' rows the same.
import { fireEvent } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { alertOnTarget, confirmOnTarget, api, page, view, file, NONE, fresh, rows, rowFor, item, lastMenu, editor, settle, setUpFilesView } from '../../../../testing/page-doubles/cov12-files-view';
import { callsOf } from '../../../../testing/must';

setUpFilesView();

const AWAY = { exists: false, unreachable: true };
const lists = (extra: object) => ({ opened: [file('/p/a.md', extra)], pinned: [], pinnedProjects: [] });
const meta = (filePath: string): string | null | undefined => rowFor(filePath).querySelector('.session-meta')?.textContent;
const CANNOT = 'a.md cannot be reached now at\n/p/a.md\n\nTry again in a moment.';

/** The tab with one opened file that does not answer. */
async function withOneAway(): Promise<void> {
  await fresh({ ...NONE, opened: lists(AWAY) });
  api.readFileForPanel.mockResolvedValue({ ok: true, content: 'text' });
  await view.loadFiles();
}

describe('a file that does not answer', () => {
  test('its row says so, and a click that finds it still away says so without offering to remove it', async () => {
    await withOneAway();
    expect(meta('/p/a.md')).toBe('Cannot be reached now');
    expect(rowFor('/p/a.md')).toHaveClass('is-missing');
    fireEvent.click(rowFor('/p/a.md'));
    await settle();
    expect(api.getOpenedFiles).toHaveBeenCalledTimes(2);
    expect(alertOnTarget).toHaveBeenCalledWith(CANNOT);
    expect(confirmOnTarget).not.toHaveBeenCalled();
    expect(api.readFileForPanel).not.toHaveBeenCalled();
  });

  test('a click that finds it back opens it; one that finds it gone offers to remove it', async () => {
    await withOneAway();
    api.getOpenedFiles.mockResolvedValue(lists({}));
    fireEvent.click(rowFor('/p/a.md'));
    await settle();
    expect(api.readFileForPanel).toHaveBeenCalledWith('/p/a.md');
    expect(alertOnTarget).not.toHaveBeenCalled();

    await withOneAway();
    api.getOpenedFiles.mockResolvedValue(lists({ exists: false }));
    confirmOnTarget.mockReturnValue(false);
    fireEvent.click(rowFor('/p/a.md'));
    await settle();
    expect(confirmOnTarget).toHaveBeenCalledWith('a.md is no longer at\n/p/a.md\n\nRemove it from the list?');
  });

  test('a click on one the list has no more does nothing', async () => {
    await withOneAway();
    api.getOpenedFiles.mockResolvedValue(NONE.opened);
    fireEvent.click(rowFor('/p/a.md'));
    await settle();
    expect(rows()).toHaveLength(0);
    expect(alertOnTarget).not.toHaveBeenCalled();
    expect(api.readFileForPanel).not.toHaveBeenCalled();
  });

  test('"Open here" and "Open in new window" stay, and look again before they open; reveal does not', async () => {
    await withOneAway();
    fireEvent.contextMenu(rowFor('/p/a.md'));
    expect([item('Open here').disabled, item('Open in new window').disabled, item('Show in folder').disabled]).toEqual([false, false, true]);
    await item('Open in new window').onClick?.();
    await settle();
    expect(alertOnTarget).toHaveBeenCalledWith(CANNOT);
    expect(api.openFileWindow).not.toHaveBeenCalled();

    api.getOpenedFiles.mockResolvedValue(lists({}));
    await item('Open in new window').onClick?.();
    await settle();
    expect(api.openFileWindow).toHaveBeenCalledWith('/p/a.md');
    await withOneAway();
    api.getOpenedFiles.mockResolvedValue(lists({}));
    fireEvent.contextMenu(rowFor('/p/a.md'));
    await lastMenu()
      .items.find((entry) => entry.label === 'Open here')
      ?.onClick?.();
    await settle();
    expect(api.readFileForPanel).toHaveBeenCalledWith('/p/a.md');
    expect(editor().tabs.map((tab) => tab.path)).toContain('/p/a.md');
  });
});

describe('a draft of a file that does not answer', () => {
  const draft = (extra: object) => [{ filePath: '/p/a.md', updatedAt: 1, ...extra }];

  async function withDraft(): Promise<void> {
    await fresh(NONE);
    page.activeTab.mockReturnValue('memory');
    api.listDrafts.mockResolvedValue(draft(AWAY));
    view.initFilesView();
    await view.loadFiles();
    await vi.advanceTimersByTimeAsync(0);
  }

  test('its row says so and keeps the changes, and a click looks again before it opens', async () => {
    await withDraft();
    expect(meta('/p/a.md')).toBe('Cannot be reached now · changes kept');
    fireEvent.click(rowFor('/p/a.md'));
    await settle();
    expect(alertOnTarget).toHaveBeenCalledWith(CANNOT);
    expect(api.readFileForPanel).not.toHaveBeenCalled();

    api.listDrafts.mockResolvedValue(draft({ exists: true }));
    api.readFileForPanel.mockResolvedValue({ ok: true, content: 'text' });
    fireEvent.click(rowFor('/p/a.md'));
    await settle();
    expect(api.readFileForPanel).toHaveBeenCalledWith('/p/a.md');
  });

  test('the next load of the tab, as main asks for one, looks it up again; one that answers is not read for each load', async () => {
    await withDraft();
    api.listDrafts.mockResolvedValue(draft({ exists: false }));
    await view.loadFiles();
    await settle();
    expect(meta('/p/a.md')).toBe('File not found · changes kept');
    expect(rowFor('/p/a.md')).not.toHaveClass('is-missing');
    const reads = callsOf(api.listDrafts).length;
    await view.loadFiles();
    expect(callsOf(api.listDrafts)).toHaveLength(reads);
  });
});
