// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import type { ChatItem } from '@axiboard/shared/chat/transcript';
import { pressText, textsOf } from '@/activity/testing/press';
import { ConnectionError } from '@/remote/client';
import { ChatView } from '../ChatView';

const mockRequest = jest.fn<(method: string, params: unknown[]) => Promise<unknown>>();
jest.mock('@/store/connection', () => ({
  ...jest.requireActual<object>('@/store/connection'),
  request: (method: string, params: unknown[]) => mockRequest(method, params),
}));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/settings/queries', () => ({ useGlobalSettings: () => ({ data: { values: {} } }) }));
jest.mock('@/projects/queries', () => ({ useMinute: () => 0 }));
jest.mock('@/components/chat/ImageViewer', () => ({ ImageViewer: () => null, openImageViewer: () => {} }));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/project/SwipeTabs', () => ({}));

const ask: ChatItem = {
  kind: 'tool',
  id: 't1',
  name: 'AskUserQuestion',
  summary: '',
  input: {
    questions: [
      { header: 'Store', question: 'Which database?', options: [{ label: 'SQLite', description: 'One file' }, { label: 'Postgres' }] },
      { question: 'Which checks?', multiSelect: true, options: [{ label: 'Lint' }, { label: 'Tests' }] },
    ],
  },
};
const plan: ChatItem = { kind: 'tool', id: 'p1', name: 'ExitPlanMode', summary: '', input: { plan: '# Ship it' } };

const mounted: ReturnType<typeof createRoot>[] = [];
type Renderer = (typeof mounted)[number];
async function show(items: ChatItem[], cli = 'Claude', onOpenTerminal?: () => void): Promise<Renderer> {
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => {
    renderer.render(<ChatView sessionId="s1" cli={cli} items={items} error="" state="running" onOpenTerminal={onOpenTerminal} />);
  });
  return renderer;
}
async function write(renderer: Renderer, label: string, text: string) {
  const [field] = renderer.container.queryAll((node) => node.props.accessibilityLabel === label);
  await act(async () => {
    (field.props.onChangeText as (value: string) => void)(text);
  });
}
const typed = () => mockRequest.mock.calls.map(([method, params]) => [method, ...params]);
const typing = () =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(2000);
  });

beforeEach(() => {
  jest.useFakeTimers();
  mockRequest.mockReset().mockResolvedValue(true);
});
afterEach(async () => {
  await act(async () => {
    for (const renderer of mounted.splice(0)) renderer.unmount();
  });
  jest.useRealTimers();
});

describe('a question answered in its card', () => {
  it('submits the options picked and what was written once every question has an answer', async () => {
    const open = jest.fn();
    const renderer = await show([ask], 'Claude', open);
    expect(await pressText(renderer, 'Submit')).toBe(false);
    await pressText(renderer, 'Postgres');
    await pressText(renderer, 'Lint');
    await write(renderer, 'Write your answer: Which checks?', 'Docs');
    expect(await pressText(renderer, 'Submit')).toBe(true);
    await typing();
    const keys = ['\x1b[D', '\x1b[D', '2', '1', '\x1b[A', '\x1b[200~Docs\x1b[201~', '\r', '\r', '1'];
    expect(typed()).toEqual(keys.map((key) => ['terminal-input', 's1', key]));
    expect(textsOf(renderer)).toContain('Sent');
    await pressText(renderer, 'Answer in terminal');
    expect(open).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the computer was not reached', new ConnectionError('The connection was lost'), 'the computer cannot be reached.'],
    ['why the computer did not take it', new Error('This session may use the screen.'), 'This session may use the screen.'],
  ])('says %s, and can be sent again', async (_what, error, why) => {
    mockRequest.mockRejectedValueOnce(error);
    const renderer = await show([ask]);
    await pressText(renderer, 'SQLite');
    await pressText(renderer, 'Tests');
    await pressText(renderer, 'Submit');
    expect(textsOf(renderer).join('')).toContain(`Not sent: ${why}`);
    expect(textsOf(renderer)).toContain('Submit');
  });

  it('leads to the terminal only, for a CLI with other prompts', async () => {
    const all = textsOf(await show([ask], 'OpenCode', () => {}));
    expect(all).toContain('Answer in terminal');
    expect(all).not.toContain('Submit');
  });
});

describe('a plan answered in its card', () => {
  it('is approved with a tap', async () => {
    const renderer = await show([plan]);
    await pressText(renderer, 'Approve');
    expect(typed()).toEqual([['terminal-input', 's1', '1']]);
    expect(textsOf(renderer)).toContain('Sent');
    expect(await pressText(renderer, 'Sent')).toBe(false);
  });

  it('is sent back with what to change', async () => {
    const renderer = await show([plan]);
    await pressText(renderer, 'Change plan');
    expect(await pressText(renderer, 'Send changes')).toBe(false);
    await write(renderer, 'What to change in the plan', 'Use Postgres');
    await pressText(renderer, 'Send changes');
    await typing();
    expect(typed().map(([, , key]) => key)).toEqual(['\x1b[A', '\x1b[200~Use Postgres\x1b[201~', '\r']);
  });
});
