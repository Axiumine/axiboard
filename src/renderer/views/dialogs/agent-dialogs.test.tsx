// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session with an agent from the dialogs: what New session and "Continue in…" show for the agent picked, what they
// send (only what the user changed over the folder), the check before the start, the agent's actions that write the first
// message, and the agents of the "new session" popover.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const launched = vi.hoisted(() => vi.fn<(place: unknown, options: Record<string, unknown>) => void>());
vi.mock('../../app/shell/open-session', () => ({ launchNewSession: launched, openSession: vi.fn(), launchOf: vi.fn() }));
vi.mock('../../app/shell/projects', () => ({ loadProjects: vi.fn() }));
vi.mock('../agent-profiles/agents-page', async (actual) => ({ ...(await actual()), openAgentPage: vi.fn() }));
vi.mock('../../ui/overlay-target', async (actual) => ({ ...(await actual()), alertOnTarget: vi.fn() }));

import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { app } from '../../app/shell/state';
import { openAgentPage } from '../agent-profiles/agents-page';
import { alertOnTarget } from '../../ui/overlay-target';
import { showContinueDialog, showNewSessionDialog } from './dialogs';
import { closeNewSessionPopover, showNewSessionPopover } from './new-session-popover';
import { instance, must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';

const agent = (id: string, extra: Partial<AgentProfileRow> = {}): AgentProfileRow => partly<AgentProfileRow>({ id, name: `Agent ${id}`, role: `Role of ${id}`, icon: 'sparkle', color: 'blue', cli: 'claude', model: '', effort: '', permissions: {}, claudeConfigDir: '', status: 'active', approved: true, ...extra });
const clis = [
  { id: 'claude', label: 'Claude Code', enabled: true },
  { id: 'codex', label: 'Codex', enabled: true },
];
const project = { projectPath: '/demo/shop', projectId: 'p1', trackId: null };
const plan = { title: 'Fix parser', cli: 'claude', projectPath: '/demo/shop', projectId: 'p1', trackId: null, running: false, head: 'Continue the work.' };
const api = {
  getEffectiveSettings: vi.fn(),
  getSetting: vi.fn(),
  getAgentProfiles: vi.fn(),
  getHarnesses: vi.fn(),
  getAgentDefaults: vi.fn(),
  getAgentActions: vi.fn(),
  getFolderGitStatus: vi.fn(),
  checkAgentStart: vi.fn(),
  planHandoff: vi.fn(),
  writeHandoff: vi.fn(),
};
const settle = () => act(() => new Promise<void>((resolve) => setImmediate(resolve)));
async function run(what: () => unknown): Promise<void> {
  await act(async () => {
    await what();
  });
  await settle();
}
const all = <E extends Element = HTMLElement>(selector: string): E[] => [...document.querySelectorAll<E>(selector)];
const find = (selector: string): HTMLElement => must(document.querySelector<HTMLElement>(selector), selector);
const select = (label: string): HTMLSelectElement => instance(find(`select[aria-label="${label}"]`), HTMLSelectElement);
const message = (): HTMLTextAreaElement => instance(find('.agp-first-message'), HTMLTextAreaElement);
const button = (text: string): HTMLButtonElement =>
  must(
    all<HTMLButtonElement>('button').find((one) => one.textContent === text),
    text,
  );
const press = (text: string) => run(() => button(text).click());
async function put(control: HTMLSelectElement | HTMLTextAreaElement, value: string): Promise<void> {
  const prototype = control.localName === 'select' ? HTMLSelectElement.prototype : HTMLTextAreaElement.prototype;
  await run(() => {
    Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(control, value);
    control.dispatchEvent(new Event(control.localName === 'select' ? 'change' : 'input', { bubbles: true }));
  });
}
const key = (name: string, init: KeyboardEventInit = {}) =>
  run(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, ...init }));
  });
