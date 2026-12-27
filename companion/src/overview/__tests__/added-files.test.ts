// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';

import { waitForComputer } from '@/files/download';
import { pickUploads, uploadFiles } from '@/files/upload';
import { ConnectionError } from '@/remote/client';
import { addFiles, pickAndAdd, useAdding } from '../added-files';
import { computer } from '../testing/fake-connection';
import { hearAlerts, projectOf } from '../testing/page';

jest.mock('@/store/connection', () => jest.requireActual('@/overview/testing/fake-connection'));
jest.mock('@/files/upload', () => ({ pickUploads: jest.fn(), uploadFiles: jest.fn() }));
jest.mock('@/files/download', () => ({ waitForComputer: jest.fn() }));

const upload = jest.mocked(uploadFiles);
const pick = jest.mocked(pickUploads);
const project = projectOf();
const ITEMS = [
  { uri: 'file:///a.pdf', name: 'a.pdf' },
  { uri: 'file:///b.pdf', name: 'b.pdf' },
];
let alerts: ReturnType<typeof hearAlerts>;

const readAgain = () => computer.callsOf('read-overview-source').map(([, name]) => name);
const adding = () => useAdding.getState().byProject.p ?? 0;

beforeEach(() => {
  computer.reset();
  computer.answers({ 'create-project-entry': () => ({ ok: true }), 'read-overview-source': () => ({ state: 'ready', value: {}, readAt: 1 }) });
  alerts = hearAlerts();
  pick.mockReset().mockResolvedValue(ITEMS);
  jest.mocked(waitForComputer).mockReset().mockResolvedValue();
  upload.mockReset().mockImplementation(async (_root, _folder, _items, _conflict, prepare) => {
    await prepare?.();
    return { done: 2, failed: [], cancelled: false, uploaded: [] };
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('puts the files of this device in added-files/, beside one of the same name', async () => {
  const isDone = pickAndAdd(project);
  await Promise.resolve();
  expect(adding()).toBe(2);
  await isDone;
  expect(upload).toHaveBeenCalledWith('/work/shop', 'added-files', ITEMS, 'keep-both', expect.any(Function));
  expect(computer.callsOf('create-project-entry')).toEqual([['/work/shop', '', 'added-files', 'folder']]);
  expect(readAgain()).toEqual(['added', 'recent']);
  expect(adding()).toBe(0);
  expect(alerts.told).toEqual([]);
});

it('does nothing when none was picked', async () => {
  pick.mockResolvedValue([]);
  await pickAndAdd(project);
  expect(upload).not.toHaveBeenCalled();
  expect(computer.asked).toEqual([]);
});

it('goes on when the folder is there already, and waits for the connection the picker took away', async () => {
  computer.answers({ 'create-project-entry': () => ({ error: 'It exists already' }) });
  await addFiles(project, ITEMS);
  expect(waitForComputer).not.toHaveBeenCalled();
  let tries = 0;
  computer.answers({
    'create-project-entry': () => {
      tries += 1;
      if (tries < 3) throw new ConnectionError('The connection was lost');
      return { ok: true };
    },
  });
  await addFiles(project, ITEMS);
  expect(tries).toBe(3);
  expect(waitForComputer).toHaveBeenCalledTimes(2);
  expect(alerts.told).toEqual([]);
});

it('says what was not added, and lists what was', async () => {
  upload.mockResolvedValue({ done: 1, failed: [{ rel: 'b.pdf', error: 'Too large' }], cancelled: false, uploaded: [] });
  await addFiles(project, ITEMS);
  expect(alerts.texts()).toEqual(['1 of 2 files were not uploaded: b.pdf: Too large']);
  upload.mockRejectedValue(new Error('A transfer is on its way already'));
  await addFiles(project, ITEMS);
  expect(alerts.texts().at(-1)).toBe('Could not add the files: A transfer is on its way already');
  expect(readAgain()).toEqual(['added', 'recent', 'added', 'recent']);
  expect(adding()).toBe(0);
  pick.mockRejectedValue(new Error('No permission'));
  await pickAndAdd(project);
  expect(alerts.texts().at(-1)).toBe('Could not open the picker: No permission');
});
