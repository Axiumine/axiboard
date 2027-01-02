// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, useEffect } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressLabel, textsOf } from '@/activity/testing/press';
import { ProblemsLine } from '@/components/files/ProblemsLine';
import type { FileSource } from '@/files/file-source';
import { queryClient } from '@/remote/query';
import type { CodeProblem } from '@axiboard/shared/remote/dto-code';
import { useLiveCode, useUsageCounts } from '../useLiveCode';

let mockCan = true;
const mockListeners = new Set<(event: string, args: unknown[]) => void>();
const mockRequest = jest.fn<(method: string, params: unknown[]) => Promise<unknown>>();
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => ({
  useCapability: () => mockCan,
  request: (method: string, params: unknown[]) => mockRequest(method, params),
  onDesktopEvent: (heard: (event: string, args: unknown[]) => void) => {
    mockListeners.add(heard);
    return () => mockListeners.delete(heard);
  },
}));

const source: FileSource = { kind: 'project', root: '/shop', path: 'a.ts' };
const editor = { answer: jest.fn(), sendWhole: jest.fn() };
const problem = (message: string, severity: CodeProblem['severity'] = 'error'): CodeProblem => ({ start: { line: 0, character: 0 }, end: { line: 0, character: 1 }, severity, message });
/** What the page was given last. */
const seen = {} as { live: ReturnType<typeof useLiveCode>; usages: ReturnType<typeof useUsageCounts> };

function Page({ isShown = true, file = source }: { isShown?: boolean; file?: FileSource }) {
  const live = useLiveCode({ source: file, editor: { current: editor as never }, isShown });
  const usages = useUsageCounts({ source: file, version: 'v', isOn: isShown });
  useEffect(() => {
    Object.assign(seen, { live, usages });
  });
  return null;
}
const mounted: ReturnType<typeof createRoot>[] = [];
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
async function draw(props: { isShown?: boolean; file?: FileSource } = {}) {
  const screen = createRoot();
  mounted.push(screen);
  const show = async (next: typeof props) => {
    await act(async () => {
      screen.render(
        <QueryClientProvider client={queryClient}>
          <Page {...next} />
        </QueryClientProvider>,
      );
    });
    await settle();
  };
  await show(props);
  return { show };
}
const say = (id: string, found: CodeProblem[]) =>
  act(async () => {
    for (const heard of mockListeners) heard('code-problems', [id, found]);
  });
const asked = (method: string) => mockRequest.mock.calls.filter(([each]) => each === method).map(([, params]) => params);

const answers: Record<string, unknown> = {};
beforeEach(() => {
  mockCan = true;
  for (const key of Object.keys(answers)) delete answers[key];
  Object.assign(answers, { 'open-code-file': { ok: true, id: 'one', can: { completion: ['.'] } }, 'change-code-file': { ok: true }, 'close-code-file': true, 'get-code-usage-counts': { symbols: [{ name: 'a', line: 1, users: 2, implementers: 0 }] } });
  mockRequest.mockReset().mockImplementation(async (method) => {
    const answer = answers[method];
    if (answer instanceof Error) throw answer;
    return typeof answer === 'function' ? (answer as () => unknown)() : answer;
  });
  for (const each of Object.values(editor)) each.mockReset();
});
afterEach(async () => {
  for (const screen of mounted.splice(0)) {
    await act(async () => {
      screen.unmount();
    });
  }
  queryClient.clear();
});

