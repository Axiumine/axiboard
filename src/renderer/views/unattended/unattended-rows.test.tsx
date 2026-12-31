// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the unattended work shows in the pages: "Continue at" in the status bar, "Send back" on a session, the settings of
// the reserve, an agent's weekly limit and the two cards of its Overview.
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AgentProfile } from '../../../../shared/src/agent-profile';
import type { SessionPullRequest } from '../../../../shared/src/session-next-step';
import type { NightItemView, UnattendedSettings } from '../../../common/ipc/agents-unattended-api';
import { alertOnTarget } from '../../ui/overlay-target';
import { sessionPullRequests } from '../../state/session-pull-requests';
import { ContinueAt } from './ContinueAt';
import { UnattendedCards } from './OverviewCards';
import { failedPullRequest, sendBack, SendBackButton } from './SendBack';
import { UnattendedSettingsSection } from './UnattendedSettings';
import { WeeklyLimit } from './WeeklyLimit';
import { must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';

vi.mock('../../ui/overlay-target', async (actual) => ({ ...(await actual()), alertOnTarget: vi.fn() }));
const opened = vi.hoisted(() => ({ handOver: vi.fn(), list: vi.fn() }));
vi.mock('./open', () => ({ openHandOver: opened.handOver, openUnattended: opened.list }));

const settings: UnattendedSettings = { reserveDay: 80, reserveNight: 90, nightFrom: '23:00', nightTo: '07:00', unread: 'start', morningAt: '' };
let changed: () => void = () => {};
let profilesChanged: () => void = () => {};
const api = {
  getContinueAt: vi.fn(),
  continueAtReset: vi.fn(),
  cancelSessionWait: vi.fn(),
  onUnattendedChanged: (callback: () => void) => {
    changed = callback;
    return () => {};
  },
  onAgentProfilesChanged: (callback: () => void) => {
    profilesChanged = callback;
    return () => {};
  },
  sendBackPullRequest: vi.fn(),
  getUnattendedSettings: vi.fn(),
  saveUnattendedSettings: vi.fn(),
  getUnattendedState: vi.fn(),
  getAgentUsage: vi.fn(),
  setAgentWeeklyLimit: vi.fn(),
};
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve)));
const byText = (text: string): HTMLButtonElement => must([...document.querySelectorAll('button')].find((button) => button.textContent === text));
const field = (label: string): HTMLInputElement => must(document.querySelector<HTMLInputElement>(`[aria-label="${label}"]`));
const usage = { tokens: 1234, costUsd: null, isPartial: false, sessions: 1, weeklyTokens: 0 };
const agent = partly<AgentProfile>({ id: 'a1', name: 'Rev' });

beforeEach(() => {
  vi.resetAllMocks();
  api.getContinueAt.mockResolvedValue({ resetsAt: null, waitId: null });
  api.continueAtReset.mockResolvedValue({ ok: true, at: 1 });
  api.cancelSessionWait.mockResolvedValue({ ok: true });
  api.sendBackPullRequest.mockResolvedValue({ ok: true });
  api.getUnattendedSettings.mockResolvedValue(settings);
  api.saveUnattendedSettings.mockImplementation((change: object) => Promise.resolve({ ...settings, ...change }));
  api.getUnattendedState.mockResolvedValue({ waits: [], night: [] });
  api.getAgentUsage.mockResolvedValue(usage);
  api.setAgentWeeklyLimit.mockResolvedValue({ ok: true });
  window.api = partly<typeof window.api>(api as unknown as Partial<typeof window.api>);
});

afterEach(cleanup);

