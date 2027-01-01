// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reviews: what is said will be sent before anything is, the verdicts, passing over a rule only with a yes, the merge
// buttons of a project that asks a review, and the rules themselves.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';

vi.mock('./agents-page', () => ({ openAgentPage: vi.fn(), pickAgent: vi.fn() }));
vi.mock('./save-as-trial', () => ({ SaveAsTrialButton: ({ request }: { request: unknown }) => <output>{JSON.stringify(request)}</output> }));

import { agentRow, fakeApi, type FakeApi } from '../../../../testing/agent-page-kit';
import { callArg, must } from '../../../../testing/must';
import { mergeAllowed } from './landing-guard';
import { LandingSettings } from './LandingSettings';
import { openReview } from './quality-open';
import { reviewsAsked } from './reviews-asked';

let page: FakeApi;
let alert: MockInstance<typeof window.alert>;
let confirm: MockInstance<typeof window.confirm>;

const agents = [agentRow({ id: 'a1', name: 'Writer' }), agentRow({ id: 'a2', name: 'Code Reviewer' })];
const landing = { projectId: 'p1', folderPath: '/work/p1', commit: 'abc', reason: 'A pass of Code Reviewer is missing.' };
const preview = (over: Record<string, unknown> = {}) => ({
  provider: 'OpenAI',
  cli: 'codex',
  folder: '/work/p1',
  folders: ['/work/p1'],
  sameCli: false,
  clis: [
    { id: 'codex', label: 'Codex' },
    { id: 'claude', label: 'Claude Code' },
  ],
  files: 3,
  chars: 1200,
  masked: 2,
  cut: false,
  landing: null,
  ...over,
});
const review = (over: Record<string, unknown> = {}) => ({
  id: 'r1',
  projectId: 'p1',
  folder: '/work/p1',
  profileId: 'a2',
  profileName: 'Code Reviewer',
  cli: 'codex',
  branch: 'feat/x',
  commit: '0123456789abcdef',
  dirty: '',
  verdict: 'pass',
  summary: 'Fine.',
  findings: [],
  at: '2026-03-01T10:00:00.000Z',
  stale: false,
  ...over,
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
  must(page.api.previewAgentReview).mockResolvedValue(preview());
  alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
});

