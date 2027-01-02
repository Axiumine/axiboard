/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { APP_URL, bundleFile, isBundled, linkAmong, PAGE_POLICY, PARTS_POLICY, pathOfLink, withBridge } from '../addresses';
import { createFiles } from '../files';
import { replaceFile } from '../replace-file';
import { createSockets, isRemoteAccessUrl } from '../sockets';
import { createVault } from '../vault';
import { guardWebview, isBrowserUrl, WEB_PARTITION, webPageMayLoad } from '../web-pages';
import { placeBeside, readWindowState, usableBounds, writeWindowState } from '../window-state';
import { clampZoom, zoomFactor } from '../zoom';

// Axiboard Remote's Electron side, the parts that decide: what the page may touch, open and reach.

let dir: string;
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-remote-')));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('files', () => {
  const make = () => createFiles({ document: path.join(dir, 'document'), cache: path.join(dir, 'cache') });

  it('are written, read in pieces and renamed inside a root', async () => {
    const files = make();
    const ref = { root: 'cache', path: 'downloads/report.txt' };
    files.makeFolder({ root: 'cache', path: 'downloads' });
    await files.write(ref, { text: 'hello ' }, false);
    await files.write(ref, { base64: Buffer.from('world').toString('base64') }, true);
    expect(files.size(ref)).toBe(11);
    expect(Buffer.from(await files.read(ref, 6, 100)).toString()).toBe('world');
    files.rename(ref, 'done.txt');
    expect(files.list({ root: 'cache', path: 'downloads' })).toEqual([{ name: 'done.txt', folder: false }]);
  });

  it('are out of reach outside a root: by name, by dots, by link', () => {
    const files = make();
    fs.writeFileSync(path.join(dir, 'secret'), 'x');
    fs.symlinkSync(dir, path.join(dir, 'cache', 'out'));
    for (const ref of [
      { root: 'home', path: 'x' },
      { root: 'cache', path: '../secret' },
      { root: 'cache', path: path.join(dir, 'secret') },
      { root: 'cache', path: 'out/secret' },
      { root: 'cache', path: 'a\0b' },
      { root: 'constructor', path: '' },
    ])
      expect(() => files.readText(ref)).toThrow();
    expect(() => files.rename({ root: 'cache', path: 'a' }, '../b')).toThrow('Not a file name');
  });

  it('may have a name that starts with dots', () => {
    const files = make();
    files.writeText({ root: 'cache', path: '..notes' }, 'x');
    expect(files.readText({ root: 'cache', path: '..notes' })).toBe('x');
    expect(() => files.exists({ root: 'cache', path: '..' })).toThrow('Outside the folder');
  });

  it('are replaced again when another program holds them for a moment, as on Windows', () => {
    const held = (code: string, times: number) =>
      jest.fn(() => {
        if (times-- > 0) throw Object.assign(new Error(code), { code });
      });
    const wait = jest.fn();
    const twice = held('EPERM', 2);
    replaceFile('a', 'b', { rename: twice, wait });
    expect(twice).toHaveBeenCalledTimes(3);
    expect(wait).toHaveBeenCalledTimes(2);
    const missing = held('ENOENT', 1);
    expect(() => replaceFile('a', 'b', { rename: missing, wait })).toThrow('ENOENT');
    expect(missing).toHaveBeenCalledTimes(1);
    expect(() => replaceFile('a', 'b', { rename: held('EBUSY', 99), wait })).toThrow('EBUSY');
  });

  it('of the user are never deleted or replaced', async () => {
    const files = make();
    const picked = path.join(dir, 'picked');
    fs.mkdirSync(picked);
    fs.writeFileSync(path.join(picked, 'mine.txt'), 'mine');
    const root = files.grant(picked);
    expect(files.grant(picked)).toBe(root);
    expect(() => files.remove({ root, path: 'mine.txt' })).toThrow();
    await files.write({ root: 'cache', path: 'new.txt' }, { text: 'new' }, false);
    await expect(files.copy({ root: 'cache', path: 'new.txt' }, { root, path: 'mine.txt' })).rejects.toThrow();
    expect(fs.readFileSync(path.join(picked, 'mine.txt'), 'utf8')).toBe('mine');
  });

  it('left in the cache by a run before go as the app starts', () => {
    make().writeText({ root: 'cache', path: 'left' }, 'x');
    expect(make().exists({ root: 'cache', path: 'left' })).toBe(false);
  });
});

