// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as DocumentPicker from 'expo-document-picker';
import { Alert } from 'react-native';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { readAgentsAgain } from '@/agents/api';
import { pickSubagentFile } from '@/agents/learn/pickSubagentFile';
import { asked, desktop, hook, newDesktop, request, settle, show, unmountAll } from '@/agents/testing/desktop';
import { held, isOff } from '@/agents/testing/screens';
import { againstComputer } from '@/agents/testing/screens-checks';
import ExportRoute from '@/app/agents/export';
import ImportRoute from '@/app/agents/import';
import { PACKAGE_WORDS } from '@axiboard/shared/agents-learn-package';
import { ExportScreen } from '../ExportScreen';
import { ImportScreen } from '../ImportScreen';
import { useImport } from '../useImport';

const mockRouter = { replace: jest.fn(), back: jest.fn() };
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: (to: unknown) => mockRouter.replace(to), back: () => mockRouter.back() },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => mockParams,
  usePreventRemove: () => {},
}));
let mockDevice = { size: 10, text: '---\nname: x\n---' };
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({
  File: class {
    async text() {
      return mockDevice.text;
    }
  },
}));
jest.mock('@/terminal/app-active', () => ({ whilePicking: (run: () => unknown) => run() }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/ConnectionBanner', () => ({ ConnectionBanner: () => null }));
jest.mock('@/components/composer/ScreenKeyboardSpacer', () => ({ ScreenKeyboardSpacer: () => null }));

const HASH = 'a'.repeat(64);
const exported = (memory: boolean) => ({ hash: memory ? 'b'.repeat(64) : HASH, files: [{ path: memory ? 'memory.md' : 'agent.md', text: 'words' }], removed: memory ? [{ file: 'memory.md', what: 'path', count: 2 }] : [], leftOut: ['Permissions'] });
const imported = { token: 'tok1', name: 'Keeper', role: 'Keeps', cli: 'codex', model: '', effort: 'high', files: [{ path: 'agent.md', text: 'Keep.' }], warnings: ['It runs a command.'], notes: ['Tools left out.'] };

let folders: string[];
const listing = (params: any[]) => (params[0] ? { path: params[0], parent: '/demo', folders: [] } : { path: '/demo', parent: null, folders: folders.map((name) => ({ name, path: `/demo/${name}` })) });
const pick = (asset: object | null) => jest.mocked(DocumentPicker.getDocumentAsync).mockResolvedValue((asset ? { canceled: false, assets: [asset] } : { canceled: true, assets: null }) as never);

beforeEach(() => {
  newDesktop();
  mockParams = {};
  folders = ['out'];
  mockDevice = { size: 10, text: '---\nname: x\n---' };
  mockRouter.replace.mockClear();
  mockRouter.back.mockClear();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  desktop.methods = new Set(['preview-agent-export', 'save-agent-export-to', 'get-agent-profile', 'read-agent-import', 'read-agent-import-text', 'get-importable-subagents', 'read-importable-subagent', 'import-agent']);
  Object.assign(desktop.answers, {
    'get-agent-profile': () => ({ id: 'a1', name: 'Reviewer' }),
    'preview-agent-export': (params: any[]) => exported(params[1]),
    'save-agent-export-to': (params: any[]) => ({ ok: true, folder: `${params[3]}/reviewer` }),
    'list-folders': listing,
    'get-project-tree': () => ({ projects: [{ id: 'p', name: 'Fernwood Shop' }] }),
    'list-project-directory': () => ({
      entries: [
        { name: 'sub.md', type: 'file' },
        { name: 'UP.MD', type: 'file' },
        { name: 'notes.txt', type: 'file' },
        { name: 'dir.md', type: 'directory' },
      ],
    }),
    'read-agent-import': () => imported,
    'read-agent-import-text': () => imported,
    'get-importable-subagents': () => [{ path: '/demo/shop/.claude/agents/a.md', name: 'helper', description: 'Helps', source: 'shop' }],
    'read-importable-subagent': () => imported,
    'import-agent': () => ({ id: 'a9' }),
  });
});
afterEach(unmountAll);

type Screen = Awaited<ReturnType<typeof show>>;
async function go(screen: Screen, label: string) {
  await pressText(screen, label);
  await settle();
}

describe('exporting an agent', () => {
  it('saves only what was looked at, in the folder picked, and says where in a message Android does not cut', async () => {
    const screen = await show(<ExportScreen id="a1" />);
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['agent.md', 'Permissions']));
    await go(screen, 'Save…');
    expect(asked('save-agent-export-to')).toEqual([]);
    await go(screen, 'out');
    await go(screen, 'Save here');
    expect(asked('save-agent-export-to')).toEqual([['a1', false, HASH, '/demo/out']]);
    expect(Alert.alert).toHaveBeenCalledWith('Export', 'Exported to /demo/out/reviewer');
    expect(mockRouter.back).toHaveBeenCalled();
    expect(againstComputer().refused).toEqual([]);
  });

  it('does not read the files again behind the back of who looked at them', async () => {
    const screen = await show(<ExportScreen id="a1" />);
    await act(async () => readAgentsAgain());
    await settle();
    expect(asked('preview-agent-export')).toHaveLength(1);
    await go(screen, 'Save…');
    await go(screen, 'Save here');
    expect(asked('preview-agent-export')).toHaveLength(1);
    expect(asked('save-agent-export-to')[0][2]).toBe(HASH);
  });

  it('stays in the folder when the computer refuses, and saves once for two taps', async () => {
    const saved = held<unknown>();
    desktop.answers['save-agent-export-to'] = saved.answer;
    const screen = await show(<ExportScreen id="a1" />);
    await go(screen, 'Save…');
    await go(screen, 'out');
    await pressText(screen, 'Save here');
    await pressText(screen, 'Save here');
    expect(asked('save-agent-export-to')).toHaveLength(1);
    await saved.give({ error: 'The agent changed since this preview. Look at it again.' });
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['The agent changed since this preview. Look at it again.', '/demo/out']));
    expect(mockRouter.back).not.toHaveBeenCalled();
    await go(screen, 'Hide the folders');
    expect(textsOf(screen)).not.toContain('The agent changed since this preview. Look at it again.');
    expect(textsOf(screen)).not.toContain('Save here');
  });

  it('closes no other page when it was left while the folder was written', async () => {
    const saved = held<unknown>();
    desktop.answers['save-agent-export-to'] = saved.answer;
    const screen = await show(<ExportScreen id="a1" />);
    await go(screen, 'Save…');
    await go(screen, 'Save here');
    await unmountAll();
    await saved.give({ ok: true, folder: '/demo/reviewer' });
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledWith('Export', 'Exported to /demo/reviewer');
  });

  it('closes the folders when the memory is added, for the other files to be looked at first', async () => {
    const screen = await show(<ExportScreen id="a1" />);
    await go(screen, 'Save…');
    await pressLabel(screen, 'Include the memory that holds everywhere');
    await settle();
    expect(textsOf(screen)).not.toContain('Save here');
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['memory.md', 'memory.md: path (2)']));
    await go(screen, 'Save…');
    await go(screen, 'Save here');
    expect(asked('save-agent-export-to')[0].slice(0, 3)).toEqual(['a1', true, 'b'.repeat(64)]);
  });

  it('lists a folder made since the last time it was listed', async () => {
    const screen = await show(<ExportScreen id="a1" />);
    await go(screen, 'Save…');
    await go(screen, 'Hide the folders');
    folders = ['out', 'made-since'];
    await go(screen, 'Save…');
    expect(textsOf(screen)).toContain('made-since');
  });

  it('offers no save while the files are not read, and says why', async () => {
    desktop.answers['preview-agent-export'] = () => ({ error: 'That agent is gone.' });
    let screen = await show(<ExportScreen id="a1" />);
    expect(textsOf(screen)).toContain('That agent is gone.');
    expect(isOff(screen, 'Save…')).toBe(true);
    await unmountAll();
    desktop.state.status = { state: 'offline' };
    screen = await show(<ExportScreen id="a1" />);
    expect(textsOf(screen)).toContain('The computer is not connected.');
    expect(isOff(screen, 'Save…')).toBe(true);
  });

  it('is not offered with an older computer', async () => {
    desktop.methods.clear();
    const screen = await show(<ExportScreen id="a1" />);
    expect(textsOf(screen)).toEqual(['Update Axiboard on the computer to do this from here.']);
    expect(request).not.toHaveBeenCalled();
  });

  it('opens for an id alone', async () => {
    expect(textsOf(await show(<ExportRoute />))).toContain('This cannot be opened.');
    mockParams = { id: '../x' };
    expect(textsOf(await show(<ExportRoute />))).toContain('This cannot be opened.');
    mockParams = { id: 'a1' };
    await show(<ExportRoute />);
    expect(asked('preview-agent-export')).toEqual([['a1', false]]);
  });
});

