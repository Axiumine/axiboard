// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Go to File (quick-open.tsx): the shortcut, the list while it is typed in, the keys, and the file it opens.
import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({
  root: '/work/shop',
  ui: { root: '/work/shop' },
  opened: vi.fn(() => Promise.resolve()),
  drawn: vi.fn(() => Promise.resolve()),
  viewer: null as HTMLElement | null,
  /** Whether the user leaves an Overview that is not saved; null with nothing to save. */
  leaves: null as boolean | null,
  selected: null as { id: string } | null,
  showTab: vi.fn(),
  place: null as object | null,
  remember: vi.fn(),
  ran: [] as string[],
  used: '',
  searched: [] as unknown[][],
  sessionCommands: [] as unknown[],
  symbols: [] as unknown[],
  commands: [] as { id: string; label: string; group: string; keys: string; run: () => void }[],
}));
vi.mock('./files-tab', () => ({
  currentFilesRoot: () => h.root,
  filesUi: () => h.ui,
  filesRoots: () => [{ path: '/work/shop', label: 'Project' }, { path: '/work/api', label: 'api' }],
  openFileInProjectEditor: h.opened,
  renderFilesTab: h.drawn,
}));
vi.mock('../overview/edit/leave', () => ({ isOverviewUnsaved: () => h.leaves !== null, leaveOverview: () => Promise.resolve(h.leaves) }));
vi.mock('../project-page/shell-state', () => ({ projectViewerEl: () => h.viewer }));
vi.mock('../project-page/routing', () => ({ showProjectTab: h.showTab, showPageTab: h.showTab }));
vi.mock('../../app/nav/current-place', () => ({ currentPlace: () => h.place }));
vi.mock('../../app/shortcuts/new-here', () => ({ projectOf: (place: { project?: object } | null) => place?.project ?? null }));
vi.mock('./search', async (original) => ({ ...await original<object>(), openFilesSearch: (...args: unknown[]) => { h.searched.push(args); } }));
vi.mock('../palette/editor-commands', () => ({ editorCommands: () => [] }));
vi.mock('../palette/git-commands', () => ({ gitCommands: () => [] }));
vi.mock('../palette/settings-commands', () => ({ settingsCommands: () => [] }));
vi.mock('../palette/session-commands', () => ({ sessionCommands: (project: unknown) => (project ? h.sessionCommands : []) }));
vi.mock('../palette/symbol-commands', () => ({ symbolCommands: () => h.symbols }));
vi.mock('../palette/palette-jumps', () => ({ paletteJumps: () => [{ id: 'project:p2', label: 'Go to project Api', group: 'Projects', keys: '', run: () => { h.ran.push('api'); } }],
  sessionsByName: () => ['Fix login', 'Plan the release'].map(label => ({ id: `session:${label}`, label, group: 'Sessions', keys: '', run: () => { h.ran.push(label); } })) }));
vi.mock('../palette/palette-commands', () => ({
  appCommands: () => [{ id: 'app:check-updates', label: 'Check for updates', group: 'App', keys: '', run: () => { h.ran.push('updates'); } }],
  paletteCommands: (_place: unknown, more: unknown[]) => [...h.commands, ...more],
  matchCommands: (commands: { label: string }[], query: string) => commands.filter(command => command.label.toLowerCase().includes(query.trim().toLowerCase())),
  rememberCommand: h.remember,
  usedFirst: (commands: { id: string }[], jumps: { id: string }[]) => [...jumps.filter(jump => jump.id === h.used), ...commands],
}));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => ({ selectedProject: () => h.selected }) }));

import { must, pick, pickOf } from '../../../../testing/dom-query';
import { goToFile } from './go-to-file';
import { onQuickOpenShortcut, openCommandPalette } from './quick-open';
import { installProjectFilesSearch } from './search-island';
import { callsOf } from '../../../../testing/must';
import { dropApi, setApi } from '../../../../testing/apptest-window';

const project = { id: 'p1' };
const listProjectFileNames = vi.fn();
const scrolled = vi.fn();
let body: HTMLElement;

