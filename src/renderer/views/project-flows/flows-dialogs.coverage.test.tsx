// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The flows' confirmations: another key leaves a dialog open, and a dialog resolves once with the first answer even when a
// second button press reaches it while it is still being taken down.
import { fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({ keepMounted: false }));

vi.mock('../../app/mount', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../app/mount')>();
  return { ...real, unmountIsland: (...args: Parameters<typeof real.unmountIsland>) => (h.keepMounted ? true : real.unmountIsland(...args)) };
});

import { pick } from '../../../../testing/dom-query';
import { openStopWorkDialog } from './flows-dialogs';

afterEach(() => {
  h.keepMounted = false;
  document.body.replaceChildren();
});

const props = { title: 'Stop 1 running session in Alpha?', busyNote: '', lines: ['A session'] };
const settle = (promise: Promise<unknown>): Promise<unknown> => Promise.race([promise, Promise.resolve('pending')]);

describe('a flow dialog', () => {
  test('a key other than Escape leaves it open; Escape closes it with the cancel answer', async () => {
    const answer = openStopWorkDialog(props);
    expect(pick(document.body, '#stop-running-title').textContent).toBe(props.title);
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(await settle(answer)).toBe('pending');
    expect(document.body.querySelector('.add-project-dialog')).not.toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(await answer).toBe(false);
    expect(document.body.querySelector('.add-project-dialog')).toBeNull();
  });

  test('the first answer is the one given, whatever reaches the dialog after it', async () => {
    h.keepMounted = true;
    const answer = openStopWorkDialog(props);
    const confirm = pick(document.body, '.add-project-add-btn');
    const cancel = pick(document.body, '.add-project-cancel-btn');
    // The dialog is taken out of the page by the first answer; its buttons still hear a late press.
    fireEvent.click(confirm);
    fireEvent.click(cancel);
    expect(await answer).toBe(true);
  });
});
