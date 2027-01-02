// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The check of the branch of the session on screen: when the header offers it, what the dialog shows, the message that is
// drafted and never sent, the repository picked, and the proof that a test failed before, which runs only on a yes.
import { act, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { SessionBranchReport } from '../../../common/ipc/agents-checks-api';
import { unmountIsland } from '../../app/mount';
import { sessionMap } from '../../app/shell/state';
import { sessionInFront } from '../../state/claude-accounts';
import { instance, must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';

const ask = vi.hoisted(() => ({ putInSession: vi.fn() }));
vi.mock('../agent-profiles/ask-insert', () => ask);
const branch = vi.hoisted(() => ({ openBranch: vi.fn() }));
vi.mock('../git-changes/branch-asked', () => branch);
const projects = vi.hoisted(() => ({ projectForSession: vi.fn() }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => projects }));

import { installBranchCheck } from './install';

type Api = typeof window.api;
const report = (extra: Partial<SessionBranchReport> = {}): SessionBranchReport => ({ repository: 'shop', repositories: ['shop'], base: { ref: 'origin/main', commit: 'abc123' }, risks: [], weakened: [], removedTests: [], testFiles: [], isPartial: false, ...extra });
const risky = report({ risks: [{ text: 'Changed the CI', files: ['ci.yml'] }] });
let busy: (id: string, isBusy: boolean) => void = () => {};
const api = {
  onCliBusyState: (callback: typeof busy) => {
    busy = callback;
    return () => {};
  },
  getBranchReport: vi.fn(),
  draftBranchFindings: vi.fn(),
  writeClipboard: vi.fn(),
  prepareRedProof: vi.fn(),
  runRedProof: vi.fn(),
  cancelRedProof: vi.fn(),
};
const settle = () => act(() => new Promise<void>((resolve) => setImmediate(resolve)));
async function run(what: () => unknown): Promise<void> {
  await act(async () => {
    await what();
  });
  await settle();
}
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const header = (): HTMLButtonElement | null => document.querySelector('.agp-check-btn');
const dialog = (): HTMLElement | null => document.querySelector('.agp-check-dialog');
const button = (text: string): HTMLButtonElement =>
  instance(
    all('button').find((one) => one.textContent === text),
    HTMLButtonElement,
  );
const press = (text: string) => run(() => button(text).click());
const escape = () => run(() => fireEvent.keyDown(document, { key: 'Escape' }));
function later<T>(): { promise: Promise<T>; give: (value: T) => void } {
  let give: (value: T) => void = () => {};
  const promise = new Promise<T>((resolve) => {
    give = resolve;
  });
  return { promise, give };
}
const front = (id: string | null) => run(() => sessionInFront.set(id));

async function openDialog(found: SessionBranchReport): Promise<void> {
  api.getBranchReport.mockResolvedValue(found);
  await front('s1');
  await run(() => must(header()).click());
}

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks();
  ask.putInSession.mockImplementation(async (_id: string, how: (way: string) => Promise<unknown>) => {
    await how('type');
    return true;
  });
  api.getBranchReport.mockResolvedValue(report());
  api.writeClipboard.mockResolvedValue(undefined);
  api.cancelRedProof.mockResolvedValue({ ok: true });
  window.api = partly<Api>(api);
  sessionMap().set('s1', partly({ sessionId: 's1', runtime: 'claude' }));
  sessionMap().set('oc', partly({ sessionId: 'oc', runtime: 'opencode' }));
  sessionMap().set('term', partly({ sessionId: 'term', type: 'terminal' }));
  document.body.innerHTML = '<div><span id="terminal-header-ask"></span></div>';
  await run(() => installBranchCheck());
});

afterEach(async () => {
  await escape();
  await front(null);
  const host = document.querySelector<HTMLElement>('.agp-check-host');
  if (host) await run(() => unmountIsland(host, { sync: true }));
  cleanup();
  document.body.innerHTML = '';
  sessionMap().clear();
  Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
});

