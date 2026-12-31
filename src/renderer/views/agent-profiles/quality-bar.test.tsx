// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Beside Ask an agent: the last verdict and whether it is outdated, the note of a session back from Later, the two tries
// of one work side by side and how they are started, and what each version of the instructions did.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';

vi.mock('./agents-page', () => ({ openAgentPage: vi.fn(), pickAgent: vi.fn() }));

import { agentRow, fakeApi, type FakeApi } from '../../../../testing/agent-page-kit';
import { callArg, must } from '../../../../testing/must';
import { sessionsLater } from '../../state/session-later';
import { QualityBar } from './QualityBar';
import { reviewsAsked } from './reviews-asked';
import { openDuelCompare, openDuelStart } from './quality-open';
import { ResultsCard } from './ResultsCard';

let page: FakeApi;
let alert: MockInstance<typeof window.alert>;

const agents = [agentRow({ id: 'a1', name: 'One', cli: 'claude' }), agentRow({ id: 'a2', name: 'Two', cli: 'claude' }), agentRow({ id: 'a3', name: 'Three', cli: 'codex' })];
const side = (slot: number, over: Record<string, unknown> = {}) => ({ slot, profileName: `Agent ${slot}`, cli: 'claude', sessionId: `d${slot}`, worktreePath: `/wt/${slot}`, branch: `try/${slot}`, running: false, files: [], diff: '', risks: [], costUsd: null, tokens: 0, ...over });
const duel = (kept: number | null = null) => ({
  id: 'duel1',
  title: 'Fix the cart',
  kept,
  sides: [
    side(1, {
      running: true,
      files: [
        { path: 'a.ts', added: 3, removed: 1 },
        { path: 'b.ts', added: 2, removed: 0 },
      ],
      risks: ['A test was removed'],
      costUsd: 0.5,
      tokens: 12_000,
      diff: '+line',
    }),
    side(2),
  ],
});

/** `run` inside act, with what it starts on the promises let through. */
const later = (run: () => unknown): Promise<void> =>
  act(async () => {
    run();
    await Promise.resolve();
  });

beforeEach(() => {
  page = fakeApi();
  must(page.api.getAgentProfiles).mockResolvedValue(agents);
  must(page.api.getAgentReviews).mockResolvedValue([]);
  alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
});

