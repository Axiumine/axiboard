// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The mouse's back button on the Agents tab: an agent's page and the session opened over it, recorded and brought back.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { dropApi, setApi } from '../../../../testing/apptest-window';
import { terminalEntry } from '../../../../testing/apptest-entry';
import { callsOf, must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import { app, openSessions } from '../shell/state';
import { agentsData, selectedAgentId } from '../../views/agent-profiles/agents-view-state';
import { currentNavBack, installNavBack } from './nav-back';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import type { NavHistory } from './nav-history';

const mocks = vi.hoisted(() => ({ showSession: vi.fn(), openAgentPage: vi.fn() }));
vi.mock('../../terminal/terminal-manager', () => ({ showSession: mocks.showSession }));
vi.mock('../../views/agent-profiles/agents-page', () => ({ openAgentPage: mocks.openAgentPage }));
vi.mock('../../views/sidebar/reveal', () => ({ withReveal: (_name: string, fn: unknown) => fn }));

function isHistory(value: unknown): value is NavHistory {
  return typeof value === 'object' && value !== null && 'record' in value && 'snapshot' in value;
}

const settle = () => vi.advanceTimersByTimeAsync(100);
const show = (on: boolean): void => {
  must(document.getElementById('agent-viewer')).style.display = on ? 'block' : 'none';
};

/** The back button of a page that has settled, with the Agents tab picked. */
async function agentScreens() {
  installNavBack();
  await settle();
  const handle = must(currentNavBack(), 'the back button');
  const history = handle.history;
  if (!isHistory(history)) throw new Error('the back button has no history');
  history.clear();
  const visit = async (change: () => void) => {
    change();
    handle.noteScreen();
    await settle();
    return must(history.snapshot().at(-1), 'the last screen');
  };
  return { handle, history, visit };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  document.body.innerHTML = '<div id="sidebar"></div><div id="agent-viewer" style="display: none"></div><button class="sidebar-tab" data-tab="agents"></button>';
  setApi({ getSetting: () => Promise.resolve({ navBackDepth: 20 }), onGlobalSettingsChanged: () => () => {} });
  app.activeTab = 'agents';
  app.activeSessionId = null;
  selectedAgentId.set(null);
});

afterEach(() => {
  openSessions.clear();
  vi.useRealTimers();
  document.body.innerHTML = '';
  dropApi();
});

describe('the screens of the Agents tab', () => {
  test("an agent's page and the session opened over it are recorded, and back brings each again", async () => {
    const { visit, handle } = await agentScreens();
    agentsData.set({ ...agentsData.get(), rows: ['a1', 'a2'].map((id) => partly<AgentProfileRow>({ id })) });
    expect((await visit(() => show(true))).key).toBe('agents:');
    show(false);
    openSessions.set('s1', terminalEntry());
    expect((await visit(() => {})).key).toBe('agents:session:');
    expect(
      (
        await visit(() => {
          selectedAgentId.set('a1');
          show(true);
        })
      ).key,
    ).toBe('agents:a1');
    expect(
      (
        await visit(() => {
          show(false);
          app.activeSessionId = 's1';
        })
      ).key,
    ).toBe('agents:session:s1');
    await visit(() => {
      selectedAgentId.set('a2');
      show(true);
    });
    expect(await handle.goBack()).toBe(true);
    expect(mocks.showSession).toHaveBeenCalledWith('s1');
    expect(await handle.goBack()).toBe(true);
    expect(mocks.openAgentPage).toHaveBeenCalledWith('a1');
  });

  test('a deleted agent and a closed session are passed over, and the page of no agent can come back', async () => {
    const { visit, handle, history } = await agentScreens();
    agentsData.set({ ...agentsData.get(), status: 'ready', rows: [] });
    const now = await visit(() => {});
    history.clear();
    history.record({ key: 'agents:', tab: 'agents', agentId: null });
    history.record({ key: 'agents:gone', tab: 'agents', agentId: 'gone' });
    history.record({ key: 'agents:session:closed', tab: 'agents', sessionId: 'closed' });
    history.record(now);
    openSessions.clear();
    expect(await handle.goBack()).toBe(true);
    expect(callsOf(mocks.openAgentPage)).toEqual([[null]]);
    expect(mocks.showSession).not.toHaveBeenCalled();
  });
});