describe('the button of the header', () => {
  test('a page without a header gets none', async () => {
    await run(() => unmountIsland(must(document.querySelector<HTMLElement>('.agp-check-host')), { sync: true }));
    document.body.innerHTML = '';
    installBranchCheck();
    expect(document.querySelector('.agp-check-host')).toBeNull();
  });

  test('is there only for an agent session whose branch has something to show', async () => {
    await front('s1');
    expect(header()).toBeNull();
    api.getBranchReport.mockResolvedValue(risky);
    await front('term');
    expect(header()).toBeNull();
    expect(api.getBranchReport).not.toHaveBeenCalledWith('term', undefined);
    await front('oc');
    expect(header()?.textContent).toBe('1 thing to look at');
    expect(header()?.className).toContain('has-findings');
    for (const only of [report({ testFiles: ['a.test.js'] }), report({ removedTests: ['b.test.js'] })]) {
      api.getBranchReport.mockResolvedValue(only);
      await front(null);
      await front('s1');
      expect(header()?.textContent).toBe('Tests changed');
      expect(header()?.className).not.toContain('has-findings');
    }
  });

  test('is read again when a turn of the session in front ends, not of another', async () => {
    await front('s1');
    expect(api.getBranchReport).toHaveBeenCalledTimes(1);
    await run(() => busy('oc', false));
    await run(() => busy('s1', true));
    expect(api.getBranchReport).toHaveBeenCalledTimes(1);
    api.getBranchReport.mockResolvedValue(report({ risks: risky.risks, weakened: [{ file: 'a.test.js', kind: 'skips', what: 'added 1 skip' }] }));
    await run(() => busy('s1', false));
    expect(header()?.textContent).toBe('2 things to look at');
  });

  test('the late report of the session that was left is not shown on the one in front', async () => {
    const slow = later<object>();
    api.getBranchReport.mockReturnValueOnce(slow.promise);
    await front('s1');
    await front('oc');
    await run(() => slow.give(risky));
    expect(header()).toBeNull();
  });

  test('a branch that cannot be read, by refusal or by failure, shows nothing', async () => {
    api.getBranchReport.mockResolvedValue({ error: 'No repository' });
    await front('s1');
    expect(header()).toBeNull();
    api.getBranchReport.mockRejectedValue(new Error('closed'));
    await front('oc');
    expect(header()).toBeNull();
  });
});

