// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { alerts, labelled, later, press, shows, tap, type, valueOf } from '@/agents/testing/knowledge-actions';
import { clearHandoffs, takeHandoff } from '@/agents/handoff';
import { MemoryTab } from '@/components/agents/knowledge/MemoryTab';

const mockPush = jest.fn();
let mockTree: object | undefined;
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) } }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);
jest.mock('@/projects/queries', () => ({ useProjectTree: () => ({ data: mockTree }) }));

const entry = (id: string, over: object = {}) => ({ id, text: `Entry ${id}`, kind: 'fact', projectId: null, repository: null, pinned: false, evidence: [], state: 'active', by: 'user', sourceSessionId: null, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', ...over });

const WRITES = ['add-agent-memory', 'change-agent-memory', 'decide-agent-memory', 'remove-agent-memory', 'verify-agent-memory', 'move-agent-memory'];
let entries: object[];
let said: ReturnType<typeof alerts>;

beforeEach(() => {
  newDesktop();
  clearHandoffs();
  mockPush.mockClear();
  mockTree = {
    projects: [
      { id: 'p', name: 'Fernwood Shop' },
      { id: 'q', name: 'Tidewater API' },
    ],
  };
  entries = [entry('m1')];
  for (const method of ['get-agent-memory', 'check-agent-memory', 'get-agent-memory-move', 'get-agent-repositories', ...WRITES]) desktop.methods.add(method);
  Object.assign(desktop.answers, {
    'get-agent-memory': () => ({ entries, used: 500, budget: 2000 }),
    'check-agent-memory': () => ({}),
    'get-agent-repositories': () => [{ key: '/demo/repos/lantern-infra' }],
    'get-projects': () => [],
  });
  for (const method of WRITES) desktop.answers[method] = () => ({ ok: true });
  said = alerts();
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const profile = { id: 'a1' } as never;
const open = () => show(<MemoryTab profile={profile} row={undefined} reload={() => {}} />);

describe('the memory of an agent', () => {
  it('shows what is proposed apart from what is in use, pinned first, and how full it is', async () => {
    entries = [entry('old', { text: 'Old one' }), entry('pin', { text: 'Pinned one', pinned: true }), entry('new', { text: 'A proposal', state: 'proposed', by: 'session' })];
    const screen = await open();
    const texts = textsOf(screen);
    expect(texts.indexOf('A proposal')).toBeLessThan(texts.indexOf('Pinned one'));
    expect(texts.indexOf('Pinned one')).toBeLessThan(texts.indexOf('Old one'));
    expect(texts).toContain('25% of 2,000 characters');
    expect(asked('get-agent-memory')[0]).toEqual(['a1']);
    expect(asked('check-agent-memory')).toEqual([['a1']]);
  });

  it('asks no check of a computer without it', async () => {
    desktop.methods.delete('check-agent-memory');
    await open();
    expect(asked('check-agent-memory')).toEqual([]);
  });

  it('says it cannot be read, offers Retry, and says offline apart', async () => {
    desktop.answers['get-agent-memory'] = () => ({ error: 'This agent is gone.' });
    const screen = await open();
    expect(shows(screen, 'This agent is gone.')).toBe(true);
    await tap(screen, 'Retry');
    expect(asked('get-agent-memory')).toHaveLength(2);
    await unmountAll();
    desktop.state.status = { state: 'offline' };
    const offline = await open();
    expect(shows(offline, 'The computer is not connected.')).toBe(true);
  });

  it('adds an entry with exactly the fields the computer takes', async () => {
    const screen = await open();
    await tap(screen, 'Add a memory');
    expect(await press(screen, 'Save')).toBe(false);
    await type(screen, 'Memory', '  Use tabs  ');
    await type(screen, 'Files and symbols it cites', 'a.ts, b.ts ,');
    await tap(screen, 'Save');
    expect(asked('add-agent-memory')).toEqual([['a1', { text: 'Use tabs', kind: 'fact', projectId: null, repository: null, pinned: false, evidence: ['a.ts', 'b.ts'] }]]);
    expect(shows(screen, 'sheet: New memory')).toBe(false);
  });

  it.each([
    ['Tidewater API', { projectId: 'q', repository: null }],
    ['Repository lantern-infra', { projectId: null, repository: '/demo/repos/lantern-infra' }],
  ])('scopes an entry to %s, of the kind picked, pinned', async (scope, sent) => {
    const screen = await open();
    await tap(screen, 'Add a memory');
    await type(screen, 'Memory', 'x');
    await tap(screen, 'Kind: fact');
    await tap(screen, 'lesson');
    await tap(screen, 'Scope: Everywhere');
    await tap(screen, scope);
    await tap(screen, 'Pinned');
    await tap(screen, 'Save');
    expect(asked('add-agent-memory')[0][1]).toEqual({ text: 'x', kind: 'lesson', pinned: true, evidence: [], ...sent });
  });

  it('keeps the text and says why when the computer refuses it', async () => {
    desktop.answers['add-agent-memory'] = () => ({ error: 'The memory is full.' });
    const screen = await open();
    await tap(screen, 'Add a memory');
    await type(screen, 'Memory', 'A long one');
    await tap(screen, 'Save');
    expect(shows(screen, 'The memory is full.')).toBe(true);
    expect(valueOf(screen, 'Memory')).toBe('A long one');
  });

  it('sends one entry for two taps', async () => {
    const answer = later();
    desktop.answers['add-agent-memory'] = () => answer.promise;
    const screen = await open();
    await tap(screen, 'Add a memory');
    await type(screen, 'Memory', 'x');
    await tap(screen, 'Save');
    await press(screen, 'Save');
    await answer.give({ ok: true });
    expect(asked('add-agent-memory')).toHaveLength(1);
  });

  it('closes at once when nothing was written, and asks before what was written is lost', async () => {
    const screen = await open();
    await tap(screen, 'Add a memory');
    await tap(screen, 'Close sheet');
    expect(said.asked).toEqual([]);
    await tap(screen, 'Add a memory');
    await type(screen, 'Memory', 'keep me');
    await tap(screen, 'Close sheet');
    await said.answer('Cancel');
    expect(valueOf(screen, 'Memory')).toBe('keep me');
    await tap(screen, 'Close sheet');
    await said.answer('Discard');
    expect(shows(screen, 'sheet: New memory')).toBe(false);
  });

  it('a save answered late does not close the editor opened since', async () => {
    const answer = later();
    desktop.answers['add-agent-memory'] = () => answer.promise;
    const screen = await open();
    await tap(screen, 'Add a memory');
    await type(screen, 'Memory', 'first');
    await tap(screen, 'Save');
    await tap(screen, 'Close sheet');
    await said.answer('Discard');
    await tap(screen, 'Add a memory');
    await type(screen, 'Memory', 'second');
    await answer.give({ ok: true });
    expect(valueOf(screen, 'Memory')).toBe('second');
  });

  it('changes an entry, without the notes of its evidence', async () => {
    entries = [entry('m1', { evidence: ['a.ts'], projectId: 'gone' })];
    const screen = await open();
    await tap(screen, 'Edit');
    expect(shows(screen, 'sheet: Edit memory')).toBe(true);
    await type(screen, 'Memory', 'Changed');
    await tap(screen, 'Save');
    expect(asked('change-agent-memory')).toEqual([['m1', { text: 'Changed', kind: 'fact', projectId: 'gone', repository: null, pinned: false, evidence: ['a.ts'] }]]);
  });

  it('keeps the repository of an entry in the choices, though the list has it no more', async () => {
    entries = [entry('m1', { repository: '/demo/repos/fernwood' })];
    const screen = await open();
    await tap(screen, 'Edit');
    expect(labelled(screen, 'Scope: Repository fernwood').length).toBeGreaterThan(0);
  });

  it('does not call a project gone before the projects are read', async () => {
    mockTree = undefined;
    entries = [entry('m1', { projectId: 'p' })];
    const texts = textsOf(await open()).join(' ');
    expect(texts).not.toContain('A project that is gone');
    expect(texts).toContain('…');
  });

  it('filters by scope, and a new entry starts in the scope shown', async () => {
    entries = [entry('m1', { text: 'Everywhere one' }), entry('m2', { text: 'Shop one', projectId: 'p' })];
    const screen = await open();
    await tap(screen, 'Show: All');
    await tap(screen, 'Fernwood Shop');
    expect(shows(screen, 'Everywhere one')).toBe(false);
    await tap(screen, 'Add a memory');
    await type(screen, 'Memory', 'y');
    await tap(screen, 'Save');
    expect(asked('add-agent-memory')[0][1]).toMatchObject({ projectId: 'p', repository: null });
  });
});

describe('what a session proposes for the memory', () => {
  const proposal = (over: object = {}) => entry('new', { text: 'Prefer pnpm', state: 'proposed', by: 'session', replaces: 'm1', sourceSessionId: 's1', ...over });

  it.each([
    ['Accept', true],
    ['Discard', false],
  ])('%s answers it once', async (button, yes) => {
    entries = [entry('m1', { text: 'Prefer npm' }), proposal()];
    const answer = later();
    desktop.answers['decide-agent-memory'] = () => answer.promise;
    const screen = await open();
    expect(shows(screen, 'Change an entry')).toBe(true);
    expect(labelled(screen, 'Proposed change from: Prefer npm. To: Prefer pnpm')).toHaveLength(1);
    await tap(screen, button);
    expect(await press(screen, button === 'Accept' ? 'Discard' : 'Accept')).toBe(false);
    await answer.give({ ok: true });
    expect(asked('decide-agent-memory')).toEqual([['new', yes]]);
  });

  it('shows what a removal would remove, with no Edit', async () => {
    entries = [entry('m1', { text: 'Prefer npm' }), proposal({ removes: true, text: '' })];
    const screen = await open();
    expect(shows(screen, 'Remove this entry')).toBe(true);
    expect(labelled(screen, 'Proposed removal: Prefer npm')).toHaveLength(1);
    expect(textsOf(screen).filter((text) => text === 'Edit')).toHaveLength(1);
  });

  it('tells a refusal in an alert', async () => {
    entries = [proposal({ replaces: undefined })];
    desktop.answers['decide-agent-memory'] = () => ({ error: 'It was decided already.' });
    await tap(await open(), 'Accept');
    expect(said.last()).toMatchObject({ title: 'That did not work', message: 'It was decided already.' });
  });

  it('opens the session an entry comes from', async () => {
    entries = [proposal({ replaces: undefined })];
    await tap(await open(), 'from a session');
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/session/[id]', params: { id: 's1' } });
  });
});

describe('the buttons of an entry', () => {
  it('pins and unpins', async () => {
    const screen = await open();
    await tap(screen, 'Pin');
    expect(asked('change-agent-memory')).toEqual([['m1', { pinned: true }]]);
    await unmountAll();
    entries = [entry('m1', { pinned: true })];
    await tap(await open(), 'Unpin');
    expect(asked('change-agent-memory')[1]).toEqual(['m1', { pinned: false }]);
  });

  it('deletes only on the yes', async () => {
    const screen = await open();
    await tap(screen, 'Delete');
    await said.answer('Cancel');
    expect(asked('remove-agent-memory')).toEqual([]);
    await tap(screen, 'Delete');
    await said.dismiss();
    expect(asked('remove-agent-memory')).toEqual([]);
    await tap(screen, 'Delete');
    await said.answer('Delete');
    expect(asked('remove-agent-memory')).toEqual([['m1']]);
  });

  it('asks before it keeps what is still missing as a fact', async () => {
    entries = [entry('m1', { stale: true, staleReason: 'a.ts is gone' })];
    desktop.answers['verify-agent-memory'] = (params) => (params[1] ? { ok: true } : { stale: 'missing: a.ts' });
    const screen = await open();
    await tap(screen, 'Verify');
    await said.answer('Cancel');
    expect(asked('verify-agent-memory')).toEqual([['m1', false]]);
    await tap(screen, 'Verify');
    await said.answer('OK');
    expect(asked('verify-agent-memory').slice(1)).toEqual([
      ['m1', false],
      ['m1', true],
    ]);
  });

  it('asks nothing more when what it cites is there again', async () => {
    entries = [entry('m1', { stale: true })];
    await tap(await open(), 'Verify');
    expect(said.asked).toEqual([]);
    expect(asked('verify-agent-memory')).toEqual([['m1', false]]);
  });

  it('writes to the file only with the text that was seen, and says when it changed', async () => {
    let before = 'one\n';
    desktop.answers['get-agent-memory-move'] = (params) => ({
      file: params[1] ?? '/demo/shop/CLAUDE.md',
      before,
      after: `${before}two\n`,
      targets: [
        { file: '/demo/shop/CLAUDE.md', label: 'CLAUDE.md' },
        { file: '/demo/shop/AGENTS.md', label: 'AGENTS.md' },
      ],
    });
    desktop.answers['move-agent-memory'] = () => ({ error: 'The file changed. Look at it again.' });
    const screen = await open();
    await tap(screen, 'Move to the repository…');
    expect(asked('get-agent-memory-move')).toEqual([['m1', null]]);
    await tap(screen, 'File: CLAUDE.md');
    await tap(screen, 'AGENTS.md');
    expect(asked('get-agent-memory-move').at(-1)).toEqual(['m1', '/demo/shop/AGENTS.md']);
    before = 'changed\n';
    await tap(screen, 'Write and remove from memory');
    expect(asked('move-agent-memory')).toEqual([['m1', '/demo/shop/AGENTS.md', 'one\n']]);
    expect(shows(screen, 'The file changed. Look at it again.')).toBe(true);
    desktop.answers['move-agent-memory'] = () => ({ ok: true });
    await tap(screen, 'Write and remove from memory');
    expect(asked('move-agent-memory')[1]).toEqual(['m1', '/demo/shop/AGENTS.md', 'changed\n']);
    expect(shows(screen, 'sheet: Move to the repository')).toBe(false);
  });

  it('writes nothing before the change is read', async () => {
    desktop.answers['get-agent-memory-move'] = () => new Promise(() => {});
    const screen = await open();
    await tap(screen, 'Move to the repository…');
    expect(await press(screen, 'Write and remove from memory')).toBe(false);
    await tap(screen, 'Close sheet');
    await settle();
    expect(shows(screen, 'sheet: Move to the repository')).toBe(false);
  });
});

describe('the drafts of the memory', () => {
  it.each([
    ['From a session…', 'session'],
    ['Tidy up', 'tidy'],
  ])('%s opens Learn for this agent', async (button, mode) => {
    desktop.methods.add('prepare-agent-learn');
    await tap(await open(), button);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/agents/learn', params: { mode, profileId: 'a1' } });
    expect(takeHandoff('learn')).toBeUndefined();
  });

  it('are not offered by an older computer', async () => {
    const screen = await open();
    expect(shows(screen, 'From a session…')).toBe(false);
    expect(shows(screen, 'Tidy up')).toBe(false);
  });
});
