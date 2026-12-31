// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Opening the Ask dialog: what the request does not say is taken from where the user is, an agent that cannot start
// is not swapped for another, and an older request that is read late opens nothing.
import { act, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';

vi.mock('../../app/shell/open-session', () => ({ launchNewSession: vi.fn() }));
vi.mock('../dialogs/session-launch', () => ({ resolveDefaultSessionOptions: vi.fn() }));
vi.mock('./agents-page', () => ({ openAgentPage: vi.fn(), pickAgent: vi.fn() }));
vi.mock('../split/session-split', () => ({ splitSourceSession: vi.fn(), splitTargetFor: vi.fn(), defaultSplitPlace: vi.fn() }));
vi.mock('../../app/nav/current-place', () => ({ currentPlace: vi.fn() }));
vi.mock('../../app/shortcuts/new-here', () => ({ projectOf: vi.fn() }));

import { agentRow, fakeApi, project, type FakeApi } from '../../../../testing/agent-page-kit';
import { callArg, must } from '../../../../testing/must';
import { currentPlace } from '../../app/nav/current-place';
import { projectOf } from '../../app/shortcuts/new-here';
import { launchNewSession } from '../../app/shell/open-session';
import { app } from '../../app/shell/state';
import { setProjectWindowInfo, setSessionWindowInfo } from '../../app/shell/window-mode';
import { claudeAccounts } from '../../state/claude-accounts';
import { closeContextMenu } from '../../ui/context-menu';
import { resolveDefaultSessionOptions } from '../dialogs/session-launch';
import { defaultSplitPlace, splitSourceSession, splitTargetFor } from '../split/session-split';
import { agentsData } from './agents-view-state';
import { openAsk } from './ask-open';
import type { AskDialogRequest } from './ask-dialog';
import { partly, unchecked } from '../../../../testing/stand-in';
import type { LaunchTarget } from '../split/launch-specs';
import type { PProject } from '../projects/types';

let page: FakeApi;
let alert: MockInstance<typeof window.alert>;
const placed = vi.fn();

const agents = [agentRow({ id: 'a1', name: 'Reviewer' }), agentRow({ id: 'a2', name: 'Tester', cli: 'codex', model: '' })];
const preview = (over: Record<string, unknown> = {}) => ({ selection: 'masked text', masked: 1, provider: 'Anthropic', fromProvider: 'Anthropic', fromTitle: 'Fix the login', canRead: true, ...over });
const ready = { options: { runtime: 'claude', initialPrompt: 'Question: Why does it fail?\n\nmore', agentReadOnly: true }, masked: 0, provider: 'Anthropic', fileUsed: false };

/** `run` inside act, with what it starts on the promises let through. */
const later = (run: () => unknown): Promise<void> =>
  act(async () => {
    run();
    await Promise.resolve();
  });

beforeEach(() => {
  page = fakeApi();
  must(page.api.getAgentProfiles).mockResolvedValue(agents);
  must(page.api.getAgentExperience).mockResolvedValue({});
  must(page.api.previewAgentAsk).mockResolvedValue(preview());
  must(page.api.prepareAgentAsk).mockResolvedValue(ready);
  alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  app.cachedProjectTree = { projects: [project('p1', 'Fernwood Shop'), project('p2', 'Tidewater API', { defaultCwd: '/work/p2/api' })] };
  agentsData.set({ status: 'ready', rows: agents, error: '' });
  claudeAccounts.set([]);
  setProjectWindowInfo(null);
  setSessionWindowInfo(null);
  vi.mocked(launchNewSession).mockReset().mockResolvedValue('new1');
  vi.mocked(resolveDefaultSessionOptions).mockReset().mockResolvedValue({ worktree: true, worktreeName: 'x', permissionMode: 'plan' });
  vi.mocked(splitSourceSession).mockReset().mockReturnValue(null);
  vi.mocked(splitTargetFor)
    .mockReset()
    .mockReturnValue(partly<LaunchTarget>({ projectPath: '/work/p1', projectId: 'p1' }));
  vi.mocked(defaultSplitPlace).mockReset().mockReturnValue(placed);
  placed.mockClear();
  vi.mocked(currentPlace).mockReset().mockReturnValue(null);
  vi.mocked(projectOf).mockReset().mockReturnValue(null);
});

afterEach(async () => {
  await later(() => {
    fireEvent.keyDown(document, { key: 'Escape' });
  });
  closeContextMenu();
  cleanup();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const open = async (request: AskDialogRequest): Promise<void> => {
  await act(async () => {
    await openAsk(request);
  });
};
const click = async (element: Element): Promise<void> => {
  await later(() => {
    fireEvent.click(element);
  });
};
const dialog = (): Element | null => document.querySelector('.agp-askdlg');
const text = (): string => dialog()?.textContent ?? '';
const button = (label: string): HTMLButtonElement =>
  must(
    [...document.querySelectorAll('button')].find((one) => one.textContent.trim() === label),
    label,
  );
const question = (): HTMLTextAreaElement => must(document.querySelector<HTMLTextAreaElement>('#agp-ask-question'), 'question');
const sent = (): Record<string, unknown> => unchecked(callArg(must(page.api.prepareAgentAsk), 0, 0));

describe('the place the user is in', () => {
  const inSession = (projectId: string): void => {
    vi.mocked(currentPlace).mockReturnValue({ kind: 'session', session: partly({ sessionId: 's9' }) });
    vi.mocked(projectOf).mockReturnValue(partly<PProject>({ id: projectId }));
  };
  const about = (): unknown => callArg(must(page.api.previewAgentAsk), 0, 0);

  test('a question with no origin is about the session in front', async () => {
    inSession('p1');
    await open({ question: 'q' });
    expect(about()).toMatchObject({ fromSessionId: 's9' });
  });

  test('a question about a file of another project is asked there, not about the session in front', async () => {
    inSession('p1');
    app.cachedProjectTree = { projects: [project('p1', 'Fernwood Shop'), project('p2', 'Tidewater API', { folders: [{ path: '/elsewhere/lib' }] }), project('p3', 'lantern-infra', { root: '' })] };
    await open({ question: 'q', selection: 'x', filePath: '/elsewhere/lib/a.ts' });
    expect(about()).toMatchObject({ fromSessionId: null });
    await click(button('Ask'));
    expect(sent()).toMatchObject({ projectId: 'p2' });
  });

  test('a file of the session’s own project keeps the session, and the deepest folder holds a file, Windows paths too', async () => {
    inSession('p1');
    await open({ question: 'q', filePath: '/work/p1/a.ts' });
    expect(about()).toMatchObject({ fromSessionId: 's9' });
    vi.mocked(currentPlace).mockReturnValue(null);
    vi.mocked(projectOf).mockReturnValue(null);
    app.cachedProjectTree = { projects: [project('p1', 'Fernwood Shop', { root: 'C:\\w' }), project('p2', 'Tidewater API', { root: 'C:\\w\\api' }), project('p3', 'lantern-infra', { root: 'C:\\w' })] };
    await open({ question: 'q', filePath: 'C:\\w\\api\\f.ts' });
    await click(button('Ask'));
    expect(sent()).toMatchObject({ projectId: 'p2' });
  });

  test('in a project the question is of that project, and a request that names one is left as it is', async () => {
    vi.mocked(projectOf).mockReturnValue(partly<PProject>({ id: 'p2' }));
    await open({ question: 'q' });
    await click(button('Ask'));
    expect(sent()).toMatchObject({ projectId: 'p2' });
    await open({ question: 'q', projectId: 'p1' });
    await click(button('Ask'));
    expect(callArg(must(page.api.prepareAgentAsk), 1, 0)).toMatchObject({ projectId: 'p1' });
  });
});

describe('opening', () => {
  test('an agent that cannot start is not swapped for another one', async () => {
    agentsData.set({ status: 'ready', rows: [...agents, agentRow({ id: 'old', status: 'archived' })], error: '' });
    await open({ profileId: 'old' });
    expect(alert).toHaveBeenCalledWith('This agent is archived.');
    expect(dialog()).toBeNull();
  });

  test('with no agent that can start, the dialog is not opened', async () => {
    must(page.api.getAgentProfiles).mockResolvedValue([agentRow({ approved: false })]);
    await open({});
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('No agent can start a session yet'));
    expect(dialog()).toBeNull();
  });

  test('the agent with the most work on the session’s files comes first, and the menu says how much', async () => {
    must(page.api.getAgentExperience).mockResolvedValue({ a2: 1 });
    await open({ fromSessionId: 's1' });
    expect(text()).toContain('Ask Tester');
    await click(button('Change'));
    expect(document.querySelector('.ctx-hint')?.textContent).toBe('1 session on these files');
  });

  test('a request whose agents are read late opens nothing once another was made', async () => {
    const reads: ((rows: unknown) => void)[] = [];
    must(page.api.getAgentProfiles).mockImplementation(() => new Promise((resolve) => reads.push(resolve)));
    const first = openAsk({ question: 'old' });
    const second = openAsk({ question: 'new' });
    await act(async () => {
      reads[1]?.(agents);
      await second;
      reads[0]?.(agents);
      await first;
    });
    expect(document.querySelectorAll('.agp-askdlg')).toHaveLength(1);
    expect(question().value).toBe('new');
  });
});
