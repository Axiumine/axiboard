// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { pressLabel, textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import { PermissionAnswer } from '../PermissionAnswer';

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/confirmations/use-settled', () => ({ useSettled: () => true }));

const COMMAND = 'npm test -- cart\n--coverage';

beforeEach(() => {
  newDesktop();
  desktop.methods.add('get-asked-permission');
  desktop.answers['get-asked-permission'] = () => ({ callId: 'c1', tool: 'Bash', text: COMMAND });
  desktop.answers['answer-permission'] = () => ({ ok: true });
  Object.assign(desktop.state, { live: { s1: { attention: true } }, notices: { ready: new Set(), attention: new Set() } });
});
afterEach(unmountAll);

describe('a permission above the composer', () => {
  it('shows the whole command and answers it', async () => {
    const renderer = await show(<PermissionAnswer sessionId="s1" />);
    expect(textsOf(renderer)).toContain(COMMAND);
    await pressLabel(renderer, 'Allow: Claude wants to run');
    expect(asked('answer-permission')).toEqual([['s1', 'c1', true]]);
  });

  it('shows nothing where the computer cannot tell what is asked', async () => {
    desktop.answers['get-asked-permission'] = () => null;
    const renderer = await show(<PermissionAnswer sessionId="s1" />);
    expect(textsOf(renderer)).toEqual([]);
  });

  it('asks nothing while the session does not wait', async () => {
    Object.assign(desktop.state, { live: {} });
    await show(<PermissionAnswer sessionId="s1" />);
    expect(asked('get-asked-permission')).toEqual([]);
  });
});
