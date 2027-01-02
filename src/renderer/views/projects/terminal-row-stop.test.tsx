// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Stop button of a terminal in a project's list: where a session has
// Archive, a terminal that runs has Stop, which asks first (confirmAndStopSession).
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { bumpSessionRowStatus } from '../../state/session-status';
import { createSessionRowViews } from './session-row';
import { pageHelpersEnv } from './env';
import type { HelpersEnv } from './env';
import type { HoverPreview } from './hover-preview';
import type { RowHelpers } from './session-row';
import type { SessionLaunches } from './session-launches';
import type { PProject, PSession } from './types';
import { partly, unchecked } from '../../../../testing/stand-in';
import type { LaunchIndex } from './types';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireShell } from '../../app/wire/shell';
import { wireTerminal } from '../../app/wire/terminal';

wireProjectPage();
wireShell();
wireTerminal();

const stopped = vi.fn();
const selected = vi.fn();
const running = new Set(['shell', 'agent']);
const env = partly<HelpersEnv>({
  isSessionRunning: (id: string) => running.has(id),
  sessionMap: new Map(),
  activeSessionId: null,
  PICONS: { archive: () => '<i>archive</i>', x: () => '<i>x</i>', fork: () => '<i>fork</i>' },
  sessionEventTime: () => 0,
  starIconSvg: () => '<i>star</i>',
  sessionMemoryElement: () => document.createElement('span'),
  paintSessionMemory: () => {},
  isDismissibleSession: (id: string) => id === 'never-started',
  confirmAndStopSession: stopped,
  selectSession: selected,
});
const helpers = partly<RowHelpers>({
  sessionActivity: () => 'running',
  trackTagHtml: () => '',
  cliLabel: () => 'Terminal',
  cliIcon: () => '',
  sessionTitle: (s: PSession) => String(s.name),
});
const launches = partly<SessionLaunches>({ launchChipHtml: () => '', currentLaunchIndex: () => unchecked<LaunchIndex>(null) });
const { SessionRow } = createSessionRowViews(env, helpers, launches, partly<HoverPreview>({ hideSessionHoverPreview: () => {} }));
const project = partly<PProject>({ id: 'p', name: 'Shop', tracks: [] });

const show = (sessionId: string, extra: object = {}, props: object = {}) => render(<SessionRow project={project} session={{ sessionId, name: sessionId, type: 'terminal', modified: '', ...extra }} {...props} />);
const stop = () => screen.queryByRole('button', { name: 'Stop terminal' });

beforeEach(() => {
  stopped.mockClear();
  selected.mockClear();
});

test('a terminal that runs can be stopped from its row, without opening it', () => {
  show('shell');
  const button = stop();
  expect(button).toHaveAttribute('title', 'Stop terminal');
  fireEvent.click(screen.getByTitle('Stop terminal'));
  expect(stopped).toHaveBeenCalledWith('shell');
  expect(selected).not.toHaveBeenCalled();
  expect(screen.queryByTitle('Archive')).toBeNull();
});

test('a session keeps Archive, and a terminal that never started Dismiss', () => {
  const agent = show('agent', { type: undefined, runtime: 'claude' });
  expect(stop()).toBeNull();
  expect(screen.getByTitle('Archive')).toBeInTheDocument();
  agent.unmount();
  show('never-started');
  expect(stop()).toBeNull();
  expect(screen.getByTitle('Dismiss')).toBeInTheDocument();
});

test('there is nothing to stop in a terminal that ended, nor room for it in a search result', () => {
  const ended = show('ended');
  expect(stop()).toBeNull();
  ended.unmount();
  show('shell', {}, { noArchive: true });
  expect(stop()).toBeNull();
});

test('the button of a row that is only patched follows the terminal, too', () => {
  const session = partly<PSession>({ sessionId: 'late', name: 'late', type: 'terminal', modified: '' });
  env.sessionMap.set('late', session);
  render(<SessionRow project={project} session={session} statusPatch />);
  expect(stop()).toBeNull();
  running.add('late');
  act(() => {
    bumpSessionRowStatus();
  });
  expect(stop()).toBeInTheDocument();
  running.delete('late');
  act(() => {
    bumpSessionRowStatus();
  });
  expect(stop()).toBeNull();
});

test('on the page it asks first, and a No stops nothing', async () => {
  const stopSession = vi.fn();
  vi.stubGlobal('api', { stopSession });
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  await pageHelpersEnv.confirmAndStopSession('shell');
  expect(confirm).toHaveBeenCalledWith('Stop this session?');
  expect(stopSession).not.toHaveBeenCalled();
  confirm.mockRestore();
  vi.unstubAllGlobals();
});