const press = (over: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { code: 'KeyP', ctrlKey: true, cancelable: true, ...over });
  act(() => { onQuickOpenShortcut(event); });
  return event;
};
const dialog = (): Element | null => document.querySelector('.quick-open-overlay');
const input = (): HTMLInputElement => pickOf(document.body, '.quick-open-overlay input', HTMLInputElement);
const rows = (): (string | null)[] => [...document.querySelectorAll('.quick-open-overlay [role="option"]')].map(row => row.textContent);
const chosen = (): string | null => pick(document.body, '.quick-open-overlay [aria-selected="true"]').textContent;
const message = (): string | null => pick(document.body, '.quick-open-overlay .cmdp-empty').textContent;
const open = async (query = ''): Promise<void> => {
  press();
  await act(() => Promise.resolve());
  if (query) fireEvent.change(input(), { target: { value: query } });
};

beforeEach(() => {
  Element.prototype.scrollIntoView = scrolled;
  document.body.innerHTML = '<div id="viewer"><button id="before">x</button><div class="ws-body ws-body--files"></div></div>';
  h.viewer = pick(document.body, '#viewer');
  body = pick(document.body, '.ws-body--files');
  Object.defineProperty(body, 'offsetParent', { value: h.viewer, configurable: true });
  h.selected = project;
  h.root = h.ui.root = '/work/shop';
  h.opened.mockClear();
  h.drawn.mockClear();
  h.showTab.mockClear();
  h.remember.mockClear();
  h.ran = [];
  h.searched = [];
  h.sessionCommands = [];
  h.symbols = [];
  h.place = null;
  h.commands = [
    { id: 'settings', label: 'Settings', group: 'App', keys: '', run: () => { h.ran.push('settings'); } },
    { id: 'improve-prompt', label: 'Improve prompt', group: 'Session', keys: '⇧⌘B', run: () => { h.ran.push('improve'); } },
  ];
  listProjectFileNames.mockReset().mockResolvedValue([
    { folder: '/work/shop', files: ['notes.md', 'src/view.ts'] },
    { folder: '/work/api', files: ['.env', 'lib/view.ts'] },
  ]);
  setApi({ platform: 'linux', listProjectFileNames });
});
afterEach(() => {
  if (dialog()) fireEvent.keyDown(input(), { key: 'Escape' });
  dropApi();
});

describe('the shortcut', () => {
  test('Ctrl+P opens it over the Files tab, once, with the focus in the field and the files of every folder asked for', async () => {
    const event = press();
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(input());
    expect(message()).toBe('Reading the files…');
    expect(press().defaultPrevented).toBe(true);
    expect(document.querySelectorAll('.quick-open-overlay')).toHaveLength(1);
    expect(callsOf(listProjectFileNames)).toEqual([[['/work/shop', '/work/api']]]);
    await act(() => Promise.resolve());
    expect(message()).toBe('Type a part of a file’s name or path; ? for the prefixes.');
  });

  test('on a Mac it is Cmd+P, and Ctrl+P stays the editor’s', () => {
    setApi({ platform: 'darwin', listProjectFileNames });
    expect(press().defaultPrevented).toBe(false);
    expect(press({ ctrlKey: false, metaKey: true }).defaultPrevented).toBe(true);
  });

  test('with other keys, off the Files tab, or without a project it does nothing', () => {
    expect(press({ shiftKey: true }).defaultPrevented).toBe(false);
    expect(press({ altKey: true }).defaultPrevented).toBe(false);
    expect(press({ code: 'KeyO' }).defaultPrevented).toBe(false);
    h.selected = null;
    expect(press().defaultPrevented).toBe(false);
    h.selected = project;
    Object.defineProperty(body, 'offsetParent', { value: null, configurable: true });
    expect(press().defaultPrevented).toBe(false);
    h.viewer = null;
    expect(press().defaultPrevented).toBe(false);
    expect(dialog()).toBeNull();
  });
});

describe('the button', () => {
  test('opens the same finder as the keys, for the project of the tab it is in', () => {
    installProjectFilesSearch();
    act(() => { goToFile.run?.({ id: 'p1', root: '/work/shop' }, body); });
    expect(document.activeElement).toBe(input());
  });
});

