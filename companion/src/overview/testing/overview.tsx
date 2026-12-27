// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, type ComponentProps } from 'react';
import { StyleSheet, type ViewStyle } from 'react-native';
import { jest } from '@jest/globals';
import { QueryClientProvider } from '@tanstack/react-query';

import { Overview } from '@/components/overview/Overview';
import { AreaWidth } from '@/layout/size';
import type { ProjectTab } from '@/projects/tabs';
import { queryClient } from '@/remote/query';
import type { SourceAnswer, SourceName } from '@axiboard/shared/overview/sources';
import { GAP } from '../fit';
import { computer } from './fake-connection';
import { projectOf } from './page';
import { newScreen } from './screen';

// The Overview of a project on its page, for the tests of the whole of it (they import ./native first).

const CAN = ['read-overview-source', 'get-overview-layout', 'save-overview-layout', 'reset-overview-layout'];
export const NOW = Date.parse('2026-05-04T10:00:00Z');

export const ready = <T,>(value: T) => ({ state: 'ready' as const, value, readAt: NOW });

type Props = ComponentProps<typeof Overview>;
type Frame = Pick<ViewStyle, 'left' | 'top' | 'width' | 'height'>;

/** Its computer can do all that an Overview needs; `width` is that of the page, inside its edges. */
export function newOverview({ width: first = 360, ...more }: Partial<Props> & { width?: number } = {}) {
  const screen = newScreen();
  const onSelectTab = jest.fn<(tab: ProjectTab) => void>();
  const onRefresh = jest.fn<() => unknown>();
  const props: Props = { project: projectOf(), active: true, tabs: ['overview', 'session', 'plan', 'git'], onSelectTab, onRefresh, ...more };
  let sources: Partial<Record<SourceName, SourceAnswer<unknown>>> = {};
  let width = first;
  computer.offers(...CAN);
  computer.answers({ 'get-harnesses': () => [], 'read-overview-source': (_id: string, name: SourceName) => sources[name] ?? { state: 'off', text: `No ${name} here` } });

  const draw = async (change: Partial<Props> = {}) => {
    Object.assign(props, change);
    await screen.draw(
      <QueryClientProvider client={queryClient}>
        <AreaWidth.Provider value={width + 2 * GAP}>
          <Overview {...props} />
        </AreaWidth.Provider>
      </QueryClientProvider>,
    );
    await screen.pass(0);
  };
  const page = () => {
    const [scroll] = screen.all(({ type }) => type === 'RCTScrollView');
    if (!scroll) throw new Error('The page has nothing that scrolls');
    return scroll.props;
  };
  const tells = async (name: string, nativeEvent: unknown) => {
    await act(async () => {
      page()[name]({ nativeEvent });
    });
    await screen.pass(0);
  };

  return {
    ...screen,
    screen,
    onSelectTab,
    onRefresh,
    draw,
    /** What the computer answers from now on; a source that is not here is off. */
    reads: (answers: typeof sources): void => {
      sources = answers;
    },
    /** The sources it was asked for, each time. */
    asked: () => computer.callsOf('read-overview-source').map(([, name]) => name),
    turnsTo: (now: number) => {
      width = now;
      return draw();
    },
    /** The part of the page that is on screen: nothing is asked for before it is known. */
    isHigh: (height: number) => tells('onLayout', { layout: { x: 0, y: 0, width: width + 2 * GAP, height } }),
    scrollsTo: (y: number) => tells('onScroll', { contentOffset: { x: 0, y } }),
    /** Pulls the page down, and leaves it. */
    pull: async () => {
      await act(async () => {
        page().refreshControl.props.onRefresh();
      });
      await screen.pass(0);
    },
    /** Where each card with a place of its own is. */
    frames: (): Frame[] =>
      screen
        .all(({ type }) => type === 'View')
        .flatMap(({ props }) => {
          const { position, left, top, width: wide, height } = StyleSheet.flatten(props.style as ViewStyle) ?? {};
          return position === 'absolute' ? [{ left, top, width: wide, height }] : [];
        }),
  };
}

export type OverviewScreen = ReturnType<typeof newOverview>;
