// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A computer for the tests of the first steps: its agents, its engines, its phones and its folders, made up.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { createElement } from 'react';
import { vi } from 'vitest';
import type { InstallationPart, InstallationRow } from '../../../../shared/src/installation';
import type { FirstSteps } from '../../../common/ipc/onboarding-api';
import type { RemoteDevice, RemotePairingAnswer, RemoteStatus } from '../../../common/ipc/p3-answers';
import type { CreateProjectAnswer } from '../../../common/ipc/types';
import { partly } from '../../../../testing/stand-in';
import { engine, fakeVoiceApi } from '../../../../testing/voice-api';
import { must } from '../../../../testing/must';
import { Onboarding } from './Onboarding';

type Row = InstallationRow | { error: string };

const AGENT_NAMES = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' } as const;
export const found = (id: keyof typeof AGENT_NAMES, version = '2.1.358'): InstallationRow => ({ id, label: AGENT_NAMES[id], state: 'ok', version, text: 'Sessions can start with it.' });
export const missing = (id: keyof typeof AGENT_NAMES): InstallationRow => ({ id, label: AGENT_NAMES[id], state: 'fix', text: 'Not found.', command: `install ${id}` });
export const phone = (id: string, name: string): RemoteDevice => ({ id, name, pairedAt: 1 });
export const code = (more: Partial<RemotePairingAnswer> = {}): RemotePairingAnswer => ({ qrSvg: '<svg></svg>', link: 'axiboard://pair', expiresAt: Date.now() + 120_000, addresses: ['computer.local'], port: 47210, ...more });

/** Everything the page asked so far is answered. */
export const settle = () =>
  act(async () => {
    for (let turn = 0; turn < 12; turn += 1) await Promise.resolve();
  });
export async function press(name: string | RegExp): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name }));
  await settle();
}
export async function turn(name: string): Promise<void> {
  fireEvent.click(screen.getByRole('switch', { name }));
  await settle();
}

/** The access from a phone: its switch, its devices and its codes. */
function makePhones() {
  const status: RemoteStatus = { enabled: false, running: false, port: 47210, error: null, clients: [] };
  const listeners = new Set<(status: RemoteStatus) => void>();
  const devices: RemoteDevice[] = [];
  const api = {
    remoteAccessStatus: vi.fn(() => Promise.resolve({ ...status })),
    setRemoteAccessEnabled: vi.fn((enabled: boolean) => {
      Object.assign(status, { enabled, running: enabled && status.error === null });
      return Promise.resolve({ ...status });
    }),
    onRemoteAccessStatus: (listener: (status: RemoteStatus) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    listRemoteDevices: vi.fn(() => Promise.resolve([...devices])),
    startRemotePairing: vi.fn<(asLink?: unknown) => Promise<RemotePairingAnswer>>(() => Promise.resolve(code())),
    cancelRemotePairing: vi.fn(() => Promise.resolve()),
  };
  return { status, listeners, devices, api };
}

/** The first steps themselves, and what a new project asks. */
const makeProjects = () => ({
  getProjectsRoot: vi.fn(() => Promise.resolve('/home/demo/Axiboard')),
  getFolderGitStatus: vi.fn(() => Promise.resolve({ git: true, branch: 'main' })),
  listEnvFiles: vi.fn(() => Promise.resolve({ files: ['.env'], defaults: ['.env'] })),
  findFolderRepositories: vi.fn(() => Promise.resolve({ repos: [] })),
  browseFolders: vi.fn(() => Promise.resolve(['/code/demo-shop'])),
  createProject: vi.fn((): Promise<CreateProjectAnswer> => Promise.resolve(partly<CreateProjectAnswer>({ error: 'The folder is not there.' }))),
  getFirstSteps: vi.fn((): Promise<FirstSteps | null> => Promise.resolve('all')),
  endFirstSteps: vi.fn(() => Promise.resolve()),
  getSetting: vi.fn((): Promise<unknown> => Promise.resolve({})),
});

export function makeComputer() {
  const voice = fakeVoiceApi();
  voice.engines.engines = [engine('tiny', { name: 'TinyASR', totalBytes: 39_000_000, isUsed: true, isSuggested: true, note: 'Four languages only.' })];
  voice.now.hasEngine = false;
  voice.now.toDownload = { id: 'tiny', name: 'TinyASR', bytes: 39_000_000 };
  const rows = new Map<string, Row>([found('claude'), missing('codex'), missing('opencode')].map((row) => [row.id, row]));
  rows.set('microphone', { id: 'microphone', label: 'Microphone', state: 'ok', text: 'It may be used.' });
  const phones = makePhones();
  const api = {
    ...voice.api,
    ...phones.api,
    ...makeProjects(),
    getInstallationParts: vi.fn((): Promise<InstallationPart[] | { error: string }> => Promise.resolve([{ id: 'gh', label: 'GitHub CLI (gh)' }, ...Object.entries(AGENT_NAMES).map(([id, label]) => ({ id, label }))])),
    checkInstallationPart: vi.fn((id: string): Promise<Row> => Promise.resolve(must(rows.get(id), id))),
  };
  window.api = partly<typeof window.api>(api);
  return {
    voice,
    rows,
    status: phones.status,
    devices: phones.devices,
    api,
    /** The engine of the list is as `change` says, and the page is told. */
    async engineIs(change: Partial<(typeof voice.engines.engines)[number]>): Promise<void> {
      Object.assign(must(voice.engines.engines[0]), change);
      act(() => {
        voice.speech.tell(undefined);
      });
      await settle();
    },
    /** The access or the devices changed, and the page is told. */
    async tellAccess(change: Partial<RemoteStatus> = {}): Promise<void> {
      Object.assign(phones.status, change);
      act(() => {
        for (const listener of [...phones.listeners]) listener({ ...phones.status });
      });
      await settle();
    },
    listenersOfAccess: () => phones.listeners.size,
  };
}

/** The window over the app, with every answer it asks for at first: of a new install, or opened again from the settings. */
export async function openSteps(steps: FirstSteps = 'all', saved: Record<string, unknown> = {}, isFirstTime = true) {
  const close = vi.fn();
  const view = render(createElement(Onboarding, { steps, saved, isFirstTime, close }));
  await settle();
  return { close, ...view };
}

/** A step in the list on the left: "Agents: Claude Code", its mark, and whether it is the one that is open. */
export function step(id: string) {
  const button = must(document.querySelector<HTMLElement>(`[data-step="${id}"]`), id);
  return {
    says: Array.from(button.querySelectorAll('span'), (part) => part.textContent).join(': '),
    mark: button.dataset.mark,
    isOpen: button.getAttribute('aria-current') === 'step',
    open: async () => {
      fireEvent.click(button);
      await settle();
    },
  };
}

export const row = (name: string) => within(screen.getByRole('group', { name }));
/** The buttons under the step. */
export const foot = (): string[] => Array.from(document.querySelectorAll('.first-foot button'), (button) => button.textContent);
export const alerts = (): string[] => screen.queryAllByRole('alert').map((alert) => alert.textContent);