describe('the list', () => {
  test('shows each file with its folder; the arrows go round and Enter opens the one chosen', async () => {
    await open('view');
    expect(rows()).toEqual(['view.tsapi · lib', 'view.tsProject · src']);
    expect(chosen()).toBe('view.tsapi · lib');
    fireEvent.keyDown(input(), { key: 'ArrowUp' });
    expect(chosen()).toBe('view.tsProject · src');
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    expect(chosen()).toBe('view.tsapi · lib');
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    expect(scrolled).toHaveBeenLastCalledWith({ block: 'nearest' });
    fireEvent.keyDown(input(), { key: 'a' });
    await act(() => { fireEvent.keyDown(input(), { key: 'Enter' }); return Promise.resolve(); });
    expect(dialog()).toBeNull();
    expect(h.drawn).not.toHaveBeenCalled();
    expect(h.opened).toHaveBeenCalledWith(project, 'src/view.ts', { root: '/work/shop' });
  });

  test('a file of another folder brings that folder to the front first', async () => {
    await open('.env');
    expect(rows()).toEqual(['.envapi']);
    await act(() => { fireEvent.click(must(document.querySelector('.quick-open-overlay [role="option"]'))); return Promise.resolve(); });
    expect(h.ui.root).toBe('/work/api');
    expect(h.drawn).toHaveBeenCalledWith(project, body);
    expect(h.opened).toHaveBeenCalledWith(project, '.env', { root: '/work/api' });
  });

  test('nothing alike says so, and Enter then opens nothing', async () => {
    await open('zzz');
    expect(message()).toBe('No file matches.');
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(dialog()).not.toBeNull();
    expect(h.opened).not.toHaveBeenCalled();
  });

  test('files that cannot be read are said', async () => {
    listProjectFileNames.mockRejectedValue(new Error('gone'));
    await open('view');
    expect(message()).toBe('Could not read the files of the project.');
  });
});

describe('closing', () => {
  test('Escape and a press outside close it and give the focus back; a press inside does not', async () => {
    const before = pick(document.body, '#before');
    before.focus();
    await open();
    fireEvent.mouseDown(pick(document.body, '.quick-open'));
    expect(dialog()).not.toBeNull();
    fireEvent.keyDown(input(), { key: 'Escape' });
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(before);
    await open();
    fireEvent.mouseDown(must(dialog()));
    expect(dialog()).toBeNull();
  });

  test('it closes when nothing had the focus as it opened', async () => {
    const none = vi.spyOn(document, 'activeElement', 'get').mockReturnValueOnce(null);
    await open();
    none.mockRestore();
    fireEvent.keyDown(input(), { key: 'Escape' });
    expect(dialog()).toBeNull();
  });
});