describe('exporting all of an agent', () => {
  const whole = 'All of it, to bring it back somewhere else';
  const copy = 'A copy to share';
  beforeEach(() => {
    desktop.methods.add('get-agent-catalog');
    desktop.answers['preview-agent-export'] = (params) => (params[1] === 'all' ? { hash: 'c'.repeat(64), files: [{ path: 'history.json', text: '[]' }], removed: [], leftOut: ['Sessions'] } : exported(params[1]));
  });

  async function pickScope(screen: Screen, label: string) {
    await pressLabel(screen, label);
    await settle();
  }

  it('shows its files before a folder is picked, and saves those', async () => {
    const screen = await show(<ExportScreen id="a1" />);
    await go(screen, 'Save…');
    await pickScope(screen, whole);
    expect(textsOf(screen)).not.toContain('Save here');
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['history.json', 'No secret was found.', 'Sessions']));
    // All of it has every memory: there is nothing to choose about them.
    expect(textsOf(screen)).not.toContain('Include the memory that holds everywhere');
    await go(screen, 'Save…');
    // Picking what is picked already changes nothing.
    await pickScope(screen, whole);
    await go(screen, 'Save here');
    expect(asked('save-agent-export-to')[0].slice(0, 3)).toEqual(['a1', 'all', 'c'.repeat(64)]);
    expect(againstComputer().refused).toEqual([]);
  });

  it('goes back to the copy to share, with the memory as it was chosen', async () => {
    const screen = await show(<ExportScreen id="a1" />);
    await pickScope(screen, 'Include the memory that holds everywhere');
    await pickScope(screen, whole);
    await pickScope(screen, copy);
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['memory.md', 'Include the memory that holds everywhere']));
    await go(screen, 'Save…');
    await go(screen, 'Save here');
    expect(asked('save-agent-export-to')[0].slice(0, 3)).toEqual(['a1', true, 'b'.repeat(64)]);
  });

  it('keeps the choice in sight when the connection drops', async () => {
    const screen = await show(<ExportScreen id="a1" />);
    await pickScope(screen, whole);
    desktop.methods.delete('get-agent-catalog');
    desktop.state.status = { state: 'offline' };
    await screen.again(<ExportScreen id="a1" />);
    expect(textsOf(screen)).toEqual(expect.arrayContaining([whole, 'history.json']));
  });

  it('cannot be changed while the folder is written', async () => {
    const saved = held<unknown>();
    desktop.answers['save-agent-export-to'] = saved.answer;
    const screen = await show(<ExportScreen id="a1" />);
    await go(screen, 'Save…');
    await go(screen, 'Save here');
    expect(isOff(screen, whole)).toBe(true);
    expect(isOff(screen, copy)).toBe(true);
    await saved.give({ ok: true, folder: '/demo/reviewer' });
  });

  it('shows a very long file whole, and no heading over an empty list', async () => {
    const long = 'x'.repeat(5000);
    desktop.answers['preview-agent-export'] = () => ({ hash: HASH, files: [{ path: 'history.json', text: long }], removed: [], leftOut: [] });
    const screen = await show(<ExportScreen id="a1" />);
    await go(screen, 'history.json');
    expect(textsOf(screen)).toContain(long);
    expect(textsOf(screen)).not.toContain(PACKAGE_WORDS.leftOut);
    await go(screen, 'Cancel');
    expect(mockRouter.back).toHaveBeenCalled();
  });

  it('is not offered with an older computer, which would refuse it', async () => {
    desktop.methods.delete('get-agent-catalog');
    const screen = await show(<ExportScreen id="a1" />);
    expect(textsOf(screen)).not.toContain(whole);
    expect(textsOf(screen)).not.toContain(copy);
    expect(textsOf(screen)).toContain('Include the memory that holds everywhere');
  });
});

