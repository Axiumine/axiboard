// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/overview/testing/native';

import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClientProvider } from '@tanstack/react-query';

import { StaleSessions } from '@/components/project/StaleSessions';
import { computer, useConnection } from '@/overview/testing/fake-connection';
import { hearAlerts, projectOf, session } from '@/overview/testing/page';
import { newScreen } from '@/overview/testing/screen';
import { queryClient } from '@/remote/query';
import type { RestartSource } from '@axiboard/shared/overview/sources-files';
import { markStaleSessions, useStaleSessions } from '../stale';

// The running sessions that still have the environment of before a local.sh changed, in the Preload tab: those the computer
// tells, and with an older one those that ran when this app saved the file.

let alerts: ReturnType<typeof hearAlerts>;
let screen: ReturnType<typeof newScreen>;
let running: string[];

const live = { busy: false, active: true };
const project = projectOf({
  sessions: [session('s1'), session('in the attached one', { projectPath: '/work/api' }), session('of OpenCode', { runtime: 'opencode' }), session('a shell', { type: 'terminal' }), session('over')],
});
const draw = () =>
  screen.draw(
    <QueryClientProvider client={queryClient}>
      <StaleSessions project={project} active />
    </QueryClientProvider>,
  );
/** Presses Restart session of the first one, and answers. */
const restart = async (answer: string) => {
  await screen.tap('Restart session');
  expect(alerts.told.at(-1)?.title).toBe('Restart this session?');
  act(() => alerts.press(answer));
  await screen.pass(2000);
};
const reads = () => computer.callsOf('read-overview-source');

beforeEach(() => {
  jest.useFakeTimers();
  computer.reset();
  computer.changes();
  queryClient.clear();
  queryClient.setQueryData(['project-tree'], { projects: [project, projectOf({ id: 'q', root: '/work/other', folders: [], sessions: [session('s9', { projectPath: '/work/other' })] })] });
  useStaleSessions.setState({ byProject: {} });
  alerts = hearAlerts();
  running = ['s1'];
  computer.answers({
    'get-active-sessions': () => running,
    'stop-session': () => {
      running = [];
      return { ok: true };
    },
    'launch-session': () => ({ sessionId: 's1' }),
  });
  screen = newScreen();
});

afterEach(async () => {
  await screen.clear();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('with a computer that tells which', () => {
  let source: RestartSource;

  beforeEach(async () => {
    source = { sessions: [{ sessionId: 's1', title: '', folder: '/work/shop', startedAt: 1, busy: false }], openCode: 0, unread: [] };
    computer.offers('read-overview-source');
    computer.answers({ 'read-overview-source': () => ({ state: 'ready', value: source, readAt: Date.now() }) });
    await draw();
    await screen.pass(0);
  });

  it('lists what it says, and asks it again once one was restarted', async () => {
    expect(screen.texts()).toContain('New session');
    await restart('Cancel');
    expect(computer.callsOf('stop-session')).toEqual([]);
    const before = reads().length;
    source = { sessions: [], openCode: 0, unread: [] };
    await restart('Restart');
    expect(computer.callsOf('launch-session')).toEqual([[{ mode: 'resume', sessionId: 's1' }]]);
    expect(reads().slice(before)).toContainEqual(['p', 'restart', { force: true }]);
    expect(screen.texts()).toEqual([]);
  });

  it('says why one was not restarted, and lists what is true now', async () => {
    running = [];
    source = { sessions: [], openCode: 1, unread: [] };
    await restart('Restart');
    expect(alerts.texts().at(-1)).toBe('Could not restart the session: This session is not running any more.');
    expect(screen.has('Restart session')).toBe(false);
    // Those of OpenCode are not listed, and the tab says so.
    expect(screen.texts().join()).toContain('OpenCode sessions are not listed');
  });

  it('is asked again when this app saves the file of the project, and not for another file or project', async () => {
    const readsAfter = async (root: string, path: string) => {
      const before = reads().length;
      markStaleSessions(root, path);
      await screen.pass(1000);
      return reads()
        .slice(before)
        .map(([id, name]) => [id, name]);
    };
    expect(await readsAfter('/work/shop', 'local.sh')).toContainEqual(['p', 'restart']);
    expect(await readsAfter('/work/api', 'local.sh')).toContainEqual(['p', 'restart']);
    expect(await readsAfter('/work/shop', 'src/index.ts')).toEqual([]);
    // Nobody looked at the Overview of that one.
    expect(await readsAfter('/work/other', 'local.sh')).toEqual([]);
  });
});

describe('with an older computer', () => {
  beforeEach(() => useConnection.setState({ live: Object.fromEntries(['s1', 'in the attached one', 'of OpenCode', 'a shell', 's9'].map((id) => [id, live])) }));

  const kept = () => useStaleSessions.getState().byProject;

  it('keeps those that ran and load the file that was saved here', () => {
    markStaleSessions('/work/shop', 'notes.md');
    expect(kept()).toEqual({});
    markStaleSessions('/work/api', 'local.sh');
    expect(kept()).toEqual({ p: ['in the attached one'] });
    // Every session of a project loads the one of its own folder.
    markStaleSessions('/work/shop', 'local.sh');
    expect(kept()).toEqual({ p: ['in the attached one', 's1'] });
  });

  it('forgets one that was restarted, and keeps it when that failed', async () => {
    markStaleSessions('/work/shop', 'local.sh');
    useStaleSessions.setState({ byProject: { p: ['s1'] } });
    await draw();
    computer.answers({ 'stop-session': () => ({ ok: false, error: 'It does not answer' }) });
    await restart('Restart');
    expect(alerts.texts().at(-1)).toBe('Could not restart the session: It does not answer');
    expect(kept()).toEqual({ p: ['s1'] });
    computer.answers({
      'stop-session': () => {
        running = [];
        return { ok: true };
      },
    });
    await restart('Restart');
    expect(kept()).toEqual({ p: [] });
    expect(screen.texts()).toEqual([]);
    expect(reads()).toEqual([]);
  });
});
