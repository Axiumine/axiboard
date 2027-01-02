// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { ComputerDraft } from '@/files/testing/computer-drafts';
import { makeDisk } from '@/files/testing/disk';
import { dropCopy, readCopy, writeCopy } from '../device-copy';
import { DraftKeeper, KEEP_DELAY_MS, KEEP_MAX_WAIT_MS } from '../keeper';
import { draftKey, draftPlace } from '../place';

const mockDisk = makeDisk();
jest.mock('expo-file-system', () => ({
  get File() {
    return mockDisk.module.File;
  },
  get Directory() {
    return mockDisk.module.Directory;
  },
  get Paths() {
    return mockDisk.module.Paths;
  },
}));

const source = { kind: 'project' as const, root: '/shop', path: 'src/cart.ts' };
const key = draftKey(source, 'pc');
let computer: ComputerDraft;
let online: boolean;

/** An editor of the file with `text` in it. */
function open() {
  const heard = { other: jest.fn(), gone: jest.fn(), follow: jest.fn(), kept: jest.fn() };
  const editor = { text: 'one' };
  const keeper = new DraftKeeper({
    key,
    place: draftPlace(source),
    link: () => (online ? computer.link : null),
  });
  keeper.serve({
    getText: async () => editor.text,
    onOther: heard.other,
    onGone: heard.gone,
    onFollow: heard.follow,
    onKept: heard.kept,
  });
  const type = (text: string) => {
    editor.text = text;
    keeper.edited();
    return keeper.keep();
  };
  return { keeper, editor, heard, type };
}

beforeEach(() => {
  mockDisk.files.clear();
  mockDisk.state.isFull = false;
  computer = new ComputerDraft();
  online = true;
});
afterEach(() => {
  jest.useRealTimers();
});

