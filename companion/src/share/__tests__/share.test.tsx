// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert, AppState } from 'react-native';

import { pressLabel, textsOf } from '@/activity/testing/press';
import { hook, settle, show, unmountAll } from '@/agents/testing/desktop';
import { firstMessage, MAX_SHARED_BYTES, MAX_SHARED_CHARS, useSharedContent, type SharedContent } from '@/share/content';
import { SharedImage } from '@/share/SharedImage';
import { ShareReceiver } from '@/share/ShareReceiver';
import { useSharedForScreen } from '@/share/useShared';

const mockModule = { sharingAvailable: true, takeShare: jest.fn<(...args: unknown[]) => Promise<unknown>>(), watchShares: jest.fn<(onShare: () => void) => () => void>() };
jest.mock('../../../modules/axiboard-share', () => ({
  get sharingAvailable() {
    return mockModule.sharingAvailable;
  },
  takeShare: (...args: unknown[]) => mockModule.takeShare(...args),
  watchShares: (onShare: () => void) => mockModule.watchShares(onShare),
}));

const mockPush = jest.fn();
let mockNavigationKey: string | undefined;
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) }, useRootNavigationState: () => ({ key: mockNavigationKey }) }));
let mockUuid = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `uuid-${++mockUuid}` }));
jest.mock('expo-image', () => ({ Image: () => null }));

const mockConnection = { loaded: true, desktop: {} as object | null };
jest.mock('@/store/connection', () => ({ useConnection: Object.assign((pick: (state: typeof mockConnection) => unknown) => pick(mockConnection), { getState: () => mockConnection }) }));

const mockPrepare = jest.fn(async (image: { uri: string }) => ({ uri: `${image.uri}.jpg`, name: 'photo.jpg' }));
const mockUpload = jest.fn(async (folder: string, _file: unknown) => `/computer/attachments/${folder}/photo.jpg`);
jest.mock('@/sessions/attachments', () => ({ prepareSharedImage: (image: { uri: string }) => mockPrepare(image), uploadAttachment: (folder: string, file: unknown) => mockUpload(folder, file) }));

const text = { kind: 'text' as const, text: 'https://example.com/a' };
const image = { kind: 'image' as const, uri: 'file:///cache/shared/x', mimeType: 'image/png', width: 10, height: 10, size: 5 };

let onShare = () => {};
let onState = (_state: string) => {};
const stop = jest.fn();
const removeState = jest.fn();

beforeEach(() => {
  mockUuid = 0;
  mockNavigationKey = 'root';
  mockConnection.loaded = true;
  mockConnection.desktop = {};
  mockModule.sharingAvailable = true;
  mockModule.takeShare.mockReset().mockResolvedValue(null);
  mockModule.watchShares.mockReset().mockImplementation((listener) => {
    onShare = listener;
    return stop;
  });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    onState = listener as (state: string) => void;
    return { remove: removeState } as never;
  });
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  useSharedContent.getState().put(null);
  [mockPush, mockPrepare, mockUpload, stop, removeState].forEach((mock) => mock.mockClear());
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