describe('the dialog of the branch', () => {
  test('says what it was compared with, the risky files with the rest counted, and closes by button or Escape', async () => {
    await openDialog(report({ isPartial: true, risks: [{ text: 'Many files', files: Array.from({ length: 11 }, (_, at) => `f${at}`) }] }));
    expect(dialog()?.textContent).toContain('Repository: shop');
    expect(dialog()?.textContent).toContain('Compared with origin/main (abc123)');
    expect(dialog()?.textContent).toContain('too large to read every line');
    expect(all('.agp-check-files li').map((li) => li.textContent)).toHaveLength(9);
    expect(dialog()?.textContent).toContain('and 3 more');
    await press('Close');
    expect(dialog()).toBeNull();
    await run(() => must(header()).click());
    await run(() => fireEvent.keyDown(document, { key: 'a' }));
    expect(dialog()).not.toBeNull();
    await escape();
    expect(dialog()).toBeNull();
  });

  test('the changes are one click away when the project of the session has the repository', async () => {
    const project = { id: 'p1', root: '/home/board', folders: [{ path: '/srv/shop' }] };
    for (const [found, repository] of [
      [null, '/srv/shop'],
      [{ project }, '/srv/shop/inner'],
      [{ project: { id: 'p1', root: '/home/board' } }, '/srv/shop'],
    ] as const) {
      projects.projectForSession.mockReturnValue(found);
      await openDialog(report({ ...risky, repository }));
      expect(all('button').map((one) => one.textContent)).not.toContain('See the changes');
      await escape();
      await front(null);
    }
    projects.projectForSession.mockReturnValue({ project });
    for (const repository of ['/srv/shop', '/home/board']) {
      await openDialog(report({ ...risky, repository }));
      await press('See the changes');
      expect(branch.openBranch).toHaveBeenLastCalledWith('p1', repository);
      expect(dialog()).toBeNull();
      await front(null);
    }
  });

  test('the message about weaker tests is put in the prompt of its repository, not sent, or copied', async () => {
    api.draftBranchFindings.mockResolvedValue({ ok: true, text: 'x' });
    await openDialog(report({ removedTests: ['b.test.js'] }));
    expect(dialog()?.textContent).toContain('You deleted the test file b.test.js');
    await press('Put in the prompt');
    expect(api.draftBranchFindings).toHaveBeenCalledWith('s1', 'type', 'shop');
    expect(dialog()?.textContent).toContain('It is in the prompt, not sent.');
    await press('Copy');
    expect(api.writeClipboard).toHaveBeenCalledWith(expect.stringContaining('b.test.js'));
    expect(dialog()?.textContent).toContain('Copied.');
  });

  test('a refused draft claims nothing', async () => {
    ask.putInSession.mockResolvedValue(false);
    await openDialog(report({ removedTests: ['b.test.js'] }));
    await press('Put in the prompt');
    expect(dialog()?.textContent).not.toContain('not sent');
  });

  test('OpenCode gets the message from the clipboard only', async () => {
    api.getBranchReport.mockResolvedValue(report({ removedTests: ['b.test.js'] }));
    await front('oc');
    await run(() => must(header()).click());
    expect(all('button').map((one) => one.textContent)).not.toContain('Put in the prompt');
    expect(button('Copy')).toBeDefined();
  });

  test('keeps what the button had, with the reason, when the branch cannot be read again', async () => {
    api.getBranchReport.mockResolvedValue(risky);
    await front('s1');
    api.getBranchReport.mockResolvedValue({ error: 'The repository moved.' });
    await run(() => must(header()).click());
    expect(dialog()?.textContent).toContain('Changed the CI');
    expect(dialog()?.textContent).toContain('The repository moved.');
  });

  test('shows what is true now rather than what was true when the button was drawn', async () => {
    api.getBranchReport.mockResolvedValue(risky);
    await front('s1');
    api.getBranchReport.mockResolvedValue(report());
    await run(() => must(header()).click());
    expect(dialog()?.textContent).not.toContain('Changed the CI');
  });
});

describe('the repository of the report', () => {
  const two = (repository: string, text: string) => report({ repository, repositories: ['shop', 'api', 'web'], risks: [{ text, files: [] }] });
  const select = (): HTMLSelectElement => must(document.querySelector<HTMLSelectElement>('select[aria-label="Repository"]'));
  const pick = (value: string) => run(() => fireEvent.change(select(), { target: { value } }));

  test('another one is read on request, and a refusal is said without losing the report', async () => {
    await openDialog(two('shop', 'In shop'));
    api.getBranchReport.mockResolvedValue(two('api', 'In api'));
    await pick('api');
    expect(api.getBranchReport).toHaveBeenLastCalledWith('s1', 'api');
    expect(dialog()?.textContent).toContain('In api');
    api.getBranchReport.mockResolvedValue({ error: 'web has no commit.' });
    await pick('web');
    expect(dialog()?.textContent).toContain('web has no commit.');
    expect(dialog()?.textContent).toContain('In api');
  });

  test('a late first reading never replaces the repository picked meanwhile', async () => {
    api.getBranchReport.mockResolvedValue(two('shop', 'In shop'));
    await front('s1');
    const first = later<object>();
    api.getBranchReport.mockResolvedValueOnce(two('shop', 'Header')).mockReturnValueOnce(first.promise).mockResolvedValue(two('api', 'In api'));
    await run(() => must(header()).click());
    await pick('api');
    await run(() => first.give({ error: 'stale' }));
    expect(dialog()?.textContent).toContain('In api');
    expect(dialog()?.textContent).not.toContain('stale');
  });

  test('of two picks only the last one is shown, whichever answers last', async () => {
    await openDialog(two('shop', 'In shop'));
    const slow = later<object>();
    api.getBranchReport.mockReturnValueOnce(slow.promise).mockResolvedValue(two('web', 'In web'));
    await pick('api');
    await pick('web');
    await run(() => slow.give(two('api', 'In api')));
    expect(dialog()?.textContent).toContain('In web');
    expect(dialog()?.textContent).not.toContain('In api');
  });
});