const heading = (): string => find('.new-session-dialog h3').textContent;
const dialog = (): Element | null => document.querySelector('.new-session-dialog');
const sent = (): Record<string, unknown> => must(launched.mock.calls.at(-1))[1];

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks();
  app.cachedProjectTree = partly<typeof app.cachedProjectTree>({ projects: [partly<(typeof app.cachedProjectTree.projects)[number]>({ id: 'p1', name: 'Fernwood Shop', status: 'active', folders: [] })] });
  api.getEffectiveSettings.mockResolvedValue({});
  api.getSetting.mockResolvedValue(null);
  api.getAgentProfiles.mockResolvedValue([agent('a1'), agent('a2', { cli: 'codex' }), agent('a3', { approved: false })]);
  api.getHarnesses.mockResolvedValue(clis);
  api.getAgentDefaults.mockResolvedValue({ project: null, tracks: {} });
  api.getAgentActions.mockResolvedValue([]);
  api.getFolderGitStatus.mockResolvedValue({ branch: 'fix/cart' });
  api.checkAgentStart.mockResolvedValue({ ok: true, problems: [], notes: [] });
  api.planHandoff.mockResolvedValue(plan);
  api.writeHandoff.mockResolvedValue({ path: '/demo/handoff.md' });
  window.api = partly<typeof window.api>(api);
});

afterEach(async () => {
  await run(() => closeNewSessionPopover());
  await key('Escape');
  document.body.innerHTML = '';
  Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
});

