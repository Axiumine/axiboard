// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { describe, it } = require('node:test');
const { expect } = require('@playwright/test');
const { formatGraphDate, formatRelative } = require('../shared/src/git-graph-date.ts');

const NOW = new Date(2026, 5, 15, 12, 0, 0);
const ago = (ms) => new Date(NOW.getTime() - ms);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe('formatRelative', () => {
  it('counts in the largest unit that fits, both ways', () => {
    expect(formatRelative(ago(10_000), NOW)).toBe('just now');
    expect(formatRelative(ago(MIN), NOW)).toBe('1 minute ago');
    expect(formatRelative(ago(2 * HOUR), NOW)).toBe('2 hours ago');
    expect(formatRelative(ago(3 * DAY), NOW)).toBe('3 days ago');
    expect(formatRelative(ago(60 * DAY), NOW)).toBe('2 months ago');
    expect(formatRelative(ago(800 * DAY), NOW)).toBe('2 years ago');
    expect(formatRelative(ago(-5 * DAY), NOW)).toBe('5 days from now');
    expect(formatRelative(new Date(0))).toMatch(/years ago$/);
  });
});

describe('formatGraphDate', () => {
  const date = new Date(2019, 2, 4, 5, 6);

  it('writes the five formats of the settings', () => {
    expect(formatGraphDate(date)).toBe('4 Mar 2019 05:06');
    expect(formatGraphDate(date, 'date-only')).toBe('4 Mar 2019');
    expect(formatGraphDate(date, 'iso')).toBe('2019-03-04 05:06');
    expect(formatGraphDate(date, 'iso-date-only')).toBe('2019-03-04');
    expect(formatGraphDate(ago(5 * MIN).toISOString(), 'relative', NOW)).toBe('5 minutes ago');
  });

  it('writes nothing for no date, and the epoch for null', () => {
    expect(formatGraphDate(undefined)).toBe('');
    expect(formatGraphDate('nonsense')).toBe('');
    expect(formatGraphDate(null, 'iso-date-only')).toMatch(/^19(69|70)-/);
  });
});
