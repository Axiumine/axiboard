// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Naming an agent with `@` in the phone's composers: the list over the field, what a tap writes and what is sent.
// Over the real queries, with a computer that answers.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'test-renderer';

import { asked, desktop, newDesktop, request, settle } from '@/agents/testing/desktop';
import { getDraft, sendDraft, setDraftText } from '@/sessions/drafts';
import { withAgentRequests } from '@axiboard/shared/agent-mentions';
import { CommandSuggestions } from '../CommandSuggestions';

jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);

const AGENTS = [
  { slug: 'reviewer', name: 'Reviewer', role: 'reads diffs' },
  { slug: 'ui-designer', name: 'UI designer', role: 'draws screens', area: 'Design' },
];

let root: ReturnType<typeof createRoot>;
const onPick = jest.fn<(text: string) => void>();
const rows = () => root.container.queryAll((node) => node.props.accessibilityRole === 'menuitem' && typeof node.type === 'string');
const labels = () => rows().map((node) => node.props.accessibilityLabel);

async function typed(text: string, session: { type?: 'terminal'; runtime?: string } = { runtime: 'codex' }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  root = createRoot();
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <CommandSuggestions sessionId="s1" session={session as never} text={text} onPick={onPick} />
      </QueryClientProvider>,
    );
  });
  await settle();
}
const close = () => act(async () => root.unmount());

beforeEach(() => {
  newDesktop();
  desktop.methods.add('get-session-agents');
  desktop.answers['get-session-agents'] = () => AGENTS;
  onPick.mockClear();
});

describe('an @ in the field', () => {
  afterEach(close);

  it('lists the agents the session can be asked for, and a tap completes the name after what was written', async () => {
    await typed('ask @des');
    expect(asked('get-session-agents')).toEqual([['s1']]);
    expect(labels()).toEqual(['@ui-designer <task>. draws screens']);
    await act(async () => rows()[0].props.onClick({ stopPropagation: () => {} }));
    expect(onPick).toHaveBeenCalledWith('ask @ui-designer ');
  });

  it('lists them all while only the @ is there', async () => {
    await typed('@');
    expect(labels()).toHaveLength(2);
  });

  it('is nothing in a plain terminal, or for a text that names nobody', async () => {
    await typed('@', { type: 'terminal' });
    expect(rows()).toHaveLength(0);
    await close();
    await typed('look at src/x');
    expect(rows()).toHaveLength(0);
    expect(request).not.toHaveBeenCalledWith('get-session-agents', expect.anything());
  });

  it('is nothing for a computer that cannot say', async () => {
    desktop.methods.delete('get-session-agents');
    await typed('@');
    expect(rows()).toHaveLength(0);
  });
});

it('a message goes as it must be sent, and then leaves the draft', async () => {
  const writes: string[] = [];
  setDraftText('s1', '@ui-designer look');
  await sendDraft('s1', async (data) => writes.push(data), { wait: async () => {}, sentAs: (text) => withAgentRequests(text, [{ slug: 'ui-designer' }]) });
  expect(writes.join('')).toContain('@ui-designer look\n(Axiboard agent "ui-designer":');
  expect(getDraft('s1').text).toBe('');
});