describe('Continue at the reset', () => {
  const resetsAt = new Date(2026, 0, 5, 16, 10).getTime();

  test('nothing while the reset is not known, or when it cannot be read', async () => {
    const first = render(<ContinueAt sessionId="s1" />);
    await settle();
    expect(first.container.textContent).toBe('');
    first.unmount();
    api.getContinueAt.mockRejectedValue(new Error('closed'));
    const second = render(<ContinueAt sessionId="s1" />);
    await settle();
    expect(second.container.textContent).toBe('');
  });

  test('a press asks main to go on at that time, and once it waits a press takes the wait back', async () => {
    api.getContinueAt.mockResolvedValue({ resetsAt, waitId: null });
    render(<ContinueAt sessionId="s1" />);
    await settle();
    fireEvent.click(byText('Continue at 16:10'));
    expect(api.continueAtReset).toHaveBeenCalledWith('s1');
    api.getContinueAt.mockResolvedValue({ resetsAt, waitId: 'w1' });
    await act(() => {
      changed();
      return Promise.resolve();
    });
    await settle();
    fireEvent.click(byText('Continues at 16:10. Cancel'));
    expect(api.cancelSessionWait).toHaveBeenCalledWith('w1');
    expect(api.continueAtReset).toHaveBeenCalledTimes(1);
  });

  test('a refusal of main is told', async () => {
    api.getContinueAt.mockResolvedValue({ resetsAt, waitId: null });
    api.continueAtReset.mockResolvedValue({ error: 'The week is used up.' });
    render(<ContinueAt sessionId="s1" />);
    await settle();
    fireEvent.click(byText('Continue at 16:10'));
    await settle();
    expect(alertOnTarget).toHaveBeenCalledWith('The week is used up.');
  });
});

const pull = (fields: object) => partly<SessionPullRequest>(fields);

describe('Send back', () => {
  const failed = { number: 7, url: 'https://example.test/pr/7', checks: 'FAILURE' as const, state: 'OPEN' as const };

  test('only an open pull request with failed checks can be sent back', () => {
    type Pr = Parameters<typeof failedPullRequest>[0][number];
    const pr = (checks: string, state?: string) => partly<Pr>({ checks, state } as unknown as Partial<Pr>);
    expect(failedPullRequest([pr('SUCCESS'), pr('FAILURE', 'MERGED'), pr('ERROR', 'CLOSED')])).toBeUndefined();
    const open = pr('ERROR');
    expect(failedPullRequest([pr('PENDING'), open])).toBe(open);
  });

  test('the button is there for a session of an agent, names the agent, and a press does not reach the row', async () => {
    sessionPullRequests.set({ s1: [pull(failed)] });
    const row = vi.fn();
    render(
      <div onClick={row}>
        <SendBackButton sessionId="s1" session={{ agentName: 'Rev' }} />
      </div>,
    );
    await settle();
    const button = must(document.querySelector<HTMLButtonElement>('.agp-send-back'));
    expect(button.title).toContain('Send back to Rev');
    expect(button.title).toContain('#7');
    let answer: (value: object) => void = () => {};
    api.sendBackPullRequest.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    fireEvent.click(button);
    button.click();
    await settle();
    expect(row).not.toHaveBeenCalled();
    expect(button.textContent).toBe('Sending…');
    expect(button.disabled).toBe(true);
    // A second press from the menu while the first is under way sends nothing more.
    await sendBack('s1', failed.url);
    expect(api.sendBackPullRequest).toHaveBeenCalledTimes(1);
    await act(() => {
      answer({ ok: true });
      return Promise.resolve();
    });
    await settle();
    expect(button.textContent).toBe('Send back');
    expect(alertOnTarget).toHaveBeenCalledWith('Sent: the session has the failed checks and the comments.');
  });

  test('a refusal says why, says nothing was sent, and can be tried again', async () => {
    api.sendBackPullRequest.mockResolvedValue({ error: 'The folder is gone.' });
    await sendBack('s2', failed.url);
    expect(alertOnTarget).toHaveBeenCalledTimes(1);
    expect(alertOnTarget).toHaveBeenCalledWith('The folder is gone.');
    await sendBack('s2', failed.url);
    expect(api.sendBackPullRequest).toHaveBeenCalledTimes(2);
  });

  test('no button without an agent, without a failed pull request, or for no session', async () => {
    sessionPullRequests.set({ s1: [pull(failed)], s3: [pull({ ...failed, checks: 'SUCCESS' })] });
    const none = render(
      <>
        <SendBackButton sessionId="s1" session={{}} />
        <SendBackButton sessionId="s1" session={{ agentName: '' }} />
        <SendBackButton sessionId="s1" session={undefined} />
        <SendBackButton sessionId="s3" session={{ agentName: 'Rev' }} />
      </>,
    );
    await settle();
    expect(none.container.querySelector('button')).toBeNull();
  });
});