describe('the command palette', () => {
  test('Cmd+Shift+P opens it on the commands of the place, with their keys; Enter runs one, closes and remembers it', async () => {
    h.place = { kind: 'project', project };
    act(() => { openCommandPalette(); });
    await act(() => Promise.resolve());
    expect(input().value).toBe('>');
    expect(rows()).toEqual(['SettingsApp', 'Improve promptSession⇧⌘B', 'Go to fileFilesCtrl+P', 'Search in filesFilesCtrl+Shift+F', 'Search in files, ignored files includedFiles', 'Replace in filesFilesCtrl+Shift+H', 'Check for updatesApp']);
    expect(listProjectFileNames).toHaveBeenCalledOnce();
    fireEvent.change(input(), { target: { value: '>improve' } });
    expect(rows()).toEqual(['Improve promptSession⇧⌘B']);
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(dialog()).toBeNull();
    expect(h.ran).toEqual(['improve']);
    expect(h.remember).toHaveBeenCalledWith('improve-prompt');
  });

  test('a click runs a command too; nothing named says so', () => {
    act(() => { openCommandPalette(); });
    fireEvent.change(input(), { target: { value: '>zzz' } });
    expect(message()).toBe('No command matches.');
    fireEvent.change(input(), { target: { value: '>' } });
    fireEvent.click(must(document.querySelector('.quick-open-overlay [role="option"]')));
    expect(h.ran).toEqual(['settings']);
  });

  test('the Files tab’s commands search, search the ignored files, replace, and go to a file', () => {
    h.place = { kind: 'project', project };
    const choose = (label: string) => {
      act(() => { openCommandPalette(); });
      fireEvent.change(input(), { target: { value: `>${label}` } });
      fireEvent.keyDown(input(), { key: 'Enter' });
    };
    choose('Search in files');
    choose('ignored files included');
    choose('Replace in files');
    expect(h.searched).toEqual([[project], [project, { find: { includeIgnored: true } }], [project, { replace: true }]]);
    choose('Go to file');
    expect(input().value).toBe('');
    expect(input().placeholder).toBe('Go to file, > for the commands, ? for the prefixes');
  });

  test('the places it goes to come with the commands once something is typed, not before', () => {
    act(() => { openCommandPalette(); });
    expect(rows()).not.toContain('Go to project ApiProjects');
    fireEvent.change(input(), { target: { value: '>api' } });
    expect(rows()).toEqual(['Go to project ApiProjects']);
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(h.ran).toEqual(['api']);
  });

  test('a place used last is among the first rows, and stays one row once something is typed', () => {
    h.used = 'project:p2';
    act(() => { openCommandPalette(); });
    expect(rows()[0]).toBe('Go to project ApiProjects');
    fireEvent.change(input(), { target: { value: '>api' } });
    expect(rows()).toEqual(['Go to project ApiProjects']);
    h.used = '';
  });

  test('>! lists the open sessions alone, by name; Enter goes to one and remembers it', () => {
    act(() => { openCommandPalette(); });
    fireEvent.change(input(), { target: { value: '>!' } });
    expect(rows()).toEqual(['Fix loginSessions', 'Plan the releaseSessions']);
    fireEvent.change(input(), { target: { value: '>!nothing' } });
    expect(document.querySelector('.cmdp-empty')?.textContent).toBe('No open session matches.');
    fireEvent.change(input(), { target: { value: '>! plan' } });
    expect(rows()).toEqual(['Plan the releaseSessions']);
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(h.ran).toEqual(['Plan the release']);
    expect(h.remember).toHaveBeenCalledWith('session:Plan the release');
  });

  test('out of a project, deleting the > says there are no files to look in', () => {
    act(() => { openCommandPalette(); });
    expect(listProjectFileNames).not.toHaveBeenCalled();
    fireEvent.change(input(), { target: { value: 'view' } });
    expect(message()).toBe('No project here: type > for the commands.');
  });

  test('a file picked from another tab of the project brings the Files tab on screen, on the file’s folder', async () => {
    h.place = { kind: 'session', project };
    h.selected = { id: 'other' };
    act(() => { openCommandPalette(); });
    await act(() => Promise.resolve());
    fireEvent.change(input(), { target: { value: '.env' } });
    await act(() => { fireEvent.keyDown(input(), { key: 'Enter' }); return Promise.resolve(); });
    expect(h.ui.root).toBe('/work/api');
    expect(h.showTab).toHaveBeenCalledWith(project, 'files');
    expect(h.drawn).not.toHaveBeenCalled();
    expect(h.opened).toHaveBeenCalledWith(project, '.env', { root: '/work/api' });
  });

  test.each([[false, 0], [true, 1]])('over an Overview that is not saved the user is asked first (leaves: %s)', async (leaves, times) => {
    h.place = { kind: 'session', project };
    h.selected = { id: 'other' };
    h.leaves = leaves;
    act(() => { openCommandPalette(); });
    await act(() => Promise.resolve());
    fireEvent.change(input(), { target: { value: '.env' } });
    await act(async () => { fireEvent.keyDown(input(), { key: 'Enter' }); for (let i = 0; i < 5; i++) await Promise.resolve(); });
    h.leaves = null;
    expect(h.ui.root).toBe(leaves ? '/work/api' : '/work/shop');
    expect([callsOf(h.showTab).length, callsOf(h.opened).length]).toEqual([times, times]);
  });

  test('on the project on screen, a file opens in its Files tab as Go to File does', async () => {
    h.place = { kind: 'project', project };
    act(() => { openCommandPalette(); });
    await act(() => Promise.resolve());
    fireEvent.change(input(), { target: { value: 'notes' } });
    await act(() => { fireEvent.keyDown(input(), { key: 'Enter' }); return Promise.resolve(); });
    expect(h.showTab).not.toHaveBeenCalled();
    expect(h.opened).toHaveBeenCalledWith(project, 'notes.md', { root: '/work/shop' });
  });
});

