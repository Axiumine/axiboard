// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { useState } from 'react';

import { asked, desktop, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import { alerts, shows, tap, type } from '@/agents/testing/knowledge-actions';
import type { Session } from '@/sessions/model';
import { MovePicker } from '../MovePicker';

// "Move to project…": to a project, to a track of it, to a new track of the session's own project, or to none.

jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/components/ModalKeyboard', () => ({ ModalKeyboard: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@/layout/useModalKeyboard', () => ({ useDialogRoom: () => ({ tight: false }) }));
jest.mock('@/sessions/refresh', () => ({ refreshSessionLists: () => {} }));

const SESSION = { sessionId: 's1', projectId: 'shop', trackId: 'cart' } as Session;
const moves = () => asked('set-session-assignment');
let said: ReturnType<typeof alerts>;

function Picker({ of }: { of: Session }) {
  const [session, setSession] = useState<Session | null>(of);
  return <MovePicker session={session} onClose={() => setSession(null)} />;
}

beforeEach(() => {
  newDesktop();
  desktop.answers = {
    'get-project-tree': () => ({
      projects: [
        {
          id: 'shop',
          name: 'Shop',
          tracks: [
            { id: 'cart', name: 'Cart' },
            { id: 'old', name: 'Old', status: 'done' },
          ],
        },
        { id: 'site', name: 'Site' },
        { id: 'gone', name: 'Gone', status: 'done' },
      ],
    }),
    'set-session-assignment': () => ({ ok: true }),
    'create-track': () => ({ track: { id: 'new' } }),
  };
  said = alerts();
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

describe('moving a session', () => {
  it('lists the open projects and tracks, and says where it is', async () => {
    const screen = await show(<Picker of={SESSION} />);
    expect([shows(screen, 'Shop › Cart'), shows(screen, 'hint: current'), shows(screen, 'Shop › Old'), shows(screen, 'Gone')]).toEqual([true, true, false, false]);
    await tap(screen, 'Site');
    expect(moves()).toEqual([['s1', 'site', null]]);
  });

  it('makes a track of its own project and files it there', async () => {
    const screen = await show(<Picker of={SESSION} />);
    await tap(screen, 'New track from here…');
    expect(asked('create-track')).toEqual([]);
    await type(screen, 'Build', '  Payments ');
    await tap(screen, 'Create');
    expect(asked('create-track')).toEqual([['shop', { name: 'Payments' }]]);
    expect(moves()).toEqual([['s1', 'shop', 'new']]);
  });

  it('moves nothing without a name, or when the track is refused, which it says', async () => {
    const screen = await show(<Picker of={SESSION} />);
    await tap(screen, 'New track from here…');
    await tap(screen, 'Create');
    expect(asked('create-track')).toEqual([]);
    desktop.answers['create-track'] = () => ({ error: 'There is a track with this name.' });
    const again = await show(<Picker of={SESSION} />);
    await tap(again, 'New track from here…');
    await type(again, 'Build', 'Cart');
    await tap(again, 'Create');
    expect(moves()).toEqual([]);
    expect(said.last()?.message).toBe('There is a track with this name.');
  });

  it('offers a new track only in its own project, and takes it out of it', async () => {
    const screen = await show(<Picker of={{ ...SESSION, projectId: null, trackId: null } as unknown as Session} />);
    expect([shows(screen, 'New track from here…'), shows(screen, 'Remove from its project')]).toEqual([false, false]);
    await tap(screen, 'Shop › Cart');
    await tap(await show(<Picker of={SESSION} />), 'Remove from its project');
    await tap(await show(<Picker of={SESSION} />), 'Shop');
    expect(moves()).toEqual([
      ['s1', 'shop', 'cart'],
      ['s1', null, null],
      ['s1', 'shop', null],
    ]);
  });
});
