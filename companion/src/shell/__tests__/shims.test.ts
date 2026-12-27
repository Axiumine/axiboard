// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import type { FileRef, MessageBox, SocketEvent } from '../contract';

// The stand-ins for a phone's native modules, over a shell of the test's own.

const mockDisk = new Map<string, string>();
const mockKey = ({ root, path }: FileRef) => `${root}:${path}`;
let mockAnswer: number | null = null;
let hear: (event: SocketEvent) => void = () => {};
const mockShell = {
  files: {
    exists: (ref: FileRef) => mockDisk.has(mockKey(ref)),
    size: (ref: FileRef) => (mockDisk.get(mockKey(ref)) ?? '').length,
    list: () => [
      { name: 'a b.txt', folder: false },
      { name: 'sub', folder: true },
    ],
    makeFolder: (ref: FileRef) => {
      mockDisk.set(mockKey(ref), '');
    },
    remove: (ref: FileRef) => {
      mockDisk.delete(mockKey(ref));
    },
    rename: jest.fn(),
    readText: (ref: FileRef) => mockDisk.get(mockKey(ref)) ?? '',
    writeText: (ref: FileRef, text: string) => {
      mockDisk.set(mockKey(ref), text);
    },
    write: jest.fn(async () => {}),
    copy: jest.fn(async (_from: FileRef, _to: FileRef) => {}),
    pickFolder: jest.fn(async () => null as { ref: FileRef; name: string } | null),
    saveAs: jest.fn(async () => true),
  },
  sockets: {
    open: jest.fn((_url: string, _headers?: Record<string, string>) => 5),
    send: jest.fn(),
    close: jest.fn(),
    onEvent: (listener: typeof hear) => {
      hear = listener;
      return () => {};
    },
  },
  ask: jest.fn(async (_box: MessageBox) => mockAnswer),
};
jest.mock('../shell', () => ({
  get shell() {
    return mockShell;
  },
  needShell: () => mockShell,
}));
beforeEach(() => {
  mockDisk.clear();
});

describe('expo-file-system', () => {
  const { Directory, File, Paths } = jest.requireActual<typeof import('../shims/file-system')>('../shims/file-system');

  it('keeps the preferences where the next start reads them', () => {
    const file = new File(Paths.document, 'prefs.json');
    expect(file.exists).toBe(false);
    file.create();
    file.writeSync('{"a":1}');
    expect(new File(Paths.document, 'prefs.json').textSync()).toBe('{"a":1}');
    expect([...mockDisk.keys()]).toContain('document:prefs.json');
  });

  it('names a file with spaces and signs as it is called', () => {
    const file = new File(new Directory(Paths.cache, 'downloads'), 'piano 50% #1.md');
    expect(file.name).toBe('piano 50% #1.md');
    expect(new File(file.uri).name).toBe('piano 50% #1.md');
    file.create();
    expect([...mockDisk.keys()]).toContain('cache:downloads/piano 50% #1.md');
    file.rename('è.md');
    expect(file.name).toBe('è.md');
  });

  it('lists files and folders, and copies into a picked folder under the same name', async () => {
    mockShell.files.pickFolder.mockResolvedValueOnce({ ref: { root: 'picked-2', path: '' }, name: 'Documents' });
    const folder = await Directory.pickDirectoryAsync();
    const [file, sub] = folder.list();
    expect(file).toBeInstanceOf(File);
    expect(sub).toBeInstanceOf(Directory);
    await new File(Paths.cache, 'x.txt').copy(folder);
    expect(mockShell.files.copy).toHaveBeenCalledWith({ root: 'cache', path: 'x.txt' }, { root: 'picked-2', path: 'x.txt' });
  });

  it('rejects when the folder picker is closed, as on a phone', async () => {
    await expect(Directory.pickDirectoryAsync()).rejects.toThrow();
  });
});

describe('Alert', () => {
  const { default: Alert, dismissIndex } = jest.requireActual<typeof import('../shims/alert')>('../shims/alert');
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("runs the button pressed, in the system's message box", async () => {
    const remove = jest.fn();
    mockAnswer = 1;
    Alert.alert('Remove it?', 'For good.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: remove },
    ]);
    expect(mockShell.ask).toHaveBeenCalledWith({ title: 'Remove it?', message: 'For good.', buttons: ['Cancel', 'Remove'], cancel: 0, warning: true });
    await settle();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('runs none when it is dismissed and no button stands for that', async () => {
    const pressed = jest.fn();
    const onDismiss = jest.fn();
    mockAnswer = null;
    Alert.alert(
      'Which?',
      undefined,
      [
        { text: 'A', onPress: pressed },
        { text: 'B', onPress: pressed },
      ],
      { onDismiss },
    );
    await settle();
    expect(pressed).not.toHaveBeenCalled();
    expect(onDismiss).toHaveBeenCalled();
    expect(dismissIndex([{ text: 'A' }, { text: 'B' }])).toBeNull();
    expect(dismissIndex([{ text: 'OK' }])).toBe(0);
  });
});

describe('the connection', () => {
  it('answers as a WebSocket does', () => {
    const { openSocket } = jest.requireActual<typeof import('@/remote/socket.web')>('@/remote/socket.web');
    const socket = openSocket('wss://demo.example.com/remote', { 'ngrok-skip-browser-warning': '1' });
    expect(mockShell.sockets.open).toHaveBeenCalledWith('wss://demo.example.com/remote', { 'ngrok-skip-browser-warning': '1' });
    const heard: unknown[] = [];
    socket.onopen = () => heard.push('open');
    socket.onmessage = ({ data }) => heard.push(data);
    socket.onclose = ({ code, reason }) => heard.push([code, reason]);
    hear({ id: 5, type: 'open' });
    hear({ id: 9, type: 'message', data: 'of another' });
    hear({ id: 5, type: 'message', data: new Uint8Array([1]) });
    socket.close(1000, 'Closed');
    socket.close(1000, 'Closed');
    expect(mockShell.sockets.close).toHaveBeenCalledTimes(1);
    hear({ id: 5, type: 'close', code: 1000, reason: 'Closed' });
    expect(heard).toEqual(['open', new Uint8Array([1]), [1000, 'Closed']]);
  });
});
