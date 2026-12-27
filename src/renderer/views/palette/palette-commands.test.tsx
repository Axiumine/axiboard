// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands of the command palette (palette-commands.ts): which ones show where the user is, in what order, how a typed text
// finds them, and what each one runs.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({
  place: null as Place | null,
  projectWindow: false,
  sessionWindow: false,
  ran: [] as string[],
  canImprove: true,
  hasCatalog: true,
  improver: true,
  commands: true,
  runner: (name: string) => () => {
    h.ran.push(name);
  },
  canChat: false,
  canClose: false,
}));
vi.mock('../../app/shortcuts/close-pane', () => ({ canClosePane: () => h.canClose }));
vi.mock('../chat/chat-mode', () => ({ canSwitchChat: () => h.canChat }));
vi.mock('../../app/nav/current-place', () => ({ currentPlace: () => h.place }));
vi.mock('../../app/shell/window-mode', () => ({ projectWindow: () => h.projectWindow, sessionWindow: () => h.sessionWindow }));
vi.mock('../../app/shortcuts/new-here', () => ({ projectOf: (place: { kind?: string; project?: object } | null) => (place?.kind === 'project' || place?.kind === 'session' ? (place.project ?? null) : null) }));
vi.mock('../../app/shortcuts/bindings', () => ({ keysNow: (id: string) => (({ 'session-overview': 'Cmd+Shift+KeyG', 'improve-prompt': 'Cmd+Shift+KeyB' }) as Record<string, string>)[id] ?? null }));
vi.mock('../../terminal/platform', () => ({ platformIsMac: () => true }));
vi.mock('../../app/shortcuts/run', () => ({
  RUN: { fork: h.runner('fork'), 'project-git': h.runner('project-git'), settings: h.runner('settings'), back: h.runner('back'), 'new-project': h.runner('new-project'), new: h.runner('new'), 'chat-terminal': h.runner('chat-terminal'), 'close-pane': h.runner('close-pane') },
}));
vi.mock('../grid/grid-view', () => ({
  toggleGridView: h.runner('overview'),
  navigateSession: (step: number) => {
    h.ran.push(`step ${step}`);
  },
}));
vi.mock('../commands/page-calls', () => ({ sessionCanImprove: () => h.improver && h.canImprove, sessionHasCommandCatalog: () => h.commands && h.hasCatalog }));
vi.mock('../listening/dictate', () => ({ dictateHere: h.runner('dictate') }));
vi.mock('../commands/CommandPalette', () => ({
  commandsMain: () => (h.commands ? { toggleCommandPalette: h.runner('commands') } : null),
}));
vi.mock('../prompt-improver/PromptImproverMain', () => ({
  improverMain: () => (h.improver ? { openPromptImprover: h.runner('improve') } : null),
}));

import type { Place } from '../../app/nav/current-place';
import { must } from '../../../../testing/dom-query';
import { dropApi, setApi } from '../../../../testing/apptest-window';
import { partly } from '../../../../testing/stand-in';
import type { PProject, PSession } from '../projects/types';
import { appCommands, matchCommands, paletteCommands, rememberCommand, usedFirst } from './palette-commands';
import { promptSteps } from '../chat/prompt-steps';

// The project beside the session is for the stand-in of projectOf, which reads it off the place.
const SESSION: Place & { project: { id: string } } = { kind: 'session', session: partly<PSession>({ sessionId: 's1' }), project: { id: 'p1' } };
const PROJECT = partly<Place>({ kind: 'project', project: partly<PProject>({ id: 'p1' }), tab: 'files' });
const ids = (place: Place | null = h.place) => paletteCommands(place).map((command) => command.id);
const openUntitledFile = vi.fn();

beforeEach(() => {
  Object.assign(h, { place: null, projectWindow: false, sessionWindow: false, ran: [], canImprove: true, hasCatalog: true, improver: true, commands: true });
  localStorage.clear();
  openUntitledFile.mockClear();
  setApi({ openUntitledFile });
});
afterEach(() => {
  dropApi();
});