describe('the settings of the work while away', () => {
  test('nothing until they are read', async () => {
    api.getUnattendedSettings.mockRejectedValue(new Error('closed'));
    const view = render(<UnattendedSettingsSection />);
    await settle();
    expect(view.container.textContent).toBe('');
  });

  test('each value is saved as it is left, and what main keeps is shown', async () => {
    render(<UnattendedSettingsSection />);
    await settle();
    const saved = () => api.saveUnattendedSettings.mock.calls.at(-1)?.[0] as object;
    fireEvent.blur(field('By day, percent'), { target: { value: '70' } });
    expect(saved()).toEqual({ reserveDay: 70 });
    fireEvent.blur(field('At night, percent'), { target: { value: '0' } });
    expect(saved()).toEqual({ reserveNight: 0 });
    fireEvent.blur(field('Night begins'), { target: { value: '22:00' } });
    expect(saved()).toEqual({ nightFrom: '22:00' });
    fireEvent.blur(field('Night ends'), { target: { value: '06:00' } });
    expect(saved()).toEqual({ nightTo: '06:00' });
    fireEvent.blur(field('Time of the morning summary'), { target: { value: '08:30' } });
    expect(saved()).toEqual({ morningAt: '08:30' });
    const unread = must(document.querySelector<HTMLSelectElement>('[aria-label="When the usage cannot be read"]'));
    fireEvent.change(unread, { target: { value: 'hold' } });
    expect(saved()).toEqual({ unread: 'hold' });
    await settle();
    expect(unread.value).toBe('hold');
    fireEvent.change(unread, { target: { value: 'start' } });
    expect(saved()).toEqual({ unread: 'start' });
    fireEvent.click(byText('Show'));
    expect(opened.list).toHaveBeenCalledTimes(1);
  });

  test('a refused value keeps what was saved, and says why', async () => {
    api.saveUnattendedSettings.mockResolvedValue({ error: 'Not a percent.' });
    render(<UnattendedSettingsSection />);
    await settle();
    fireEvent.change(must(document.querySelector('[aria-label="When the usage cannot be read"]')), { target: { value: 'hold' } });
    await settle();
    expect(alertOnTarget).toHaveBeenCalledWith('Not a percent.');
    expect(field('When the usage cannot be read').value).toBe('start');
  });
});

describe('the weekly limit of an agent', () => {
  const box = (): HTMLInputElement => field('Tokens a week');
  const type = async (value: string): Promise<void> => {
    fireEvent.change(box(), { target: { value } });
    fireEvent.blur(box());
    await settle();
  };

  test('shows the limit, saves what is typed without spaces or commas, and reads it again', async () => {
    api.getAgentUsage.mockResolvedValue({ ...usage, weeklyTokens: 500000 });
    render(<WeeklyLimit agent={agent} />);
    await settle();
    expect(box().value).toBe('500000');
    await type('1,000 000');
    expect(api.setAgentWeeklyLimit).toHaveBeenCalledWith('a1', 1000000);
    expect(api.getAgentUsage).toHaveBeenCalledTimes(2);
  });

  test('an empty box is no limit', async () => {
    api.getAgentUsage.mockResolvedValue({ ...usage, weeklyTokens: 500000 });
    render(<WeeklyLimit agent={agent} />);
    await settle();
    await type('');
    expect(api.setAgentWeeklyLimit).toHaveBeenCalledWith('a1', 0);
  });

  test('a refused limit is told and the saved one is shown again', async () => {
    api.setAgentWeeklyLimit.mockResolvedValue({ error: 'Too large.' });
    api.getAgentUsage.mockResolvedValue({ error: 'x' });
    render(<WeeklyLimit agent={agent} />);
    await settle();
    await type('9999');
    expect(alertOnTarget).toHaveBeenCalledWith('Too large.');
    expect(box().value).toBe('');
    expect(api.getAgentUsage).toHaveBeenCalledTimes(1);
  });
});