describe('the vault', () => {
  // "Sealing" is hex; a value sealed another way ("old:") is read, and asked to be sealed again.
  const cipher = {
    seal: async (text: string) => Buffer.from(text).toString('hex'),
    open: async (stored: string) => (stored.startsWith('old:') ? { plain: stored.slice(4), reseal: true } : { plain: Buffer.from(stored, 'hex').toString(), reseal: false }),
  };
  const warn = jest.fn();
  beforeEach(() => {
    warn.mockClear();
  });
  const turns = () => new Promise((resolve) => setImmediate(resolve));

  it('keeps secrets encrypted, from one run to the next', async () => {
    const file = path.join(dir, 'computers.json');
    const vault = createVault({ file, cipher, warn });
    expect(await vault.get('desktop.1')).toBeNull();
    // Together: neither is lost to the other's write.
    await Promise.all([vault.set('desktop.1', 'secret key'), vault.set('desktops', '["1"]')]);
    expect(fs.readFileSync(file, 'utf8')).not.toContain('secret key');
    expect(await createVault({ file, cipher, warn }).get('desktop.1')).toBe('secret key');
    await vault.remove('desktop.1');
    expect(await vault.get('desktop.1')).toBeNull();
    expect(await vault.get('desktops')).toBe('["1"]');
  });

  it('says when its file is damaged instead of starting an empty one over it', async () => {
    const file = path.join(dir, 'computers.json');
    fs.writeFileSync(file, '{"desktop');
    await expect(createVault({ file, cipher, warn }).set('a', 'b')).rejects.toThrow();
    expect(fs.readFileSync(file, 'utf8')).toBe('{"desktop');
  });

  it('reads a key sealed another way, answers at once and seals it again in the mode of the build', async () => {
    const file = path.join(dir, 'computers.json');
    fs.writeFileSync(file, JSON.stringify({ 'desktop.1': 'old:secret key', other: 'old:other key' }));
    const vault = createVault({ file, cipher, warn });
    expect(await vault.get('desktop.1')).toBe('secret key');
    await turns();
    await turns();
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ 'desktop.1': Buffer.from('secret key').toString('hex'), other: 'old:other key' });
    expect(await vault.get('desktop.1')).toBe('secret key');
    expect(warn).not.toHaveBeenCalled();
  });

  it('does not wait for the keychain to seal a key again, and leaves a key that was replaced meanwhile', async () => {
    const file = path.join(dir, 'computers.json');
    fs.writeFileSync(file, JSON.stringify({ 'desktop.1': 'old:first' }));
    let answer: () => void = () => {};
    const waiting = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const slow = {
      ...cipher,
      seal: jest.fn(async (text: string) => {
        await waiting;
        return `sealed:${text}`;
      }),
    };
    const vault = createVault({ file, cipher: slow, warn });
    expect(await vault.get('desktop.1')).toBe('first');
    // The keychain is still asking: the vault goes on, and the key is replaced.
    fs.writeFileSync(file, JSON.stringify({ 'desktop.1': 'old:second' }));
    answer();
    await turns();
    await turns();
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ 'desktop.1': 'old:second' });
  });

  it('leaves a key as it was, and says so, when it cannot be read or sealed again', async () => {
    const file = path.join(dir, 'computers.json');
    fs.writeFileSync(file, JSON.stringify({ 'desktop.1': 'old:first' }));
    const refusing = createVault({
      file,
      cipher: {
        ...cipher,
        open: async () => {
          throw new Error('The keychain refused.');
        },
      },
      warn,
    });
    await expect(refusing.get('desktop.1')).rejects.toThrow('The keychain refused.');
    expect(fs.readFileSync(file, 'utf8')).toBe(JSON.stringify({ 'desktop.1': 'old:first' }));
    const failing = createVault({
      file,
      cipher: {
        ...cipher,
        seal: async () => {
          throw new Error('locked');
        },
      },
      warn,
    });
    expect(await failing.get('desktop.1')).toBe('first');
    await turns();
    expect(warn).toHaveBeenCalledWith('A key of a paired computer could not be sealed again: locked');
    expect(fs.readFileSync(file, 'utf8')).toBe(JSON.stringify({ 'desktop.1': 'old:first' }));
  });
});

