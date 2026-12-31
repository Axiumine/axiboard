// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';
import type { ProcessUsage } from '@axiboard/shared/remote/dto-actions';

import { computerFigures, quotaFigures } from '../header-figures';
import { quotaGroup } from '../quotas';

const GB = 2 ** 30;
const usage = (over: Partial<ProcessUsage> = {}): ProcessUsage => ({
  platform: 'darwin',
  totalMemBytes: 32 * GB,
  usedMemBytes: 24 * GB,
  cpuPercent: 34,
  app: { rssBytes: GB, cpu: 1, processCount: 4 },
  disks: [{ name: 'System', mount: '/', totalBytes: 500 * GB, freeBytes: 60 * GB, primary: true }],
  owners: [],
  sampledAt: 0,
  ...over,
});
const brief = (figures: ReturnType<typeof computerFigures>) => figures.map(({ label, percent, level }) => `${label} ${percent}% ${level}`);

describe('the computer', () => {
  it('says the processors in use, and the memory and the disk that are free', () => {
    expect(brief(computerFigures(usage()))).toEqual(['CPU 34% low', 'RAM free 25% low', 'Disk free 12% mid']);
    expect(computerFigures(usage()).map((figure) => figure.spoken)).toEqual(['CPU 34% in use', 'RAM 25% free', 'Disk 12% free']);
  });

  it('warns when there is little left', () => {
    const full = usage({ cpuPercent: 97, usedMemBytes: 31 * GB, disks: [{ name: 'System', mount: '/', totalBytes: 500 * GB, freeBytes: 10 * GB, primary: true }] });
    expect(brief(computerFigures(full))).toEqual(['CPU 97% high', 'RAM free 3% high', 'Disk free 2% high']);
    expect(computerFigures(usage({ cpuPercent: 88 }))[0]?.level).toBe('mid');
  });

  it('leaves out what an older computer does not say', () => {
    const { cpuPercent: _cpu, usedMemBytes: _used, disks: _disks, ...older } = usage();
    expect(computerFigures(older)).toEqual([]);
    expect(brief(computerFigures(usage({ cpuPercent: null })))).toEqual(['RAM free 25% low', 'Disk free 12% mid']);
    expect(computerFigures(null)).toEqual([]);
  });
});

describe('the quotas', () => {
  const claude = (...limits: object[]) => quotaGroup('Claude', { limits });
  const week = { kind: 'weekly_all', percent: 4 };
  const some = (...groups: ReturnType<typeof quotaGroup>[]) => quotaFigures(groups.filter((group) => group !== null));

  it('says what is left of the week alone for an account with no limit of 5 hours, and leaves the one of a model', () => {
    expect(brief(some(claude(week, { kind: 'weekly_scoped', model: 'Fable', percent: 50 })))).toEqual(['Claude left 96% low']);
  });

  it('adds the 5 hours for an account that has them, whatever comes first', () => {
    const figures = some(claude({ kind: 'session', percent: 80 }, week));
    expect(brief(figures)).toEqual(['Claude left 96% low', '5h left 20% high']);
    expect(figures.map(({ short, spoken }) => [short, spoken])).toEqual([
      ['Claude', 'Claude, 96% left of the week'],
      ['5h', 'Claude, 20% left of 5h'],
    ]);
  });

  it("takes Codex's windows by their length, the account's before a model's", () => {
    const codex = quotaGroup('Codex', {
      limits: [
        { short: '5h', percent: 10 },
        { short: '1wk', percent: 30 },
        { short: '1wk', model: 'gpt', percent: 90 },
      ],
    });
    expect(brief(some(claude(week), codex))).toEqual(['Claude left 96% low', 'Codex left 70% low', '5h left 90% low']);
  });

  it('says the first limit of an account with neither, and never less than nothing', () => {
    expect(brief(some(quotaGroup('Codex', { limits: [{ short: '1mo', percent: 104 }] })))).toEqual(['Codex 1mo 0% high']);
  });
});
