// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The store hooks on the server: React asks the server snapshot of each hook when a tree is rendered to a string.
import { renderToString } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { ObservableValue } from './observable';
import { useLegacy, useObservable, useValue } from './useStore';

describe('server snapshots', () => {
  test('useObservable reads the version of the source', () => {
    const source = new ObservableValue(0);
    source.set(1);
    source.set(2);
    function Version() {
      return <span>{useObservable(source)}</span>;
    }
    expect(renderToString(<Version />)).toContain(`>${source.getVersion()}<`);
  });

  test('useValue reads the current value', () => {
    const value = new ObservableValue('first');
    function Current() {
      return <span>{useValue(value)}</span>;
    }
    expect(renderToString(<Current />)).toContain('>first<');
  });

  test('useLegacy reads through the getter', () => {
    function Legacy() {
      return <span>{useLegacy(new ObservableValue(0), () => 'legacy')}</span>;
    }
    expect(renderToString(<Legacy />)).toContain('>legacy<');
  });
});
