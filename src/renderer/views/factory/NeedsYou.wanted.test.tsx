// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The entry of the inbox that a widget of the Overview asked for (pending-job.ts, NeedsYou.tsx): it comes into sight, ready for
// the answer or with its spec open, once.
// Run: npx vitest run src/renderer/views/factory/NeedsYou.wanted.test.tsx
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { deferred } from '../../../../testing/test-dom';
import { installApi, makeJob } from './factory.scenarios';
import { NeedsYou } from './NeedsYou';
import { DRAWER, modeKey, wantAsk, wantJob, wantedAsk, wantedJob } from './pending-job';
import { keepTabState, useTabState } from './tab-state';

const readFactoryJobFile = vi.fn();
const scrolled = vi.fn<(job: string | null, options: unknown) => void>();
let restore: () => void = () => undefined;

beforeEach(() => {
  vi.clearAllMocks();
  readFactoryJobFile.mockResolvedValue({ names: ['spec.md'], text: 'The spec.' });
  restore = installApi({ factoryAction: vi.fn().mockResolvedValue({ ok: true }), readFactoryJobFile });
  vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function scrollIntoView(this: Element, options) {
    if (this.matches('.fx-row')) scrolled(this.getAttribute('data-job'), options);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restore();
});

const question = makeJob({ id: 'q', stage: 'needs-info', question: 'Which one?' });
const review = makeJob({ id: 'r', stage: 'needs-human', humanReason: 'spec-review', question: 'Is it right?' });
const inbox = () => render(<NeedsYou projectId="p1" jobs={[question, review]} onOpen={() => undefined} />);

test('for the answer, the box is open with the focus in it and the entry in sight; the others stay as they are', () => {
  wantAsk('p1', 'q', 'answer');
  inbox();
  expect(screen.getAllByRole('textbox')).toEqual([screen.getByRole('textbox', { name: 'Your answer' })]);
  expect(screen.getByRole('textbox')).toHaveFocus();
  expect(scrolled.mock.calls).toEqual([['q', { block: 'nearest' }]]);
  expect(wantedAsk('p1', 'q')).toBeNull();
});

test('a box that had words in it has the focus too', () => {
  wantAsk('p1', 'q', 'answer');
  inbox();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'The first' } });
  cleanup();
  wantAsk('p1', 'q', 'answer');
  inbox();
  expect(screen.getByRole('textbox')).toHaveValue('The first');
  expect(screen.getByRole('textbox')).toHaveFocus();
});

test('for the spec, it is open and in sight again once it is read, as it makes the entry higher; no box is', async () => {
  const answer = deferred<unknown>();
  readFactoryJobFile.mockReturnValue(answer.promise);
  wantAsk('p1', 'r', 'spec');
  inbox();
  expect(readFactoryJobFile).toHaveBeenCalledWith('p1', 'r', 'spec.md');
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(scrolled).toHaveBeenCalledTimes(1);
  await act(async () => {
    answer.resolve({ names: ['spec.md'], text: 'The spec.' });
    await answer.promise;
  });
  expect(screen.getByText('The spec.')).toBeInTheDocument();
  expect(scrolled.mock.calls.map(([job]) => job)).toEqual(['r', 'r']);
});

test('once: drawn again, or never asked for, every entry is as the user left it', () => {
  wantAsk('p1', 'r', 'spec');
  inbox();
  cleanup();
  scrolled.mockClear();
  inbox();
  expect(screen.getByRole('button', { name: 'Show the spec' })).toBeInTheDocument();
  expect(scrolled).not.toHaveBeenCalled();
});

describe('what is asked', () => {
  test('is of one project and one job, and takes the place of the panel of another job, open or asked for', () => {
    keepTabState('p1', DRAWER, 'other');
    wantJob('p1', 'other');
    wantAsk('p1', 'q', 'answer');
    expect([wantedAsk('p1', 'q'), wantedAsk('p1', 'r'), wantedAsk('p2', 'q'), wantedJob('p1')]).toEqual(['answer', null, null, null]);
    function Drawer() {
      return <output>{useTabState<string | null>('p1', DRAWER, null)[0] ?? 'closed'}</output>;
    }
    render(<Drawer />);
    expect(screen.getByRole('status')).toHaveTextContent('closed');
  });

  test('of an entry that is never drawn, its box is not found open another day', () => {
    wantAsk('p1', 'gone', 'answer');
    function Mode() {
      return <output>{useTabState<string | null>('p1', modeKey('gone'), null)[0] ?? 'closed'}</output>;
    }
    inbox();
    render(<Mode />);
    expect(screen.getByRole('status')).toHaveTextContent('closed');
  });
});
