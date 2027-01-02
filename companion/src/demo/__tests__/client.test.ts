// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { Transcript } from '@axiboard/shared/chat/transcript';
import type { ConnectionStatus } from '@/remote/client';
import { ANSWERS } from '../answers';
import { REPLY, REPLY_AFTER_MS } from '../answers/terminal';
import { DemoClient } from '../client';
import { HOME, ROOTS } from '../sample/projects';

// The demo's computer: every method it says it has answers, and what is typed gets the canned reply.

const events: [string, any[]][] = [];
const statuses: ConnectionStatus[] = [];
let client: DemoClient;
const ask = <T = any>(method: string, ...params: unknown[]): Promise<T> => client.request<T>(method as never, params);
const heard = (name: string) => events.filter(([event]) => event === name).map(([, args]) => args);
const wait = (ms = 1) => jest.advanceTimersByTime(ms);
const textsOf = async (sessionId: string) => new Transcript().add((await ask('read-session-tail', sessionId, 500)).entries).map((item) => (item.kind === 'tool' ? `${item.name}:${item.result ?? ''}` : item.text));

beforeEach(async () => {
  jest.useFakeTimers();
  events.length = 0;
  statuses.length = 0;
  client = new DemoClient({ onStatus: (status) => statuses.push(status), onEvent: (event, args) => events.push([event, args]) });
  await client.start();
});
afterEach(() => {
  client.stop();
  jest.useRealTimers();
});

const MAP = `${ROOTS.trail}/src/map/MapView.tsx`;

/** One call of each method, with what a screen sends. */
const CALLS: Record<string, unknown[]> = {
  'get-projects': [false],
  'get-project-tree': [true],
  'get-session-states': [],
  'get-active-sessions': [],
  'get-session-notices': [],
  'get-session-previews': [['demo-date-crash', 'demo-release-notes', 'nobody']],
  'get-session-alerts': [],
  'list-pending-diffs': [],
  'get-confirmations': [],
  'get-screen-questions': [],
  'get-voice-thinkers': [],
  'set-viewing': ['demo-order-form'],
  'read-session-tail': ['demo-offline-maps', 500],
  'read-session-entries': ['nobody', null],
  'launch-session': [{ mode: 'new', projectId: 'weather', runtime: 'terminal' }],
  'search-session-ids': ['leap'],
  'find-sessions': ['leap', { wholeWord: true }],
  'stop-session': ['demo-dev-server'],
  'toggle-star': ['demo-offline-maps'],
  'rename-session': ['demo-offline-maps', 'Maps'],
  'archive-session': ['demo-gallery', 1],
  'get-effective-settings': [null],
  'get-harnesses': [],
  'attach-terminal': ['demo-offline-maps'],
  'detach-terminal': ['demo-offline-maps'],
  'fit-terminal': ['demo-offline-maps', 40, 20],
  'unfit-terminal': ['demo-offline-maps'],
  'terminal-input': ['demo-dev-server', 'ls\r'],
  'get-project-plan': ['trail'],
  'apply-plan-ops': ['trail', [{ op: 'add_todo', text: 'New' }]],
  'get-plans': [],
  'locate-file': ['~/.claude/plans/offline-maps.md'],
  'list-schedules': [],
  'list-project-tasks': ['trail'],
  'list-folders': [null],
  'create-project': [{ name: 'Garden', folders: [] }],
  'update-project': ['bakery', { starred: true }],
  'create-schedule': [{ name: 'Check', prompt: 'Look', projectId: 'bakery' }],
  'update-schedule': ['demo-schedule', { enabled: false }],
  'delete-schedule': ['demo-schedule'],
  'list-project-directory': [ROOTS.trail, ''],
  'read-project-file': [ROOTS.trail, 'README.md'],
  'read-listed-file': [MAP],
  'create-project-file': ['trail', 'todos.md'],
  'save-project-file': [ROOTS.trail, 'README.md', 'New'],
  'search-project-files': [ROOTS.trail, { query: 'tiles' }],
  'get-opened-files': [],
  'get-memories': [],
  'get-sidebar-counts': [],
  'get-project-vcs': ['trail'],
  'get-project-git-info': ['trail'],
  'get-project-git-status': ['bakery'],
  'get-folder-git-status': [ROOTS.trail],
  'get-project-forges': ['trail'],
  'get-project-git-graph': ['trail', ROOTS.trail],
  'get-git-graph-commit-detail': ['trail', ROOTS.trail, 'unknown'],
  'get-git-graph-compare-detail': ['weather', ROOTS.weather, 'a', 'b'],
  'get-git-graph-file-diff-between': ['trail', ROOTS.trail, 'a', 'b', 'src/map/MapView.tsx'],
  'get-git-graph-global-preferences': [],
  'get-git-graph-remotes': ['trail', ROOTS.trail],
  'get-project-git-diff': ['trail', ROOTS.trail, 'src/map/MapView.tsx'],
  'get-project-worktrees': ['nobody'],
  'get-file-timeline': [ROOTS.trail, 'README.md'],
  'get-notifications': ['unread'],
  'move-notifications': [[3], 'read'],
  'move-all-notifications': ['read', 'archived'],
  'delete-notifications': [[2]],
  'delete-all-notifications': ['archived'],
  'get-app-version': [],
  'get-usage': [],
  'get-codex-usage': [],
  'get-stats': [],
  'get-process-usage': [],
  'get-project-disk-usage': [],
  'get-session-map': [['demo-offline-maps'], []],
};