describe('what another app shares', () => {
  it('opens New session with it, read once with the limits, and nothing is sent', async () => {
    mockModule.takeShare.mockResolvedValueOnce(text);
    await show(<ShareReceiver />);
    expect(mockModule.takeShare).toHaveBeenCalledWith(MAX_SHARED_BYTES, MAX_SHARED_CHARS);
    expect(useSharedContent.getState().content).toEqual({ ...text, id: 'uuid-1' });
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/new', params: { shared: 'uuid-1' } });
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it('is taken as it arrives, and looked for when the app is back to the front', async () => {
    await show(<ShareReceiver />);
    expect(mockPush).not.toHaveBeenCalled();
    mockModule.takeShare.mockResolvedValueOnce(text);
    await act(async () => onShare());
    await settle();
    expect(mockPush).toHaveBeenCalledTimes(1);
    await act(async () => onState('background'));
    expect(mockModule.takeShare).toHaveBeenCalledTimes(2);
    await act(async () => onState('active'));
    expect(mockModule.takeShare).toHaveBeenCalledTimes(3);
    await unmountAll();
    expect([stop.mock.calls.length, removeState.mock.calls.length]).toEqual([1, 1]);
  });

  it.each([
    [
      'the screens are not there',
      () => {
        mockNavigationKey = undefined;
      },
    ],
    [
      'the paired computer is not read',
      () => {
        mockConnection.loaded = false;
      },
    ],
    [
      'the build has no module',
      () => {
        mockModule.sharingAvailable = false;
      },
    ],
  ])('waits while %s', async (_name, arrange) => {
    arrange();
    await show(<ShareReceiver />);
    expect(mockModule.takeShare).not.toHaveBeenCalled();
  });

  it('is not kept without a paired computer', async () => {
    mockConnection.desktop = null;
    mockModule.takeShare.mockResolvedValueOnce(text);
    await show(<ShareReceiver />);
    expect(Alert.alert).toHaveBeenCalledWith('No computer yet', expect.any(String));
    expect(useSharedContent.getState().content).toBeNull();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it.each([
    [new Error('The image is larger than 32 MB'), 'The image is larger than 32 MB'],
    ['odd', 'odd'],
  ])('says what is wrong with it: %s', async (failure, message) => {
    mockModule.takeShare.mockRejectedValueOnce(failure);
    await show(<ShareReceiver />);
    expect(Alert.alert).toHaveBeenCalledWith('Could not take what was shared', message);
    expect(mockPush).not.toHaveBeenCalled();
  });
});

describe('the share of a New session screen', () => {
  const put = (content: SharedContent | null) => useSharedContent.getState().put(content);

  it('is its own copy, and only the one it was opened for', async () => {
    put({ ...text, id: 'a' });
    const mine = await hook(() => useSharedForScreen('a'));
    const other = await hook(() => useSharedForScreen('b'));
    const none = await hook(() => useSharedForScreen(undefined));
    put({ kind: 'text', text: 'later', id: 'c' });
    await mine.again();
    expect([mine.current.text, other.current.text, none.current.text]).toEqual([text.text, '', '']);
    await expect(mine.current.upload()).resolves.toBeNull();
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it('uploads the image only when asked, into a folder of its own', async () => {
    put({ ...image, text: 'What is this?', id: 'a' });
    const mine = await hook(() => useSharedForScreen('a'));
    expect(mine.current.text).toBe('What is this?');
    expect(mockPrepare).not.toHaveBeenCalled();
    await expect(mine.current.upload()).resolves.toBe('/computer/attachments/shared-uuid-1/photo.jpg');
    expect(mockUpload).toHaveBeenCalledWith('shared-uuid-1', { uri: `${image.uri}.jpg`, name: 'photo.jpg' });
    mine.current.done();
    expect(useSharedContent.getState().content).toBeNull();
  });

  it('leaves a removed image out of the upload', async () => {
    put({ ...image, id: 'a' });
    const mine = await hook(() => useSharedForScreen('a'));
    await act(async () => mine.current.removeImage());
    expect(mine.current.image).toBeNull();
    await expect(mine.current.upload()).resolves.toBeNull();
    expect(mockUpload).not.toHaveBeenCalled();
  });
});

describe('the first message with a share', () => {
  it('is what was written, then where the image is on the computer', () => {
    expect(firstMessage('  look at this \n', '/computer/photo.jpg')).toBe('look at this\n\n/computer/photo.jpg');
    expect(firstMessage('   ', '/computer/photo.jpg')).toBe('/computer/photo.jpg');
    expect(firstMessage('hello', null)).toBe('hello');
    expect(firstMessage('', null)).toBe('');
  });
});

describe('the shared image on screen', () => {
  it('says it goes only with Start, and can be left out', async () => {
    const onRemove = jest.fn();
    const renderer = await show(<SharedImage uri={image.uri} onRemove={onRemove} />);
    expect(textsOf(renderer)).toContain('Sent to the computer when you tap Start, and named in the first message.');
    await pressLabel(renderer, 'Remove the shared image');
    expect(onRemove).toHaveBeenCalled();
  });
});
