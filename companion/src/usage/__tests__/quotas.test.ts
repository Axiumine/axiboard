// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { quotaGroup, quotaTitle } from '../quotas';

describe('the quotas of the status bar', () => {
  it('has a bar for each limit, named as the desktop names it, with its level', () => {
    const group = quotaGroup('Claude', {
      limits: [
        { kind: 'session', label: 'Current session', percent: 12, reset: 'at 14:00' },
        { kind: 'weekly_all', label: 'Week (all models)', percent: 60 },
        { kind: 'weekly_model', label: 'Week (Opus)', model: 'Opus', percent: 80 },
        { kind: 'weekly_model', percent: 1 },
      ],
    });
    expect(group?.rows.map(({ short, percent, level }) => [short, percent, level])).toEqual([
      ['5h', 12, 'low'],
      ['Week', 60, 'mid'],
      ['Opus', 80, 'high'],
      ['Week', 1, 'low'],
    ]);
    expect(group?.rows[0]?.line).toBe('Claude — Current session: 12% — resets at 14:00');
    expect(group?.rows[3]?.line).toBe('Claude — Week: 1%');
  });

  it('takes the names Codex gives its windows, and the session alone of an older answer', () => {
    expect(quotaGroup('Codex', { limits: [{ short: '5h', label: '5 hours', percent: 3 }] })?.rows[0]?.short).toBe('5h');
    expect(quotaGroup('Claude', { session: 7, sessionReset: 'soon' })?.rows).toEqual([{ short: '5h', percent: 7, level: 'low', line: 'Claude — Current session: 7% — resets soon' }]);
  });

  it('is nothing when the computer has no figures', () => {
    for (const usage of [undefined, null, {}, 'no', { _error: true, message: 'signed out' }, { limits: [] }, { limits: [{ label: 'x' }] }]) expect(quotaGroup('Claude', usage)).toBeNull();
  });

  it('says every limit in the tooltip, and whose Claude account it is', () => {
    const claude = quotaGroup('Claude', { session: 7 }, 'Work');
    const codex = quotaGroup('Codex', { limits: [{ short: 'Week', label: 'Week', percent: 3 }] });
    expect(quotaTitle([claude!, codex!])).toBe('Claude (Work) — Current session: 7%\nCodex — Week: 3%');
  });
});