describe('the demo computer', () => {
  it('is online at once and lists what it answers', () => {
    expect(statuses).toEqual([expect.objectContaining({ state: 'online' })]);
    expect((statuses[0] as any).hello.methods).toEqual(Object.keys(ANSWERS));
  });

  it('answers every method it lists', async () => {
    expect(Object.keys(CALLS).sort()).toEqual(Object.keys(ANSWERS).sort());
    for (const [method, params] of Object.entries(CALLS)) await expect(ask(method, ...params)).resolves.toBeDefined();
  });

  it('refuses a method it does not have', async () => {
    await expect(ask('delete-project', 'trail')).rejects.toThrow('Not available in the demo');
  });

  it('answers with copies', async () => {
    (await ask('get-projects'))[0].sessions.length = 0;
    expect((await ask('get-projects'))[0].sessions.length).toBeGreaterThan(0);
  });

  it('gives each demo session its project', async () => {
    const { projects } = await ask('get-project-tree');
    expect(projects.map((p: any) => [p.name, p.sessions.length])).toEqual([
      ['Trail Notes', 4],
      ['Bakery Website', 3],
      ['Weather CLI', 1],
    ]);
  });

  it('answers a message sent from the chat with the canned reply', async () => {
    await ask('terminal-input', 'demo-order-form', '\u001b[200~Add an email\u001b[201~');
    await ask('terminal-input', 'demo-order-form', '\r');
    expect((await textsOf('demo-order-form')).at(-1)).toBe('Add an email');
    wait();
    expect(heard('cli-busy-state')).toEqual([['demo-order-form', true]]);
    wait(REPLY_AFTER_MS + 1);
    expect((await textsOf('demo-order-form')).at(-1)).toBe(REPLY);
    expect(heard('cli-busy-state').at(-1)).toEqual(['demo-order-form', false]);
    expect(heard('terminal-data').length).toBeGreaterThan(0);
  });

  it('takes a number as the answer to a question', async () => {
    await ask('terminal-input', 'demo-date-crash', '1');
    expect((await textsOf('demo-date-crash')).at(-1)).toContain('="28 February"');
    const states = await ask('get-session-states');
    expect(states.find((s: any) => s.sessionId === 'demo-date-crash').attention).toBe(false);
  });

  it('takes keys one at a time, with the delete key', async () => {
    for (const key of ['h', 'o', '\u007f', 'i', '\t', '\r']) await ask('terminal-input', 'demo-order-form', key);
    expect((await textsOf('demo-order-form')).at(-1)).toBe('hi');
  });

  it('says a command did not run, and stops work on Escape', async () => {
    await ask('terminal-input', 'demo-dev-server', 'ls\r');
    await ask('terminal-input', 'demo-offline-maps', '\u001b');
    wait();
    expect(heard('terminal-data').at(-1)?.[1]).toContain('did not run');
    expect(heard('cli-busy-state')).toContainEqual(['demo-offline-maps', false]);
  });

  it('draws the terminal at the bottom of its size', async () => {
    await ask('fit-terminal', 'demo-dev-server', 40, 20);
    wait();
    const [, replay, , size] = heard('terminal-reset')[0];
    expect(size).toEqual({ cols: 40, rows: 20 });
    expect(replay.split('\r\n')).toHaveLength(20);
  });

  it('starts, forks and resumes sessions', async () => {
    const made = await ask('launch-session', { mode: 'new', projectId: 'bakery', projectPath: ROOTS.bakery, runtime: 'claude', initialPrompt: 'Add a map' });
    expect((await textsOf(made.sessionId)).at(-1)).toBe('Add a map');
    const forked = await ask('launch-session', { mode: 'fork', sessionId: 'demo-release-notes' });
    expect(await textsOf(forked.sessionId)).toEqual(await textsOf('demo-release-notes'));
    expect(await ask('launch-session', { mode: 'resume', sessionId: 'demo-gallery' })).toEqual({ sessionId: 'demo-gallery' });
  });

  it('keeps what is ticked, added and removed in a plan', async () => {
    const answer = await ask('apply-plan-ops', 'weather', [
      { op: 'add_phase', text: 'Phase 2', ref: 'new' },
      { op: 'add_item', phase: 'new', text: 'Ship it' },
      { op: 'set_done', id: 'w-2', done: true },
      { op: 'set_text', id: 'w-1', text: 'Add the flag' },
    ]);
    expect(answer.plan.plan).toMatchObject({ done: 1, total: 2 });
    await ask('apply-plan-ops', 'weather', [{ op: 'delete', id: 'w-1' }]);
    expect((await ask('get-project-plan', 'weather')).plan.phases[0].items.map((i: any) => i.id)).toEqual(['w-2']);
    expect(await ask('apply-plan-ops', 'weather', [{ op: 'archive', id: 'w-p1' }])).toEqual({ error: 'Not in the demo' });
    for (const op of ['set_done', 'restore']) expect(await ask('apply-plan-ops', 'nobody', [{ op, id: 'x' }])).toEqual({ error: 'Not in the demo' });
  });

  it('moves, renames and deletes in a plan, and brings back what was deleted', async () => {
    const phases = async () => (await ask('get-project-plan', 'trail')).plan.phases.map((p: any) => p.id);
    const change = (...ops: object[]) => ask('apply-plan-ops', 'trail', ops);
    await change({ op: 'move', id: 't-p1', after: 't-p3' }, { op: 'move', id: 't-p3', after: null }, { op: 'set_text', id: 't-p2', text: 'Maps' });
    expect(await phases()).toEqual(['t-p3', 't-p2', 't-p1']);
    expect((await change({ op: 'delete', id: 't-p2' })).plan.plan.total).toBe(2);
    const { plan } = await change({ op: 'restore', id: 't-p2' });
    expect(await phases()).toEqual(['t-p3', 't-p2', 't-p1']);
    expect(plan.plan.phases[1].title).toBe('Maps');
    await change({ op: 'move', id: 't-t1' });
    expect((await ask('get-project-plan', 'trail')).todos.map((t: any) => t.id)).toEqual(['t-t2', 't-t3', 't-t1']);
  });

  it('lists folders first and finds text in files', async () => {
    const { entries } = await ask('list-project-directory', ROOTS.trail, '');
    expect(entries.map((e: any) => e.name)).toEqual(['src', 'CLAUDE.md', 'package.json', 'README.md']);
    expect((await ask('search-project-files', ROOTS.trail, { query: 'cachedTiles' })).fileCount).toBe(2);
    expect(await ask('read-project-file', ROOTS.trail, 'gone')).toMatchObject({ ok: false, code: 'ENOENT' });
    expect(await ask('read-listed-file', '/nowhere')).toMatchObject({ ok: false });
    expect(await ask('locate-file', '/nowhere')).toEqual({ error: 'No such file in the demo' });
    expect((await ask('list-folders', `${HOME}/code`)).folders.map((f: any) => f.name)).toEqual(['bakery-website', 'trail-notes', 'weather-cli']);
  });

  it('moves notifications between the boxes', async () => {
    await ask('move-all-notifications', 'unread', 'read');
    wait();
    expect(heard('notifications-changed').at(-1)).toEqual([{ unread: 0, read: 3, archived: 0 }]);
  });

  it('does nothing more once left', async () => {
    await ask('terminal-input', 'demo-order-form', 'hello\r');
    client.stop();
    wait(REPLY_AFTER_MS * 2);
    expect(heard('terminal-data')).toEqual([]);
    expect(statuses.at(-1)).toEqual({ state: 'closed' });
    await expect(ask('get-projects')).rejects.toThrow('Not available in the demo');
    await client.start();
    client.restart();
    expect(client.status.state).toBe('closed');
  });
});
