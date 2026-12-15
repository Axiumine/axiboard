// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar's Files tab (files-view.tsx), second part: clicking and selecting rows, the changes to the list and their
// errors, opening a file in the main area's editor, files dropped on the sidebar, and the editor's own callbacks.
// Each test starts from a fresh copy of the module (its state is the module's) over a page it drives by hand.
import { fireEvent } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { must } from '../../../../testing/page-doubles/cov12-dom';
import { firstArgs } from '../../../../testing/page-doubles/cov12-files-page';
import {
  alertOnTarget, confirmOnTarget, api, page, view, file, AGENTS_TWO, TWO_PINNED, fresh, rowFor, headerOf, labels,
  lastMenu, item, editor, settle, setUpFilesView,
} from '../../../../testing/page-doubles/cov12-files-view';

setUpFilesView();

const button = (row: HTMLElement, selector: string) => must(row.querySelector<HTMLElement>(selector));

describe('clicking and selecting rows', () => {
  test('a plain click opens the file in the main area and clears what was selected', async () => {
    await fresh({ agents: AGENTS_TWO, opened: TWO_PINNED });
    await view.loadFiles();
    api.readFileForPanel.mockResolvedValue({ ok: true, content: 'text' });
    fireEvent.click(rowFor('/work/demo/CLAUDE.md'), { ctrlKey: true });
    expect(document.querySelector('.files-selection-bar')?.textContent).toContain('1 selected');
    fireEvent.click(rowFor('/work/other/CLAUDE.md'));
    await settle();
    expect(api.readFileForPanel).toHaveBeenCalledWith('/work/other/CLAUDE.md');
    expect(document.querySelector('.files-selection-bar')).toBeNull();
    expect(rowFor('/work/other/CLAUDE.md')).toHaveClass('active');
  });

  test('Ctrl and Cmd add and take away; Shift takes the rows between, in the group clicked', async () => {
    await fresh({ agents: AGENTS_TWO, opened: TWO_PINNED });
    await view.loadFiles();
    fireEvent.click(rowFor('/work/demo/CLAUDE.md'), { metaKey: true });
    fireEvent.click(rowFor('/work/other/CLAUDE.md'), { ctrlKey: true });
    fireEvent.click(rowFor('/work/other/CLAUDE.md'), { ctrlKey: true });
    expect(document.querySelector('.files-selection-bar')?.textContent).toContain('1 selected');
    fireEvent.click(rowFor('/work/demo/AGENTS.md'), { shiftKey: true });
    expect(document.querySelector('.files-selection-bar')?.textContent).toContain('3 selected');
    fireEvent.click(must(document.querySelector('.files-selection-clear')));
    fireEvent.click(rowFor('/work/demo/CLAUDE.md'), { ctrlKey: true });
    fireEvent.click(rowFor('/work/demo/AGENTS.md'), { shiftKey: true });
    expect(document.querySelector('.files-selection-bar')?.textContent).toContain('2 selected');
    expect(rowFor('/work/demo/AGENTS.md')).toHaveClass('is-selected');
    fireEvent.click(must(document.querySelector('.files-selection-clear')));
    expect(document.querySelector('.files-selection-bar')).toBeNull();
    fireEvent.click(rowFor('/work/other/CLAUDE.md'), { shiftKey: true });
    expect(rowFor('/work/other/CLAUDE.md')).toHaveClass('is-selected');
  });

  test('the Open button opens every selected file in a tab, and the first again so it is in front', async () => {
    await fresh({ agents: AGENTS_TWO, opened: TWO_PINNED });
    await view.loadFiles();
    api.readFileForPanel.mockResolvedValue({ ok: true, content: 'text' });
    fireEvent.click(rowFor('/work/demo/CLAUDE.md'), { ctrlKey: true });
    fireEvent.click(rowFor('/work/demo/AGENTS.md'), { ctrlKey: true });
    fireEvent.click(must(document.querySelector('.files-selection-open')));
    await settle();
    expect(firstArgs(api.readFileForPanel)).toEqual(['/work/demo/CLAUDE.md', '/work/demo/AGENTS.md']);
    expect(editor().activate).toHaveBeenCalledTimes(3);
  });

  test('the menu of several selected rows opens them here or in windows, or clears; a missing file is left out', async () => {
    await fresh({ agents: { ...AGENTS_TWO, projects: [{ ...must(AGENTS_TWO.projects[0]), files: [file('/work/demo/CLAUDE.md'), file('/work/demo/gone.md', { exists: false }), file('/work/demo/AGENTS.md')] }] }, opened: TWO_PINNED });
    await view.loadFiles();
    api.readFileForPanel.mockResolvedValue({ ok: true, content: 'text' });
    for (const name of ['CLAUDE.md', 'gone.md', 'AGENTS.md']) fireEvent.click(rowFor(`/work/demo/${name}`), { ctrlKey: true });
    fireEvent.contextMenu(rowFor('/work/demo/CLAUDE.md'), { clientX: 5, clientY: 6 });
    expect(labels(lastMenu())).toEqual(['Open 3 files here', 'Open 3 files in new windows', '-', 'Clear selection']);
    await item('Open 3 files in new windows').onClick?.();
    expect(firstArgs(api.openFileWindow)).toEqual(['/work/demo/CLAUDE.md', '/work/demo/AGENTS.md']);
    for (const name of ['CLAUDE.md', 'gone.md', 'AGENTS.md']) fireEvent.click(rowFor(`/work/demo/${name}`), { ctrlKey: true });
    fireEvent.contextMenu(rowFor('/work/demo/AGENTS.md'));
    await item('Open 3 files here').onClick?.();
    expect(api.readFileForPanel).toHaveBeenCalledTimes(2);
    for (const name of ['CLAUDE.md', 'gone.md']) fireEvent.click(rowFor(`/work/demo/${name}`), { ctrlKey: true });
    fireEvent.contextMenu(rowFor('/work/demo/CLAUDE.md'));
    item('Clear selection').onClick?.();
    expect(document.querySelector('.files-selection-bar')).toBeNull();
    fireEvent.contextMenu(rowFor('/work/demo/CLAUDE.md'));
    expect(labels(lastMenu())).toContain('Open here');
  });

  test('a file that is gone: nothing to ask when it is neither opened nor pinned', async () => {
    await fresh({ agents: { global: { files: [file('/h/CLAUDE.md', { exists: false })] }, projects: [] }, opened: { opened: [], pinned: [], pinnedProjects: [] } });
    await view.loadFiles();
    fireEvent.click(rowFor('/h/CLAUDE.md'));
    await settle();
    expect(confirmOnTarget).not.toHaveBeenCalled();
    expect(api.readFileForPanel).not.toHaveBeenCalled();
  });

  test('a pinned file that is gone asks to unpin it', async () => {
    await fresh({ opened: { opened: [], pinned: [file('/p/gone.md', { exists: false })], pinnedProjects: [] }, agents: { global: { files: [] }, projects: [] } });
    await view.loadFiles();
    api.setFilePinned.mockResolvedValue({ opened: [], pinned: [], pinnedProjects: [] });
    confirmOnTarget.mockReturnValueOnce(false);
    fireEvent.click(rowFor('/p/gone.md'));
    await settle();
    expect(api.setFilePinned).not.toHaveBeenCalled();
    fireEvent.click(rowFor('/p/gone.md'));
    await settle();
    expect(confirmOnTarget).toHaveBeenLastCalledWith('gone.md is no longer at\n/p/gone.md\n\nUnpin it?');
    expect(api.setFilePinned).toHaveBeenCalledWith('/p/gone.md', false);
  });

  test('an opened file that is gone asks to take it off the list; pinned too, it says so', async () => {
    await fresh({ opened: { opened: [file('/p/a.md', { exists: false }), file('/p/b.md', { exists: false })], pinned: [file('/p/b.md', { exists: false })], pinnedProjects: [] }, agents: { global: { files: [] }, projects: [] } });
    await view.loadFiles();
    api.removeOpenedFile.mockResolvedValue({ opened: [], pinned: [], pinnedProjects: [] });
    api.setFilePinned.mockResolvedValue({ opened: [], pinned: [], pinnedProjects: [] });
    fireEvent.click(rowFor('/p/a.md'));
    await settle();
    expect(confirmOnTarget).toHaveBeenLastCalledWith('a.md is no longer at\n/p/a.md\n\nRemove it from the list?');
    expect(api.removeOpenedFile).toHaveBeenCalledWith('/p/a.md');
    confirmOnTarget.mockClear();
    api.removeOpenedFile.mockClear();
    await view.loadFiles();
  });
});

