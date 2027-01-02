// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Command suggestions in the Chat's composer: the list above the box while a command is typed, its keys and clicks,
// and nothing read with the switch off.
// Run: npx vitest run src/renderer/views/chat/ChatComposer.suggestions.test.tsx
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { MentionAgent } from '../../../../shared/src/agent-mentions';
import type { CommandCatalog, CommandDoc } from '../../../../shared/src/command-catalog-model';
import { sessionMap } from '../../app/shell/state';
import { partly } from '../../../../testing/stand-in';
import { ChatComposer } from './ChatComposer';
import { dropChatDraft, getChatDraft, setChatDraft } from './chat-drafts';

type SettingsChange = { settings: Record<string, unknown> | null; changed: string[] };

let settingsChanged: ((change: SettingsChange) => void)[] = [];
const api = {
  sendInput: vi.fn<(sessionId: string, data: string) => void>(),
  claimPrompt: vi.fn(() => Promise.resolve({ waiting: null })),
  getSetting: vi.fn<() => Promise<unknown>>(),
  onGlobalSettingsChanged: vi.fn((callback: (change: SettingsChange) => void) => {
    settingsChanged.push(callback);
  }),
  getCommandCatalog: vi.fn<(sessionId: string, options: { runtime: string }) => Promise<CommandCatalog | null>>(),
  getSessionAgents: vi.fn<(sessionId: string) => Promise<MentionAgent[]>>(),
};

const command = (name: string, extra: Partial<CommandDoc> = {}): CommandDoc => ({
  id: `codex:slash:${name}`,
  cli: 'codex',
  kind: 'slash',
  command: `/${name}`,
  name,
  description: `Does ${name}`,
  source: 'official-docs',
  ...extra,
});
const catalog = partly<CommandCatalog>({ cli: 'codex', target: 'agent', entries: [command('compact', { inputArgs: '[instructions]' }), command('config'), command('model')] });

beforeEach(() => {
  settingsChanged = [];
  api.getSetting.mockResolvedValue(null);
  api.getCommandCatalog.mockResolvedValue(catalog);
  Object.defineProperty(window, 'api', { value: api, configurable: true, writable: true });
  sessionMap().set('s1', { sessionId: 's1', runtime: 'codex' });
});

afterEach(() => {
  cleanup();
  dropChatDraft('s1');
  sessionMap().delete('s1');
  vi.clearAllMocks();
});

async function show(running = true) {
  render(<ChatComposer sessionId="s1" cli="Codex" running={running} activity="idle" onOpenTerminal={() => {}} />);
  await act(async () => {});
}
const field = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message Codex' });
async function type(value: string) {
  fireEvent.focus(field());
  fireEvent.change(field(), { target: { value } });
  await act(async () => {});
}
const list = () => screen.queryByRole('listbox', { name: 'Matching commands' });
const options = () => screen.queryAllByRole('option').map((el) => el.querySelector('.chat-suggestion-command')?.textContent);
const active = () => screen.queryByRole('option', { selected: true })?.querySelector('.chat-suggestion-command')?.textContent;
/** Whether the key was taken (its default prevented). */
const press = (key: string, init: KeyboardEventInit = {}) => !fireEvent.keyDown(field(), { key, ...init });

