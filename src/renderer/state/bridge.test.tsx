// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { pageGlobal } from '../../../testing/page-global';
import { bridge, createBridge, installBridge, stateValue } from './bridge';
import { ObservableMap } from './observable';
import { useLegacy, useObservable, useValue } from './useStore';
import { must } from '../../../testing/must';

afterEach(() => {
  delete window.__ax;
  Reflect.deleteProperty(globalThis, 'activeSessionId');
});

describe('window.__ax', () => {
  test('installBridge installs once and keeps the first', () => {
    expect(bridge()).toBeUndefined();
    const ax = installBridge();
    expect(installBridge()).toBe(ax);
    expect(window.__ax).toBe(ax);
    expect(ax.version).toBe(1);
    expect(ax.state.sessionMap).toBeInstanceOf(ObservableMap);
    expect(createBridge().state.sessionMap).not.toBe(ax.state.sessionMap);
  });

  test("app.js takes its sessionMap from the bridge when it is there, a plain Map otherwise", () => {
    // The same expression as the old app.js's declaration.
    const expression = new Function(
      "return (typeof window !== 'undefined' && window.__ax && window.__ax.state && window.__ax.state.sessionMap) || new Map();",
    );
    const take = (): unknown => {
      const held: unknown = Reflect.apply(expression, undefined, []);
      return held;
    };
    const plain = take();
    expect(plain).toBeInstanceOf(Map);
    expect(plain).not.toBeInstanceOf(ObservableMap);
    const ax = installBridge();
    expect(take()).toBe(ax.state.sessionMap);
  });

  test('stateValue makes a named value once', () => {
    const a = stateValue('activeSessionId', null as string | null);
    expect(stateValue('activeSessionId', 'other')).toBe(a);
    expect(a.get()).toBeNull();
  });
});

describe('React reads bridged state', () => {
  function Count() {
    const map = must(window.__ax).state.sessionMap;
    useObservable(map);
    return <span data-testid="count">{map.size}</span>;
  }

  function Active() {
    const value = useValue(stateValue('activeSessionId', null as string | null));
    return <span data-testid="active">{value ?? 'none'}</span>;
  }

  function LegacyActive() {
    const id = useLegacy(must(window.__ax).state.signals.observe('activeSessionId'), () => pageGlobal<string | null>('activeSessionId'));
    return <span data-testid="legacy-active">{id ?? 'none'}</span>;
  }

  test('a component re-renders when legacy code changes the sessionMap', () => {
    const ax = installBridge();
    render(<Count />);
    expect(screen.getByTestId('count')).toHaveTextContent('0');
    act(() => {
      ax.state.sessionMap.set('s1', { id: 's1' });
      ax.state.sessionMap.set('s2', { id: 's2' });
    });
    expect(screen.getByTestId('count')).toHaveTextContent('2');
    act(() => {
      ax.state.sessionMap.delete('s1');
    });
    expect(screen.getByTestId('count')).toHaveTextContent('1');
  });

  test('an ObservableValue and a legacy let with its signal', () => {
    installBridge();
    Reflect.set(globalThis, 'activeSessionId', 'a');
    render(
      <>
        <Active />
        <LegacyActive />
      </>,
    );
    expect(screen.getByTestId('active')).toHaveTextContent('none');
    expect(screen.getByTestId('legacy-active')).toHaveTextContent('a');
    act(() => {
      stateValue('activeSessionId', null as string | null).set('x');
      Reflect.set(globalThis, 'activeSessionId', 'b');
      must(window.__ax).state.signals.notify('activeSessionId');
    });
    expect(screen.getByTestId('active')).toHaveTextContent('x');
    expect(screen.getByTestId('legacy-active')).toHaveTextContent('b');
  });
});
