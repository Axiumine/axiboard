// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// settings.tsx: the Settings tab around its React form: the project's picture, the tab drawn into the page, and the "Saved" mark.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { first } from '../../../../testing/must';

const bags = await vi.hoisted(async () => {
  const { spyBag } = await import('../../../../testing/spy-bag');
  return { own: spyBag('saveProjectIcon', 'showSavedFlash'), shell: spyBag('renderOverview'), more: spyBag('loadProjects', 'makeProjectIcon', 'pickProjectIconFile', 'treeCopiesOf'), maybeMore: spyBag('renderProjectLanguageServers', 'shortProjectPath') };
});
const mocks = vi.hoisted(() => ({ alert: vi.fn(), ui: { savedFlash: undefined as { id?: string; until: number } | undefined } }));

vi.mock('./shell-calls', () => ({ own: bags.shell }));
vi.mock('./shell-state', () => ({ ui: () => mocks.ui }));
vi.mock('./tabs-calls', () => ({ own: bags.own }));
vi.mock('./tabs-page', () => ({ more: bags.more, maybeMore: bags.maybeMore }));
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: mocks.alert }));
vi.mock('./CwdField', () => ({ buildCwdField: () => 'cwd' }));
vi.mock('./TrackSettingsRow', () => ({ buildTrackSettingsRow: () => 'row' }));
vi.mock('./ProjectSettings', async () => {
  const { useDraw } = await import('./draw');
  return {
    ProjectSettings: () => (
      <div>
        <span id="draw">{useDraw()}</span>
        <div id="ws-set-lsp" />
        <div id="ws-set-lsp-detect" />
        <span id="saved-mark" />
      </div>
    ),
  };
});

import { chooseProjectIcon, flashSaved, renderSettings, saveProjectIcon, shortPathLabel, showSavedFlash } from './settings';
import type { ShellProject } from './shell-state';
import { partly } from '../../../../testing/stand-in';

const { own, shell, more, maybeMore } = bags;
const project = partly<ShellProject>({ id: 'p1' });
const api = { setProjectIcon: vi.fn() };
let body: HTMLElement;