describe('the list', () => {
  test('opens on "/" with the commands of the session\'s CLI, narrows as you type, and is tied to the box', async () => {
    await show();
    expect(list()).toBeNull();
    expect(api.getCommandCatalog).not.toHaveBeenCalled();
    await type('/');
    expect(api.getCommandCatalog).toHaveBeenCalledWith('s1', { runtime: 'codex' });
    expect(options()).toEqual(['/compact', '/config', '/model']);
    expect(active()).toBe('/compact');
    expect(field().getAttribute('aria-controls')).toBe(list()?.id);
    expect(field().getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[0]?.id);
    expect(screen.getByText('[instructions]')).toBeTruthy();
    await type('/co');
    expect(options()).toEqual(['/compact', '/config']);
    await type('/co now');
    expect(list()).toBeNull();
    expect(field().hasAttribute('aria-controls')).toBe(false);
    expect(field().hasAttribute('aria-activedescendant')).toBe(false);
    // Asked once for the whole command.
    expect(api.getCommandCatalog).toHaveBeenCalledTimes(1);
  });

  test('arrows move, round the ends; Enter picks without sending, and the next Enter sends', async () => {
    await show();
    await type('/');
    expect(press('ArrowUp')).toBe(true);
    expect(active()).toBe('/model');
    press('ArrowDown');
    press('ArrowDown');
    expect(active()).toBe('/config');
    expect(press('Enter')).toBe(true);
    expect(getChatDraft('s1')).toBe('/config ');
    expect(list()).toBeNull();
    expect(api.sendInput).not.toHaveBeenCalled();
    press('Enter');
    await act(async () => {});
    expect(api.sendInput).toHaveBeenCalledWith('s1', '/config');
    // Its Enter follows a moment later: a test that ends before it leaves a timer that fires with the page gone.
    await vi.waitFor(() => expect(api.sendInput).toHaveBeenLastCalledWith('s1', '\r'));
  });

  test('the active command is scrolled into view', async () => {
    const scrolled = vi.fn<(this: Element) => void>(function scroll(this: Element) {
      expect(this.getAttribute('aria-selected')).toBe('true');
    });
    Object.defineProperty(Element.prototype, 'scrollIntoView', { value: scrolled, configurable: true });
    await show();
    await type('/');
    press('ArrowDown');
    expect(scrolled).toHaveBeenCalledTimes(2);
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  test('Tab picks; a click picks', async () => {
    await show();
    await type('/mo');
    expect(press('Tab')).toBe(true);
    expect(getChatDraft('s1')).toBe('/model ');
    await type('/');
    const option = screen.getByRole('option', { name: /\/config/ });
    // The press keeps the focus in the box.
    expect(fireEvent.mouseDown(option)).toBe(false);
    fireEvent.click(option);
    expect(getChatDraft('s1')).toBe('/config ');
  });

  test('Escape closes it and keeps the text; more typing opens it again', async () => {
    await show();
    await type('/c');
    expect(press('Escape')).toBe(true);
    expect(list()).toBeNull();
    expect(getChatDraft('s1')).toBe('/c');
    await type('/co');
    expect(list()).not.toBeNull();
  });

  test('after Escape the same text typed again opens it, and so does another session', async () => {
    const view = (sessionId: string) => <ChatComposer sessionId={sessionId} cli="Codex" running activity="idle" onOpenTerminal={() => {}} />;
    const shown = render(view('s1'));
    await act(async () => {});
    await type('/');
    press('ArrowDown');
    press('Escape');
    await type('');
    await type('/');
    expect(active()).toBe('/compact');
    press('Escape');
    act(() => setChatDraft('s2', '/'));
    shown.rerender(view('s2'));
    await act(async () => {});
    expect(list()).not.toBeNull();
    dropChatDraft('s2');
  });

  test("keys with a modifier stay the field's", async () => {
    await show();
    await type('/co');
    for (const init of [{ shiftKey: true }, { metaKey: true }, { altKey: true }, { ctrlKey: true }]) expect(press('ArrowDown', init)).toBe(false);
    expect(press('Tab', { ctrlKey: true })).toBe(false);
    expect(active()).toBe('/compact');
    expect(getChatDraft('s1')).toBe('/co');
  });

  test("keys that are not the list's are left alone", async () => {
    await show();
    await type('/co');
    expect(press('a')).toBe(false);
    expect(press('Tab', { shiftKey: true })).toBe(false);
    expect(press('Enter', { shiftKey: true })).toBe(false);
    expect(press('ArrowDown', { isComposing: true })).toBe(false);
    expect(active()).toBe('/compact');
  });

  test('it closes when the box loses the focus', async () => {
    await show();
    await type('/');
    fireEvent.blur(field());
    expect(list()).toBeNull();
  });
});

describe('nothing to suggest', () => {
  test('with the switch off no catalog is read, and Enter sends', async () => {
    api.getSetting.mockResolvedValue({ commandSuggestions: false });
    await show();
    await type('/compact');
    expect(api.getCommandCatalog).not.toHaveBeenCalled();
    expect(list()).toBeNull();
    expect(field().hasAttribute('aria-autocomplete')).toBe(false);
    press('Enter');
    await act(async () => {});
    expect(api.sendInput).toHaveBeenCalledWith('s1', '/compact');
    await vi.waitFor(() => expect(api.sendInput).toHaveBeenLastCalledWith('s1', '\r'));
  });

  test('turning the switch off closes the list', async () => {
    await show();
    await type('/');
    act(() => {
      for (const changed of settingsChanged) changed({ settings: { commandSuggestions: false }, changed: ['commandSuggestions'] });
    });
    expect(list()).toBeNull();
  });

  test("a session from before the CLI was recorded is asked about as Claude's", async () => {
    sessionMap().set('s1', { sessionId: 's1' });
    await show();
    await type('/');
    expect(api.getCommandCatalog).toHaveBeenCalledWith('s1', { runtime: 'claude' });
  });

  test('not running: nothing is read', async () => {
    await show(false);
    await type('/');
    expect(api.getCommandCatalog).not.toHaveBeenCalled();
  });

  test('a CLI without a catalog, or one that cannot be read, shows no list', async () => {
    api.getCommandCatalog.mockResolvedValueOnce(null);
    await show();
    await type('/');
    expect(list()).toBeNull();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await type('');
    api.getCommandCatalog.mockRejectedValueOnce(new Error('no docs'));
    await type('/');
    expect(list()).toBeNull();
    expect(error).toHaveBeenCalledWith('Could not read the commands:', expect.any(Error));
    error.mockRestore();
  });
});

describe('naming an agent with @', () => {
  const rows: MentionAgent[] = [
    { slug: 'reviewer', name: 'Reviewer', role: 'reads diffs' },
    { slug: 'ui-designer', name: 'UI designer', role: 'draws screens', area: 'Design' },
  ];

  beforeEach(() => {
    api.getSessionAgents.mockResolvedValue(rows);
  });

  test('offers the agents the session may call by any word of their name, completes the one picked, and the message says what it is', async () => {
    await show();
    await type('ask @');
    expect(api.getSessionAgents).toHaveBeenCalledWith('s1');
    expect(options()).toEqual(['@reviewer', '@ui-designer']);
    await type('ask @des');
    expect(options()).toEqual(['@ui-designer']);
    await type('ask @r');
    expect(options()).toEqual(['@reviewer']);
    press('Enter');
    expect(getChatDraft('s1')).toBe('ask @reviewer ');
    await type('ask @reviewer to look');
    press('Enter');
    await act(async () => {});
    const typed = api.sendInput.mock.calls.map(([, data]) => data).join('');
    expect(typed).toContain('ask @reviewer to look');
    expect(typed).toContain('(Axiboard agent "reviewer": start_session with "agent" for work on files, agent_brief for short work of a subagent, ask_agent for a question.');
  });

  test('offers none to a session that may call none, and a path is not a name', async () => {
    api.getSessionAgents.mockResolvedValue([]);
    await show();
    await type('@r');
    expect(list()).toBeNull();
    api.getSessionAgents.mockResolvedValue(rows);
    await type('@src/x');
    expect(list()).toBeNull();
  });

  test('a session of a CLI this window does not know is still offered the agents', async () => {
    sessionMap().set('s1', partly<NonNullable<ReturnType<ReturnType<typeof sessionMap>['get']>>>({ sessionId: 's1', runtime: 'other' }));
    await show();
    await type('@r');
    expect(options()).toEqual(['@reviewer']);
  });

  test('a list that cannot be read is logged, and the box keeps working', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    api.getSessionAgents.mockRejectedValue(new Error('closed'));
    await show();
    await type('@r');
    expect(logged).toHaveBeenCalledWith('Could not read the agents:', expect.any(Error));
    expect(list()).toBeNull();
    logged.mockRestore();
  });

  test('an answer that comes after the box is gone changes nothing', async () => {
    let answer: (value: MentionAgent[]) => void = () => {};
    api.getSessionAgents.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await show();
    await type('@r');
    cleanup();
    await act(() => {
      answer(rows);
      return Promise.resolve();
    });
    expect(list()).toBeNull();
  });
});