describe('importing a whole export', () => {
  const asItWas = 'Bring it back as it was';
  beforeEach(() => {
    desktop.answers['read-agent-import'] = () => ({ ...imported, isWhole: true });
  });

  async function read() {
    const screen = await show(<ImportScreen />);
    await go(screen, 'Choose an exported agent’s folder…');
    await go(screen, 'out');
    await go(screen, 'Choose this folder');
    return screen;
  }

  async function tick(screen: Screen) {
    await pressLabel(screen, asItWas);
    await settle();
  }

  it('waits for the yes like any other, unless it is asked to come back as it was', async () => {
    const screen = await read();
    expect(textsOf(screen)).toContain(PACKAGE_WORDS.arrives);
    await go(screen, 'Import');
    expect(asked('import-agent')).toEqual([['tok1']]);
  });

  it('comes back as it was when that is turned on', async () => {
    const screen = await read();
    await tick(screen);
    expect(textsOf(screen)).not.toContain(PACKAGE_WORDS.arrives);
    await go(screen, 'Import');
    expect(asked('import-agent')).toEqual([['tok1', true]]);
    expect(againstComputer().refused).toEqual([]);
  });

  it('is off again for what is chosen next', async () => {
    const screen = await read();
    await tick(screen);
    await go(screen, 'Choose another');
    await go(screen, 'Choose this folder');
    await go(screen, 'Import');
    expect(asked('import-agent')).toEqual([['tok1']]);
  });

  it('is left without making anything on Cancel', async () => {
    const screen = await read();
    await go(screen, 'Cancel');
    expect(mockRouter.back).toHaveBeenCalled();
    expect(asked('import-agent')).toEqual([]);
  });

  it('asks one thing at a time, and says why a file of this device was not read', async () => {
    const reader = await hook(useImport);
    const made = held<unknown>();
    desktop.answers['import-agent'] = made.answer;
    let second: unknown;
    await act(async () => {
      void reader.current.make('tok1', false);
      second = await reader.current.make('tok1', false);
    });
    expect(second).toBeNull();
    expect(asked('import-agent')).toHaveLength(1);
    await made.give({ id: 'a9' });
    await act(async () => reader.current.fromText(() => Promise.reject('No access.')));
    await settle();
    expect(reader.current.error).toBe('No access.');
  });

  it('is not offered for what is not a whole export', async () => {
    desktop.answers['read-agent-import'] = () => imported;
    const screen = await read();
    expect(textsOf(screen)).not.toContain(asItWas);
  });
});

