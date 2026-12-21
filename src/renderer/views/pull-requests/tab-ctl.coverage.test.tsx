// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Pull Requests tab is drawn from (tab-ctl.ts): the paint counters of its regions, who is told, and its dialog.
import '../../../../testing/pull-requests-page-setup';
import { describe, expect, test, vi } from 'vitest';
import { PrTabCtl, itemKey } from './tab-ctl';
import type { PrTabState } from './tab';
import { partly } from '../../../../testing/stand-in';

const make = (): PrTabCtl => new PrTabCtl({ id: 'p1' }, partly<PrTabState>({}), document.createElement('div'));

describe('item keys', () => {
  test('a pull request is told by its repository and number', () => {
    expect(itemKey('/demo/a', 7)).toBe('/demo/a\u00007');
    expect(itemKey('/demo/a', 7)).not.toBe(itemKey('/demo/a', 8));
  });
});

describe('the regions\' counters', () => {
  test('a region starts at 0; painting and touching count on their own channels', () => {
    const ctl = make();
    expect(ctl.version('paint:list')).toBe(0);
    ctl.paint('list');
    ctl.paint('list');
    ctl.touch('list');
    expect(ctl.version('paint:list')).toBe(2);
    expect(ctl.version('touch:list')).toBe(1);
    expect(ctl.version('paint:notice')).toBe(0);
  });

  test('a region subscribed to a channel is told when it is painted, not when another is; until it unsubscribes', () => {
    const ctl = make();
    const listener = vi.fn();
    const other = vi.fn();
    const stop = ctl.subscribe('paint:list', listener);
    ctl.subscribe('paint:list', other);
    ctl.paint('notice');
    expect(listener).not.toHaveBeenCalled();
    ctl.paint('list');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledTimes(1);
    stop();
    ctl.paint('list');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledTimes(2);
  });

  test('painting a channel nobody listens to is harmless, and its counter still moves', () => {
    const ctl = make();
    ctl.touch('nobody');
    expect(ctl.version('touch:nobody')).toBe(1);
  });
});

describe('the dialog', () => {
  test('showing one keys it anew each time and tells the dialog region', () => {
    const ctl = make();
    const listener = vi.fn();
    ctl.subscribe('touch:dialog', listener);
    ctl.showDialog('first');
    expect(ctl.dialog).toEqual({ key: 1, node: 'first' });
    ctl.showDialog('second');
    expect(ctl.dialog).toEqual({ key: 2, node: 'second' });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  test('closing takes it away and tells the region; closing with none open does nothing', () => {
    const ctl = make();
    const listener = vi.fn();
    ctl.subscribe('touch:dialog', listener);
    ctl.closeDialog();
    expect(listener).not.toHaveBeenCalled();
    ctl.showDialog('x');
    ctl.closeDialog();
    expect(ctl.dialog).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
    ctl.closeDialog();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
