// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// For the tests of the Ask dialog (AskDialog.test.tsx and ask-open.test.tsx in src/renderer/views/agent-profiles): what
// it works with is doubled, and how a test starts, ends and reads the dialog. Import it before what it doubles.
import { act, cleanup, fireEvent } from '@testing-library/react';
import { vi } from 'vitest';
import type { MockInstance } from 'vitest';

vi.mock('../src/renderer/app/shell/open-session', () => ({ launchNewSession: vi.fn() }));
vi.mock('../src/renderer/views/dialogs/session-launch', () => ({ resolveDefaultSessionOptions: vi.fn() }));
vi.mock('../src/renderer/views/agent-profiles/agents-page', () => ({ openAgentPage: vi.fn(), pickAgent: vi.fn() }));
vi.mock('../src/renderer/views/split/session-split', () => ({ splitSourceSession: vi.fn(), splitTargetFor: vi.fn(), defaultSplitPlace: vi.fn() }));
vi.mock('../src/renderer/app/nav/current-place', () => ({ currentPlace: vi.fn() }));
vi.mock('../src/renderer/app/shortcuts/new-here', () => ({ projectOf: vi.fn() }));

import { currentPlace } from '../src/renderer/app/nav/current-place';
import { projectOf } from '../src/renderer/app/shortcuts/new-here';
import { launchNewSession } from '../src/renderer/app/shell/open-session';
import { app } from '../src/renderer/app/shell/state';
import { setProjectWindowInfo, setSessionWindowInfo } from '../src/renderer/app/shell/window-mode';
import { claudeAccounts } from '../src/renderer/state/claude-accounts';
import { agentsData } from '../src/renderer/views/agent-profiles/agents-view-state';
import { openAsk } from '../src/renderer/views/agent-profiles/ask-open';
import type { AskDialogRequest } from '../src/renderer/views/agent-profiles/ask-dialog';
import { resolveDefaultSessionOptions } from '../src/renderer/views/dialogs/session-launch';
import type { LaunchTarget } from '../src/renderer/views/split/launch-specs';
import { defaultSplitPlace, splitSourceSession, splitTargetFor } from '../src/renderer/views/split/session-split';
import { closeContextMenu } from '../src/renderer/ui/context-menu';
import { agentRow, fakeApi, project, type FakeApi } from './agent-page-kit';
import { callArg, must } from './must';
import { partly, unchecked } from './stand-in';

export const placed = vi.fn();
let started: FakeApi;

export const agents = [agentRow({ id: 'a1', name: 'Reviewer' }), agentRow({ id: 'a2', name: 'Tester', cli: 'codex', model: '' })];
export const preview = (over: Record<string, unknown> = {}) => ({ selection: 'masked text', masked: 1, provider: 'Anthropic', fromProvider: 'Anthropic', fromTitle: 'Fix the login', canRead: true, ...over });
export const ready = { options: { runtime: 'claude', initialPrompt: 'Question: Why does it fail?\n\nmore', agentReadOnly: true }, masked: 0, provider: 'Anthropic', fileUsed: false };

/** `run` inside act, with what it starts on the promises let through. */
export const later = (run: () => unknown): Promise<void> =>
  act(async () => {
    run();
    await Promise.resolve();
  });

/** Before each test: main's answers, two projects, two agents and no place the user is in. */
export function startAsk(): { page: FakeApi; alert: MockInstance<typeof window.alert> } {
  const page = fakeApi();
  started = page;
  must(page.api.getAgentProfiles).mockResolvedValue(agents);
  must(page.api.getAgentExperience).mockResolvedValue({});
  must(page.api.previewAgentAsk).mockResolvedValue(preview());
  must(page.api.prepareAgentAsk).mockResolvedValue(ready);
  const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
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
  return { page, alert };
}

export async function endAsk(): Promise<void> {
  await later(() => {
    fireEvent.keyDown(document, { key: 'Escape' });
  });
  closeContextMenu();
  cleanup();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
}

export const open = async (request: AskDialogRequest): Promise<void> => {
  await act(async () => {
    await openAsk(request);
  });
};
export const click = async (element: Element): Promise<void> => {
  await later(() => {
    fireEvent.click(element);
  });
};
export const dialog = (): Element | null => document.querySelector('.agp-askdlg');
export const text = (): string => dialog()?.textContent ?? '';
export const button = (label: string): HTMLButtonElement =>
  must(
    [...document.querySelectorAll('button')].find((one) => one.textContent.trim() === label),
    label,
  );
export const question = (): HTMLTextAreaElement => must(document.querySelector<HTMLTextAreaElement>('#agp-ask-question'), 'question');
export const sent = (): Record<string, unknown> => unchecked(callArg(must(started.api.prepareAgentAsk), 0, 0));