describe('connections', () => {
  class FakeWs extends EventEmitter {
    static made: FakeWs[] = [];
    readyState = 1;
    binaryType = '';
    send = jest.fn();
    close = jest.fn();
    terminate = jest.fn(() => {
      this.emit('close', 1006, Buffer.alloc(0));
    });
    constructor(
      readonly url: string,
      readonly options: { headers?: Record<string, string> },
    ) {
      super();
      FakeWs.made.push(this);
    }
  }
  beforeEach(() => {
    FakeWs.made = [];
  });
  const make = () => {
    const events: any[] = [];
    return { events, sockets: createSockets({ WebSocket: FakeWs as any, emit: (event) => events.push(event) }) };
  };

  it("go only to a computer's remote access", () => {
    for (const good of ['ws://192.168.1.20:47200/remote?k=abc', 'wss://demo.example.com/remote', 'ws://[fd00::1]:47200/remote']) expect(isRemoteAccessUrl(good)).toBe(true);
    for (const bad of ['http://192.168.1.20/remote', 'ws://192.168.1.20/other', 'ws://a:b@192.168.1.20/remote', 'ws://', 7]) expect(isRemoteAccessUrl(bad)).toBe(false);
    const { events, sockets } = make();
    sockets.open(1, 'ws://192.168.1.20/admin');
    expect(FakeWs.made).toHaveLength(0);
    expect(events.map((e) => e.type)).toEqual(['error', 'close']);
  });

  it('carry their headers, and messages as they are: text or bytes', () => {
    const { events, sockets } = make();
    sockets.open(1, 'wss://demo.example.com/remote', { 'ngrok-skip-browser-warning': '1', 'bad\r\nname': 'x' });
    const [ws] = FakeWs.made;
    expect(ws.options.headers).toEqual({ 'ngrok-skip-browser-warning': '1' });
    ws.emit('open');
    ws.emit('message', Buffer.from('{"t":1}'), false);
    ws.emit('message', Buffer.from([1, 2]), true);
    ws.emit('close', 4004, Buffer.from('Device revoked'));
    expect(events).toEqual([
      { id: 1, type: 'open' },
      { id: 1, type: 'message', data: '{"t":1}' },
      { id: 1, type: 'message', data: new Uint8Array([1, 2]) },
      { id: 1, type: 'close', code: 4004, reason: 'Device revoked' },
    ]);
  });

  it('of a page that went away say nothing to the next, which counts from 1 again', () => {
    const { events, sockets } = make();
    sockets.open(1, 'ws://192.168.1.20:47200/remote');
    const [old] = FakeWs.made;
    sockets.closeAll();
    sockets.open(1, 'ws://192.168.1.20:47200/remote');
    events.length = 0;
    old.emit('close', 1006, Buffer.alloc(0));
    expect(events).toEqual([]);
    sockets.send(1, 'x');
    expect(FakeWs.made[1].send).toHaveBeenCalledWith('x');
  });
});

describe('addresses', () => {
  it("lead to the bundle's files, and the app's routes to its page", () => {
    const root = path.resolve('/bundle');
    const at = (url: string) => bundleFile(root, new URL(url, APP_URL));
    expect(at('/_expo/static/js/web/index.js')).toBe(path.join(root, '_expo/static/js/web/index.js'));
    expect(at('/session/abc')).toBeNull();
    // A route that ends like a file is still a route: only the bundle's folders are its own.
    expect(isBundled(new URL('/_expo/static/gone.js', APP_URL))).toBe(true);
    expect(isBundled(new URL('/project/notes.md', APP_URL))).toBe(false);
    // Dots cannot climb out: what they leave is looked for in the bundle.
    const climbed = at('/..%2f..%2fetc/passwd.txt');
    expect(climbed === null || climbed.startsWith(root + path.sep)).toBe(true);
    expect(at('/%E0%A4%A')).toBeNull();
  });

  it('of a pairing link are read from the system and from the arguments', () => {
    expect(pathOfLink('axiboard://pair?d=YWJj')).toBe('/pair?d=YWJj');
    expect(pathOfLink('axiboard://pair/?d=YWJj')).toBe('/pair?d=YWJj');
    for (const bad of ['axiboard://settings', 'https://pair?d=YWJj', 'axiboard://pair?d=<x>', null]) expect(pathOfLink(bad)).toBeNull();
    expect(linkAmong(['app.exe', '--flag', 'axiboard://pair?d=YWJj'])).toBe('/pair?d=YWJj');
    expect(linkAmong(['app.exe'])).toBeNull();
  });

  it("only of the web open in the browser, and only GitHub's session in a <webview>", () => {
    for (const good of ['https://example.com', 'http://example.com', 'mailto:a@example.com']) expect(isBrowserUrl(good)).toBe(true);
    for (const bad of ['file:///etc/passwd', 'javascript:alert(1)', 'ms-msdt:/id', 'smb://server/share', '']) expect(isBrowserUrl(bad)).toBe(false);
    const preferences: Record<string, unknown> = { preload: '/x.js', nodeIntegration: true };
    expect(guardWebview(preferences, { partition: WEB_PARTITION, src: 'https://github.com/a/b' })).toBe(true);
    expect(preferences).toMatchObject({ nodeIntegration: false, sandbox: true, contextIsolation: true });
    expect(preferences).not.toHaveProperty('preload');
    expect(guardWebview({}, { partition: WEB_PARTITION, src: 'http://github.com' })).toBe(false);
    expect(guardWebview({}, { partition: '', src: 'https://github.com' })).toBe(false);
    for (const good of ['https://github.com/a', 'wss://alive.github.com/x', 'data:text/plain,x', 'blob:https://github.com/1']) expect(webPageMayLoad(good)).toBe(true);
    for (const bad of ['file:///etc/passwd', 'http://192.168.1.1/', 'axiboard-app://app/', 'ftp://x', 'nonsense']) expect(webPageMayLoad(bad)).toBe(false);
  });
});