describe('the cards of an agent', () => {
  const item = (status: NightItemView['status'], profileId = 'a1'): NightItemView => partly<NightItemView>({ id: `${status}-${profileId}`, status, profileId });

  test('says loading, then the tokens and sessions, the limit and the cost, and that some prices are unknown', async () => {
    api.getAgentUsage.mockResolvedValue({ tokens: 1500, costUsd: 1.5, isPartial: true, sessions: 2, weeklyTokens: 9000 });
    const view = render(<UnattendedCards agent={agent} />);
    expect(view.container.textContent).toContain('Loading…');
    await settle();
    expect(view.container.textContent).toContain('2 sessions');
    expect(view.container.textContent).toContain('1,500 tokens of 9,000');
    expect(view.container.textContent).toContain('At API prices about $1.50 (some prices are not known)');
  });

  test('the usage of one agent is never shown on another that is still being read', async () => {
    api.getAgentUsage.mockResolvedValue({ ...usage, sessions: 7 });
    const view = render(<UnattendedCards agent={agent} />);
    await settle();
    api.getAgentUsage.mockReturnValue(new Promise(() => {}));
    view.rerender(<UnattendedCards agent={partly<AgentProfile>({ id: 'a2', name: 'Other' })} />);
    expect(view.container.textContent).not.toContain('7 sessions');
    expect(view.container.textContent).toContain('Loading…');
  });

  test('one of each reads in the singular, with no cost or limit', async () => {
    api.getAgentUsage.mockResolvedValue({ ...usage, tokens: 1, costUsd: 0, sessions: 1 });
    const view = render(<UnattendedCards agent={agent} />);
    await settle();
    expect(view.container.textContent).toContain('1 session');
    expect(view.container.textContent).toContain('1 token');
    expect(view.container.textContent).not.toContain('some prices');
  });

  test('counts its own night work only, and reads it again when main says it changed', async () => {
    const view = render(<UnattendedCards agent={agent} />);
    await settle();
    expect(view.container.textContent).toContain('0 handed over, 0 to review');
    expect(view.container.textContent).not.toContain('stopped');
    api.getUnattendedState.mockResolvedValue({ waits: [], night: [item('queued'), item('running'), item('review'), item('failed'), item('missed'), item('cancelled'), item('queued', 'other')] });
    await act(() => {
      changed();
      profilesChanged();
      return Promise.resolve();
    });
    await settle();
    expect(view.container.textContent).toContain('2 handed over, 1 to review, 2 stopped');
    fireEvent.click(byText('Hand over tonight…'));
    expect(opened.handOver).toHaveBeenCalledWith({ profileId: 'a1' });
    fireEvent.click(byText('Show'));
    expect(opened.list).toHaveBeenCalled();
  });

  test('a usage or a queue that cannot be read leaves the card waiting and empty', async () => {
    api.getAgentUsage.mockRejectedValue(new Error('closed'));
    api.getUnattendedState.mockRejectedValue(new Error('closed'));
    const view = render(<UnattendedCards agent={agent} />);
    await settle();
    expect(view.container.textContent).toContain('Loading…');
    expect(view.container.textContent).toContain('0 handed over');
  });
});