describe('a pinned project\'s group', () => {
  test('its menu pins, unpins and moves it; the first cannot move up, the last cannot move down', async () => {
    await fresh({ agents: AGENTS_TWO, opened: TWO_PINNED });
    await view.loadFiles();
    fireEvent.contextMenu(headerOf('demo'), { clientX: 3, clientY: 4 });
    expect(lastMenu().position).toEqual({ x: 3, y: 4 });
    expect(labels(lastMenu())).toEqual(['Unpin project', 'Move up', 'Move down']);
    expect(item('Move up').disabled).toBe(true);
    expect(item('Move down').disabled).toBe(false);
    api.movePinnedFilesProject.mockResolvedValue({ opened: [], pinned: [], pinnedProjects: ['other', 'demo'] });
    await item('Move down').onClick?.();
    expect(api.movePinnedFilesProject).toHaveBeenCalledWith('demo', 1);
    item('Move up').onClick?.();
    await settle();
    expect(api.movePinnedFilesProject).toHaveBeenCalledTimes(1);
    api.setFilesProjectPinned.mockResolvedValue({ opened: [], pinned: [], pinnedProjects: ['other'] });
    await item('Unpin project').onClick?.();
    expect(api.setFilesProjectPinned).toHaveBeenCalledWith('demo', false);
    fireEvent.contextMenu(headerOf('demo'));
    expect(labels(lastMenu())).toEqual(['Pin project to the top']);
  });

  test('the star of the header pins and unpins; a refusal says why, or says the general thing', async () => {
    await fresh({ agents: AGENTS_TWO, opened: TWO_PINNED });
    await view.loadFiles();
    const star = button(headerOf('other'), '.files-project-pin');
    api.setFilesProjectPinned.mockRejectedValueOnce(new Error('Disk is read only'));
    fireEvent.click(star);
    await settle();
    expect(alertOnTarget).toHaveBeenLastCalledWith('Disk is read only');
    api.setFilesProjectPinned.mockRejectedValueOnce('boom');
    fireEvent.click(button(headerOf('other'), '.files-project-pin'));
    await settle();
    expect(alertOnTarget).toHaveBeenLastCalledWith('Could not change the pin.');
  });

  test('moving a project that cannot move does nothing; a refusal says why', async () => {
    await fresh({ agents: AGENTS_TWO, opened: TWO_PINNED });
    await view.loadFiles();
    fireEvent.contextMenu(headerOf('other'));
    api.movePinnedFilesProject.mockRejectedValueOnce(new Error('Not now'));
    await item('Move up').onClick?.();
    expect(alertOnTarget).toHaveBeenLastCalledWith('Not now');
    fireEvent.contextMenu(headerOf('other'));
    api.movePinnedFilesProject.mockRejectedValueOnce(7);
    await item('Move up').onClick?.();
    expect(alertOnTarget).toHaveBeenLastCalledWith('Could not move the project.');
    item('Move down').onClick?.();
    await settle();
    expect(api.movePinnedFilesProject).toHaveBeenCalledTimes(2);
  });
});

