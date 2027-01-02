// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions of sessions on the phone: the bar that leads to them, what each
// one says, the two answers, and nothing at all with a computer from before them.
import { act } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';
import { createRoot } from 'test-renderer';

import ConfirmationsScreen from '@/app/confirmations';
import { ConfirmationBar, useAsking } from '@/components/confirmations/ConfirmationBar';

let mockOffered = true;
let mockPath = '/';
const mockRequest = jest.fn<(method: string, params?: unknown[]) => Promise<unknown>>();
const mockPush = jest.fn();
jest.mock('@/store/connection', () => ({ useCapability: () => mockOffered, useConnection: () => undefined, request: (method: string, params?: unknown[]) => mockRequest(method, params) }));
jest.mock('expo-router', () => ({ router: { push: (href: unknown) => mockPush(href) }, usePathname: () => mockPath }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0, top: 0, left: 0, right: 0 }) }));

const question = (id: string) => ({
  id,
  sessionId: 's1',
  from: 'Lead',
  tool: 'run_task',
  title: `Start ${id}`,
  details: [{ label: 'Command', value: 'npm run deploy' }],
  askedAt: 0,
  expiresAt: Date.UTC(2026, 0, 5, 10),
});

function Bar() {
  const count = useAsking();
  return count ? <ConfirmationBar count={count} atBottom /> : null;
}

/** Taken down after each test: a screen that stays has a timer, which would end when the tests are over. */
const drawn: ReturnType<typeof createRoot>[] = [];

async function draw(node: React.ReactNode) {
  const renderer = createRoot();
  drawn.push(renderer);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await act(async () => {
    renderer.render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const all = (type: string) => renderer.container.queryAll((found) => found.type === type);
  const texts = () => all('Text').map((found) => found.children.filter((child) => typeof child === 'string').join(''));
  const press = async (label: string) => {
    const host = renderer.container.queryAll((found) => !!found.props.onClick && found.queryAll((inner) => inner.children.includes(label)).length > 0).at(-1);
    await act(async () => {
      host?.props.onClick({ stopPropagation() {} });
    });
  };
  return { texts, press };
}

/** Past the moment in which Allow does not answer, after the list changed. */
const rest = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1050));
  });

beforeEach(() => {
  mockOffered = true;
  mockPath = '/';
  mockPush.mockClear();
  mockRequest.mockReset();
  mockRequest.mockImplementation(async (method) => (method === 'get-confirmations' ? [question('one')] : { ok: true }));
});

afterEach(async () => {
  await act(async () => {
    for (const renderer of drawn.splice(0)) renderer.unmount();
  });
});

describe('the questions of sessions', () => {
  it('are told of under the screens, which the bar leads to', async () => {
    const { texts, press } = await draw(<Bar />);
    expect(texts()).toEqual(['A session waits for your answer', 'Show']);
    await press('Show');
    expect(mockPush).toHaveBeenCalledWith('/confirmations');
  });

  it('name the app outside Axiboard that asks', async () => {
    mockRequest.mockResolvedValue([{ ...question('one'), from: 'Claude web', client: 'c1' }]);
    expect((await draw(<Bar />)).texts()[0]).toBe('Claude web waits for your answer');
  });

  it('are counted, and not told of on their own screen', async () => {
    mockRequest.mockResolvedValue([question('one'), question('two')]);
    expect((await draw(<Bar />)).texts()[0]).toBe('2 questions wait for your answer');
    mockPath = '/confirmations';
    expect((await draw(<Bar />)).texts()).toEqual([]);
  });

  it('say who asks, what and until when, and take a yes or a no', async () => {
    const { texts, press } = await draw(<ConfirmationsScreen />);
    const shown = texts().join('\n');
    for (const part of ['Lead', 'Start one', 'Command', 'npm run deploy', new Date(question('one').expiresAt).toLocaleTimeString()]) expect(shown).toContain(part);
    await rest();
    await press('Allow');
    expect(mockRequest).toHaveBeenLastCalledWith('answer-confirmation', ['one', true]);
    await press("Don't allow");
    expect(mockRequest).toHaveBeenLastCalledWith('answer-confirmation', ['one', false]);
  });

  it('have their answers under all that they say: who reaches Allow has had the whole of it before them', async () => {
    mockRequest.mockResolvedValue([{ ...question('one'), details: Array.from({ length: 40 }, (_, index) => ({ label: `Part ${index}`, value: 'line\n'.repeat(30) })) }]);
    const shown = (await draw(<ConfirmationsScreen />)).texts();
    expect(shown.indexOf('Allow')).toBeGreaterThan(shown.lastIndexOf('Part 39'));
    expect(shown.slice(-2)).toEqual(["Don't allow", 'Allow']);
  });

  it('do not take a second tap of Allow just after an answer, but a no at once', async () => {
    const { press } = await draw(<ConfirmationsScreen />);
    await press('Allow');
    expect(mockRequest).not.toHaveBeenCalledWith('answer-confirmation', ['one', true]);
    await rest();
    await press('Allow');
    mockRequest.mockClear();
    await press('Allow');
    expect(mockRequest).not.toHaveBeenCalledWith('answer-confirmation', ['one', true]);
    await press("Don't allow");
    expect(mockRequest).toHaveBeenCalledWith('answer-confirmation', ['one', false]);
  });

  it('say when the answer came too late, or did not get there', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { press } = await draw(<ConfirmationsScreen />);
    mockRequest.mockResolvedValueOnce({ ok: false });
    await rest();
    await press('Allow');
    expect(alert).toHaveBeenLastCalledWith('No longer open', 'This question was answered or closed already.');
    mockRequest.mockRejectedValueOnce(new Error('Offline'));
    await rest();
    await press('Allow');
    expect(alert).toHaveBeenLastCalledWith('Could not answer', 'Offline');
  });

  it('are not asked of a computer from before them, and nothing shows', async () => {
    mockOffered = false;
    expect((await draw(<Bar />)).texts()).toEqual([]);
    expect((await draw(<ConfirmationsScreen />)).texts()).toEqual(['No question waits for your answer.']);
    expect(mockRequest).not.toHaveBeenCalled();
  });
});