describe('the unsaved text of an open file', () => {
  it('is in the computer’s draft, and then no longer on the device', async () => {
    const { keeper, type } = open();
    expect(await keeper.restore('one')).toBeNull();
    await type('two');
    expect(computer.draft).toMatchObject({ content: 'two', base: 'one' });
    expect(readCopy(key)).toBeNull();
    await type('three');
    expect(computer.draft?.content).toBe('three');
    expect(await open().keeper.restore('one')).toMatchObject({ content: 'three', base: 'one', other: null });
  });

  it('stays on the device while the computer is away, and goes to it when it is back', async () => {
    const { keeper, type } = open();
    await keeper.restore('one');
    await type('two');
    online = false;
    await type('typed on the train');
    expect(computer.draft?.content).toBe('two');
    // The app ended, and opens again still with no computer, then with it.
    expect(await open().keeper.restore('one')).toMatchObject({ content: 'typed on the train' });
    online = true;
    const again = open();
    expect(await again.keeper.restore('one')).toMatchObject({ content: 'typed on the train', other: null });
    await again.keeper.hear();
    expect(computer.draft?.content).toBe('typed on the train');
    expect(readCopy(key)).toBeNull();
  });

  it('is not sent over what was typed on the computer meanwhile: the user chooses', async () => {
    const first = open();
    await first.keeper.restore('one');
    online = false;
    await first.type('mine');
    computer.type('theirs', 'one');
    online = true;
    await first.keeper.hear();
    expect(first.heard.other).toHaveBeenCalledWith(expect.objectContaining({ content: 'theirs' }));
    // Typed on before choosing, and the app ended: both are still there.
    await first.type('mine, and more');
    expect(computer.draft?.content).toBe('theirs');
    expect(await open().keeper.restore('one')).toMatchObject({ content: 'mine, and more', other: { content: 'theirs' } });
    await first.keeper.settle(null);
    expect(computer.draft?.content).toBe('mine, and more');
  });

  it('takes the other text when it is chosen', async () => {
    const { keeper, heard, type } = open();
    await keeper.restore('one');
    computer.type('theirs', 'one');
    await type('mine');
    await keeper.settle(heard.other.mock.lastCall![0] as never);
    expect(keeper.latest).toBe('theirs');
    expect(readCopy(key)).toBeNull();
    await type('theirs, and more');
    expect(computer.draft?.content).toBe('theirs, and more');
  });

  it('never drops the other text with its own', async () => {
    const { keeper, type } = open();
    await keeper.restore('one');
    computer.type('theirs', 'one');
    await type('mine');
    await type('one');
    expect(computer.draft?.content).toBe('theirs');
    await type('mine');
    await keeper.drop();
    expect(computer.draft?.content).toBe('theirs');
  });

  it('goes when it is the file’s text again, or is given up', async () => {
    const { keeper, type } = open();
    await keeper.restore('one\r\n');
    await type('two');
    await type('one\n');
    expect(computer.draft).toBeNull();
    await type('two');
    await keeper.drop();
    expect(computer.draft).toBeNull();
    expect(keeper.latest).toBeNull();
  });

  it('given up with no computer does not come back, and a newer one does', async () => {
    const { keeper, type } = open();
    await keeper.restore('one');
    await type('two');
    online = false;
    await keeper.drop();
    online = true;
    expect(await open().keeper.restore('one')).toBeNull();
    expect(computer.draft).toBeNull();
    online = false;
    const second = open();
    online = true;
    await second.keeper.restore('one');
    await second.type('three');
    online = false;
    await second.keeper.drop();
    computer.type('typed after', 'one');
    online = true;
    expect(await open().keeper.restore('one')).toMatchObject({ content: 'typed after' });
  });

  it('follows the other editors while nothing else is typed here', async () => {
    const { keeper, heard, type } = open();
    await keeper.restore('one');
    computer.type('typed there', 'one');
    await keeper.hear('another file');
    expect(heard.follow).not.toHaveBeenCalled();
    await keeper.hear('id');
    expect(heard.follow).toHaveBeenCalledWith(expect.objectContaining({ content: 'typed there' }));
    await type('typed there, and here');
    expect(heard.other).not.toHaveBeenCalled();
    computer.draft = null;
    await keeper.hear('id');
    expect(heard.gone).toHaveBeenCalledTimes(1);
  });

  it('is the only one again when the other was saved meanwhile', async () => {
    const { keeper, heard, type } = open();
    await keeper.restore('one');
    await type('two');
    computer.draft = null;
    await type('three');
    expect(computer.draft).toMatchObject({ content: 'three' });
    expect(heard.other).not.toHaveBeenCalled();
  });

  it('says when it is kept nowhere, and when it is again', async () => {
    const { keeper, heard, type } = open();
    await keeper.restore('one');
    online = false;
    mockDisk.state.isFull = true;
    await type('two');
    expect(heard.kept).toHaveBeenLastCalledWith('no room on this device');
    online = true;
    await type('three');
    expect(heard.kept).toHaveBeenLastCalledWith(null);
  });

  it('is kept a moment after the typing stops, and while it goes on', async () => {
    jest.useFakeTimers();
    const { keeper, editor } = open();
    await keeper.restore('one');
    editor.text = 'two';
    keeper.edited();
    await jest.advanceTimersByTimeAsync(KEEP_DELAY_MS - 1);
    expect(computer.draft).toBeNull();
    await jest.advanceTimersByTimeAsync(1);
    expect(computer.draft).toMatchObject({ content: 'two' });
    for (let waited = 0; waited <= KEEP_MAX_WAIT_MS; waited += 100) {
      editor.text += '.';
      keeper.edited();
      await jest.advanceTimersByTimeAsync(100);
    }
    expect(computer.calls.filter((call) => call === 'save').length).toBe(2);
    keeper.stop();
  });

  it('stays as it was kept when the editor is gone', async () => {
    const { keeper, editor } = open();
    await keeper.restore('one');
    Object.defineProperty(editor, 'text', {
      get: () => {
        throw new Error('closed');
      },
    });
    keeper.edited();
    await keeper.keep();
    expect(computer.draft).toBeNull();
  });
});

describe('the copy of this device', () => {
  it('is read back only as the file it is of, and a broken one is none', async () => {
    expect(readCopy(key)).toBeNull();
    const copy = { key, content: 'two', base: 'one', seen: 's1' };
    expect(await writeCopy(copy)).toBe(true);
    expect(readCopy(key)).toEqual(copy);
    const [name] = [...mockDisk.files.keys()];
    for (const text of ['{"key":', 'null', JSON.stringify({ ...copy, key: 'another' }), JSON.stringify({ key })]) {
      mockDisk.files.set(name, text);
      expect(readCopy(key)).toBeNull();
    }
    mockDisk.files.set(name, JSON.stringify({ key, base: 'one' }));
    expect(readCopy(key)).toEqual({ key, content: null, base: 'one', seen: null });
    dropCopy(key);
    dropCopy(key);
    expect(mockDisk.files.size).toBe(0);
  });

  it('is of a file by its path, however it was opened', () => {
    expect(draftKey({ kind: 'listed', filePath: '/shop/src/cart.ts' }, 'pc')).toBe(key);
    expect(draftKey({ kind: 'local', uri: 'content://a/1' }, 'pc')).toBe('local|content://a/1');
    expect(draftPlace({ kind: 'listed', filePath: '/a.md' })).toEqual({ listed: '/a.md' });
    expect(draftPlace({ kind: 'local', uri: 'content://a/1' })).toBeNull();
  });
});