describe('more than one choice, @ and ?', () => {
  const choice = (label: string, more: Record<string, unknown> = {}) => ({ id: `c:${label}`, label, group: 'Choice', keys: '', transient: true, run: () => { h.ran.push(label); }, ...more });

  test('a command with choices lists them under its name; picking one runs it, and a choice is not remembered', async () => {
    h.place = { kind: 'project', project };
    h.sessionCommands = [{ id: 'session:start', label: 'Start a session…', group: 'New', keys: '', run: () => undefined, choices: () => Promise.resolve([choice('Claude Code'), choice('Codex')]) }];
    act(() => { openCommandPalette(); });
    fireEvent.change(input(), { target: { value: '>start' } });
    await act(async () => { fireEvent.keyDown(input(), { key: 'Enter' }); await Promise.resolve(); });
    expect(input().placeholder).toBe('Start a session…');
    expect(input().value).toBe('');
    expect(rows()).toEqual(['Claude CodeChoice', 'CodexChoice']);
    fireEvent.change(input(), { target: { value: 'codex' } });
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(h.ran).toEqual(['Codex']);
    expect(h.remember).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });

  test('one choice alone is taken at once, down a level too; none, or an error, says so', async () => {
    h.place = { kind: 'project', project };
    const deep = choice('main', { choices: () => Promise.resolve([choice('feature')]) });
    h.sessionCommands = [
      { id: 'one', label: 'One', group: 'Git', keys: '', run: () => undefined, choices: () => Promise.resolve([deep]) },
      { id: 'none', label: 'None', group: 'Git', keys: '', run: () => undefined, choices: () => Promise.resolve([]) },
      { id: 'bad', label: 'Bad', group: 'Git', keys: '', run: () => undefined, choices: () => Promise.reject(new Error('no repository')) },
    ];
    const pick = async (label: string) => {
      act(() => { openCommandPalette(); });
      fireEvent.change(input(), { target: { value: `>${label}` } });
      await act(async () => { fireEvent.keyDown(input(), { key: 'Enter' }); await Promise.resolve(); await Promise.resolve(); });
    };
    await pick('One');
    expect(h.ran).toEqual(['feature']);
    await pick('None');
    expect(message()).toBe('Nothing to choose.');
    fireEvent.keyDown(input(), { key: 'Escape' });
    await pick('Bad');
    expect(message()).toBe('no repository');
  });

  test('@ lists the symbols of the open file; without one it says so', () => {
    h.place = { kind: 'project', project };
    act(() => { openCommandPalette(); });
    fireEvent.change(input(), { target: { value: '@' } });
    expect(message()).toBe('No symbol here: open a file in the Files tab.');
    fireEvent.keyDown(input(), { key: 'Escape' });
    h.symbols = [choice('start'), choice('stop')];
    act(() => { openCommandPalette(); });
    fireEvent.change(input(), { target: { value: '@sto' } });
    expect(rows()).toEqual(['stopChoice']);
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(h.ran).toEqual(['stop']);
    expect(h.remember).not.toHaveBeenCalled();
  });

  test('out of a project there are no symbols', () => {
    act(() => { openCommandPalette(); });
    h.symbols = [choice('start')];
    fireEvent.change(input(), { target: { value: '@' } });
    expect(rows()).toEqual([]);
  });

  test('? lists the prefixes; one picked is written in the field, with the box left open', () => {
    act(() => { openCommandPalette(); });
    fireEvent.change(input(), { target: { value: '?' } });
    expect(rows()).toEqual([
      'Go to a file of the projectno prefix', 'Run a command, or go to a tab, a project or a session>>',
      'Go to an open session by its name>!>!',
      'Go to a symbol of the file open in the Files tab@@', 'These prefixes??',
    ]);
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(dialog()).not.toBeNull();
    expect(input().value).toBe('>');
    expect(h.remember).not.toHaveBeenCalled();
  });
});