afterEach(async () => {
  await later(() => {
    fireEvent.keyDown(document, { key: 'Escape' });
  });
  cleanup();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const click = async (element: Element): Promise<void> => {
  await later(() => {
    fireEvent.click(element);
  });
};
const pick = async (label: string, value: string): Promise<void> => {
  await later(() => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  });
};
const button = (name: string | RegExp): HTMLButtonElement => screen.getByRole('button', { name });
const dialogText = (): string => screen.getByRole('dialog').textContent;
const open = async (): Promise<void> => {
  await act(async () => {
    await openReview('s1');
  });
};

describe('asking a review', () => {
  test('with no agent nothing opens and the user is told what to do', async () => {
    must(page.api.getAgentProfiles).mockResolvedValue([]);
    await open();
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('No agent can review yet'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('the reviewer is picked first, and what goes where is said before anything is sent', async () => {
    must(page.api.previewAgentReview).mockResolvedValue(preview({ cut: true, sameCli: true }));
    await open();
    expect(screen.getByLabelText<HTMLSelectElement>('Reviewer').value).toBe('a2');
    expect(dialogText()).toContain('3 files (2k characters, cut, 2 secrets masked) go to OpenAI.');
    expect(dialogText()).toContain('This is the CLI that did the work: not an independent model.');
    expect(dialogText()).toContain('Repository: /work/p1');
    expect(must(page.api.askAgentReview)).not.toHaveBeenCalled();
  });

  test('without a reviewer among the agents the first one is picked', async () => {
    must(page.api.getAgentProfiles).mockResolvedValue([agents[0]]);
    await open();
    expect(screen.getByLabelText<HTMLSelectElement>('Reviewer').value).toBe('a1');
    expect(dialogText()).not.toContain('not an independent model');
  });

  test('the agent, the CLI and the repository picked are what is previewed and asked', async () => {
    must(page.api.previewAgentReview).mockResolvedValue(preview({ folders: ['/work/p1', '/work/lib'] }));
    must(page.api.askAgentReview).mockResolvedValue(review());
    await open();
    await pick('Reviewer', 'a1');
    await pick('CLI of the review', 'claude');
    await pick('Repository', '/work/lib');
    const request = { sessionId: 's1', profileId: 'a1', cli: 'claude', folder: '/work/lib' };
    expect(must(page.api.previewAgentReview)).toHaveBeenLastCalledWith(request);
    must(page.api.getAgentReviews).mockResolvedValue([review()]);
    const answered = reviewsAsked.get();
    await click(button('Ask for the review'));
    expect(must(page.api.askAgentReview)).toHaveBeenCalledWith(request);
    expect(reviewsAsked.get()).toBe(answered + 1);
    expect(dialogText()).toContain('Code Reviewer');
    expect(dialogText()).toContain('Fine.');
  });

  test('while it reviews the button waits, and a refusal is said', async () => {
    let answer: (value: unknown) => void = () => {};
    must(page.api.askAgentReview).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await open();
    await click(button('Ask for the review'));
    expect(button('Reviewing…').disabled).toBe(true);
    await later(() => answer({ error: 'Another review is running.' }));
    expect(screen.getByRole('alert').textContent).toBe('Another review is running.');
    expect(button('Ask for the review').disabled).toBe(false);
  });

  test('a preview that is refused sends nothing, and a late one of another choice is dropped', async () => {
    const answers: ((value: unknown) => void)[] = [];
    must(page.api.previewAgentReview).mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    await open();
    expect(button('Ask for the review').disabled).toBe(true);
    await pick('Reviewer', 'a1');
    const newest = answers.pop();
    await later(() => {
      for (const answer of answers) answer(preview({ provider: 'Old provider' }));
    });
    expect(dialogText()).not.toContain('Old provider');
    await later(() => newest?.({ error: 'Nothing to review.' }));
    expect(screen.getByRole('alert').textContent).toBe('Nothing to review.');
    expect(button('Ask for the review').disabled).toBe(true);
    await click(button('Close'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('a missing pass can be passed over only with a yes', async () => {
    must(page.api.previewAgentReview).mockResolvedValue(preview({ landing }));
    must(page.api.allowAgentLanding).mockResolvedValue({ ok: true });
    confirm.mockReturnValueOnce(false);
    await open();
    expect(dialogText()).toContain(landing.reason);
    await click(button('Let it land anyway…'));
    expect(must(page.api.allowAgentLanding)).not.toHaveBeenCalled();
    // As main records a pass over: the user is its name.
    must(page.api.getAgentReviews).mockResolvedValue([review({ verdict: 'override', profileName: 'You' })]);
    await click(button('Let it land anyway…'));
    expect(confirm).toHaveBeenLastCalledWith(`${landing.reason}\n\nLet it land without a pass?`);
    expect(must(page.api.allowAgentLanding)).toHaveBeenCalledWith(landing);
    expect(dialogText()).toContain('passed over by you · 01234567');
    expect(screen.queryByRole('button', { name: 'Let it land anyway…' })).toBeNull();
  });

  test('a pass over that main refuses is said and stays offered', async () => {
    must(page.api.previewAgentReview).mockResolvedValue(preview({ landing }));
    must(page.api.allowAgentLanding).mockResolvedValue({ error: 'The commit changed.' });
    await open();
    await click(button('Let it land anyway…'));
    expect(screen.getByRole('alert').textContent).toBe('The commit changed.');
    expect(button('Let it land anyway…')).toBeTruthy();
  });

  test('the verdicts say what was found, on which commit and whether it is outdated', async () => {
    must(page.api.getAgentReviews).mockResolvedValue([
      review({
        id: 'r2',
        verdict: 'issues',
        stale: true,
        dirty: 'h',
        summary: 'Two problems\nin detail',
        findings: [
          { severity: 'high', file: 'a.ts', line: 4, text: 'loses data' },
          { severity: 'low', file: 'b.ts', line: null, text: 'typo' },
        ],
      }),
      review({ id: 'r3', verdict: 'issues', summary: '' }),
      review({ id: 'r4', verdict: 'cannot-check', summary: '' }),
    ]);
    await open();
    const text = dialogText();
    expect(text).toContain('01234567 and uncommitted changes');
    expect(text).toContain('Outdated: the branch changed since this verdict.');
    expect(text).toContain('a.ts:4');
    expect(text).toContain('b.ts typo');
    expect(text).toContain('cannot check');
    const trials = [...document.querySelectorAll('output')].map((node) => JSON.parse(node.textContent) as Record<string, string>);
    expect(trials.map((one) => one['title'])).toEqual(['Two problems', 'Work on feat/x']);
    expect(trials[0]).toMatchObject({ projectId: 'p1', folder: '/work/p1', head: '0123456789abcdef' });
  });
});

describe('the merge buttons', () => {
  const noHead = vi.fn(() => Promise.resolve<unknown>(''));
  const allowed = (commit: unknown, readHead: () => Promise<unknown> = noHead) => mergeAllowed('p1', '/work/p1', commit, readHead);
  const missing = { refused: 'Not merged: the review is missing.' };
  const needsCommit = { ok: false as const, reason: 'Unknown.', needsCommit: true as const };

  test('a commit that asks nothing is merged without a question, and with no rule the head is not read', async () => {
    must(page.api.checkAgentLanding).mockResolvedValue({ ok: true });
    expect(await allowed('abc')).toEqual({ commit: 'abc' });
    expect(await allowed(undefined)).toEqual({ commit: '' });
    expect(noHead).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
  });

  test('a missing review stops the merge unless the user confirms, and main records it', async () => {
    must(page.api.checkAgentLanding).mockResolvedValue({ ok: false, reason: 'No pass.' });
    must(page.api.allowAgentLanding).mockResolvedValue({ ok: true });
    confirm.mockReturnValueOnce(false);
    expect(await allowed('abc')).toEqual(missing);
    expect(must(page.api.allowAgentLanding)).not.toHaveBeenCalled();
    expect(await allowed('abc')).toEqual({ commit: 'abc' });
    expect(confirm).toHaveBeenLastCalledWith('No pass.\n\nMerge it anyway?');
    expect(callArg(must(page.api.allowAgentLanding), 0, 0)).toEqual({ projectId: 'p1', folderPath: '/work/p1', commit: 'abc' });
  });

  test('a yes that main refuses does not merge', async () => {
    must(page.api.checkAgentLanding).mockResolvedValue({ ok: false, reason: 'No pass.' });
    must(page.api.allowAgentLanding).mockResolvedValue({ error: 'Not here.' });
    expect(await allowed('abc')).toEqual(missing);
    expect(alert).toHaveBeenCalledWith('Not here.');
  });

  test('a check that main could not make is not a yes, and its words are told', async () => {
    must(page.api.checkAgentLanding).mockResolvedValue({ error: 'git could not read it.' });
    expect(await allowed('abc')).toEqual({ refused: 'git could not read it.' });
    expect(await allowed('')).toEqual({ refused: 'git could not read it.' });
  });

  test('where a rule asks about a commit that is not known, the head is read first', async () => {
    must(page.api.checkAgentLanding).mockResolvedValueOnce(needsCommit).mockResolvedValueOnce({ ok: true });
    expect(await allowed('', () => Promise.resolve('def'))).toEqual({ commit: 'def' });
    must(page.api.checkAgentLanding).mockResolvedValueOnce(needsCommit);
    expect(await allowed('', () => Promise.resolve(undefined))).toEqual({ refused: 'Not merged: the last commit could not be read. Reload the page and try again.' });
    expect(confirm).not.toHaveBeenCalled();
  });
});

describe('the reviews a project asks before landing', () => {
  const rows = [...agents, agentRow({ id: 'gone', name: 'Old one', status: 'archived' })];
  const show = async (rules: unknown[]): Promise<void> => {
    must(page.api.getAgentProfiles).mockResolvedValue(rows);
    must(page.api.getAgentLandingSettings).mockResolvedValue({ rules, roles: {} });
    must(page.api.setAgentLandingRules).mockResolvedValue({ ok: true });
    await later(() => {
      render(<LandingSettings projectId="p1" />);
    });
  };
  const saved = (): unknown => must(page.api.setAgentLandingRules).mock.lastCall?.[1];

  test('nothing is shown without agents and rules, or when they cannot be read', async () => {
    must(page.api.getAgentProfiles).mockResolvedValue([]);
    must(page.api.getAgentLandingSettings).mockRejectedValue(new Error('no'));
    await later(() => {
      render(<LandingSettings projectId="p1" />);
    });
    expect(screen.queryByText('Before landing: review by')).toBeNull();
  });

  test('the reviewer of every change is set and cleared, the path rules kept', async () => {
    await show([{ pattern: 'src/api/**', profileId: 'a1' }]);
    await pick('Reviewer of every change', 'a2');
    expect(saved()).toEqual([
      { pattern: 'src/api/**', profileId: 'a1' },
      { pattern: '', profileId: 'a2' },
    ]);
    await pick('Reviewer of every change', '');
    expect(saved()).toEqual([{ pattern: 'src/api/**', profileId: 'a1' }]);
  });

  test('a rule by path needs a path, is added trimmed and can be removed', async () => {
    await show([{ pattern: '', profileId: 'gone' }]);
    expect(screen.getByLabelText<HTMLSelectElement>('Reviewer of every change').value).toBe('gone');
    expect(screen.getByRole('option', { name: 'Old one (cannot start)' })).toBeTruthy();
    await pick('Reviewer of these paths', 'a1');
    expect(must(page.api.setAgentLandingRules)).not.toHaveBeenCalled();
    await pick('Paths, as a glob', '  docs/**  ');
    await pick('Reviewer of these paths', 'a1');
    expect(saved()).toEqual([
      { pattern: '', profileId: 'gone' },
      { pattern: 'docs/**', profileId: 'a1' },
    ]);
    expect(screen.getByLabelText<HTMLInputElement>('Paths, as a glob').value).toBe('');
    expect(document.querySelector('.agp-rules')?.textContent).toContain('docs/** › Writer');
    await click(button('Remove'));
    expect(saved()).toEqual([{ pattern: '', profileId: 'gone' }]);
  });

  test('a rule of an agent that cannot start or is gone says so', async () => {
    await show([
      { pattern: 'a/**', profileId: 'gone' },
      { pattern: 'b/**', profileId: 'deleted' },
    ]);
    const text = must(document.querySelector('.agp-rules')).textContent;
    expect(text).toContain('a/** › Old one (cannot start)');
    expect(text).toContain('b/** › an agent that is gone');
  });

  test('a change main refuses is said and what is saved is shown again', async () => {
    await show([{ pattern: '', profileId: 'a1' }]);
    must(page.api.setAgentLandingRules).mockResolvedValue({ error: 'Not saved.' });
    await pick('Reviewer of every change', 'a2');
    expect(alert).toHaveBeenCalledWith('Not saved.');
    expect(screen.getByLabelText<HTMLSelectElement>('Reviewer of every change').value).toBe('a1');
  });

  test('an answer that comes after the section is gone is dropped', async () => {
    let answer: (value: unknown) => void = () => {};
    must(page.api.getAgentLandingSettings).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const view = render(<LandingSettings projectId="p1" />);
    view.unmount();
    await later(() => answer({ rules: [], roles: {} }));
    expect(screen.queryByText('Before landing: review by')).toBeNull();
  });
});