describe('New session with an agent', () => {
  const open = (agentId = '') => run(() => showNewSessionDialog(project, 'claude', { agentId }));

  test('offers only the agents that can start, and picking one shows its role and the CLI it runs with', async () => {
    await open();
    expect([...select('Agent').options].map((one) => one.value)).toEqual(['', 'a1', 'a2']);
    expect(heading()).toContain('New Claude');
    expect(document.querySelector('select[aria-label="Runs with"]')).toBeNull();
    await put(select('Agent'), 'a2');
    expect(heading()).toContain('New session —');
    expect(select('Runs with').value).toBe('codex');
    expect(document.body.textContent).toContain('Role of a2');
    await put(select('Runs with'), 'claude');
    expect(select('Runs with').value).toBe('claude');
  });

  test('is checked with main first, then sends the agent, its CLI and the first message without the spaces around it', async () => {
    await open('a2');
    await put(message(), '  look at the cart  ');
    await press('Start');
    expect(dialog()).toBeNull();
    expect(api.checkAgentStart).toHaveBeenCalledWith({ profileId: 'a2', projectId: 'p1', projectPath: '/demo/shop', cli: 'codex' });
    expect(sent()).toEqual({ runtime: 'codex', agentProfileId: 'a2', initialPrompt: 'look at the cart' });
  });

  test('in a folder with no project, with a CLI that agents have no settings for, the check is told neither', async () => {
    api.getHarnesses.mockResolvedValue([...clis, { id: 'other', label: 'Other', enabled: true }]);
    await run(() => showNewSessionDialog({ projectPath: '/demo/shop' }, 'claude', { agentId: 'a1' }));
    await put(select('Runs with'), 'other');
    await press('Start');
    expect(api.checkAgentStart).toHaveBeenCalledWith({ profileId: 'a1', projectId: null, projectPath: '/demo/shop' });
  });

  test('without an agent starts at once and asks main nothing', async () => {
    await open();
    await press('Start');
    expect(api.checkAgentStart).not.toHaveBeenCalled();
    expect(sent()).not.toHaveProperty('agentProfileId');
    expect(sent()).not.toHaveProperty('initialPrompt');
  });

  test('a problem that stops the agent is told and nothing starts', async () => {
    api.checkAgentStart.mockResolvedValue({ ok: false, problems: [{ code: 'x', text: 'The CLI is off.' }], notes: [] });
    await open('a1');
    await press('Start');
    expect(document.body.textContent).toContain('The CLI is off.');
    expect(launched).not.toHaveBeenCalled();
    await key('Escape');
  });

  test('a check that cannot be made is told and nothing starts', async () => {
    api.checkAgentStart.mockRejectedValue(new Error('main is closing'));
    await open('a1');
    await press('Start');
    expect(alertOnTarget).toHaveBeenCalledWith('main is closing');
    expect(launched).not.toHaveBeenCalled();
  });

  test('a plain Enter is left to the message; Cmd or Ctrl starts; Escape closes and starts nothing', async () => {
    await open();
    await key('Enter');
    await key('a');
    expect(dialog()).not.toBeNull();
    await key('Escape');
    expect(dialog()).toBeNull();
    expect(launched).not.toHaveBeenCalled();
    await open();
    await key('Enter', { ctrlKey: true });
    expect(launched).toHaveBeenCalledTimes(1);
  });

  test('a setting the form refuses keeps the dialog open with the reason', async () => {
    api.getAgentProfiles.mockResolvedValue([agent('a1')]);
    await open('a1');
    const form = await import('../session-config-form/form-model');
    const spy = vi.spyOn(form.FormModel.prototype, 'getOverrides').mockImplementation(() => {
      throw new Error('Unsupported claude setting: bogus');
    });
    await press('Start');
    expect(find('.session-config-error').textContent).toBe('Unsupported claude setting: bogus');
    expect(launched).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  test("the agent's actions write the first message, with the branch and the project; one on a selection is left out", async () => {
    api.getAgentActions.mockResolvedValue([
      { id: '1', name: 'Review', prompt: 'Review {{branch}} of {{project}}' },
      { id: '2', name: 'Plan', prompt: 'Plan {{project}}' },
      { id: '3', name: 'Explain', prompt: 'Explain {{selection}}' },
    ]);
    await open('a1');
    expect(all('.agp-chips button').map((one) => one.textContent)).toEqual(['Review', 'Plan']);
    await press('Plan');
    expect(message().value).toBe('Plan Fernwood Shop');
    expect(api.getFolderGitStatus).not.toHaveBeenCalled();
    await press('Review');
    expect(message().value).toBe('Review fix/cart of Fernwood Shop');
    app.cachedProjectTree = partly<typeof app.cachedProjectTree>({ projects: [] });
    await press('Plan');
    expect(message().value).toContain('shop');
  });

  test('a caller that takes the options gets them in place of a launch', async () => {
    const onStart = vi.fn();
    await run(() => showNewSessionDialog(project, 'claude', { agentId: 'a1', onStart }));
    await press('Start');
    expect(onStart).toHaveBeenCalledWith({ runtime: 'claude', agentProfileId: 'a1' });
    expect(launched).not.toHaveBeenCalled();
  });
});

describe('Continue in… with an agent', () => {
  const open = (cli?: string, agentId?: string) => run(() => showContinueDialog('old', cli, agentId));

  test('an agent asked for brings its own CLI, and the start is checked with it', async () => {
    await open(undefined, 'a2');
    expect(select('Agent').value).toBe('a2');
    expect(select('CLI').value).toBe('codex');
    await press('Start');
    expect(api.checkAgentStart).toHaveBeenCalledWith(expect.objectContaining({ profileId: 'a2', cli: 'codex' }));
    expect(sent()).toMatchObject({ agentProfileId: 'a2', runtime: 'codex', continueFrom: 'old' });
  });

  test("the old session's agent goes on in the old session's CLI", async () => {
    api.planHandoff.mockResolvedValue({ ...plan, agentProfileId: 'a2' });
    await open();
    expect(select('Agent').value).toBe('a2');
    expect(select('CLI').value).toBe('claude');
  });

  test('an agent asked for that cannot start leaves no agent, in the old CLI', async () => {
    await open(undefined, 'a3');
    expect(select('Agent').value).toBe('');
    expect(select('CLI').value).toBe('claude');
  });

  test('another agent brings its CLI, another CLI keeps the agent, and no agent keeps the CLI', async () => {
    await open();
    await put(select('Agent'), 'a2');
    expect(select('CLI').value).toBe('codex');
    await put(select('CLI'), 'claude');
    expect(select('Agent').value).toBe('a2');
    await put(select('CLI'), 'codex');
    await put(select('Agent'), '');
    expect(select('CLI').value).toBe('codex');
    await put(select('CLI'), 'claude');
    expect(select('Agent').value).toBe('');
  });
});

describe('the agents of the new session popover', () => {
  let anchor: HTMLButtonElement;
  const rows = (): string[] => all('.popover-option-agent').map((row) => row.textContent.trim());
  async function open(below = 0): Promise<void> {
    anchor = document.body.appendChild(document.createElement('button'));
    anchor.getBoundingClientRect = () => partly<DOMRect>({ top: below, bottom: below, left: 0 });
    await run(() => showNewSessionPopover(project, anchor));
  }
  const labels = (): string[] => all('.new-session-popover > *').map((row) => row.className);

  test('lists the agents that can start under a heading, the default of the project first', async () => {
    api.getAgentDefaults.mockResolvedValue({ project: 'a2', tracks: {} });
    await open();
    expect(rows()).toEqual(['Agent a2 Codex', 'Agent a1 Claude', 'From the catalog…']);
    expect(find('.popover-head').textContent).toBe('With an agent');
    // Under its button the agents come after the CLIs, so no row moves under the pointer.
    expect(labels().indexOf('popover-sep')).toBeLessThan(labels().indexOf('popover-head'));
  });

  test('above its button the agents are over the other rows', async () => {
    await open(window.innerHeight + 100);
    expect(labels()[0]).toBe('popover-head');
  });

  test('shows five, and "All agents…" opens the dialog with none picked', async () => {
    api.getAgentProfiles.mockResolvedValue(['1', '2', '3', '4', '5', '6'].map((id) => agent(id)));
    await open();
    expect(rows()).toHaveLength(7);
    await run(() => must(all('.popover-option-agent').at(-2)).click());
    expect(document.querySelector('.new-session-popover')).toBeNull();
    expect(select('Agent').value).toBe('');
    expect(select('Agent').options).toHaveLength(7);
  });

  test('the way to the catalog closes it', async () => {
    await open();
    await run(() => must(all('.popover-option-agent').at(-1)).click());
    expect(document.querySelector('.new-session-popover')).toBeNull();
    expect(openAgentPage).toHaveBeenCalledWith('catalog:');
  });

  test('a row opens the dialog with that agent', async () => {
    await open();
    await run(() => must(all('.popover-option-agent')[1]).click());
    expect(select('Agent').value).toBe('a2');
    expect(select('Runs with').value).toBe('codex');
  });

  test('under a button near the end of the window, rows that do not fit are scrolled to', async () => {
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(100);
    await open(window.innerHeight - 110);
    const popover = find('.new-session-popover');
    expect(popover.style.maxHeight).toBe('');
    height.mockReturnValue(400);
    await run(() => closeNewSessionPopover());
    api.getAgentProfiles.mockReturnValue(new Promise(() => {}));
    let grown: (rows: unknown) => void = () => {};
    api.getHarnesses.mockReturnValue(
      new Promise((resolve) => {
        grown = resolve;
      }),
    );
    height.mockReturnValue(50);
    await open(window.innerHeight - 110);
    height.mockReturnValue(400);
    await run(() => grown(clis));
    expect(find('.new-session-popover').style.maxHeight).toBe('102px');
    expect(find('.new-session-popover').style.overflowY).toBe('auto');
    height.mockRestore();
  });

  test('with no agent there is no heading; agents read after it closed do not bring it back', async () => {
    api.getAgentProfiles.mockResolvedValue([]);
    await open();
    expect(document.querySelector('.popover-head')).toBeNull();
    let answer: (rows: unknown) => void = () => {};
    api.getAgentProfiles.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await open();
    await run(() => closeNewSessionPopover());
    await run(() => answer([agent('a1')]));
    expect(document.querySelector('.new-session-popover')).toBeNull();
  });
});