describe('the commands that show', () => {
  test('in a session: the session’s and the project’s, with the keys they have now', () => {
    const here = paletteCommands(SESSION);
    expect(here.find((command) => command.id === 'improve-prompt')).toMatchObject({ id: 'improve-prompt', label: 'Improve prompt', group: 'Session', keys: '⇧⌘B' });
    expect(here.map((command) => command.id)).toEqual(expect.arrayContaining(['commands', 'fork', 'project-git', 'settings', 'session-overview', 'new']));
    expect(here.find((command) => command.id === 'session-overview')?.keys).toBe('⇧⌘G');
    expect(here.find((command) => command.id === 'fork')?.keys).toBe('');
    expect(ids(SESSION)).not.toContain('command-palette');
  });

  test('out of a session: none of the session’s; out of a project: none of the project’s', () => {
    expect(ids(PROJECT)).not.toEqual(expect.arrayContaining(['fork']));
    expect(ids(PROJECT)).toEqual(expect.arrayContaining(['project-git', 'settings']));
    expect(ids(PROJECT)).not.toContain('improve-prompt');
    expect(ids(null)).not.toContain('project-git');
    expect(ids(null)).toEqual(expect.arrayContaining(['session-overview', 'previous-session', 'next-session', 'new-untitled-file', 'back', 'new-project']));
  });

  test('Improve prompt and Commands only for a session that has them, and only where they are set up', () => {
    h.canImprove = false;
    h.hasCatalog = false;
    expect(ids(SESSION)).not.toEqual(expect.arrayContaining(['improve-prompt']));
    expect(ids(SESSION)).not.toContain('commands');
    h.improver = false;
    h.commands = false;
    expect(ids(SESSION)).not.toContain('improve-prompt');
    expect(ids(SESSION)).not.toContain('commands');
  });

  test('a window of a project or of a session has no command of the main window', () => {
    h.projectWindow = true;
    expect(ids(PROJECT)).not.toEqual(expect.arrayContaining(['settings']));
    expect(ids(PROJECT)).not.toContain('new-project');
    h.projectWindow = false;
    h.sessionWindow = true;
    expect(ids(SESSION)).not.toContain('settings');
    expect(ids(SESSION)).toContain('back');
  });

  test('Switch Chat and Terminal shows for a session that has a chat', () => {
    expect(ids(SESSION)).not.toContain('chat-terminal');
    h.canChat = true;
    expect(ids(SESSION)).toContain('chat-terminal');
    expect(ids(PROJECT)).not.toContain('chat-terminal');
    h.canChat = false;
  });

  test('Close pane shows for a session that is in a split', () => {
    expect(ids(SESSION)).not.toContain('close-pane');
    h.canClose = true;
    expect(ids(SESSION)).toContain('close-pane');
    h.canClose = false;
  });

  test('without a place it asks where the user is', () => {
    h.place = PROJECT;
    expect(paletteCommands().map((command) => command.id)).toEqual(paletteCommands(PROJECT).map((command) => command.id));
  });
});

describe('the ones used last', () => {
  const jump = { id: 'session:s2', label: 'Go to session Fix login', group: 'Sessions', keys: '', run: () => undefined };
  const listed = (place: Place | null) => usedFirst(paletteCommands(place), [jump]).map((command) => command.id);

  test('come first, the last one first, a place among them; a wrong list is no list', () => {
    for (const id of ['settings', 'back', 'session:s2', 'settings']) rememberCommand(id);
    expect(listed(PROJECT).slice(0, 3)).toEqual(['settings', 'session:s2', 'back']);
    expect(listed(SESSION).slice(0, 3)).toEqual(['settings', 'session:s2', 'back']);
    // Each once, and a place only when it was used.
    expect(listed(PROJECT).filter((id) => id === 'settings')).toHaveLength(1);
    for (const wrong of ['{', '{"a":1}']) {
      localStorage.setItem('commandPalette.recent', wrong);
      expect(listed(PROJECT)).toEqual(ids(PROJECT));
    }
    localStorage.setItem('commandPalette.recent', '["nothing", 5, "back"]');
    expect(listed(PROJECT)[0]).toBe('back');
  });

  test('five at most, and one that cannot run here leaves its place to the one before', () => {
    const used = ['new-project', 'session-overview', 'project-git', 'settings', 'back'];
    for (const id of ['new', ...[...used].reverse(), 'fork']) rememberCommand(id);
    expect(listed(PROJECT).slice(0, 5)).toEqual(used);
    expect(listed(PROJECT).slice(5)).toEqual(ids(PROJECT).filter((id) => !used.includes(id)));
  });
});

