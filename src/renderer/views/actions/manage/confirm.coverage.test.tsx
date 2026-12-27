// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The confirmation of a change to GitHub Actions (cache deletion, runner removal...): what it asks, what it does with the answer, and
// the icons of the states.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { need } from '../../../../../testing/need-value';
import { partly } from '../../../../../testing/stand-in';
import type { WindowApi } from '../../../../common/ipc/types';
import { confirmEdit } from './confirm';
import { ManageController } from './controller';
import { StateIcon } from './icons';
import type { ManageHost, Notice } from './types';

function makeHost(remote: string | null) {
  const log: string[] = [];
  const notices: (Notice | null)[] = [];
  const host: ManageHost = {
    projectId: 'p1',
    repoPath: '/repo',
    remote: () => remote,
    canWrite: () => true,
    setNotice: (notice) => {
      notices.push(notice);
    },
    setRate: () => {},
    loaded: () => {},
    setDialogOpen: (open) => {
      log.push(`dialog ${open}`);
    },
    refreshSoon: () => {
      log.push('refresh');
    },
    openRun: () => {},
    retry: () => {},
    openGitHubPage: () => {},
    openLink: () => {},
  };
  return { host, log, notices };
}

let edits: unknown[][];
let answer: unknown;
beforeEach(() => {
  edits = [];
  answer = { ok: true };
  window.api = partly<WindowApi>({
    editActions: (...args: unknown[]) => {
      edits.push(args);
      return Promise.resolve(answer);
    },
  });
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'api');
});

/** Opens the confirmation the controller shows and draws it. */
function open(remote: string | null, options: Partial<Parameters<typeof confirmEdit>[1]> = {}) {
  const fixture = makeHost(remote);
  const controller = new ManageController(fixture.host);
  confirmEdit(controller, { title: 'Delete cache', body: <p>Sure?</p>, primaryLabel: 'Delete', params: { action: 'delete' }, ...options });
  render(<>{need(controller.getSnapshot().dialog, 'dialog').node}</>);
  return { ...fixture, controller };
}

const settled = async (fn: () => void) => {
  await act(async () => {
    fn();
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe('confirmEdit', () => {
  test("asks first, holds the tab's polling, and Cancel lets it go", () => {
    const { log, controller } = open(null);
    expect(log).toEqual(['dialog true']);
    expect(screen.getByRole('dialog')).toHaveClass('pr-dialog', 'act-dialog');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(log).toEqual(['dialog true', 'dialog false']);
    expect(controller.getSnapshot().dialog).toBeNull();
  });

  test('Delete sends the change with the project, the repository and the remote, then closes and refreshes', async () => {
    const { log, notices } = open('upstream', { params: () => ({ action: 'delete', id: 7 }) });
    answer = { ok: true, message: 'Cache deleted.' };
    await settled(() => fireEvent.click(screen.getByRole('button', { name: 'Delete' })));
    expect(edits).toEqual([['p1', '/repo', { remote: 'upstream', action: 'delete', id: 7 }]]);
    expect(notices).toEqual([{ kind: 'ok', text: 'Cache deleted.' }]);
    expect(log).toEqual(['dialog true', 'dialog false', 'refresh']);
  });

  test('with no remote and no message, the change is sent as it is and the notice says Done, then runs what follows', async () => {
    const after = vi.fn();
    const { notices } = open(null, { after });
    await settled(() => fireEvent.click(screen.getByRole('button', { name: 'Delete' })));
    expect(edits).toEqual([['p1', '/repo', { action: 'delete' }]]);
    expect(notices).toEqual([{ kind: 'ok', text: 'Done.' }]);
    expect(after).toHaveBeenCalledWith({ ok: true });
  });

  test.each([
    ['GitHub says why', { ok: false, error: 'Not found' }, 'Not found'],
    ['GitHub says nothing', { ok: false }, 'GitHub did not do it.'],
  ])('when %s the dialog stays open with the reason', async (_name, reply, shown) => {
    answer = reply;
    const { log, controller } = open(null, { danger: true, cancelLabel: 'Keep', focusSelector: '.gg-dialog-primary' });
    await settled(() => fireEvent.click(screen.getByRole('button', { name: 'Delete' })));
    expect(screen.getByRole('alert')).toHaveTextContent(shown);
    expect(controller.getSnapshot().dialog).not.toBeNull();
    expect(log).toEqual(['dialog true']);
    expect(screen.getByRole('button', { name: 'Keep' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toHaveClass('gg-dialog-primary-danger');
  });
});

describe('StateIcon', () => {
  test.each(['success', 'failure', 'cancelled', 'skipped', 'neutral', 'running', 'queued', 'waiting'])('draws the %s state with its words', (bucket) => {
    render(<StateIcon state={{ bucket, label: `Label ${bucket}`, a11y: `Words ${bucket}` }} size={20} />);
    const icon = screen.getByRole('img', { name: `Words ${bucket}` });
    expect(icon).toHaveClass(`act-state--${bucket}`);
    expect(icon.title).toBe(`Label ${bucket}`);
    expect(need(icon.querySelector('svg'), 'svg').getAttribute('width')).toBe('20');
  });

  test('an unknown state is drawn as queued, and a state with no words for a screen reader says its label', () => {
    render(<StateIcon state={{ bucket: 'mystery', label: 'Odd', a11y: '' }} />);
    const icon = screen.getByRole('img', { name: 'Odd' });
    expect(icon).toHaveClass('act-state--mystery');
    expect(need(icon.querySelector('svg'), 'svg').getAttribute('width')).toBe('14');
  });
});
