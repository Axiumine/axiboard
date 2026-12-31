// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { permissionLines } from '@/agents/quality/permissions';
import { useDuelOptions } from '@/agents/quality/useDuelOptions';
import { useLandingGuard } from '@/agents/quality/useLandingGuard';
import { useReadOnArrival } from '@/agents/quality/useReadOnArrival';
import { useTurnEnded } from '@/agents/quality/useTurnEnded';
import { useWhoChangedOptions } from '@/agents/quality/useWhoChangedOptions';
import { takeHandoff } from '@/agents/handoff';
import { asked, desktop, hook, newDesktop, unmountAll } from '@/agents/testing/desktop';
import { answerDialog, dialogs, goOffline, later, watchAlerts } from '@/agents/testing/quality-away';
import { COMMIT_UNREAD, REVIEW_MISSING } from '@axiboard/shared/agents-quality-words';

const mockPush = jest.fn();
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/quality-away')>('@/agents/testing/quality-away').connection);
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) } }));

beforeEach(() => {
  newDesktop();
  mockPush.mockClear();
  watchAlerts();
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

describe('what a session would be allowed to do', () => {
  const lines = (agent: object, folder: Record<string, unknown>) => permissionLines({ cli: 'claude', model: '', effort: '', permissions: {}, ...agent } as never, folder);
  const skip = (list: ReturnType<typeof lines>) => list.find((line) => line.key === 'dangerouslySkipPermissions');

  it("shows the folder's bypass as loose, and switches it off when the agent sets permissions of its own", () => {
    expect(skip(lines({}, { dangerouslySkipPermissions: true }))).toMatchObject({ value: 'On', fromAgent: false, loose: true });
    const lifted = lines({ permissions: { permissionMode: 'plan' } }, { dangerouslySkipPermissions: true });
    expect(skip(lifted)).toBeUndefined();
    expect(lifted.find((line) => line.key === 'permissionMode')).toMatchObject({ fromAgent: true, loose: false });
  });

  it('keeps a bypass the agent asks for itself', () => {
    expect(skip(lines({ permissions: { dangerouslySkipPermissions: true } }, {}))).toMatchObject({ value: 'On', fromAgent: true, loose: true });
  });

  it("words Codex's choices, and the CLI's own default", () => {
    const codex = permissionLines({ cli: 'codex', model: '', effort: '', permissions: { codexSandbox: 'danger-full-access' } } as never, {});
    expect(codex.find((line) => line.key === 'codexSandbox')).toMatchObject({ fromAgent: true, loose: true });
    expect(codex.every((line) => line.label && line.value)).toBe(true);
  });
});

describe('the guard before a merge', () => {
  const request = { projectId: 'p', folderPath: '/demo/shop', commit: 'abc' };
  const guard = async () => (await hook(useLandingGuard)).current;
  const run = async (mayLand: Awaited<ReturnType<typeof guard>>, commit = 'abc') => {
    let got: Promise<boolean>;
    await act(async () => {
      got = mayLand('p', '/demo/shop', commit);
    });
    return { got: got! };
  };

  beforeEach(() => {
    desktop.methods.add('check-agent-landing').add('allow-agent-landing');
    desktop.answers['check-agent-landing'] = () => ({ ok: false, reason: 'Needs a pass by Reviewer.' });
    desktop.answers['allow-agent-landing'] = () => true;
  });

  it('asks nothing of a computer without it', async () => {
    desktop.methods.delete('check-agent-landing');
    expect(await (await run(await guard())).got).toBe(true);
    expect(asked('check-agent-landing')).toEqual([]);
  });

  it('lets a commit with a pass through, without a question', async () => {
    desktop.answers['check-agent-landing'] = () => ({ ok: true });
    expect(await (await run(await guard())).got).toBe(true);
    expect(dialogs).toEqual([]);
  });

  it('stops on Cancel, and yields nothing to the computer', async () => {
    const { got } = await run(await guard());
    expect(asked('check-agent-landing')).toEqual([[request]]);
    await answerDialog('Cancel');
    expect(await got).toBe(false);
    expect(asked('allow-agent-landing')).toEqual([]);
    expect(dialogs.at(-1)?.title).toBe(REVIEW_MISSING);
  });

  it('records the yes for the commit that was asked about', async () => {
    const { got } = await run(await guard());
    await answerDialog('Merge it anyway');
    expect(await got).toBe(true);
    expect(asked('allow-agent-landing')).toEqual([[request]]);
  });

  it('takes a closed dialog for a no', async () => {
    const options: { onDismiss?: () => void }[] = [];
    const { Alert } = jest.requireActual<typeof import('react-native')>('react-native');
    jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, _b, extra) => void options.push(extra ?? {}));
    const { got } = await run(await guard());
    await act(async () => options[0].onDismiss!());
    expect(await got).toBe(false);
  });

  it('says a commit it could not read in the message, not in the title, and asks no yes', async () => {
    desktop.answers['check-agent-landing'] = () => ({ ok: false, needsCommit: true, reason: '' });
    expect(await (await run(await guard(), '')).got).toBe(false);
    expect(asked('check-agent-landing')).toEqual([[{ ...request, commit: '' }]]);
    expect(dialogs).toMatchObject([{ title: 'Review before landing', message: COMMIT_UNREAD }]);
  });

  it('takes an answer that could not be given for a no', async () => {
    desktop.answers['check-agent-landing'] = () => ({ error: 'No repository' });
    expect(await (await run(await guard())).got).toBe(false);
    expect(dialogs).toMatchObject([{ title: REVIEW_MISSING, message: 'No repository' }]);
  });

  it('merges nothing on a second tap while the first is being checked, and can be asked again after', async () => {
    const check = later();
    desktop.answers['check-agent-landing'] = check.wait;
    const mayLand = await guard();
    const first = await run(mayLand);
    const second = await run(mayLand);
    expect(await second.got).toBe(false);
    await check.answer({ ok: true });
    expect(await first.got).toBe(true);
    expect(asked('check-agent-landing')).toHaveLength(1);
    desktop.answers['check-agent-landing'] = () => ({ ok: true });
    expect(await (await run(mayLand)).got).toBe(true);
  });
});