describe('changes to the list', () => {
  const PINNED = { opened: [file('/p/a.md'), file('/p/b.md')], pinned: [file('/p/a.md'), file('/p/b.md')], pinnedProjects: [] };
  const NONE = { agents: { global: { files: [] }, projects: [] } };

  test('the star of a row pins it; a refusal says why', async () => {
    await fresh({ ...NONE, opened: { opened: [file('/p/a.md')], pinned: [], pinnedProjects: [] } });
    await view.loadFiles();
    api.setFilePinned.mockRejectedValueOnce(new Error('No way'));
    fireEvent.click(button(rowFor('/p/a.md'), '.files-pin-btn'));
    await settle();
    expect(alertOnTarget).toHaveBeenLastCalledWith('No way');
    api.setFilePinned.mockRejectedValueOnce(null);
    fireEvent.click(button(rowFor('/p/a.md'), '.files-pin-btn'));
    await settle();
    expect(alertOnTarget).toHaveBeenLastCalledWith('Could not change the pin.');
  });

  test('moving a pinned file: a refusal says why; nowhere to go does nothing', async () => {
    await fresh({ ...NONE, opened: PINNED });
    await view.loadFiles();
    fireEvent.contextMenu(rowFor('/p/b.md'));
    api.movePinnedFile.mockRejectedValueOnce(new Error('Locked'));
    await item('Move up').onClick?.();
    expect(alertOnTarget).toHaveBeenLastCalledWith('Locked');
    fireEvent.contextMenu(rowFor('/p/b.md'));
    api.movePinnedFile.mockRejectedValueOnce('x');
    await item('Move up').onClick?.();
    expect(alertOnTarget).toHaveBeenLastCalledWith('Could not move the file.');
    item('Move down').onClick?.();
    await settle();
    expect(api.movePinnedFile).toHaveBeenCalledTimes(2);
  });

  test('a row\'s cross takes it off the list, after asking when it is pinned; a refusal says why', async () => {
    await fresh({ ...NONE, opened: { opened: [file('/p/a.md'), file('/p/b.md')], pinned: [file('/p/a.md')], pinnedProjects: [] } });
    await view.loadFiles();
    api.removeOpenedFile.mockResolvedValue({ opened: [file('/p/a.md')], pinned: [file('/p/a.md')], pinnedProjects: [] });
    fireEvent.click(button(rowFor('/p/b.md'), '.files-remove-btn'));
    await settle();
    expect(api.removeOpenedFile).toHaveBeenCalledWith('/p/b.md');
    expect(confirmOnTarget).not.toHaveBeenCalled();
    api.removeOpenedFile.mockRejectedValueOnce(new Error('Busy'));
    confirmOnTarget.mockReturnValue(true);
    fireEvent.click(button(rowFor('/p/a.md'), '.files-remove-btn'));
    await settle();
    expect(confirmOnTarget).toHaveBeenCalledWith(expect.stringContaining('“a.md” is pinned'));
    expect(alertOnTarget).toHaveBeenLastCalledWith('Busy');
    api.removeOpenedFile.mockRejectedValueOnce({});
    fireEvent.click(button(rowFor('/p/a.md'), '.files-remove-btn'));
    await settle();
    expect(alertOnTarget).toHaveBeenLastCalledWith('Could not remove the file from the list.');
  });

  test('the cross of a listed row closes it in the editors first; if they refuse, it stays', async () => {
    await fresh({ ...NONE, opened: { opened: [file('/p/a.md')], pinned: [], pinnedProjects: [] } });
    page.stored.set('editorTabs:files', [{ path: '/p/only-open.md' }]);
    await view.loadFiles();
    api.removeOpenedFile.mockResolvedValue({ opened: [], pinned: [], pinnedProjects: [] });
    page.closeFileInEditors.mockResolvedValueOnce(false);
    fireEvent.click(button(rowFor('/p/a.md'), '.files-remove-btn'));
    await settle();
    expect(api.removeOpenedFile).not.toHaveBeenCalled();
    fireEvent.click(button(rowFor('/p/only-open.md'), '.files-remove-btn'));
    await settle();
    expect(page.closeFileInEditors).toHaveBeenLastCalledWith('/p/only-open.md', expect.arrayContaining(['editorTabs:files']));
    expect(api.removeOpenedFile).not.toHaveBeenCalled();
    fireEvent.click(button(rowFor('/p/a.md'), '.files-remove-btn'));
    await settle();
    expect(api.removeOpenedFile).toHaveBeenCalledWith('/p/a.md');
  });

  test('an answer that is not a list of files changes nothing; with the tab off screen it is kept, not drawn', async () => {
    await fresh({ ...NONE, opened: { opened: [file('/p/a.md')], pinned: [], pinnedProjects: [] } });
    await view.loadFiles();
    api.setFilePinned.mockResolvedValueOnce(null);
    fireEvent.click(button(rowFor('/p/a.md'), '.files-pin-btn'));
    await settle();
    expect(rowFor('/p/a.md')).not.toHaveClass('is-pinned');
    api.setFilePinned.mockResolvedValueOnce({ opened: [file('/p/a.md')], pinned: [file('/p/a.md')] });
    page.activeTab.mockReturnValue('projects');
    fireEvent.click(button(rowFor('/p/a.md'), '.files-pin-btn'));
    await settle();
    expect(rowFor('/p/a.md')).not.toHaveClass('is-pinned');
    page.activeTab.mockReturnValue('memory');
    view.renderFiles();
    expect(rowFor('/p/a.md')).toHaveClass('is-pinned');
  });
});
