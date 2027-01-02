// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressText, textsOf } from '@/activity/testing/press';
import { quotaGroup } from '@/usage/quotas';
import { LINGER_MS, tipLeft } from '../bar-tip';
import { StatusBar } from '../StatusBar';

type HoverMock = { onEnter: () => void; onLeave: () => void; children: unknown };
let mockHovers: HoverMock[] = [];
let mockCanOpen = true;
let mockFigures: unknown;
const mockOpenWindow = jest.fn<(spec: unknown) => boolean>(() => true);
const mockNavigate = jest.fn<(href: string) => void>();

jest.mock('../Hover', () => ({
  Hover: (props: HoverMock) => {
    mockHovers.push(props);
    return props.children;
  },
}));
jest.mock('@/components/page/FigureIcons', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { CliMark: ({ cli, color }: { cli: string; color?: string }) => <Text>{`mark of ${cli}${color ? ` in ${color}` : ''}`}</Text> };
});
jest.mock('../useBarFigures', () => ({ useBarFigures: () => mockFigures }));
jest.mock('@/windows/open', () => ({ useCanOpenWindows: () => mockCanOpen, openWindow: (spec: unknown) => mockOpenWindow(spec) }));
jest.mock('@/components/ComputerSwitcher', () => ({ ComputerChoices: () => null }));
jest.mock('@/store/connection', () => ({
  useConnection: (select: (state: unknown) => unknown) => select({ desktop: { name: 'Studio' }, status: { state: 'online' } }),
}));
jest.mock('expo-router', () => ({ router: { navigate: (href: string) => mockNavigate(href) } }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));

const OPEN = 'Open in its own window';
let renderer: ReturnType<typeof createRoot>;

async function show() {
  renderer = createRoot();
  await act(async () => {
    mockHovers = [];
    renderer.render(<StatusBar />);
  });
}
/** The parts as they were drawn last: the counts, the memory, the quotas, then the tooltip while it shows. */
async function hover(at: number, what: 'onEnter' | 'onLeave' = 'onEnter') {
  const part = mockHovers[at];
  await act(async () => {
    mockHovers = [];
    part?.[what]();
  });
}

beforeEach(() => {
  mockCanOpen = true;
  mockOpenWindow.mockClear();
  mockNavigate.mockClear();
  mockFigures = {
    counts: { text: '13/406 sessions · 2 folders', title: '13 running out of 406 sessions: 369 active, 37 archived' },
    resources: { ram: 'RAM 6 / 19 / 32 GB', disk: 'Disk 364 / 460 GB', ramLevel: 'low', diskLevel: 'high', title: 'RAM: Axiboard and its sessions 6 GB' },
    quotas: [quotaGroup('Claude', { session: 42 })],
  };
});

describe('the status bar', () => {
  it('shows the counts, the memory and the quotas, and a click opens the page of each', async () => {
    await show();
    for (const text of ['13/406 sessions · 2 folders', 'RAM 6 / 19 / 32 GB', 'mark of claude', '42%', 'Studio']) expect(textsOf(renderer)).toContain(text);
    expect(textsOf(renderer)).not.toContain('Claude');
    await pressText(renderer, 'RAM 6 / 19 / 32 GB');
    await pressText(renderer, '42%');
    expect(mockNavigate.mock.calls).toEqual([['/processes'], ['/stats']]);
  });

  it('says a part in full under the mouse, with the button of its window', async () => {
    await show();
    await hover(1);
    expect(textsOf(renderer)).toContain('RAM: Axiboard and its sessions 6 GB');
    await pressText(renderer, OPEN);
    expect(mockOpenWindow).toHaveBeenCalledWith({ kind: 'processes' });
    expect(textsOf(renderer)).not.toContain(OPEN);
    await show();
    await hover(2);
    expect(textsOf(renderer)).toContain('Claude — Current session: 42%');
    await pressText(renderer, OPEN);
    expect(mockOpenWindow).toHaveBeenLastCalledWith({ kind: 'stats' });
  });

  it('has no button for the counts, nor where windows cannot open', async () => {
    await show();
    await hover(0);
    expect(textsOf(renderer)).toContain('13 running out of 406 sessions: 369 active, 37 archived');
    expect(textsOf(renderer)).not.toContain(OPEN);
    mockCanOpen = false;
    await show();
    await hover(1);
    expect(textsOf(renderer)).not.toContain(OPEN);
  });

  it('keeps the tooltip while the mouse goes onto it, and hides it a moment after it left', async () => {
    jest.useFakeTimers();
    const wait = (ms: number) =>
      act(async () => {
        jest.advanceTimersByTime(ms);
      });
    await show();
    await hover(1);
    const [, part, , tip] = mockHovers;
    await act(async () => {
      part?.onLeave();
    });
    await wait(LINGER_MS - 10);
    await act(async () => {
      tip?.onEnter();
    });
    await wait(LINGER_MS * 2);
    expect(textsOf(renderer)).toContain(OPEN);
    await act(async () => {
      tip?.onLeave();
    });
    await wait(LINGER_MS);
    expect(textsOf(renderer)).not.toContain(OPEN);
    jest.useRealTimers();
  });

  it('has the figures of the computer at the left, and at the right the quotas behind the mark of each CLI, with the account', async () => {
    mockFigures = { ...(mockFigures as object), quotas: [quotaGroup('Claude', { session: 42 }, 'Work'), quotaGroup('Codex', { session: 7 })] };
    await show();
    expect(textsOf(renderer)).toEqual(['13/406 sessions · 2 folders', '·', 'RAM 6 / 19 / 32 GB', '·', 'Disk 364 / 460 GB', 'mark of claude', 'Work', '5h', '42%', 'mark of codex in #10a37f', '5h', '7%', 'Studio']);
  });

  it('has no dot before the memory where there are no counts', async () => {
    mockFigures = { ...(mockFigures as object), counts: null, quotas: [] };
    await show();
    expect(textsOf(renderer)).toEqual(['RAM 6 / 19 / 32 GB', '·', 'Disk 364 / 460 GB', 'Studio']);
  });

  it('leaves out what the computer does not say', async () => {
    mockFigures = { counts: null, resources: { ram: '', disk: '', ramLevel: 'low', diskLevel: 'low', title: '' }, quotas: [] };
    await show();
    expect(textsOf(renderer)).toEqual(['Studio']);
  });
});

it('the tooltip starts at its part, whole inside the window', () => {
  expect(tipLeft(100, 440, 1200)).toBe(100);
  expect(tipLeft(900, 440, 1200)).toBe(752);
  expect(tipLeft(0, 440, 300)).toBe(8);
});
