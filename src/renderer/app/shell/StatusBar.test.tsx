// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The status bar (StatusBar.tsx) drawn from its store: the counts, the resources with their levels, the quota gauge of
// each CLI, and what main says it does.
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { first } from '../../../../testing/must';
import { nth } from '../../../../testing/nth';
import { StatusBar, shortQuotaLabel, statusBarView, updateStatusBar } from './StatusBar';
import type { QuotaRow } from './StatusBar';

const EMPTY = { info: '', resources: null, quota: null, quotaShown: false, activity: { text: '' }, updater: '' };

afterEach(() => {
  act(() => {
    statusBarView.set({ ...EMPTY });
  });
});

describe('the label of a quota bar', () => {
  test('the name the CLI gave, else 5h for a session, Week for the weekly limit, else the model', () => {
    const row = (extra: Partial<QuotaRow>): QuotaRow => ({ percent: 10, ...extra });
    expect(shortQuotaLabel(row({ short: '1d' }))).toBe('1d');
    expect(shortQuotaLabel(row({ kind: 'session' }))).toBe('5h');
    expect(shortQuotaLabel(row({ kind: 'weekly_all' }))).toBe('Week');
    expect(shortQuotaLabel(row({ kind: 'weekly_model', model: 'Opus' }))).toBe('Opus');
    expect(shortQuotaLabel(row({}))).toBe('Week');
  });
});

describe('the status bar', () => {
  test("before anything is measured it shows the markup's empty parts and a gauge that is hidden", () => {
    const { container } = render(<StatusBar onOpenQuota={() => {}} />);
    expect(container.querySelector('#status-bar-info')?.textContent).toBe('');
    const resources = first(container, '#status-bar-resources');
    expect(resources.dataset.tip).toBe('Open the Task Manager');
    expect(resources.textContent).toBe('');
    expect(first(container, '#status-bar-quota').style.display).toBe('none');
    expect(container.querySelector('#status-bar-quota .quota-track .quota-fill')).not.toBeNull();
    expect(container.querySelector('#status-bar-activity')?.getAttribute('class')).toBeNull();
  });

  test('the counts, the resources with the level of each, what main does and the updater are drawn from the store', () => {
    const { container } = render(<StatusBar onOpenQuota={() => {}} />);
    act(() => {
      updateStatusBar({
        info: '3 sessions',
        resources: {
          parts: [
            { text: 'RAM 4 GB', level: 'ok' },
            { text: 'Disk 90%', level: 'high' },
          ],
          title: 'RAM and disk',
        },
        activity: { text: 'Reading sessions', className: 'active' },
        updater: 'Checking for updates',
      });
    });
    expect(container.querySelector('#status-bar-info')?.textContent).toBe('3 sessions');
    const resources = first(container, '#status-bar-resources');
    expect(resources.dataset.tip).toBe('RAM and disk');
    // The first part follows a no-break space, the next ones an ordinary one.
    expect(resources.textContent).toBe('\u00a0· RAM 4 GB · Disk 90%');
    expect(container.querySelector('.ax-res-high')?.textContent).toBe('Disk 90%');
    expect(container.querySelector('#status-bar-activity')?.className).toBe('active');
    expect(container.querySelector('#status-bar-updater')?.textContent).toBe('Checking for updates');
  });

  test('the resources open on a click and on Enter or Space, and not on another key; without the opener it is not a button that does anything', () => {
    const open = vi.fn();
    const { container, rerender } = render(<StatusBar onOpenResources={open} onOpenQuota={() => {}} />);
    const resources = first(container, '#status-bar-resources');
    fireEvent.click(resources);
    fireEvent.keyDown(resources, { key: 'Enter' });
    fireEvent.keyDown(resources, { key: ' ' });
    fireEvent.keyDown(resources, { key: 'a' });
    expect(open).toHaveBeenCalledTimes(3);
    rerender(<StatusBar onOpenQuota={() => {}} />);
    fireEvent.click(resources);
    fireEvent.keyDown(resources, { key: 'Enter' });
    expect(open).toHaveBeenCalledTimes(3);
  });

  test('the gauge shows the bars of each CLI behind its logo, with the account, when they were read and why a CLI has no bars', () => {
    const openQuota = vi.fn();
    const { container } = render(<StatusBar onOpenQuota={openQuota} />);
    act(() => {
      updateStatusBar({
        quotaShown: true,
        quota: [
          {
            runtime: 'claude',
            rows: [
              { kind: 'session', label: 'Session', percent: 85, reset: 'in 2 h', runtime: 'claude' },
              { kind: 'weekly_all', label: 'Week (all models)', percent: 65, runtime: 'claude' },
              { label: 'Opus', model: 'Opus', percent: 30 },
              { kind: 'session', label: 'Odd', percent: 0, runtime: 'codex' },
              { kind: 'session', label: 'Full', percent: 150, runtime: 'claude' },
            ],
            account: { label: 'work', dir: '/home/me/.claude-work' },
          },
          { runtime: 'codex', rows: [{ short: '5h', label: 'Five hours', percent: 20, runtime: 'codex' }], readAt: '09:05' },
          { runtime: 'claude', rows: [], account: { label: 'other', dir: '/x' }, note: 'Sign in again' },
        ],
      });
    });
    const quota = first(container, '#status-bar-quota');
    expect(quota.style.display).toBe('');
    expect(container.querySelector('.quota-account')?.getAttribute('data-tip')).toBe('Claude account: /home/me/.claude-work');
    expect(container.querySelector('.quota-note')?.getAttribute('data-tip')).toBe('Sign in again');
    const items = [...container.querySelectorAll<HTMLElement>('.quota-item')];
    expect(items.at(0)?.dataset.tip).toBe('Claude — Session: 85% — resets in 2 h');
    expect(items.at(0)?.querySelector('.quota-fill')?.className).toBe('quota-fill quota-high');
    expect(items.at(1)?.querySelector('.quota-fill')?.className).toBe('quota-fill quota-mid');
    expect(items.at(2)?.className).toBe('quota-item');
    expect(items.at(2)?.querySelector('.quota-fill')?.className).toBe('quota-fill');
    expect(items.at(3)?.dataset.tip).toBe('Codex — Odd: 0%');
    expect(items.at(5)?.dataset.tip).toBe('Codex — Five hours: 20% — read at 09:05');
    expect(first(nth(items, 3), '.quota-fill').style.width).toBe('1%');
    expect(first(nth(items, 4), '.quota-fill').style.width).toBe('100%');
    expect(container.querySelector('.quota-group-codex .quota-runtime-icon')?.getAttribute('data-tip')).toBe('Codex');
    expect(container.querySelector('.quota-group-claude .quota-runtime-icon')?.getAttribute('data-tip')).toBe('Claude');
    fireEvent.click(quota);
    expect(openQuota).toHaveBeenCalledTimes(1);
  });
});
