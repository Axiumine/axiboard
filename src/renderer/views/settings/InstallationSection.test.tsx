// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Application › Installation: when it checks, what each row says, copying a command and showing the log.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { InstallationPart, InstallationRow } from '../../../../shared/src/installation';
import { present } from '../../../common/present';
import { InstallationSection } from './InstallationSection';

const PARTS: InstallationPart[] = [
  { id: 'gh', label: 'GitHub CLI (gh)' },
  { id: 'glab', label: 'GitLab CLI (glab)' },
  { id: 'git-mq', label: 'Merge queue (git-mq)' },
];
const GH: InstallationRow = { id: 'gh', label: 'GitHub CLI (gh)', state: 'fix', version: '2.94.0', source: 'app', text: 'Not signed in.', command: 'gh auth login' };
const GLAB: InstallationRow = { id: 'glab', label: 'GitLab CLI (glab)', state: 'ok', version: '1.80.1', source: 'installed', text: 'Signed in.' };
const GIT_MQ: InstallationRow = { id: 'git-mq', label: 'Merge queue (git-mq)', state: 'unavailable', text: 'It works on macOS and Linux only.' };

const api = {
  getInstallationParts: vi.fn<() => Promise<InstallationPart[] | { error: string }>>(),
  checkInstallationPart: vi.fn<(id: string) => Promise<InstallationRow | { error: string }>>(),
  showLog: vi.fn<() => Promise<{ error: string } | undefined>>(),
  writeClipboard: vi.fn<(text: string) => Promise<void>>(),
};
/** The answers a test gives one at a time, by the part. */
let answer: Map<string, (row: InstallationRow | { error: string }) => void>;

/** The page's IntersectionObserver, which the test tells what is in view. */
let observed: { callback: IntersectionObserverCallback; disconnect: ReturnType<typeof vi.fn> }[];
class Observer {
  readonly disconnect = vi.fn();
  constructor(callback: IntersectionObserverCallback) {
    observed.push({ callback, disconnect: this.disconnect });
  }
  observe(): void {
    /* the test says when */
  }
}
const settle = (): Promise<void> =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
async function comeIntoView(isIntersecting = true): Promise<void> {
  const { callback } = present(observed.at(-1), 'observer');
  act(() => {
    Reflect.apply(callback, undefined, [[{ isIntersecting }]]);
  });
  await settle();
}
async function tell(id: string, row: InstallationRow | { error: string }): Promise<void> {
  act(() => {
    present(answer.get(id), `question about ${id}`)(row);
  });
  await settle();
}
const summary = (): string => present(document.getElementById('sv-installation-summary'), 'summary').textContent;
const isShut = (name: string): boolean => button(name).getAttribute('aria-disabled') === 'true';
const rowOf = (id: string): HTMLElement => present(document.querySelector<HTMLElement>(`[data-part="${id}"]`), id);
const button = (name: string): HTMLButtonElement => screen.getByRole('button', { name });

