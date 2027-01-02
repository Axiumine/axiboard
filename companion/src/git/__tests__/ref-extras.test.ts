// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a row of the Git Graph offers on a phone besides the Git actions: pages of its branches, a tag's details, an archive.
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert, Linking } from 'react-native';

import { refExtras, type RowPlace } from '../ref-extras';

const mockRequest = jest.fn<(method: string, params?: unknown[], options?: object) => Promise<unknown>>();
const mockDownload = jest.fn<(prepare: () => Promise<unknown>) => Promise<void>>();
jest.mock('@/store/connection', () => ({ request: (method: string, params?: unknown[], options?: object) => mockRequest(method, params, options), useCapability: () => true, useConnection: () => true }));
jest.mock('@/downloads/prepared', () => ({ PREPARE_TIMEOUT_MS: 1000, downloadPrepared: (prepare: () => Promise<unknown>) => mockDownload(prepare) }));

const PLACE: RowPlace = {
  projectId: 'p',
  folder: '/work/shop',
  config: { issueLinking: { regex: '(\\d+)', url: 'https://issues.example/$1' }, pullRequestProvider: { kind: 'github', destBranch: 'main' } },
  remotes: [
    { name: 'origin', url: 'git@github.com:acme/shop.git' },
    { name: 'fork', url: 'git@github.com:ann/shop.git' },
  ],
  currentBranch: 'dev',
  canDownload: true,
};
const row = {
  hash: 'c1c1c1c1',
  shortHash: 'c1',
  kind: 'commit' as const,
  refs: {
    heads: ['fix/12'],
    remotes: [
      { remote: 'origin', name: 'fix/12' },
      { remote: 'fork', name: 'fix/12' },
    ],
    tags: ['v1'],
  },
};
const labels = (place = PLACE, of: Parameters<typeof refExtras>[1] = row, canArchive = true) => refExtras(place, of, canArchive).map(({ label }) => label);
const tap = (label: string, place = PLACE) =>
  refExtras(place, row, true)
    .find((option) => option.label === label)!
    .onPress();
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

let alerts: { title: string; message?: string; buttons: { text?: string; onPress?: () => void }[] }[];
const opened = jest.fn<(url: string) => Promise<void>>();

beforeEach(() => {
  alerts = [];
  jest.spyOn(Alert, 'alert').mockImplementation((title, message, buttons) => void alerts.push({ title: String(title), message: message ?? undefined, buttons: (buttons ?? []) as never }));
  jest.spyOn(Linking, 'openURL').mockImplementation(opened);
  opened.mockReset().mockResolvedValue();
  mockRequest.mockReset().mockResolvedValue({ ok: true });
  mockDownload.mockReset().mockResolvedValue();
});

describe('the pages of a branch', () => {
  it('are its issue and its new pull request, each once', async () => {
    expect(labels().slice(0, 3)).toEqual(['View Issue of fix/12', 'Create Pull Request of fix/12…', 'Create Pull Request of fork/fix/12…']);
    tap('View Issue of fix/12');
    tap('Create Pull Request of fork/fix/12…');
    expect(opened.mock.calls).toEqual([['https://issues.example/12'], ['https://github.com/ann/shop/compare/main...fix%2F12?expand=1']]);
    opened.mockRejectedValue(new Error('no browser'));
    tap('View Issue of fix/12');
    await settle();
    expect(alerts).toMatchObject([{ title: 'Could not open it', message: 'Error: no browser' }]);
  });

  it('are left out where the repository says nothing, and when they are no web pages', () => {
    const rest = ['Tag v1: view details', 'Create archive of fix/12…', 'Create archive of origin-fix/12…', 'Create archive of fork-fix/12…', 'Create archive of v1…'];
    expect(labels({ ...PLACE, config: undefined })).toEqual(rest);
    expect(labels({ ...PLACE, config: { issueLinking: { regex: '(\\d+)', url: 'javascript:alert($1)' } } })).toEqual(rest);
    expect(labels({ ...PLACE, config: undefined }, row, false)).toEqual(['Tag v1: view details']);
    expect(labels(PLACE, { ...row, refs: undefined })).toEqual(['Create archive of c1…']);
    expect(labels(PLACE, { ...row, kind: 'stash' })).toEqual([]);
  });
});

describe('an archive', () => {
  const choose = (format: string) => alerts.at(-1)!.buttons.find(({ text }) => text === format)!.onPress!();

  it('is downloaded to this device', async () => {
    tap('Create archive of origin-fix/12…');
    expect(alerts).toMatchObject([{ title: 'Create archive', message: 'origin-fix/12, downloaded to this phone.' }]);
    choose('tar');
    await mockDownload.mock.calls[0]![0]();
    expect(mockRequest.mock.calls).toEqual([['prepare-git-graph-archive', ['p', '/work/shop', { ref: 'fix/12', refType: 'remote-branch', remote: 'origin', suggestedName: 'origin-fix/12', format: 'tar' }], { timeoutMs: 1000 }]]);
  });

  it('stays on a computer from before that', async () => {
    const older = { ...PLACE, canDownload: false };
    mockRequest.mockResolvedValueOnce({ ok: true, absPath: '/Downloads/v1.zip' });
    tap('Create archive of v1…', older);
    expect(alerts.at(-1)!.message).toBe('v1, saved in the Downloads folder of the computer.');
    choose('zip');
    await settle();
    expect(mockRequest.mock.calls[0]![0]).toBe('create-git-graph-archive');
    expect(alerts.at(-1)).toMatchObject({ title: 'Archive created', message: '/Downloads/v1.zip' });
    tap('Create archive of v1…', older);
    choose('zip');
    await settle();
    expect(alerts.at(-1)!.message).toBe('It is in the Downloads folder of the computer.');
    expect(mockDownload).not.toHaveBeenCalled();
  });
});

it("a tag's details say who made it and when, as far as they are known", async () => {
  const tag = { tagger: 'Ann', email: 'ann@example.com', date: '2026-12-01T10:00:00Z', message: 'One\n', commitHash: 'c'.repeat(40) };
  mockRequest.mockResolvedValueOnce({ ok: true, tag });
  tap('Tag v1: view details');
  await settle();
  expect(alerts.at(-1)).toMatchObject({ title: 'Tag v1', message: expect.stringMatching(/^Commit: c{10}\nTagger: Ann <ann@example\.com>\nDate: .+\n\nOne$/) });
  mockRequest.mockResolvedValueOnce({ ok: true, tag: { ...tag, email: null, date: null, message: ' ' } });
  tap('Tag v1: view details');
  await settle();
  expect(alerts.at(-1)!.message).toBe(`Commit: ${'c'.repeat(10)}\nTagger: Ann`);
  mockRequest.mockResolvedValueOnce({ ok: true, tag: { ...tag, tagger: null, date: null, message: '' } });
  tap('Tag v1: view details');
  await settle();
  expect(alerts.at(-1)!.message).toBe(`Commit: ${'c'.repeat(10)}`);
});
