// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Ask dialog as the user drives it: what is shown of the text before it leaves, what is sent to main, what a
// change of agent or a late answer does, and how the session of the agent starts.
import { act, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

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
import type { ClaudeAccount } from '../../state/claude-accounts';

let page: FakeApi;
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
  vi.spyOn(window, 'alert').mockImplementation(() => {});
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
const settle = async (): Promise<void> => {
  await later(() => {});
};
const click = async (element: Element): Promise<void> => {
  await later(() => {
    fireEvent.click(element);
  });
};
/** Picks another agent in the menu of Change. The menu takes its listeners a tick after it opens, as a user would find it. */
const changeTo = async (index: number): Promise<void> => {
  await click(button('Change'));
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  await click(must(document.querySelectorAll<HTMLElement>('.ctx-item')[index], `agent ${index}`));
};
const type = async (element: Element, value: string): Promise<void> => {
  await later(() => {
    fireEvent.change(element, { target: { value } });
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
const quoted = (): HTMLTextAreaElement => must(document.querySelector<HTMLTextAreaElement>('#agp-ask-quoted'), 'quoted');
const sent = (): Record<string, unknown> => unchecked(callArg(must(page.api.prepareAgentAsk), 0, 0));
const toggle = (label: string): HTMLInputElement => must(document.querySelector<HTMLInputElement>(`[aria-label="${label}"]`), label);

describe('what leaves', () => {
  test('the selected text is not shown nor sendable until main has masked it', async () => {
    let answer: (value: unknown) => void = () => {};
    must(page.api.previewAgentAsk).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await open({ selection: 'token=abc', question: 'Why?' });
    expect(quoted().value).toBe('');
    expect(quoted().disabled).toBe(true);
    expect(quoted().placeholder).toBe('Masking the secrets…');
    expect(button('Ask').disabled).toBe(true);
    expect(text()).not.toContain('token=abc');
    await later(() => answer(preview({ selection: 'token=•••' })));
    expect(quoted().value).toBe('token=•••');
    expect(text()).toContain('1 secret was masked.');
    expect(button('Ask').disabled).toBe(false);
  });

  test('what is sent is the masked text as edited, and it is masked again when the box is left', async () => {
    await open({ selection: 'token=abc', question: 'Why?' });
    must(page.api.previewAgentAsk).mockResolvedValueOnce(preview({ selection: 'key=•••', masked: 2 }));
    await type(quoted(), 'key=sk-123');
    await later(() => {
      fireEvent.blur(quoted());
    });
    expect(must(page.api.previewAgentAsk)).toHaveBeenLastCalledWith({ profileId: 'a1', selection: 'key=sk-123', fromSessionId: null });
    expect(quoted().value).toBe('key=•••');
    expect(text()).toContain('3 secrets were masked.');
    await click(button('Ask'));
    expect(sent()).toMatchObject({ selection: 'key=•••', question: 'Why?' });
  });

  test('a remask that changes nothing, is refused or comes after more typing leaves the box alone', async () => {
    await open({ selection: 'x', question: 'Why?' });
    const blur = async (): Promise<void> => {
      await later(() => {
        fireEvent.blur(quoted());
      });
    };
    must(page.api.previewAgentAsk).mockResolvedValueOnce({ error: 'no' });
    await blur();
    expect(quoted().value).toBe('masked text');
    must(page.api.previewAgentAsk).mockResolvedValueOnce(preview({ selection: 'masked text' }));
    await blur();
    expect(quoted().value).toBe('masked text');
    let answer: (value: unknown) => void = () => {};
    must(page.api.previewAgentAsk).mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await blur();
    await type(quoted(), 'typed since');
    await later(() => answer(preview({ selection: 'old •••' })));
    expect(quoted().value).toBe('typed since');
    must(page.api.previewAgentAsk).mockRejectedValueOnce(new Error('the masking failed'));
    await blur();
    expect(text()).toContain('the masking failed');
  });

  test('without a session only the provider is said, and a text with no secret found asks to be read', async () => {
    must(page.api.previewAgentAsk).mockResolvedValue(preview({ fromProvider: null, masked: 0 }));
    await open({ selection: 'x', question: 'q' });
    expect(text()).toContain('The text goes to Anthropic.');
    expect(text()).toContain('No secret was found in it. Read it before you send it');
    must(page.api.previewAgentAsk).mockResolvedValue(preview({ masked: 2 }));
    await open({ selection: 'x', question: 'q' });
    expect(text()).toContain('2 secrets were masked.');
  });

  test('a refusal of main to preview is said and nothing can be asked', async () => {
    must(page.api.previewAgentAsk).mockResolvedValue({ error: 'This agent cannot be asked.' });
    await open({ question: 'Why?' });
    expect(text()).toContain('This agent cannot be asked.');
    expect(button('Ask').disabled).toBe(true);
    expect(text()).not.toContain('The text goes to');
  });

  test('a preview that throws is said too', async () => {
    must(page.api.previewAgentAsk).mockRejectedValue(new Error('ipc gone'));
    await open({ question: 'Why?' });
    expect(text()).toContain('ipc gone');
  });

  test('where the text goes is said for the agent picked, and for no other', async () => {
    await open({ question: 'Why?', fromSessionId: 's1' });
    expect(text()).toContain('The text goes to Anthropic, which this session already uses.');
    let late: (error: Error) => void = () => {};
    must(page.api.previewAgentAsk).mockImplementation(() => new Promise((_, reject) => (late = reject)));
    await changeTo(1);
    expect(text()).toContain('Ask Tester');
    expect(text()).not.toContain('The text goes to');
    expect(text()).not.toContain('It can read this session');
    expect(button('Ask').disabled).toBe(true);
    const stale = late;
    must(page.api.previewAgentAsk).mockResolvedValue(preview({ provider: 'OpenAI', fromProvider: 'Anthropic' }));
    await changeTo(0);
    await later(() => stale(new Error('the answer of the agent left behind')));
    expect(text()).not.toContain('left behind');
    expect(text()).toContain('The text goes to OpenAI: this session uses Anthropic.');
  });

  test('a late preview of the agent left behind is dropped, and the selection is still masked for the one picked', async () => {
    const answers: ((value: unknown) => void)[] = [];
    must(page.api.previewAgentAsk).mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    await open({ selection: 'secret', question: 'Why?' });
    await changeTo(1);
    expect(must(page.api.previewAgentAsk)).toHaveBeenLastCalledWith({ profileId: 'a2', selection: 'secret', fromSessionId: null });
    const newest = answers.pop();
    await later(() => {
      for (const answer of answers) answer(preview({ selection: 'old' }));
    });
    expect(quoted().value).toBe('');
    await later(() => newest?.(preview({ selection: 'new' })));
    expect(quoted().value).toBe('new');
  });
});

describe('reading the session and read-only', () => {
  beforeEach(() => {
    vi.mocked(splitSourceSession).mockReturnValue({ sessionId: 's1' });
  });

  test('without a selected text the agent may read the session, unless the user says no, and is told so', async () => {
    await open({ question: 'What happened?', fromSessionId: 's1' });
    expect(text()).toContain('This session: Fix the login');
    expect(toggle('It can read this session').checked).toBe(true);
    expect(toggle('Start it read-only').checked).toBe(true);
    expect(text()).not.toContain('The agent will not read it');
    await click(toggle('It can read this session'));
    expect(text()).toContain('The agent will not read it: it gets only your question.');
    await click(toggle('Start it read-only'));
    await click(button('Ask'));
    expect(sent()).toMatchObject({ mayRead: false, readOnly: false, fromSessionId: 's1', projectId: 'p1' });
  });

  test('with a selected text reading is off until the user turns it on', async () => {
    await open({ selection: 'x', question: 'Why?', fromSessionId: 's1' });
    expect(toggle('It can read this session').checked).toBe(false);
    await click(toggle('It can read this session'));
    await click(button('Ask'));
    expect(sent()).toMatchObject({ mayRead: true });
  });

  test('a session with nothing to read is never read, whatever the box said', async () => {
    must(page.api.previewAgentAsk).mockResolvedValue(preview({ canRead: false }));
    await open({ question: 'Why?', fromSessionId: 's1' });
    expect(text()).toContain('The agent will not read it');
    expect(document.querySelector('[aria-label="It can read this session"]')).toBeNull();
    await click(button('Ask'));
    expect(sent()).toMatchObject({ mayRead: false });
  });
});

describe('the question', () => {
  test('a ready question fills it and an action fills it with the project and branch, until the user writes', async () => {
    must(page.api.getAgentActions).mockResolvedValue([
      { id: 'r', name: 'Review it', opens: 'ask', prompt: 'Look at {{selection}} of {{project}} on {{branch}}' },
      { id: 's', name: 'Only a session', opens: 'session', prompt: 'x' },
    ]);
    must(page.api.getFolderGitStatus).mockResolvedValue({ branch: 'feat/x' });
    await open({});
    expect(text()).not.toContain('Only a session');
    await click(button('Explain'));
    expect(question().value).toBe('Explain this in five lines.');
    expect(button('Explain').className).toContain('on');
    await click(button('Review it'));
    expect(question().value).toBe('Look at {{selection}} of Fernwood Shop on feat/x');
    expect(button('Review it').className).toContain('on');
    expect(button('Explain').className).not.toContain('on');
    await type(must(document.querySelector('[aria-label="Project"]'), 'project'), 'p2');
    expect(question().value).toContain('Tidewater API');
    await type(question(), 'my own words');
    await type(must(document.querySelector('[aria-label="Project"]'), 'project'), 'p1');
    expect(question().value).toBe('my own words');
  });

  test('an action named by the request fills the question, with the quoted text for a selection', async () => {
    must(page.api.getAgentActions).mockResolvedValue([{ id: 'r', name: 'Review it', opens: 'ask', prompt: 'Look at {{selection}}' }]);
    await open({ actionId: 'r', selection: 'x', filePath: '/nowhere/f' });
    expect(question().value).toBe('Look at the quoted text');
    must(page.api.getAgentActions).mockResolvedValue([]);
    await changeTo(1);
    expect(question().value).toBe('Look at the quoted text');
    await click(button('Ask'));
    expect(sent()).not.toHaveProperty('actionId');
  });

  test('the action picked goes with the question', async () => {
    must(page.api.getAgentActions).mockResolvedValue([{ id: 'r', name: 'Review it', opens: 'ask', prompt: 'Look' }]);
    await open({});
    await click(button('Review it'));
    await click(button('Ask'));
    expect(sent()).toMatchObject({ actionId: 'r', question: 'Look' });
  });

  test('actions that cannot be read, or are no list, leave only the ready questions', async () => {
    must(page.api.getAgentActions).mockRejectedValue(new Error('no'));
    await open({});
    expect([...document.querySelectorAll('.agp-ask-pills button')]).toHaveLength(3);
    must(page.api.getAgentActions).mockResolvedValue({ error: 'no' });
    await changeTo(1);
    expect([...document.querySelectorAll('.agp-ask-pills button')]).toHaveLength(3);
  });

  test('a blank question cannot be asked', async () => {
    await open({});
    expect(button('Ask').disabled).toBe(true);
    await type(question(), '   ');
    expect(button('Ask').disabled).toBe(true);
    await type(question(), 'Why?');
    expect(button('Ask').disabled).toBe(false);
  });
});

describe('the head', () => {
  test('says the CLI, the model, the account and the sessions of the agent on these files', async () => {
    claudeAccounts.set([partly<ClaudeAccount>({ id: '/acc/work', label: 'Work' })]);
    agentsData.set({ status: 'ready', rows: [agentRow({ id: 'a1', claudeConfigDir: '/acc/work' })], error: '' });
    must(page.api.getAgentProfiles).mockResolvedValue([agentRow({ id: 'a1', claudeConfigDir: '/acc/work' })]);
    must(page.api.getAgentExperience).mockResolvedValue({ a1: 2 });
    await open({ question: 'q', fromSessionId: 's1' });
    expect(text()).toContain('opus · Work · 2 sessions on these files');
    expect(document.querySelector('button.ws-btn')?.textContent).not.toBe('Change');
  });

  test('a Claude agent without an account of its own uses the automatic one, another CLI its login', async () => {
    await open({ question: 'q' });
    expect(text()).toContain('Automatic account');
    await changeTo(1);
    expect(text()).toContain('default model · Codex login');
  });
});

describe('where it asks from', () => {
  test('with no project the dialog says to add one and cannot ask, until one is added', async () => {
    app.cachedProjectTree = { projects: [] };
    must(page.api.getAgentActions).mockResolvedValue([{ id: 'r', name: 'Review it', opens: 'ask', prompt: 'Look at {{project}} on {{branch}}' }]);
    await open({ actionId: 'r' });
    expect(text()).toContain('Add a project first');
    expect(question().value).toBe('Look at this project on the current branch');
    expect(button('Ask').disabled).toBe(true);
    app.cachedProjectTree = { projects: [project('p3', 'lantern-infra')] };
    await type(question(), 'q');
    await click(button('Ask'));
    expect(sent()).toMatchObject({ projectId: 'p3' });
  });

  test('a selection with no session offers the project beside the choices, and a change of it is sent', async () => {
    await open({ selection: 'x', question: 'q' });
    await type(must(document.querySelector('[aria-label="Project"]'), 'project'), 'p2');
    await click(button('Ask'));
    expect(sent()).toMatchObject({ projectId: 'p2' });
    expect(vi.mocked(launchNewSession).mock.calls[0]?.[0]).toEqual({ projectPath: '/work/p2/api', projectId: 'p2' });
  });

  test('a project that went away while the dialog was open asks to choose one', async () => {
    await open({ question: 'q' });
    app.cachedProjectTree = { projects: [] };
    await click(button('Ask'));
    expect(text()).toContain('Choose the project the agent works in.');
  });
});

describe('asking', () => {
  test('it starts in a split beside the session, without its worktree choices, named by the question', async () => {
    vi.mocked(splitSourceSession).mockReturnValue({ sessionId: 's1' });
    vi.mocked(splitTargetFor).mockReturnValue(partly<LaunchTarget>({ projectPath: '/work/p1' }));
    await open({ question: 'Why?', fromSessionId: 's1' });
    expect(toggle('Start it read-only').checked).toBe(true);
    await click(button('Ask'));
    expect(vi.mocked(launchNewSession).mock.calls[0]).toEqual([{ projectPath: '/work/p1', projectId: null }, { permissionMode: 'plan', ...ready.options, sessionName: 'Why does it fail?' }, { focus: false }]);
    expect(placed).toHaveBeenCalledWith('new1');
    expect(dialog()).toBeNull();
  });

  test('"Open here" takes the place of the session, and a split that did not start places nothing', async () => {
    vi.mocked(splitSourceSession).mockReturnValue({ sessionId: 's1' });
    await open({ question: 'Why?', fromSessionId: 's1' });
    await type(must(document.querySelector('[aria-label="Where the session opens"]'), 'where'), 'here');
    await click(button('Ask'));
    expect(vi.mocked(launchNewSession).mock.calls[0]).toHaveLength(2);
    expect(placed).not.toHaveBeenCalled();
    vi.mocked(launchNewSession).mockResolvedValue(undefined);
    await open({ question: 'Why?', fromSessionId: 's1' });
    await click(button('Ask'));
    expect(placed).not.toHaveBeenCalled();
  });

  test('a long first line is cut for the name, and a message with no text leaves the session unnamed', async () => {
    must(page.api.prepareAgentAsk).mockResolvedValueOnce({ ...ready, options: { initialPrompt: `Question: ${'a'.repeat(80)}`, runtime: 'nonsense' } });
    await open({ question: 'q' });
    await click(button('Ask'));
    expect(vi.mocked(launchNewSession).mock.calls[0]?.[1]?.['sessionName']).toBe(`${'a'.repeat(59)}…`);
    expect(callArg(must(page.api.checkAgentStart), 0, 0)).toMatchObject({ cli: 'claude', readOnly: false });
    must(page.api.prepareAgentAsk).mockResolvedValueOnce({ ...ready, options: {} });
    await open({ question: 'q' });
    await click(button('Ask'));
    expect(vi.mocked(launchNewSession).mock.calls[1]?.[1]).not.toHaveProperty('sessionName');
  });

  test('a refusal of main is said and the dialog stays, ready to ask again', async () => {
    must(page.api.prepareAgentAsk).mockResolvedValueOnce({ error: 'This agent was archived.' });
    await open({ question: 'q' });
    await click(button('Ask'));
    expect(text()).toContain('This agent was archived.');
    expect(launchNewSession).not.toHaveBeenCalled();
    await click(button('Ask'));
    expect(launchNewSession).toHaveBeenCalledTimes(1);
  });

  test('going back from the check before the start keeps the dialog and starts nothing', async () => {
    must(page.api.checkAgentStart).mockResolvedValue({ ok: true, problems: [{ level: 'warn', code: 'quota', text: 'Little quota left.' }], notes: [] });
    await open({ question: 'q' });
    await click(button('Ask'));
    await click(must(document.querySelector('.gg-dialog-cancel'), 'cancel of the check'));
    expect(launchNewSession).not.toHaveBeenCalled();
    expect(text()).toContain('Ask Reviewer');
    expect(button('Ask').disabled).toBe(false);
  });

  test('two clicks, or Cmd+Enter twice, start one session, and Escape waits for the start', async () => {
    let finish: (value: unknown) => void = () => {};
    must(page.api.prepareAgentAsk).mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    await open({ question: 'q' });
    const ask = button('Ask');
    await later(() => {
      fireEvent.keyDown(document, { key: 'Enter', metaKey: true });
      fireEvent.click(ask);
      fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true });
    });
    await later(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    expect(dialog()).not.toBeNull();
    expect(must(page.api.prepareAgentAsk)).toHaveBeenCalledTimes(1);
    await later(() => finish(ready));
    expect(launchNewSession).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
  });

  test('Cmd+Enter does nothing while it cannot ask, plain Enter never asks, Escape and Cancel close', async () => {
    await open({});
    await later(() => {
      fireEvent.keyDown(document, { key: 'Enter', metaKey: true });
    });
    await type(question(), 'q');
    await later(() => {
      fireEvent.keyDown(document, { key: 'Enter' });
    });
    expect(must(page.api.prepareAgentAsk)).not.toHaveBeenCalled();
    await later(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    expect(dialog()).toBeNull();
    await open({});
    await click(button('Cancel'));
    expect(dialog()).toBeNull();
  });

  test('a second Ask takes the place of the first one, and the focus is in the question', async () => {
    await open({ question: 'one' });
    expect(document.activeElement).toBe(question());
    await open({ question: 'two' });
    expect(document.querySelectorAll('.agp-askdlg')).toHaveLength(1);
    expect(question().value).toBe('two');
    await settle();
  });
});
