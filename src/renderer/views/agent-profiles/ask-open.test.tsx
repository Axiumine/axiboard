// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Opening the Ask dialog: what the request does not say is taken from where the user is, an agent that cannot start
// is not swapped for another, and an older request that is read late opens nothing.
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';
// First: it doubles what the dialog works with.
import { agents, button, click, dialog, endAsk, open, question, sent, startAsk, text } from '../../../../testing/ask-kit';

import { agentRow, project, type FakeApi } from '../../../../testing/agent-page-kit';
import { callArg, must } from '../../../../testing/must';
import { currentPlace } from '../../app/nav/current-place';
import { projectOf } from '../../app/shortcuts/new-here';
import { app } from '../../app/shell/state';
import { agentsData } from './agents-view-state';
import { openAsk } from './ask-open';
import { partly } from '../../../../testing/stand-in';
import type { PProject } from '../projects/types';

let page: FakeApi;
let alert: MockInstance<typeof window.alert>;

beforeEach(() => {
  ({ page, alert } = startAsk());
});
afterEach(endAsk);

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
