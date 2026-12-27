// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/overview/testing/native';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';

import { addFiles, pickAndAdd, useAdding } from '@/overview/added-files';
import { cardScaleFor } from '@/overview/fit';
import { computer, useConnection } from '@/overview/testing/fake-connection';
import { NOW, ready } from '@/overview/testing/overview';
import { hearAlerts, projectOf, session } from '@/overview/testing/page';
import { newScreen, type Screen } from '@/overview/testing/screen';
import { queryClient } from '@/remote/query';
import type { Action } from '@axiboard/shared/overview/types';
import type { WidgetInput } from '@axiboard/shared/overview/widget';
import type { RunAction } from '../bodies/parts';
import { FieldName } from '../bodies/TodoField';
import { OWN, type OwnProps } from '../own';

jest.mock('@/overview/added-files', () => ({ ...jest.requireActual<typeof import('@/overview/added-files')>('@/overview/added-files'), addFiles: jest.fn(async () => {}), pickAndAdd: jest.fn(async () => {}) }));
/** Drops files on the card, on a computer. */
let mockDrop: (files: { uri: string; name: string }[]) => void;
jest.mock('@/shell/FileDrop', () => ({
  FileDrop: ({ onFiles }: { onFiles: typeof mockDrop }) => {
    mockDrop = onFiles;
    return null;
  },
}));

let now = NOW;
let screen: Screen;
let onAction: jest.Mock<RunAction>;
let fields = 0;

type Shown = Partial<Omit<OwnProps, 'sources'>> & { sources?: WidgetInput['sources'] };
const draw = async (id: 'actions' | 'added' | 'graph' | 'quicktodo' | 'tracks', more: Shown = {}) => {
  const Own = OWN[id];
  if (!Own) throw new Error(`${id} has no component of its own`);
  await screen.draw(
    <QueryClientProvider client={queryClient}>
      <FieldName value={`${id}:${fields}`}>
        <Own project={projectOf()} sources={{}} now={now} room={400} width={360} scale={cardScaleFor(1)} onAction={onAction} {...more} />
      </FieldName>
    </QueryClientProvider>,
  );
  await screen.pass(0);
};
const does = (): Action[] => onAction.mock.calls.map(([action]) => action);
const goes = () => jest.mocked(router.push).mock.calls.at(-1)?.[0];

beforeEach(() => {
  now += 86_400_000;
  fields += 1;
  jest.useFakeTimers({ now });
  computer.reset();
  computer.offers();
  screen = newScreen();
  onAction = jest.fn<RunAction>(async () => true);
});

