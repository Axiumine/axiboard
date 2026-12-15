// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The status bar and the update toast (StatusBar.tsx) drawn from their stores: the counts, the resources with their levels,
// the quota gauge of each CLI, what main says it does, and the toast of an update that is ready.
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  StatusBar, UpdateToast, shortQuotaLabel, statusBarView, updateStatusBar, updateToastView,
} from './StatusBar';
import type { QuotaRow } from './StatusBar';

const EMPTY = { info: '', resources: null, quota: null, quotaShown: false, activity: { text: '' }, updater: '' };

afterEach(() => {
  act(() => {
    statusBarView.set({ ...EMPTY });
    updateToastView.set(null);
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
  test('before anything is measured it shows the markup\'s empty parts and a gauge that is hidden', () => {
    const { container } = render(<StatusBar onOpenQuota={() => {}} />);
    expect(container.querySelector('#status-bar-info')?.textContent).toBe('');
    const resources = container.querySelector('#status-bar-resources') as HTMLElement;
    expect(resources.title).toBe('Open the Task Manager');
    expect(resources.textContent).toBe('');
    expect((container.querySelector('#status-bar-quota') as HTMLElement).style.display).toBe('none');
    expect(container.querySelector('#status-bar-quota .quota-track .quota-fill')).not.toBeNull();
    expect(container.querySelector('#status-bar-activity')?.getAttribute('class')).toBeNull();
  });

  test('the counts, the resources with the level of each, what main does and the updater are drawn from the store', () => {
    const { container } = render(<StatusBar onOpenQuota={() => {}} />);
    act(() => {
      updateStatusBar({
        info: '3 sessions',
        resources: { parts: [{ text: 'RAM 4 GB', level: 'ok' }, { text: 'Disk 90%', level: 'high' }], title: 'RAM and disk' },
        activity: { text: 'Reading sessions', className: 'active' },
        updater: 'Checking for updates',
      });
    });
    expect(container.querySelector('#status-bar-info')?.textContent).toBe('3 sessions');
    const resources = container.querySelector('#status-bar-resources') as HTMLElement;
    expect(resources.title).toBe('RAM and disk');
    // The first part follows a no-break space, the next ones an ordinary one.
    expect(resources.textContent).toBe('\u00a0· RAM 4 GB · Disk 90%');
    expect(container.querySelector('.ax-res-high')?.textContent).toBe('Disk 90%');
    expect(container.querySelector('#status-bar-activity')?.className).toBe('active');
    expect(container.querySelector('#status-bar-updater')?.textContent).toBe('Checking for updates');
  });

  test('the resources open on a click and on Enter or Space, and not on another key; without the opener it is not a button that does anything', () => {
    const open = vi.fn();
    const { container, rerender } = render(<StatusBar onOpenResources={open} onOpenQuota={() => {}} />);
    const resources = container.querySelector('#status-bar-resources') as HTMLElement;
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

  test('the gauge shows the bars of each CLI behind its logo, with the account and why a Claude account has no bars', () => {
    const openQuota = vi.fn();
    const { container } = render(<StatusBar onOpenQuota={openQuota} />);
    act(() => {
      updateStatusBar({
        quotaShown: true,
        quota: [
          { runtime: 'claude', rows: [
            { kind: 'session', label: 'Session', percent: 85, reset: 'in 2 h', runtime: 'claude' },
            { kind: 'weekly_all', label: 'Week (all models)', percent: 65, runtime: 'claude' },
            { label: 'Opus', model: 'Opus', percent: 30 },
            { kind: 'session', label: 'Odd', percent: 0, runtime: 'codex' },
            { kind: 'session', label: 'Full', percent: 150, runtime: 'claude' },
          ], account: { label: 'work', dir: '/home/me/.claude-work' } },
          { runtime: 'codex', rows: [{ short: '5h', label: 'Five hours', percent: 20, runtime: 'codex' }] },
          { runtime: 'claude', rows: [], account: { label: 'other', dir: '/x', note: 'Sign in again' } },
        ],
      });
    });
    const quota = container.querySelector('#status-bar-quota') as HTMLElement;
    expect(quota.style.display).toBe('');
    expect(container.querySelector('.quota-account')?.getAttribute('title')).toBe('Claude account: /home/me/.claude-work');
    expect(container.querySelector('.quota-note')?.getAttribute('title')).toBe('Sign in again');
    const items = [...container.querySelectorAll<HTMLElement>('.quota-item')];
    expect(items.at(0)?.title).toBe('Claude — Session: 85% — resets in 2 h');
    expect(items.at(0)?.querySelector('.quota-fill')?.className).toBe('quota-fill quota-high');
    expect(items.at(1)?.querySelector('.quota-fill')?.className).toBe('quota-fill quota-mid');
    expect(items.at(2)?.className).toBe('quota-item');
    expect(items.at(2)?.querySelector('.quota-fill')?.className).toBe('quota-fill');
    expect(items.at(3)?.title).toBe('Codex — Odd: 0%');
    expect((items.at(3)?.querySelector('.quota-fill') as HTMLElement).style.width).toBe('1%');
    expect((items.at(4)?.querySelector('.quota-fill') as HTMLElement).style.width).toBe('100%');
    expect(container.querySelector('.quota-group-codex .quota-runtime-icon')?.getAttribute('title')).toBe('Codex');
    expect(container.querySelector('.quota-group-claude .quota-runtime-icon')?.getAttribute('title')).toBe('Claude');
    fireEvent.click(quota);
    expect(openQuota).toHaveBeenCalledTimes(1);
  });
});

describe('the update toast', () => {
  const host = () => document.createElement('div');

  test('before an update it has the markup\'s own text and buttons that do nothing', () => {
    const { container } = render(<UpdateToast host={host()} onRestart={() => {}} onDismiss={() => {}} />);
    expect(container.querySelector('#update-toast-msg')?.textContent).toBe('Update ready — restart to apply');
    expect(container.querySelector('#update-restart-btn')?.textContent).toBe('Restart');
    expect(container.querySelector('#update-dismiss-btn')?.textContent).toBe('Later');
  });

  test('an update that is ready names its version and its release, and the buttons restart or put it off', () => {
    const element = host();
    element.classList.add('hidden');
    const restart = vi.fn();
    const dismiss = vi.fn();
    const { container } = render(<UpdateToast host={element} onRestart={restart} onDismiss={dismiss} />);
    act(() => { updateToastView.set({ version: '1.2.3', releaseName: 'Spring cleaning', shown: true }); });
    expect(container.querySelector('.update-version')?.textContent).toBe('v1.2.3');
    expect(container.querySelector('.update-summary')?.textContent).toBe('Spring cleaning');
    expect(container.querySelector('.update-notes-link')?.getAttribute('href')).toBe('https://github.com/Axiumine/axiboard/releases');
    expect(element.classList.contains('hidden')).toBe(false);
    fireEvent.click(container.querySelector('#update-restart-btn') as HTMLElement);
    fireEvent.click(container.querySelector('#update-dismiss-btn') as HTMLElement);
    expect(restart).toHaveBeenCalledTimes(1);
    expect(dismiss).toHaveBeenCalledWith('1.2.3');
    act(() => { updateToastView.set({ version: '1.2.3', shown: false }); });
    expect(element.classList.contains('hidden')).toBe(true);
  });

  test('a release name that is only the version is not shown twice', () => {
    const { container } = render(<UpdateToast host={host()} onRestart={() => {}} onDismiss={() => {}} />);
    for (const releaseName of ['v1.2.3', '1.2.3', undefined]) {
      act(() => { updateToastView.set({ version: '1.2.3', ...(releaseName === undefined ? {} : { releaseName }), shown: true }); });
      expect(container.querySelector('.update-summary')).toBeNull();
    }
  });
});