beforeEach(() => {
  vi.resetAllMocks();
  window.api = partly<typeof window.api>(api);
  mocks.ui.savedFlash = undefined;
  body = document.createElement('div');
  document.body.replaceChildren(body);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('chooseProjectIcon', () => {
  test('does nothing when no picture was picked', async () => {
    more.pickProjectIconFile.mockResolvedValue(null);
    await chooseProjectIcon(project);
    expect(more.makeProjectIcon).not.toHaveBeenCalled();
    expect(own.saveProjectIcon).not.toHaveBeenCalled();
  });

  test('makes the picture and keeps it', async () => {
    const file = new File(['x'], 'a.png');
    more.pickProjectIconFile.mockResolvedValue(file);
    more.makeProjectIcon.mockResolvedValue('data:png');
    await chooseProjectIcon(project);
    expect(more.makeProjectIcon).toHaveBeenCalledWith(file);
    expect(own.saveProjectIcon).toHaveBeenCalledWith(project, 'data:png');
  });

  test('a picture that cannot be made is reported and not kept', async () => {
    more.pickProjectIconFile.mockResolvedValue(new File(['x'], 'a.png'));
    more.makeProjectIcon.mockRejectedValue(new Error('too large'));
    await chooseProjectIcon(project);
    expect(mocks.alert).toHaveBeenCalledWith('too large');
    expect(own.saveProjectIcon).not.toHaveBeenCalled();
  });
});

describe('saveProjectIcon', () => {
  test('puts the new picture in every copy of the project, then draws the page and loads the projects again', async () => {
    const copies = [{ id: 'p1' }, { id: 'p1' }] as Array<Record<string, unknown>>;
    more.treeCopiesOf.mockReturnValue(copies);
    api.setProjectIcon.mockResolvedValue({ project: { icon: 'png', iconUrl: 'file:///icon.png' } });
    await saveProjectIcon(project, 'data:png');
    expect(api.setProjectIcon).toHaveBeenCalledWith('p1', 'data:png');
    expect(more.treeCopiesOf).toHaveBeenCalledWith('p1');
    expect(copies).toEqual([
      { id: 'p1', icon: 'png', iconUrl: 'file:///icon.png' },
      { id: 'p1', icon: 'png', iconUrl: 'file:///icon.png' },
    ]);
    expect(shell.renderOverview).toHaveBeenCalledTimes(1);
    expect(more.loadProjects).toHaveBeenCalledTimes(1);
  });

  test('a refusal is reported and nothing changes', async () => {
    api.setProjectIcon.mockResolvedValue({ error: 'too big', project: {} });
    await saveProjectIcon(project, null);
    expect(mocks.alert).toHaveBeenCalledWith('too big');
    expect(shell.renderOverview).not.toHaveBeenCalled();
    expect(more.loadProjects).not.toHaveBeenCalled();
  });
});

describe('renderSettings', () => {
  test('draws the form into the body, numbering each draw, and hands the language servers their elements', () => {
    renderSettings(project, body);
    expect(first(body, '#draw').textContent).toBe('1');
    renderSettings(project, body);
    expect(first(body, '#draw').textContent).toBe('2');
    expect(maybeMore.renderProjectLanguageServers).toHaveBeenLastCalledWith(project, first(body, '#ws-set-lsp'), first(body, '#ws-set-lsp-detect'));
  });

  test('a "Saved" mark that is still on is put back on its element, as the tab draws again', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    mocks.ui.savedFlash = { id: 'saved-mark', until: 1600 };
    renderSettings(project, body);
    expect(own.showSavedFlash).toHaveBeenCalledWith(first(body, '#saved-mark'), 600);
  });

  test.each([
    ['there is none', undefined],
    ['it is over', { id: 'saved-mark', until: 500 }],
    ['it names no element', { until: 1600 }],
    ['its element is gone', { id: 'gone', until: 1600 }],
  ])('puts nothing back when %s', (_name, flash) => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    mocks.ui.savedFlash = flash;
    renderSettings(project, body);
    expect(own.showSavedFlash).not.toHaveBeenCalled();
  });
});

describe('the "Saved" mark', () => {
  test('flashSaved remembers the element for the redraw of the tab and shows the mark', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    const mark = document.createElement('span');
    mark.id = 'mark';
    flashSaved(mark);
    expect(mocks.ui.savedFlash).toEqual({ id: 'mark', until: 2600 });
    expect(own.showSavedFlash).toHaveBeenCalledWith(mark, 1600);
  });

  test('flashSaved with no element does nothing', () => {
    flashSaved(null);
    flashSaved(undefined);
    expect(own.showSavedFlash).not.toHaveBeenCalled();
    expect(mocks.ui.savedFlash).toBeUndefined();
  });

  test('showSavedFlash lights the mark for the time given, and a second flash starts the time again', () => {
    vi.useFakeTimers();
    const mark = document.createElement('span');
    showSavedFlash(mark, 1000);
    expect(mark.classList.contains('on')).toBe(true);
    vi.advanceTimersByTime(800);
    showSavedFlash(mark, 1000);
    vi.advanceTimersByTime(800);
    expect(mark.classList.contains('on')).toBe(true);
    vi.advanceTimersByTime(200);
    expect(mark.classList.contains('on')).toBe(false);
  });
});

describe('shortPathLabel', () => {
  test("is the page's short form of a path", () => {
    maybeMore.shortProjectPath.mockReturnValue('~/demo');
    expect(shortPathLabel('/home/user/demo')).toBe('~/demo');
    expect(maybeMore.shortProjectPath).toHaveBeenCalledWith('/home/user/demo');
  });
});