describe('what is typed', () => {
  const here = () => paletteCommands(SESSION);
  const labels = (query: string) => matchCommands(here(), query).map((command) => command.label);

  test('nothing typed is the whole list, in its order', () => {
    expect(matchCommands(here(), '  ')).toEqual(here());
  });

  test('the start of the name first, then the start of a word, a part, every word with the group, and the letters in order', () => {
    expect(labels('fork')[0]).toBe('Fork session');
    expect(labels('git')[0]).toBe('Project Git');
    expect(labels('verview')[0]).toBe('Session Overview');
    expect(labels('git tabs')).toEqual(['Project Git']);
    expect(labels('prjgt')).toEqual(['Project Git']);
    expect(labels('zzz')).toEqual([]);
    const alike = ['Alpha one', 'Beta one', 'Gamma one'].map((label) => ({ id: 'settings' as const, label, group: 'App', keys: '', run: () => undefined }));
    expect(matchCommands(alike, 'one').map((command) => command.label)).toEqual(['Alpha one', 'Beta one', 'Gamma one']);
  });
});

describe('what each one runs', () => {
  test('Previous and Next prompt show in a session whose chat is drawn, and step it', () => {
    expect(ids(SESSION)).not.toContain('previous-prompt');
    const steps: number[] = [];
    promptSteps.run = (direction) => {
      steps.push(direction);
    };
    expect(ids(PROJECT)).not.toContain('next-prompt');
    for (const id of ['previous-prompt', 'next-prompt'])
      paletteCommands(SESSION)
        .find((command) => command.id === id)
        ?.run();
    expect(steps).toEqual([-1, 1]);
    // A chat taken down between the list and the choice: nothing happens.
    const listed = paletteCommands(SESSION).filter((command) => command.id.endsWith('-prompt') && command.id !== 'improve-prompt');
    promptSteps.run = null;
    for (const command of listed) command.run();
    expect(steps).toEqual([-1, 1]);
  });

  test('the commands of Settings › Shortcuts run what their keys run; the ones other modules hear, the same call', () => {
    const run = (id: string, place: Place | null = SESSION) =>
      paletteCommands(place)
        .find((command) => command.id === id)
        ?.run();
    for (const id of ['fork', 'session-overview', 'previous-session', 'next-session', 'commands', 'improve-prompt', 'dictate']) run(id);
    expect(h.ran).toEqual(['fork', 'overview', 'step -1', 'step 1', 'commands', 'improve', 'dictate']);
    run('new-untitled-file');
    expect(openUntitledFile).toHaveBeenCalledOnce();
  });

  test('the palette’s own commands come after, and the ones used last of them first too', () => {
    const own = { id: 'files:search', label: 'Search in files', group: 'Files', keys: '', run: () => undefined };
    expect(paletteCommands(PROJECT, [own]).at(-1)).toBe(own);
    rememberCommand('files:search');
    expect(usedFirst(paletteCommands(PROJECT, [own]))[0]).toBe(own);
  });

  test('the palette’s own command of the app looks for updates', () => {
    const updaterCheck = vi.fn();
    setApi({ updaterCheck });
    const check = must(appCommands()[0]);
    expect(check).toMatchObject({ id: 'app:check-updates', label: 'Check for updates', group: 'App', keys: '' });
    check.run();
    expect(updaterCheck).toHaveBeenCalledOnce();
  });

  test('a command without a runner in this window is not offered', () => {
    expect(ids(SESSION)).not.toContain('split-right');
  });
});