describe("the terminal's and the editor's page", () => {
  it('gets its bridge before its own scripts', () => {
    const page = withBridge('<!doctype html><html><head><script>own()</script></head><body></body></html>');
    expect(page.indexOf('ReactNativeWebView')).toBeGreaterThan(page.indexOf('<head>'));
    expect(page.indexOf('ReactNativeWebView')).toBeLessThan(page.indexOf('own()'));
  });
});

describe('the policy of the page of the Lens', () => {
  it('adds the scripts and workers the page makes itself, and no way out', () => {
    const rules = (policy: string) => policy.split('; ');
    expect(rules(PARTS_POLICY).filter((rule) => !rules(PAGE_POLICY).includes(rule))).toEqual(["script-src 'unsafe-inline' 'unsafe-eval' blob:", 'font-src data: blob:', 'worker-src blob:']);
    expect(PARTS_POLICY).toContain("default-src 'none'");
    expect(PARTS_POLICY).not.toMatch(/connect-src|https?:/);
  });
});

describe('the window', () => {
  const screen = { x: 0, y: 0, width: 1440, height: 900 };
  it('opens where it was, unless that screen is gone', () => {
    const bounds = { x: 100, y: 80, width: 1000, height: 700 };
    expect(usableBounds(bounds, [screen])).toEqual(bounds);
    expect(usableBounds({ ...bounds, x: 3000 }, [screen])).toBeNull();
    expect(usableBounds({ ...bounds, y: -400 }, [screen])).toBeNull();
    expect(usableBounds({ ...bounds, width: 100 }, [screen])?.width).toBe(400);
    for (const bad of [null, {}, { ...bounds, x: 'a' }]) expect(usableBounds(bad, [screen])).toBeNull();
  });

  it('of its own opens beside the one it was asked from, at its last size, whole on the screen', () => {
    const from = { x: 100, y: 80, width: 1000, height: 700 };
    expect(placeBeside(undefined, from, screen)).toEqual({ x: 136, y: 116, width: 960, height: 720 });
    expect(placeBeside({ width: 700, height: 600 }, { ...from, x: 1300, y: 800 }, screen)).toEqual({ x: 740, y: 300, width: 700, height: 600 });
    expect(placeBeside({ width: 9000, height: 10 }, from, screen)).toEqual({ x: 0, y: 116, width: 1440, height: 560 });
  });

  it('keeps its place, its zoom and what the app is used with; a damaged file is the first start', () => {
    const file = path.join(dir, 'window.json');
    expect(readWindowState(file)).toEqual({ bounds: null, maximized: false, zoom: 0, pointer: 'mouse', owned: {} });
    const state = { bounds: { x: 1, y: 2, width: 900, height: 700 }, maximized: true, zoom: 2, pointer: 'touch' as const, owned: { stats: { width: 800, height: 600 } } };
    writeWindowState(file, state);
    expect(readWindowState(file)).toEqual(state);
    fs.writeFileSync(file, '{"bounds":null,"maximized":fal');
    expect(readWindowState(file).zoom).toBe(0);
  });

  it('draws smaller for a mouse than for the fingers, and zooms in steps that have an end', () => {
    expect(zoomFactor('mouse', 0)).toBeLessThan(zoomFactor('touch', 0));
    expect(zoomFactor('mouse', 1)).toBeCloseTo(zoomFactor('mouse', 0) * 1.1, 2);
    expect([clampZoom(99), clampZoom(-99), clampZoom('x'), clampZoom(NaN)]).toEqual([8, -4, 0, 0]);
  });
});
