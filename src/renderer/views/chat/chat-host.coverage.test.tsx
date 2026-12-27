// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Chat's host on #chat-view (chat-host.tsx): it mounts the panel, follows the session in focus, sends "Open
// terminal" to the project's tab, and takes the chat down.
import { act, cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const { sessionsBarProject, showProjectTerminal } = vi.hoisted(() => ({
  sessionsBarProject: vi.fn<() => unknown>(),
  showProjectTerminal: vi.fn<(...args: unknown[]) => void>(),
}));
vi.mock('../sessions-tab/sessions-tab', () => ({ sessionsBarProject, showProjectTerminal }));
vi.mock('./ChatPanel', () => ({
  ChatPanel: ({ sessionId, onOpenTerminal }: { sessionId: string | null; onOpenTerminal: () => void }) => (
    <button type="button" onClick={onOpenTerminal}>
      chat of {sessionId ?? 'nobody'}
    </button>
  ),
}));

import { isMounted } from '../../app/mount';
import { mountChatHost } from './chat-host';

/** Runs `fn` inside act and lets the render it asked for land. */
const flush = (fn: () => void) =>
  act(async () => {
    fn();
    await Promise.resolve();
  });

let el: HTMLElement;
beforeEach(() => {
  el = document.createElement('div');
  document.body.append(el);
});
afterEach(() => {
  cleanup();
  el.remove();
  sessionsBarProject.mockReset();
  showProjectTerminal.mockReset();
});

describe('mountChatHost', () => {
  test('mounts the panel with no session, then follows setSession and ignores the same one twice', async () => {
    const host = mountChatHost(el);
    expect(await screen.findByText('chat of nobody')).toBeInTheDocument();
    await flush(() => host.setSession('s1'));
    expect(await screen.findByText('chat of s1')).toBeInTheDocument();
    await flush(() => host.setSession('s1'));
    expect(screen.getByText('chat of s1')).toBeInTheDocument();
    await flush(() => host.setSession(null));
    expect(await screen.findByText('chat of nobody')).toBeInTheDocument();
  });

  test('"Open terminal" takes the project of the sessions bar to its terminal, on the session the chat shows', async () => {
    const project = { id: 'p1' };
    sessionsBarProject.mockReturnValue(project);
    const host = mountChatHost(el);
    await flush(() => host.setSession('s2'));
    (await screen.findByText('chat of s2')).click();
    expect(showProjectTerminal).toHaveBeenCalledWith(project, 's2');
  });

  test('"Open terminal" does nothing while the sessions bar has no project', async () => {
    sessionsBarProject.mockReturnValue(null);
    mountChatHost(el);
    (await screen.findByText('chat of nobody')).click();
    expect(showProjectTerminal).not.toHaveBeenCalled();
  });

  test('dispose takes the chat down, and a session set after it renders nothing', async () => {
    const host = mountChatHost(el);
    await screen.findByText('chat of nobody');
    expect(isMounted(el)).toBe(true);
    await flush(() => host.dispose());
    expect(isMounted(el)).toBe(false);
    expect(el).toBeEmptyDOMElement();
    await flush(() => host.setSession('s3'));
    expect(isMounted(el)).toBe(false);
  });
});
