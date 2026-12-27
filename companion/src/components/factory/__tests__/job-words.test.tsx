// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, useEffect, type ReactElement, type RefObject } from 'react';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { useJobStore } from '@/factory/job-store';
import { useJobWords } from '../FactoryJobWords';

jest.mock('@/layout/useModalKeyboard', () => ({
  useDialogRoom: () => ({ keyboard: 0, room: 600, tight: false }),
  useModalKeyboard: () => 0,
}));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/factory/queries', () => ({
  useFactorySend: () => ({ busy: false, send: async () => null }),
  useFactoryRequest: () => ({ busy: false, error: null, run: async () => null, clear: () => {} }),
}));

const job = { id: '1-job', stage: 'review' as const };
type Ask = ReturnType<typeof useJobWords>['ask'];

function Screen({ owner, askRef }: { owner: string; askRef: RefObject<Ask | null> }): ReactElement | null {
  const words = useJobWords('p1', owner);
  useEffect(() => {
    askRef.current = words.ask;
  });
  return words.element;
}

const boxes = (renderer: ReturnType<typeof createRoot>) => renderer.container.queryAll((node) => node.type === 'TextInput');

beforeEach(() => useJobStore.setState({ writing: {}, asking: {} }));

describe('the box of words of a job', () => {
  it('is back with the words in it when the screen that drew it is drawn again, as it is after the computer was gone for a while', async () => {
    const askRef: RefObject<Ask | null> = { current: null };
    const first = createRoot();
    await act(async () => {
      first.render(<Screen owner="detail" askRef={askRef} />);
    });
    expect(boxes(first)).toHaveLength(0);
    await act(async () => {
      askRef.current?.(job, 'feedback');
    });
    expect(boxes(first)).toHaveLength(1);
    await act(async () => {
      boxes(first)[0]?.props.onChangeText('a long feedback, typed while the connection dropped');
    });
    await act(async () => {
      first.unmount();
    });

    const second = createRoot();
    await act(async () => {
      second.render(<Screen owner="detail" askRef={askRef} />);
    });
    expect(boxes(second)).toHaveLength(1);
    expect(boxes(second)[0]?.props.value).toBe('a long feedback, typed while the connection dropped');
  });

  it('is drawn by the part of the screen that was asked and not by another one that shows the same project', async () => {
    const askRef: RefObject<Ask | null> = { current: null };
    const detail = createRoot();
    const list = createRoot();
    await act(async () => {
      detail.render(<Screen owner="detail" askRef={askRef} />);
      list.render(<Screen owner="list" askRef={askRef} />);
    });
    await act(async () => {
      askRef.current?.(job, 'answer');
    });
    expect(boxes(detail).length + boxes(list).length).toBe(1);
  });
});