beforeEach(() => {
  vi.clearAllMocks();
  observed = [];
  answer = new Map();
  vi.stubGlobal('IntersectionObserver', Observer);
  api.getInstallationParts.mockResolvedValue(PARTS);
  api.checkInstallationPart.mockImplementation(
    (id) =>
      new Promise((resolve) => {
        answer.set(id, resolve);
      }),
  );
  api.showLog.mockResolvedValue(undefined);
  api.writeClipboard.mockResolvedValue(undefined);
  Reflect.set(window, 'api', api);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('nothing is checked before the section comes into view, and then once', async () => {
  render(<InstallationSection />);
  await comeIntoView(false);
  expect(api.getInstallationParts).not.toHaveBeenCalled();
  expect(summary()).toBe('Not checked yet.');
  await comeIntoView();
  expect(present(observed[0], 'observer').disconnect).toHaveBeenCalled();
  expect(api.checkInstallationPart.mock.calls).toEqual([['gh'], ['glab'], ['git-mq']]);
  expect(summary()).toBe('Checking… 0 of 3.');
  expect(rowOf('gh').textContent).toBe('GitHub CLI (gh)Checking…');
});

test('each row shows as soon as its part answers, whatever the others do', async () => {
  render(<InstallationSection />);
  await comeIntoView();
  await tell('glab', GLAB);
  expect(rowOf('glab').textContent).toBe('GitLab CLI (glab)1.80.1, installed on the computerSigned in.In order');
  expect(rowOf('gh').dataset.state).toBe('waiting');
  expect(isShut('Check again')).toBe(true);
  await tell('gh', GH);
  expect(summary()).toBe('Checking… 2 of 3. 1 thing needs attention: GitHub CLI (gh).');
  await tell('git-mq', GIT_MQ);
  expect(summary()).toBe('1 thing needs attention: GitHub CLI (gh).');
  expect(rowOf('gh').dataset.state).toBe('fix');
  expect(rowOf('git-mq').textContent).toBe('Merge queue (git-mq)It works on macOS and Linux only.Not on this computer');
});

test('the summary names the problems as they are listed, whatever answered first', async () => {
  render(<InstallationSection />);
  await comeIntoView();
  for (const row of [GIT_MQ, { ...GLAB, state: 'fix' as const }, GH]) await tell(row.id, row);
  expect(summary()).toBe('2 things need attention: GitHub CLI (gh), GitLab CLI (glab).');
});

test('Check again keeps what was said until the new answer', async () => {
  render(<InstallationSection />);
  await comeIntoView();
  for (const row of [GH, GLAB, GIT_MQ]) await tell(row.id, row);
  fireEvent.click(button('Check again'));
  await settle();
  expect(api.checkInstallationPart).toHaveBeenCalledTimes(6);
  expect(rowOf('gh').textContent).toContain('Not signed in.');
  expect(rowOf('gh').getAttribute('aria-busy')).toBe('true');
  for (const row of [{ ...GH, state: 'ok' as const, text: 'Signed in.' }, GLAB, GIT_MQ]) await tell(row.id, row);
  expect(summary()).toBe('Everything is in order.');
});

test('a command is copied, never run', async () => {
  render(<InstallationSection />);
  await comeIntoView();
  await tell('gh', GH);
  expect(rowOf('gh').querySelector('code')?.textContent).toBe('gh auth login');
  fireEvent.click(button('Copy the command for GitHub CLI (gh)'));
  await settle();
  expect(api.writeClipboard).toHaveBeenCalledExactlyOnceWith('gh auth login');
  expect(button('Copy the command for GitHub CLI (gh)').textContent).toBe('Copied');
});

test('a copy is told to a screen reader, in a place that was there before', async () => {
  render(<InstallationSection />);
  await comeIntoView();
  await tell('gh', GH);
  const told = present(rowOf('gh').querySelector('[role="status"]'), 'status of the copy');
  expect(told.textContent).toBe('');
  fireEvent.click(button('Copy the command for GitHub CLI (gh)'));
  await settle();
  expect(told.textContent).toBe('Copied: the command for GitHub CLI (gh).');
});

test('Check again keeps the focus while it checks, and a second press asks nothing', async () => {
  render(<InstallationSection />);
  await comeIntoView();
  for (const row of [GH, GLAB, GIT_MQ]) await tell(row.id, row);
  expect(button('Check again').hasAttribute('aria-disabled')).toBe(false);
  button('Check again').focus();
  for (let press = 0; press < 2; press += 1) {
    fireEvent.click(button('Check again'));
    await settle();
  }
  expect([isShut('Check again'), button('Check again').disabled]).toEqual([true, false]);
  expect(document.activeElement).toBe(button('Check again'));
  expect(api.getInstallationParts).toHaveBeenCalledTimes(2);
});

test('what cannot be told has a state of its own', async () => {
  render(<InstallationSection />);
  await comeIntoView();
  await tell('gh', { id: 'gh', label: GH.label, state: 'unknown', version: '2.94.0', source: 'app', text: 'It did not say.' });
  expect([rowOf('gh').dataset.state, rowOf('gh').textContent]).toEqual(['unknown', 'GitHub CLI (gh)2.94.0, comes with AxiboardIt did not say.Not known']);
});

test('the log is shown, or why it is not', async () => {
  render(<InstallationSection />);
  fireEvent.click(button('Show the log'));
  await settle();
  expect(screen.queryByRole('alert')).toBeNull();
  api.showLog.mockResolvedValue({ error: 'No file.' });
  fireEvent.click(button('Show the log'));
  await settle();
  expect(screen.getByRole('alert').textContent).toBe('The log could not be shown. No file.');
});

test('what the main process cannot answer is said', async () => {
  render(<InstallationSection />);
  await comeIntoView();
  await tell('gh', { error: 'Closing.' });
  expect(summary()).toBe('Not everything could be checked. Closing.');
  expect(rowOf('gh').textContent).toBe('GitHub CLI (gh)Not checked');
  for (const row of [GLAB, GIT_MQ]) await tell(row.id, row);
  api.getInstallationParts.mockResolvedValue({ error: 'Gone.' });
  fireEvent.click(button('Check again'));
  await settle();
  expect(summary()).toBe('Not everything could be checked. Gone.');
});

test('a page without the check, or without IntersectionObserver, draws the section and asks nothing', async () => {
  Reflect.set(window, 'api', {});
  render(<InstallationSection />);
  await comeIntoView();
  expect(summary()).toBe('Not checked yet.');
  cleanup();
  vi.stubGlobal('IntersectionObserver', undefined);
  observed = [];
  render(<InstallationSection />);
  expect(observed).toEqual([]);
});