afterEach(async () => {
  await later(() => {
    fireEvent.keyDown(document, { key: 'Escape' });
  });
  cleanup();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const click = async (element: Element): Promise<void> => {
  await later(() => {
    fireEvent.click(element);
  });
};
const button = (name: string | RegExp): HTMLButtonElement => screen.getByRole('button', { name });
const show = async (): Promise<ReturnType<typeof render>> => {
  let view!: ReturnType<typeof render>;
  await later(() => {
    view = render(<QualityBar sessionId="s1" />);
  });
  return view;
};

describe('beside Ask an agent', () => {
  test('a session with no verdict, note or try shows nothing', async () => {
    must(page.api.getAgentReviews).mockResolvedValue([]);
    must(page.api.getAgentResumeNote).mockResolvedValue(null);
    must(page.api.getAgentDuel).mockResolvedValue({ error: 'no' });
    const view = await show();
    expect(view.container.textContent).toBe('');
  });

  test('a method that throws at once shows nothing, and nothing is left unhandled', async () => {
    const thrown = (): never => {
      throw new TypeError('not a function');
    };
    must(page.api.getAgentReviews).mockImplementation(thrown);
    must(page.api.getAgentResumeNote).mockImplementation(thrown);
    must(page.api.getAgentDuel).mockResolvedValue(null);
    const view = await show();
    expect(view.container.textContent).toBe('');
  });

  test('the last verdict is read again while the session is shown, and stops when it is not', async () => {
    vi.useFakeTimers();
    must(page.api.getAgentReviews).mockResolvedValue([{ verdict: 'pass', summary: 'ok', stale: false }]);
    const view = await show();
    expect(button('Review: pass').title).toBe('ok');
    must(page.api.getAgentReviews).mockResolvedValue([{ verdict: 'issues', summary: 'no', stale: true }]);
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(button('Review: issues (outdated)')).toBeTruthy();
    must(page.api.getAgentReviews).mockRejectedValue(new Error('gone'));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(screen.queryByRole('button', { name: /Review/ })).toBeNull();
    const calls = must(page.api.getAgentReviews).mock.calls.length;
    view.unmount();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(must(page.api.getAgentReviews).mock.calls).toHaveLength(calls);
  });

  test('a session with no verdict and no note starts no timer, and reads its note again when one comes back', async () => {
    vi.useFakeTimers();
    must(page.api.getAgentResumeNote).mockResolvedValue(null);
    must(page.api.getAgentDuel).mockResolvedValue(null);
    await show();
    expect(vi.getTimerCount()).toBe(0);
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(must(page.api.getAgentReviews).mock.calls).toHaveLength(1);
    expect(must(page.api.getAgentResumeNote).mock.calls).toHaveLength(1);
    must(page.api.getAgentResumeNote).mockResolvedValue({ note: '', lastSentence: '', files: [], pullRequests: [] });
    await later(() => sessionsLater.set({ isOn: true, bySession: {} }));
    expect(screen.getByRole('note')).toBeTruthy();
  });

  test('a review answered in the window shows its verdict', async () => {
    await show();
    must(page.api.getAgentReviews).mockResolvedValue([{ verdict: 'pass', summary: 'ok', stale: false }]);
    await later(() => reviewsAsked.set(reviewsAsked.get() + 1));
    expect(button('Review: pass')).toBeTruthy();
  });

  test('the verdict opens the review dialog of the session', async () => {
    must(page.api.getAgentReviews).mockResolvedValue([{ id: 'r', verdict: 'pass', summary: '', stale: false, findings: [], commit: 'abcdefgh', at: 0 }]);
    must(page.api.previewAgentReview).mockResolvedValue({ error: 'no' });
    await show();
    await click(button('Review: pass'));
    expect(screen.getByRole('dialog').getAttribute('aria-label')).toBe('Ask a review');
  });

  test('the note of a session back from Later says what was left, until Got it', async () => {
    must(page.api.getAgentResumeNote).mockResolvedValue({ note: 'check the cart', lastSentence: 'Tests pass.', files: ['a.ts', 'b.ts'], pullRequests: [{ url: 'https://example.test/pr/1', state: 'MERGED' }] });
    await show();
    const note = screen.getByRole('note').textContent;
    for (const part of ['Your note: check the cart', 'Last said: Tests pass.', 'Files: a.ts, b.ts', 'https://example.test/pr/1 · merged']) expect(note).toContain(part);
    await click(button('Got it'));
    expect(screen.queryByRole('note')).toBeNull();
    expect(must(page.api.dismissAgentResumeNote)).toHaveBeenCalledWith('s1');
  });

  test('an empty note says only that the session is back', async () => {
    must(page.api.getAgentResumeNote).mockResolvedValue({ note: '', lastSentence: '', files: [], pullRequests: [] });
    await show();
    expect(screen.getByRole('note').textContent).toBe('Back from LaterGot it');
  });

  test('answers that come after the session is left are dropped', async () => {
    let answer: (value: unknown) => void = () => {};
    let verdicts: (value: unknown) => void = () => {};
    must(page.api.getAgentDuel).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    must(page.api.getAgentReviews).mockImplementation(() => new Promise((resolve) => (verdicts = resolve)));
    const view = await show();
    view.unmount();
    await later(() => {
      answer(duel());
      verdicts([{ verdict: 'pass', summary: '', stale: false }]);
    });
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('the two tries side by side', () => {
  test('are offered to a session that is one of them, with what each did and costs', async () => {
    must(page.api.getAgentDuel).mockResolvedValue(duel());
    await show();
    await click(button('Compare the two tries'));
    const text = screen.getByRole('dialog').textContent;
    expect(text).toContain('Fix the cart');
    expect(text).toContain('Agent 1 (claude) · running');
    expect(text).toContain('2 files, +5 −1 · 12k tokens, about $0.50');
    expect(text).toContain('0 files, +0 −0 · 0k tokens, price not known');
    expect(text).toContain('A test was removed');
    expect(text).toContain('No change yet.');
  });

  test('one is kept, the other archived, and no second choice is offered', async () => {
    must(page.api.getAgentDuel).mockResolvedValue(duel());
    must(page.api.keepAgentDuel).mockResolvedValue({ ok: true });
    await later(() => openDuelCompare('d1'));
    must(page.api.getAgentDuel).mockResolvedValue(duel(2));
    await click(must(screen.getAllByRole('button', { name: 'Keep this one' })[1]));
    expect(must(page.api.keepAgentDuel)).toHaveBeenCalledWith('duel1', 2);
    expect(button('Kept').disabled).toBe(true);
    expect(button('Keep this one').disabled).toBe(true);
    expect(screen.getByRole('dialog').textContent).toContain('Nothing was deleted');
  });

  test('a refusal is said, to keep and to read', async () => {
    must(page.api.getAgentDuel).mockResolvedValue(duel());
    must(page.api.keepAgentDuel).mockResolvedValue({ error: 'Still running.' });
    await later(() => openDuelCompare('d1'));
    await click(must(screen.getAllByRole('button', { name: 'Keep this one' })[0]));
    expect(screen.getByRole('alert').textContent).toBe('Still running.');
    must(page.api.getAgentDuel).mockResolvedValue({ error: 'Gone.' });
    await click(button('Read again'));
    expect(screen.getByRole('alert').textContent).toBe('Gone.');
  });

  test('says it is reading until there is an answer, and Escape closes it', async () => {
    must(page.api.getAgentDuel).mockResolvedValue(null);
    await later(() => openDuelCompare('d1'));
    expect(screen.getByRole('dialog').textContent).toContain('Reading…');
    await later(() => {
      fireEvent.keyDown(document, { key: 'a' });
    });
    expect(screen.getByRole('dialog')).toBeTruthy();
    await later(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('trying with two agents', () => {
  const started = vi.fn();
  const open = async (): Promise<void> => {
    started.mockClear();
    await act(async () => {
      await openDuelStart('p1', 'Fix the cart', 'Do it', started);
    });
  };

  test('needs two agents and a repository', async () => {
    must(page.api.getAgentProfiles).mockResolvedValue([agents[0]]);
    await open();
    expect(alert).toHaveBeenLastCalledWith(expect.stringContaining('Two agents are needed'));
    must(page.api.getAgentProfiles).mockResolvedValue(agents);
    must(page.api.getAgentDuelRepositories).mockResolvedValue([]);
    await open();
    expect(alert).toHaveBeenLastCalledWith(expect.stringContaining('needs a git repository'));
    must(page.api.getAgentDuelRepositories).mockRejectedValue(new Error('no'));
    await open();
    expect(alert).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('picks two different CLIs first, and starts both once in the repository chosen', async () => {
    must(page.api.getAgentDuelRepositories).mockResolvedValue(['/work/p1', '/work/lib']);
    let answer: (value: unknown) => void = () => {};
    must(page.api.startAgentDuel).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await open();
    expect(screen.getByLabelText<HTMLSelectElement>('First').value).toBe('a1');
    expect(screen.getByLabelText<HTMLSelectElement>('Second').value).toBe('a3');
    await later(() => {
      fireEvent.change(screen.getByLabelText('Repository'), { target: { value: '/work/lib' } });
      fireEvent.change(screen.getByLabelText('First'), { target: { value: 'a2' } });
    });
    await click(button('Start both'));
    expect(button('Starting…').disabled).toBe(true);
    expect(callArg(must(page.api.startAgentDuel), 0, 0)).toEqual({ projectId: 'p1', title: 'Fix the cart', prompt: 'Do it', profileIds: ['a2', 'a3'], folder: '/work/lib' });
    await later(() => answer({ sessionId: 'd1' }));
    expect(started).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('the same agent twice cannot start, and a refusal keeps the dialog', async () => {
    must(page.api.getAgentProfiles).mockResolvedValue(agents.slice(0, 2));
    must(page.api.getAgentDuelRepositories).mockResolvedValue(['/work/p1']);
    must(page.api.startAgentDuel).mockResolvedValue({ error: 'No worktree.' });
    await open();
    expect(screen.queryByLabelText('Repository')).toBeNull();
    await later(() => {
      fireEvent.change(screen.getByLabelText('Second'), { target: { value: 'a1' } });
    });
    expect(button('Start both').disabled).toBe(true);
    await later(() => {
      fireEvent.change(screen.getByLabelText('Second'), { target: { value: 'a2' } });
    });
    await click(button('Start both'));
    expect(screen.getByRole('alert').textContent).toBe('No worktree.');
    expect(started).not.toHaveBeenCalled();
    expect(button('Start both').disabled).toBe(false);
  });
});

describe('the results of the versions', () => {
  const card = async (rows: unknown): Promise<HTMLElement> => {
    must(page.api.getAgentResults).mockResolvedValue(rows);
    let view!: ReturnType<typeof render>;
    await later(() => {
      view = render(<ResultsCard agentId="a1" />);
    });
    return view.container;
  };

  test('nothing is shown with no session, or when they cannot be read', async () => {
    expect((await card([])).textContent).toBe('');
    expect((await card({ error: 'no' })).textContent).toBe('');
  });

  test('each version has its counts, and a cost that is partly or wholly unknown says so', async () => {
    const row = { sessions: 2, files: 3, merged: 1, closed: 0, unpriced: false };
    const container = await card([
      { ...row, revision: 1, cost: 1.5 },
      { ...row, revision: 2, cost: 2, unpriced: true },
      { ...row, revision: 3, cost: null },
    ]);
    const costs = [...container.querySelectorAll('tbody tr')].map((line) => line.lastChild?.textContent);
    expect(costs).toEqual(['$1.50', 'at least $2.00', 'not known']);
  });
});