describe('the rows of the menus', () => {
  it('give the work to two agents with a title the computer takes, where it can', async () => {
    desktop.methods.add('start-agent-duel');
    const options = await hook(() => useDuelOptions('p'));
    const [row] = options.current('t'.repeat(300), 'Do it');
    row.onPress();
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/agents/duel', params: { projectId: 'p' } });
    expect(takeHandoff('duel')).toEqual({ title: 't'.repeat(120), prompt: 'Do it' });
  });

  it('say who changed a file, where the computer can', async () => {
    desktop.methods.add('get-file-sessions');
    const options = await hook(useWhoChangedOptions);
    options.current('/demo/shop/cart.ts')[0].onPress();
    expect(takeHandoff('whoChanged')).toEqual({ filePath: '/demo/shop/cart.ts' });
  });

  it('are none on an older computer or one that is away', async () => {
    const older = await hook(() => ({ duel: useDuelOptions('p'), who: useWhoChangedOptions() }));
    expect([older.current.duel('t', 'p'), older.current.who('/demo/a')]).toEqual([[], []]);
    desktop.methods.add('start-agent-duel').add('get-file-sessions');
    goOffline();
    await older.again();
    expect([older.current.duel('t', 'p'), older.current.who('/demo/a')]).toEqual([[], []]);
  });
});

describe('reading again', () => {
  it('reads as it comes up and when what it is of changes, not for nothing and not offline', async () => {
    const reload = jest.fn();
    let of = '';
    let online = true;
    const probe = await hook(() => useReadOnArrival({ supported: true, online, reload }, of));
    expect(reload).not.toHaveBeenCalled();
    of = 'one';
    await probe.again();
    await probe.again();
    expect(reload.mock.calls).toEqual([[{ cancelRefetch: false }]]);
    of = 'two';
    await probe.again();
    expect(reload).toHaveBeenCalledTimes(2);
    online = false;
    of = 'three';
    await probe.again();
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('hears a turn end, or the session end, and nothing else', async () => {
    const then = jest.fn();
    const live = desktop.state.live as Record<string, { busy?: boolean; exited?: boolean }>;
    const probe = await hook(() => useTurnEnded('s1', then));
    live.s1 = { busy: true };
    await probe.again();
    expect(then).not.toHaveBeenCalled();
    live.s1 = { busy: false };
    await probe.again();
    live.s1 = { busy: true };
    await probe.again();
    live.s1 = { busy: true, exited: true };
    await probe.again();
    expect(then).toHaveBeenCalledTimes(2);
    delete live.s1;
  });
});