describe('a file at its language server', () => {
  it('is open there while it is shown, and its problems are those of this file alone', async () => {
    const { show } = await draw();
    expect(asked('open-code-file')).toEqual([['/shop', 'a.ts']]);
    expect(seen.live.can).toEqual({ completion: ['.'] });
    await say('one', [problem('bad')]);
    await say('another', [problem('not here')]);
    expect(seen.live.problems.map(({ message }) => message)).toEqual(['bad']);
    await show({ isShown: false });
    expect(asked('close-code-file')).toEqual([['one']]);
    expect([seen.live.can, seen.live.problems]).toEqual([null, []]);
  });

  it('keeps what is found before its name is known', async () => {
    let open = (_value: unknown) => {};
    answers['open-code-file'] = () => new Promise((resolve) => (open = resolve));
    await draw();
    await say('one', [problem('early')]);
    await act(async () => open({ ok: true, id: 'one', can: {} }));
    expect(seen.live.problems.map(({ message }) => message)).toEqual(['early']);
  });

  it('is closed when it was left while it was being opened', async () => {
    let open = (_value: unknown) => {};
    answers['open-code-file'] = () => new Promise((resolve) => (open = resolve));
    const { show } = await draw();
    await show({ isShown: false });
    await act(async () => open({ ok: true, id: 'late' }));
    expect(asked('close-code-file')).toEqual([['late']]);
    expect(seen.live.can).toBeNull();
  });

  it('is told what is typed in its order, and a question waits for the edits before it', async () => {
    await draw();
    answers['get-code-completions'] = { from: 0, items: [], isPartial: false };
    seen.live.onLive({ type: 'edited', edit: { text: 'x' } });
    seen.live.onLive({ type: 'edited', edit: { from: 0, to: 0, insert: 'a', length: 2 } });
    seen.live.onLive({ type: 'ask', id: 5, kind: 'completion', line: 0, character: 1 });
    await settle();
    expect(mockRequest.mock.calls.slice(-3).map(([method]) => method)).toEqual(['change-code-file', 'change-code-file', 'get-code-completions']);
    expect(editor.answer).toHaveBeenCalledWith(5, answers['get-code-completions']);
    answers['get-code-signature'] = new Error('gone');
    seen.live.onLive({ type: 'ask', id: 6, kind: 'signature', line: 0, character: 1, trigger: '(' });
    await settle();
    expect(editor.answer).toHaveBeenLastCalledWith(6, null);
    answers['change-code-file'] = { ok: false, needsText: true };
    seen.live.onLive({ type: 'edited', edit: { from: 0, to: 0, insert: 'a', length: 9 } });
    await settle();
    expect(editor.sendWhole).toHaveBeenCalledTimes(1);
  });

  it('says why there is no server, and then answers nothing', async () => {
    answers['open-code-file'] = { ok: true, note: 'Language servers are switched off on the computer.' };
    await draw();
    expect([seen.live.can, seen.live.note]).toEqual([null, 'Language servers are switched off on the computer.']);
    seen.live.onLive({ type: 'ask', id: 7, kind: 'completion', line: 0, character: 1 });
    expect(editor.answer).toHaveBeenCalledWith(7, null);
  });

  it('is not asked of an older computer, nor for a file that is of no project', async () => {
    await draw({ file: { kind: 'listed', filePath: '/etc/hosts' } });
    mockCan = false;
    await draw();
    expect(asked('open-code-file')).toEqual([]);
  });

  it('has the counts of its symbols while they are wanted', async () => {
    const { show } = await draw();
    expect(seen.usages).toEqual([{ name: 'a', line: 1, users: 2, implementers: 0 }]);
    await show({ isShown: false });
    expect(seen.usages).toEqual([]);
  });
});

describe('the line of the problems', () => {
  const line = async (problems: CodeProblem[], here = '') => {
    const onPress = jest.fn();
    const screen = createRoot();
    mounted.push(screen);
    await act(async () => {
      screen.render(<ProblemsLine problems={problems} here={here} onPress={onPress} />);
    });
    return { screen, onPress };
  };

  it('counts them, says the one at the cursor, and leads to the list', async () => {
    const { screen, onPress } = await line([problem('a'), problem('b', 'warning'), problem('c', 'warning'), problem('d', 'hint')], 'a');
    expect(textsOf(screen)).toEqual(['1', '2', 'a']);
    await pressLabel(screen, '1 error, 2 warnings: a');
    expect(onPress).toHaveBeenCalled();
    expect(textsOf((await line([problem('d', 'hint')])).screen)).toEqual([]);
  });
});
