// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of the Task Manager and of the database share: the engine of test/support with dialogs that answer
// by themselves, and made-up measurements.
import type { Owner, OwnedProcess, ProcessUsage } from '@axiboard/shared/process-usage';
import { createDialogHost } from '../../../src/ui/dialog-store';
import type { Mark } from '../../../src/views/processes/marks';
import { createFakeLink, type Answers, type FakeLink } from '../../support/fake-link';

export interface Acting {
  readonly link: FakeLink;
  readonly dialogs: ReturnType<typeof createDialogHost>['dialogs'];
  readonly asked: { title: string; yes: string; danger: boolean }[];
  readonly notices: string[];
}

/** `yes` answers every question. */
export function acting(answers: Answers = {}, yes = true): Acting {
  const host = createDialogHost();
  const asked: Acting['asked'] = [];
  const notices: string[] = [];
  host.asked.subscribe(() => {
    const [one] = host.asked.get();
    if (one?.kind !== 'confirm') return;
    asked.push({ title: one.title, yes: one.yes, danger: one.danger });
    one.answer(yes);
  });
  host.notice.subscribe(() => {
    const said = host.notice.get();
    if (said) notices.push(`${said.kind}: ${said.text}`);
  });
  return { link: createFakeLink(answers), dialogs: host.dialogs, asked, notices };
}

/** Every call as [method, ...params]. */
export const called = (link: FakeLink): unknown[][] => link.calls.map(({ method, params }) => [method, ...params]);

export function marks(): { mark: Mark; said: string[] } {
  const said: string[] = [];
  return { said, mark: (name, keys, on) => said.push(`${name} ${keys.join(',')} ${String(on)}`) };
}

export const fails = (message: string) => (): never => {
  throw new Error(message);
};

export const GB = 1024 ** 3;

export const owner = (patch: Partial<Owner> = {}): Owner => ({ kind: 'session', id: 's1', pid: 100, type: 'cli', runtime: 'claude', projectPath: '/code/acme/app', startedAt: null, stopRequested: false, rssBytes: GB, cpu: 2, processCount: 2, processes: [], found: true, ...patch });

export const proc = (patch: Partial<OwnedProcess> = {}): OwnedProcess => ({ pid: 101, ppid: 100, rssBytes: 1024 ** 2, cpu: 1, name: 'node', depth: 1, command: 'node cli.js', label: 'node cli.js', ...patch });

export const usage = (patch: Partial<ProcessUsage> = {}): ProcessUsage => ({ platform: 'linux', totalMemBytes: 16 * GB, usedMemBytes: 8 * GB, app: { rssBytes: GB, cpu: 1, processCount: 3 }, owners: [], sampledAt: Date.parse('2026-11-13T12:00:00Z'), ...patch });