describe('the proof that a test failed before', () => {
  const plan = { commands: ['npm test', 'npm run unit'], tests: ['a.test.js'], base: 'main' };
  const start = 'Check that the test failed before';
  const opened = async (): Promise<void> => openDialog(report({ testFiles: ['a.test.js'] }));

  test('shows the command and runs it only on a yes, the one picked, then says what came of it', async () => {
    api.prepareRedProof.mockResolvedValue(plan);
    api.runRedProof.mockResolvedValue({ outcome: 'failed-before', reason: 'exit 1', output: 'FAIL a' });
    await opened();
    await press(start);
    expect(dialog()?.textContent).toContain('This command runs on your computer, twice');
    expect(api.runRedProof).not.toHaveBeenCalled();
    await run(() => fireEvent.change(must(document.querySelector('select[aria-label="Command"]')), { target: { value: 'npm run unit' } }));
    await press('Run this command');
    expect(api.runRedProof).toHaveBeenCalledWith('s1', 'npm run unit', 'shop');
    expect(dialog()?.textContent).toContain('Failed before: the test proves something.');
    expect(dialog()?.textContent).toContain('FAIL a');
    await escape();
    expect(api.cancelRedProof).not.toHaveBeenCalled();
  });

  test('a run under way can be stopped, and closing the dialog stops it', async () => {
    api.prepareRedProof.mockResolvedValue({ ...plan, commands: ['npm test'] });
    api.runRedProof.mockReturnValue(new Promise(() => {}));
    await opened();
    await press(start);
    expect(document.querySelector('select[aria-label="Command"]')).toBeNull();
    await press('Run this command');
    expect(dialog()?.textContent).toContain('Running the tests…');
    await press('Stop');
    expect(api.cancelRedProof).toHaveBeenCalledTimes(1);
    await press('Close');
    expect(api.cancelRedProof).toHaveBeenCalledTimes(2);
  });

  test('says it is reading, and a refusal or a failure brings the button back with the reason', async () => {
    const reading = later<object>();
    api.prepareRedProof.mockReturnValueOnce(reading.promise);
    await opened();
    await press(start);
    expect(dialog()?.textContent).toContain('Reading the branch…');
    await run(() => reading.give({ error: 'No test command is declared.' }));
    expect(dialog()?.textContent).toContain('No test command is declared.');
    api.prepareRedProof.mockRejectedValue(new Error('The worktree could not be made.'));
    await press(start);
    expect(dialog()?.textContent).toContain('The worktree could not be made.');
    expect(button(start)).toBeDefined();
  });

  test('a result with no output says why it cannot be checked, and no command shows as an empty one', async () => {
    api.prepareRedProof.mockResolvedValue({ ...plan, commands: [] });
    api.runRedProof.mockResolvedValue({ outcome: 'cannot-check', reason: 'No packages', output: '' });
    await opened();
    await press(start);
    await press('Run this command');
    expect(dialog()?.textContent).toContain('Cannot check.');
    expect(dialog()?.textContent).toContain('No packages');
    expect(all('.agp-check-output')).toHaveLength(0);
  });
});