describe('importing an agent', () => {
  async function folder(screen: Screen) {
    await go(screen, 'Choose an exported agent’s folder…');
    await go(screen, 'out');
    await go(screen, 'Choose this folder');
  }

  it('shows what will be made, and makes it on Import alone', async () => {
    mockParams = {};
    const screen = await show(<ImportRoute />);
    await folder(screen);
    expect(asked('read-agent-import')).toEqual([[{ kind: 'folder', path: '/demo/out' }]]);
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Keeper', 'Keeps', 'Codex · default model · high', 'It runs a command.', 'Tools left out.']));
    expect(asked('import-agent')).toEqual([]);
    await go(screen, 'Import');
    expect(asked('import-agent')).toEqual([['tok1']]);
    expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/agents/[id]', params: { id: 'a9', tab: 'overview' } });
    expect(againstComputer().refused).toEqual([]);
  });

  it('goes back to the sources as they were, and makes one agent for two taps', async () => {
    const made = held<unknown>();
    desktop.answers['import-agent'] = made.answer;
    const screen = await show(<ImportScreen />);
    await folder(screen);
    await go(screen, 'Choose another');
    expect(textsOf(screen)).not.toContain('Keeper');
    // What was chosen is still open.
    await go(screen, 'Choose this folder');
    await pressText(screen, 'Import');
    await pressText(screen, 'Import');
    await settle();
    expect(asked('import-agent')).toHaveLength(1);
    await made.give({ error: 'That name is taken.' });
    expect(textsOf(screen)).toContain('That name is taken.');
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('replaces no other page when it was left while the agent was made', async () => {
    const made = held<unknown>();
    desktop.answers['import-agent'] = made.answer;
    const screen = await show(<ImportScreen />);
    await folder(screen);
    await pressText(screen, 'Import');
    await unmountAll();
    await made.give({ id: 'a9' });
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it.each([
    ['/demo/out', '/demo/out/sub.md'],
    ['C:\\demo\\agents', 'C:\\demo\\agents\\sub.md'],
    ['/', '/sub.md'],
  ])('reads a Markdown file picked in %s of the computer', async (path, file) => {
    desktop.answers['list-folders'] = () => ({ path, parent: null, folders: [] });
    const screen = await show(<ImportScreen />);
    await go(screen, 'Choose a subagent file…');
    await go(screen, 'Show its files');
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['sub.md', 'UP.MD']));
    expect(textsOf(screen)).not.toContain('notes.txt');
    expect(textsOf(screen)).not.toContain('dir.md');
    await go(screen, 'sub.md');
    expect(asked('list-project-directory')).toEqual([[path, '']]);
    expect(asked('read-agent-import')).toEqual([[{ kind: 'file', path: file }]]);
  });

  it.each([
    [{ entries: [] }, 'No Markdown file in this folder.'],
    [{ error: 'Not there.' }, 'Not there.'],
  ])('says so of a folder with nothing to read: %j', async (answer, said) => {
    desktop.answers['list-project-directory'] = () => answer;
    const screen = await show(<ImportScreen />);
    await go(screen, 'Choose a subagent file…');
    await go(screen, 'Show its files');
    expect(textsOf(screen)).toContain(said);
    await go(screen, 'Choose another folder…');
    expect(textsOf(screen)).toContain('Show its files');
  });

  it('reads a subagent of a project', async () => {
    const screen = await show(<ImportScreen />);
    await pressLabel(screen, 'Subagents of the project: Or a subagent of a project…');
    await go(screen, 'Fernwood Shop');
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['helper', 'Helps · shop']));
    await go(screen, 'helper');
    expect(asked('get-importable-subagents')).toEqual([['p']]);
    expect(asked('read-importable-subagent')).toEqual([['/demo/shop/.claude/agents/a.md']]);
    expect(againstComputer().refused).toEqual([]);
  });

  it.each([
    [() => [], 'No subagent found in .claude/agents of this project.'],
    [() => ({ error: 'No project.' }), 'No project.'],
  ])('says when a project gives none', async (answer, said) => {
    desktop.answers['get-importable-subagents'] = answer;
    const screen = await show(<ImportScreen />);
    await pressLabel(screen, 'Subagents of the project: Or a subagent of a project…');
    await go(screen, 'Fernwood Shop');
    expect(textsOf(screen)).toContain(said);
  });

  it('sends the name and text of a file of this device, and nothing when none is picked', async () => {
    const screen = await show(<ImportScreen />);
    pick(null);
    await go(screen, 'Choose a subagent file on this phone…');
    expect(request.mock.calls.map(([method]) => method)).not.toContain('read-agent-import-text');
    pick({ name: 'helper.md', uri: 'file://cache/helper.md', size: 10 });
    await go(screen, 'Choose a subagent file on this phone…');
    expect(asked('read-agent-import-text')).toEqual([[{ name: 'helper.md', text: '---\nname: x\n---' }]]);
    expect(againstComputer().refused).toEqual([]);
  });

  it('is not offered with an older computer', async () => {
    desktop.methods.clear();
    const screen = await show(<ImportScreen />);
    expect(textsOf(screen)).toEqual(['Update Axiboard on the computer to do this from here.']);
  });
});

describe('a subagent file of the device', () => {
  it('is not taken when too large, by the size the system says or by what it holds', async () => {
    pick({ name: 'big.md', uri: 'u', size: 10_000_000 });
    await expect(pickSubagentFile()).rejects.toThrow('big.md is too large to be a subagent.');
    pick({ name: 'big.md', uri: 'u' });
    mockDevice.text = 'x'.repeat(10_000_000);
    await expect(pickSubagentFile()).rejects.toThrow('big.md is too large to be a subagent.');
    mockDevice.text = 'small';
    await expect(pickSubagentFile()).resolves.toEqual({ name: 'big.md', text: 'small' });
  });
});