afterEach(async () => {
  await screen.clear();
  queryClient.clear();
  jest.clearAllMocks();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('the quick actions', () => {
  const ALL = ['launch-session', 'apply-plan-ops', 'run-git-graph-action', 'get-project-forges', 'edit-pull-request', 'start-task'];

  it('has a button for each thing the computer lets this device do', async () => {
    computer.offers(...ALL);
    await draw('actions');
    expect(screen.labels()).toEqual(['New session', 'Add a todo', 'Commit', 'Open a pull request', 'Run a task']);
    for (const name of ['New session', 'Commit', 'Open a pull request', 'Run a task']) await screen.tap(name);
    expect(does()).toEqual([{ op: 'new-session' }, { op: 'commit' }, { op: 'new-pull-request' }, { op: 'pick-task' }]);
  });

  it.each([
    [['get-project-forges'], []],
    [['edit-pull-request'], []],
    [['get-project-forges', 'edit-gitlab-merge-request'], ['Open a pull request']],
    [['start-task'], ['Run a task']],
  ])('of a computer with %j has %j', async (can, buttons) => {
    computer.offers(...can);
    await draw('actions');
    expect(screen.labels()).toEqual(buttons);
  });

  it('is icons where its words have no room, with the same names', async () => {
    computer.offers(...ALL);
    await draw('actions', { room: 48, width: 280 });
    expect(screen.texts()).toEqual([]);
    expect(screen.labels()).toHaveLength(5);
    await screen.tap('Commit');
    expect(does()).toEqual([{ op: 'commit' }]);
  });

  it('becomes the field for a todo, until it is added or left empty', async () => {
    computer.offers(...ALL);
    await draw('actions');
    await screen.tap('Add a todo');
    expect(screen.has('Commit…')).toBe(false);
    await screen.does('Add a todo', 'onBlur');
    expect(screen.has('Commit…')).toBe(true);

    await screen.tap('Add a todo');
    await screen.does('Add a todo', 'onChangeText', 'Write the guide');
    await screen.does('Add a todo', 'onBlur');
    expect(screen.has('Commit…')).toBe(false);
    onAction.mockResolvedValueOnce(false);
    await screen.does('Add a todo', 'onSubmitEditing');
    expect(screen.has('Commit…')).toBe(false);
    await screen.does('Add a todo', 'onSubmitEditing');
    expect(does()).toEqual([
      { op: 'add-todo', text: 'Write the guide' },
      { op: 'add-todo', text: 'Write the guide' },
    ]);
    expect(screen.has('Commit…')).toBe(true);
  });
});

it('adds a todo with the field alone, which stays for the next one', async () => {
  await draw('quicktodo');
  expect(screen.find('Add a todo').props.placeholder).toBe('What is left to do?');
  await screen.does('Add a todo', 'onChangeText', '  Write the guide ');
  await screen.does('Add a todo', 'onSubmitEditing');
  expect(does()).toEqual([{ op: 'add-todo', text: 'Write the guide' }]);
  expect(screen.find('Add a todo').props.value).toBe('');
});

describe('the files added to the project', () => {
  const FILES = {
    files: [
      { path: 'added-files/plan.pdf', at: 0 },
      { path: 'added-files/logo.png', at: 0 },
      { path: 'added-files/old.txt', at: 0 },
    ],
    total: 9,
  };

  it('lists the latest and how many more there are, and has the picker add others', async () => {
    computer.offers('upload-project-file-chunk');
    await draw('added', { sources: { added: ready(FILES) }, room: 48 + 2 * 48 });
    expect(screen.texts()).toEqual(expect.arrayContaining(['Add files', 'Copied into added-files/', 'plan.pdf', '+8 more']));
    expect(screen.has('logo.png')).toBe(false);
    await screen.tap('+8 more');
    await screen.tap('Add files');
    expect(does()).toEqual([{ op: 'open-tab', tab: 'files' }]);
    expect(pickAndAdd).toHaveBeenCalledTimes(1);
  });

  it('says how many are on their way, and takes no others meanwhile', async () => {
    computer.offers('upload-project-file-chunk');
    await draw('added');
    await act(async () => {
      useAdding.setState({ byProject: { p: 2, other: 5 } });
    });
    expect(screen.has('Adding 2 files…')).toBe(true);
    expect(screen.find('Add files').props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    await screen.tap('Add files');
    expect(pickAndAdd).not.toHaveBeenCalled();
    await act(async () => {
      useAdding.setState({ byProject: {} });
    });
    await screen.tap('Add files');
    expect(pickAndAdd).toHaveBeenCalledTimes(1);
  });

  it('takes the files dropped on it, each under a name of that folder', async () => {
    computer.offers('upload-project-file-chunk');
    await draw('added');
    mockDrop([
      { uri: 'blob:1', name: 'plan.pdf' },
      { uri: 'blob:2', name: '../b.png' },
    ]);
    const [project, files] = jest.mocked(addFiles).mock.calls[0] ?? [];
    expect(project?.id).toBe('p');
    // No name goes out of the folder.
    expect(files).toEqual([
      { uri: 'blob:1', name: 'plan.pdf' },
      { uri: 'blob:2', name: '.._b.png' },
    ]);
  });

  it('adds none to a computer that takes none', async () => {
    await draw('added', { sources: { added: ready(FILES) } });
    expect(screen.has('Add files')).toBe(false);
    expect(screen.has('plan.pdf')).toBe(true);
  });
});

describe('the latest commits', () => {
  const commit = (hash: string, subject: string, refs: unknown[] = []) => ({ hash, parents: [], subject, author: 'ada', at: now - 3_600_000, refs });
  const part = (repoPath: string, name: string, ...items: unknown[]) => ({ key: repoPath, name, service: 'git', repoPath, items, total: items.length, readAt: NOW });
  const graph = (...parts: unknown[]) => ({ graph: ready({ parts }) }) as WidgetInput['sources'];

  it('has the names of each, and opens it in the History of its repository', async () => {
    await draw('graph', {
      sources: graph(
        part(
          '/work/shop',
          'shop',
          commit('aaaaaaaa1', 'Add the cart', [
            { kind: 'head', name: 'main' },
            { kind: 'tag', name: 'v1' },
            { kind: 'remote', name: 'origin/main' },
          ]),
          commit('bbbbbbbb2', ''),
        ),
      ),
    });
    // The branch of the remote says nothing more than the one here; a commit with no subject has its hash.
    expect(screen.texts()).toEqual(expect.arrayContaining(['main', 'Add the cart', '1h', 'bbbbbbb']));
    expect(screen.texts()).not.toContain('origin/main');
    const name = screen.labels().find((label) => label.startsWith('Add the cart'));
    await screen.tap(name ?? '');
    expect(does()).toEqual([{ op: 'open-commit', vcs: 'git', repoPath: '/work/shop', hash: 'aaaaaaaa1' }]);
  });

  it('shows as many as fit', async () => {
    const many = Array.from({ length: 30 }, (_, index) => commit(`${String(index).padStart(2, '0')}aaaaaaa`, `Step ${index}`));
    await draw('graph', { sources: graph(part('/work/shop', 'shop', ...many)), room: 200 });
    const steps = screen.texts().filter((text) => text.startsWith('Step'));
    expect(steps.length).toBeGreaterThan(1);
    expect(steps.length).toBeLessThan(6);
    expect(steps[0]).toBe('Step 0');
  });

  it('is of one repository at a time, the one that was chosen the next time too', async () => {
    const two = graph(part('/work/shop', 'shop', commit('aaaaaaaa1', 'Add the cart')), part('/work/empty', 'empty'), part('/work/api', 'api', commit('bbbbbbbb2', 'Add the totals')));
    await draw('graph', { sources: two });
    expect(screen.has('Add the totals')).toBe(false);
    await screen.tap('Repository: shop');
    expect(screen.texts()).not.toContain('empty');
    await screen.tap('api');
    expect(screen.has('Add the totals')).toBe(true);
    expect(screen.has('Add the cart')).toBe(false);

    await screen.clear();
    screen = newScreen();
    await draw('graph', { sources: two });
    expect(screen.has('Repository: api')).toBe(true);
    await draw('graph', { sources: graph(part('/work/shop', 'shop', commit('aaaaaaaa1', 'Add the cart'))) });
    expect(screen.has('Add the cart')).toBe(true);
  });

  it('says which repository it is where the choice has no room', async () => {
    await draw('graph', { room: 50, project: projectOf({ id: 'small' }), sources: graph(part('/work/shop', 'shop', commit('aaaaaaaa1', 'Add the cart')), part('/work/api', 'api', commit('bbbbbbbb2', 'Add the totals'))) });
    expect(screen.labels().join()).not.toContain('Repository:');
    expect(screen.has('shop · 1h')).toBe(true);
  });
});

describe('the tracks', () => {
  const project = projectOf({
    sessions: [session('Tidy up'), session('Kept away', { archived: true })],
    tracks: [
      { id: 't1', name: 'Cart', status: 'active', cwd: null, cli: null, sessions: [session('Add the totals')] },
      { id: 't2', name: 'Old', status: 'done', cwd: null, cli: null, sessions: [session('Long ago')] },
    ],
  });
  const row = (title: string) => screen.labels().find((label) => label.startsWith(`${title},`)) ?? title;

  it('has the sessions of none and of each, and of a finished one its name alone', async () => {
    useConnection.setState({ live: { 'Add the totals': { busy: true } } });
    await draw('tracks', { project, room: 600 });
    expect(screen.texts()).toEqual(expect.arrayContaining(['General', 'Tidy up', 'Cart', 'Add the totals', 'Old', 'done · 1']));
    expect(screen.texts().join()).not.toMatch(/Kept away|Long ago/);
    expect(row('Add the totals')).toContain('working');
    await screen.tap(row('Add the totals'));
    expect(does()).toEqual([{ op: 'open-session', id: 'Add the totals' }]);
  });

  it('starts a session in the track whose button is pressed, or in none', async () => {
    await draw('tracks', { project, room: 600 });
    await screen.tap('New session in Cart');
    expect(goes()).toEqual({ pathname: '/new', params: { target: 't:t1' } });
    await screen.tap('New session');
    expect(goes()).toEqual({ pathname: '/new', params: { target: 'p:p' } });
  });

  it('says how many sessions it has no room for', async () => {
    await draw('tracks', { project, room: 160 });
    expect(screen.has('Cart')).toBe(false);
    const more = screen.texts().find((text) => text.includes('more'));
    expect(more).toBe('+2 more');
    await screen.tap('+2 more');
    expect(does()).toEqual([{ op: 'open-sessions', withClosed: true }]);
  });

  it('opens the menu of a track, and says what did not work', async () => {
    const alerts = hearAlerts();
    computer.answers({ 'update-track': () => ({ error: 'The track is gone' }) });
    await draw('tracks', { project, room: 600 });
    await screen.tap('Track Cart, 1 sessions');
    await screen.tap('Mark as done');
    await screen.pass(0);
    expect(computer.callsOf('update-track')).toEqual([['t1', { status: 'done' }]]);
    expect(alerts.texts()).toEqual(['That did not work: The track is gone']);
  });

  it('adds a track on a computer that takes one from here', async () => {
    await draw('tracks', { project, room: 600 });
    expect(screen.has('New track…')).toBe(false);
    await act(async () => {
      computer.offers('create-track');
    });
    computer.answers({ 'create-track': () => ({ id: 't3' }) });
    await screen.tap('New track…');
    expect(screen.has('New track')).toBe(true);
    const [field] = screen.all(({ type }) => type === 'TextInput');
    await act(async () => {
      field?.props.onChangeText(' Checkout ');
    });
    await screen.tap('Create');
    await screen.pass(0);
    expect(computer.callsOf('create-track')).toEqual([['p', { name: 'Checkout' }]]);
  });
});
