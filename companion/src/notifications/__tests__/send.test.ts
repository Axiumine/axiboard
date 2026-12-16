// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';

import { cancelDownload, useDownload } from '@/files/download';

import { EMPTY, useCenterDialogs } from '../dialogs';
import { draftProblem, sendDraft, sendToDevices } from '../send';

// Send from this device, against a computer of the test's own. Its files are
// their names' bytes.

const mockRequest = jest.fn<(method: string, params: any[]) => Promise<any>>();
const mockClosed: string[] = [];

jest.mock('expo-file-system', () => ({
  FileMode: { ReadOnly: 'r' },
  Directory: class {},
  Paths: {},
  File: class {
    uri: string;
    constructor(uri: string) { this.uri = uri; }
    open() {
      let bytes = new TextEncoder().encode(this.uri);
      return {
        size: bytes.length,
        readBytes: (length: number) => { const piece = bytes.slice(0, length); bytes = bytes.slice(length); return piece; },
        close: () => { mockClosed.push(this.uri); },
      };
    }
  },
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'upload-number-one' }));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {} }));
jest.mock('@/store/connection', () => ({ request: (method: string, params: any[]) => mockRequest(method, params) }));

const sends = () => mockRequest.mock.calls.filter(([method]) => method === 'send-notification').map(([, params]) => params[0]);
const pieces = () => mockRequest.mock.calls.filter(([method]) => method === 'upload-sent-file-chunk').map(([, params]) => params);
const file = (name: string) => ({ uri: `file:///${name}`, name, size: 5 });
const draft = { ...EMPTY, text: 'Look' };

beforeEach(() => {
  mockClosed.length = 0;
  mockRequest.mockReset();
  mockRequest.mockImplementation(async (method, params) => (method === 'send-notification'
    ? { sent: 2 }
    : { ok: true, ...(params[1].last ? { file: { id: `id of ${params[0]}`, name: params[0], size: 1 } } : {}) }));
  useDownload.setState({ current: null });
  useCenterDialogs.setState({ shown: { kind: 'send' }, draft: EMPTY });
});

describe('what this device sends', () => {
  it('a text goes at once, whatever else is being transferred', async () => {
    expect(await sendToDevices({ ...draft, to: ['tablet'] })).toBe(2);
    expect(mockRequest.mock.calls).toEqual([['send-notification', [{ to: ['tablet'], text: 'Look', files: [] }]]]);
  });

  it('its files go up first, each saying how large it is, and are named by what the computer calls them', async () => {
    expect(await sendToDevices({ ...draft, files: [file('a.pdf'), file('b.mp4')] })).toBe(2);
    expect(pieces()).toEqual(['a.pdf', 'b.mp4'].map((name) => [name, { upload: 'upload-number-one', offset: 0, size: `file:///${name}`.length, base64: btoa(`file:///${name}`), last: true }]));
    expect(sends()).toEqual([{ to: 'all', text: 'Look', files: ['id of a.pdf', 'id of b.mp4'] }]);
    expect(mockClosed).toEqual(['file:///a.pdf', 'file:///b.mp4']);
    expect(useDownload.getState().current).toBeNull();
  });

  it('a file the computer refuses stops it, with the reason, and leaves nothing there', async () => {
    mockRequest.mockImplementation(async () => ({ ok: false, error: 'There is no room on the computer for a.pdf' }));
    await expect(sendToDevices({ ...draft, files: [file('a.pdf'), file('b.mp4')] })).rejects.toThrow('There is no room on the computer for a.pdf');
    expect(pieces().at(-1)).toEqual(['a.pdf', { upload: 'upload-number-one', offset: 0, abort: true }]);
    expect(sends()).toEqual([]);
    mockRequest.mockImplementation(async () => ({ ok: true }));
    await expect(sendToDevices({ ...draft, files: [file('a.pdf')] })).rejects.toThrow('did not take the file');
  });

  it('Cancel stops it, and nothing is sent', async () => {
    mockRequest.mockImplementation(async (_method, params) => {
      cancelDownload();
      return { ok: true, ...(params[1]?.last ? { file: { id: 'a' } } : {}) };
    });
    expect(await sendToDevices({ ...draft, files: [file('a.pdf'), file('b.mp4')] })).toBeNull();
    expect(sends()).toEqual([]);
  });

  it('is checked before it goes', () => {
    expect(draftProblem(draft)).toBe('');
    expect(draftProblem(EMPTY)).toBe('Write something or add a file');
    expect(draftProblem({ ...draft, files: [{ uri: 'u', name: 'unknown size' }] })).toBe('');
    expect(draftProblem({ ...draft, files: [{ uri: 'u', name: 'film.mp4', size: 600 * 1024 * 1024 }] })).toBe('film.mp4 is larger than 500 MB');
  });
});

describe('the Send dialog', () => {
  const dialogs = () => useCenterDialogs.getState();

  it('keeps what is written, each file once', () => {
    dialogs().change({ text: 'Look' });
    dialogs().addFiles([file('a.pdf'), file('b.mp4')]);
    dialogs().addFiles([file('a.pdf'), file('c.apk')]);
    expect([dialogs().draft.text, dialogs().draft.files.map((one) => one.name)]).toEqual(['Look', ['a.pdf', 'b.mp4', 'c.apk']]);
    dialogs().close();
    dialogs().openSend();
    expect([dialogs().shown, dialogs().draft.text]).toEqual([{ kind: 'send' }, 'Look']);
    dialogs().clear();
    expect(dialogs().draft).toBe(EMPTY);
  });

  it('goes as it is sent, and forgets what was written', async () => {
    dialogs().change({ text: 'Look' });
    const going = sendDraft();
    expect(dialogs().shown).toBeNull();
    await going;
    expect([dialogs().shown, dialogs().draft]).toEqual([null, EMPTY]);
  });

  it('comes back as it was when it was not sent, saying why', async () => {
    const said = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockRequest.mockResolvedValue({ error: 'There is no device to send it to' });
    dialogs().change({ text: 'Look' });
    await sendDraft();
    expect([dialogs().shown, dialogs().draft.text]).toEqual([{ kind: 'send' }, 'Look']);
    expect(said).toHaveBeenCalledWith('It was not sent', 'There is no device to send it to');
    said.mockClear();
    mockRequest.mockImplementation(async () => { cancelDownload(); return { ok: true, file: { id: 'a' } }; });
    dialogs().addFiles([file('a.pdf'), file('b.mp4')]);
    await sendDraft();
    expect([dialogs().shown, dialogs().draft.files.length]).toEqual([{ kind: 'send' }, 2]);
    expect(said).not.toHaveBeenCalled();
  });
});
