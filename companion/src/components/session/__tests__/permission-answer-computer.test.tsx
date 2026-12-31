// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { pressText, textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import { PermissionAnswer } from '../PermissionAnswer';

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/confirmations/use-settled', () => ({ useSettled: () => true }));
jest.mock('@/shell/words', () => ({ ON_COMPUTER: true }));

beforeEach(() => {
  newDesktop();
  desktop.methods.add('get-asked-permission');
  desktop.answers['get-asked-permission'] = () => ({ callId: 'c1', tool: 'Bash', text: 'npm test', why: 'Run the cart tests' });
  desktop.answers['answer-permission'] = () => ({ ok: true });
  Object.assign(desktop.state, { live: { s1: { attention: true } }, notices: { ready: new Set(), attention: new Set() } });
});
afterEach(unmountAll);

describe('a permission over a session on a computer', () => {
  it('says why, leads to the terminal from the chat and answers', async () => {
    const open = jest.fn();
    const renderer = await show(<PermissionAnswer sessionId="s1" onOpenTerminal={open} />);
    expect(textsOf(renderer)).toEqual(expect.arrayContaining(['Claude wants to run a command', 'npm test', 'Run the cart tests', 'Deny', 'Allow']));
    await pressText(renderer, 'Open terminal');
    expect(open).toHaveBeenCalled();
    await pressText(renderer, 'Allow');
    expect(asked('answer-permission')).toEqual([['s1', 'c1', true]]);
  });

  it('has no way to the terminal where the terminal is on screen', async () => {
    const renderer = await show(<PermissionAnswer sessionId="s1" />);
    expect(textsOf(renderer)).not.toContain('Open terminal');
  });
});
