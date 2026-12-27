// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How each system is looked at (src/main/screen/system-eyes.ts): the windows in
// points of the screen, a picture of one, and of a display without Axiboard.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { fakeImage, fakeScreenElectron } = require('../testing/fake-screen-electron');

const { eyesFor } = require(srcPaths.file('src/main/screen/system-eyes'));
const { MAX_IMAGE_BYTES } = require(srcPaths.file('tool-image'));

const X11 = { platform: 'linux', arch: 'x64', env: { XDG_SESSION_TYPE: 'x11' } };
const WINDOWS = { platform: 'win32', arch: 'x64', env: {} };
const FIREFOX = { id: '7', app: 'Firefox', title: 'News', pid: 40, area: { x: 100, y: 50, width: 800, height: 600 } };
const OURS = { id: '8', app: 'Axiboard', title: 'Axiboard', pid: process.pid, area: { x: 2, y: 0, width: 2, height: 2 } };

function world({ system = X11, raw = [FIREFOX], ...screen } = {}) {
  const fake = fakeScreenElectron(screen);
  const order = [];
  const eyes = eyesFor({
    ...system,
    electron: fake.electron,
    lister: { list: () => Promise.resolve(raw) },
    aside: async (look) => {
      order.push('aside');
      const seen = await look();
      order.push('back');
      return seen;
    },
  });
  return { ...fake, eyes, order };
}

test('only X11, and Windows on x64, tell which windows there are', () => {
  const seesOn = (system) => world({ system }).eyes.sees;
  assert.equal(seesOn(X11), 'windows');
  assert.equal(seesOn(WINDOWS), 'windows');
  assert.equal(seesOn({ ...X11, env: {} }), 'windows');
  assert.equal(seesOn({ ...X11, env: { XDG_SESSION_TYPE: 'wayland' } }), 'user-picks');
  assert.equal(seesOn({ ...X11, env: { WAYLAND_DISPLAY: 'wayland-0' } }), 'user-picks');
  assert.equal(seesOn({ ...WINDOWS, arch: 'arm64' }), 'nothing');
  assert.equal(seesOn({ platform: 'darwin', arch: 'arm64', env: {} }), 'nothing');
});

test('where nothing can be seen, nothing is', async () => {
  const { eyes, asked } = world({ system: { platform: 'darwin', arch: 'arm64', env: {} } });
  assert.deepEqual([await eyes.windows(), await eyes.windowAt({ x: 1, y: 1 }), await eyes.lookAt(FIREFOX), await eyes.lookAtDisplay(), await eyes.lookAtPicked()], [[], null, null, null, null]);
  assert.deepEqual(asked, []);
});

test('the windows are in points, where the screen has a scale', async () => {
  const { eyes } = world({ displays: [{ id: 1, bounds: { x: 0, y: 0, width: 1600, height: 1000 }, scaleFactor: 2 }] });
  assert.deepEqual(await eyes.windows(), [{ id: '7', app: 'Firefox', title: 'News', area: { x: 50, y: 25, width: 400, height: 300 }, isOurs: false }]);
});

test('what tells that a window runs commands comes with it, its class on Windows and what its program is for on Linux, and whether the user works in it', async () => {
  const told = async (raw) => (await world({ raw: [{ ...FIREFOX, ...raw }] }).eyes.windows())[0];
  assert.equal((await told({ kind: 'ConsoleWindowClass' })).kind, 'ConsoleWindowClass');
  assert.deepEqual((await told({ categories: ['TerminalEmulator'] })).categories, ['TerminalEmulator']);
  assert.equal((await told({ isActive: true })).isActive, true);
});

test('a window of Axiboard is known by its process, and one of another Axiboard by its name', async () => {
  const { eyes } = world({
    raw: [
      { ...OURS, app: 'electron' },
      { ...OURS, app: 'axiboard-test', pid: 1 },
      { ...OURS, app: 'Firefox', pid: null },
    ],
  });
  assert.deepEqual(
    (await eyes.windows()).map(({ isOurs }) => isOurs),
    [true, true, false],
  );
});

test('what is under a point is the window in front there', async () => {
  const { eyes } = world({ raw: [FIREFOX, { ...FIREFOX, id: '9', area: { x: 0, y: 0, width: 1000, height: 1000 } }] });
  assert.equal((await eyes.windowAt({ x: 100, y: 50 })).id, '7');
  assert.equal((await eyes.windowAt({ x: 99, y: 50 })).id, '9');
  assert.equal(await eyes.windowAt({ x: 1000, y: 5 }), null);
});

test('a picture of a window is of that one, in all its pixels', async () => {
  const thumbnail = fakeImage({ width: 800, height: 600 });
  const { eyes, asked } = world({
    displays: [{ id: 1, bounds: { x: 0, y: 0, width: 1600, height: 1000 }, scaleFactor: 2 }],
    sources: [
      { id: 'window:70:0', thumbnail: fakeImage({ width: 1, height: 1 }) },
      { id: 'window:7:0', thumbnail },
    ],
  });
  const [window] = await eyes.windows();
  const picture = await eyes.lookAt(window);
  assert.deepEqual(asked, [{ types: ['window'], thumbnailSize: { width: 800, height: 600 }, fetchWindowIcons: false }]);
  assert.deepEqual(picture.size, { width: 800, height: 600 });
  assert.equal(picture.encode({ x: 1, y: 2, width: 30, height: 40 }, { width: 15, height: 20 })[0], 1);
  assert.deepEqual(thumbnail.done, [
    ['crop', { x: 1, y: 2, width: 30, height: 40 }],
    ['resize', { width: 15, height: 20, quality: 'best' }],
  ]);
});

test('to be compared, a part of a picture is just its pixels: nothing is resized or encoded', async () => {
  const thumbnail = fakeImage({ width: 800, height: 600 });
  const { eyes } = world({ sources: [{ id: 'window:7:0', thumbnail }] });
  const picture = await eyes.lookAt((await eyes.windows())[0]);
  assert.equal(picture.pixels({ x: 1, y: 2, width: 30, height: 40 }), thumbnail.toBitmap());
  assert.deepEqual(thumbnail.done, [['crop', { x: 1, y: 2, width: 30, height: 40 }]]);
});

test('an image too heavy as a PNG is a JPEG', async () => {
  const heavy = fakeImage({ width: 800, height: 600 }, undefined, MAX_IMAGE_BYTES + 1);
  const { eyes } = world({ sources: [{ id: 'window:7:0', thumbnail: heavy }] });
  const picture = await eyes.lookAt((await eyes.windows())[0]);
  assert.equal(picture.encode({ x: 0, y: 0, width: 800, height: 600 }, { width: 800, height: 600 })[0], 2);
});

test('there is no picture of a window that is gone, is empty or cannot be captured', async () => {
  const gone = world({ sources: [] });
  assert.equal(await gone.eyes.lookAt((await gone.eyes.windows())[0]), null);
  gone.state.sources = [{ id: 'window:7:0', thumbnail: fakeImage({ width: 0, height: 0 }) }];
  assert.equal(await gone.eyes.lookAt((await gone.eyes.windows())[0]), null);
  gone.state.isBroken = true;
  assert.equal(await gone.eyes.lookAt((await gone.eyes.windows())[0]), null);
});

const TINY = [{ id: 1, bounds: { x: 0, y: 0, width: 4, height: 2 }, scaleFactor: 1 }];
/** The pixels of a 4 by 2 image that are black, as a drawing. */
const drawn = (pixels) => [0, 1].map((y) => [0, 1, 2, 3].map((x) => (pixels.readUInt32BE((y * 4 + x) * 4) === 0x000000ff ? '#' : '.')).join('')).join('/');

test("on X11 a display is seen without the drawings, and Axiboard's windows are painted over where they show", async () => {
  const front = { ...FIREFOX, area: { x: 3, y: 1, width: 9, height: 9 } };
  const { eyes, order, asked } = world({ displays: TINY, raw: [front, OURS], sources: [{ id: 'screen:1:0', display_id: '1', thumbnail: fakeImage({ width: 4, height: 2 }) }] });
  const { picture, area } = await eyes.lookAtDisplay();
  assert.deepEqual(area, { x: 0, y: 0, width: 4, height: 2 });
  assert.deepEqual(order, ['aside', 'back']);
  assert.deepEqual(asked[0].types, ['screen']);
  let pixels;
  // The picture's own pixels are read through the image it was made from.
  eyes.deps.electron.nativeImage.createFromBitmap = (made, size) => {
    pixels = made;
    return fakeImage(size, made);
  };
  await eyes.lookAtDisplay();
  assert.equal(drawn(pixels), '..##/..#.');
  assert.deepEqual(picture.size, { width: 4, height: 2 });
});

test('of many displays it is the one the user is at, or none when the system does not say which is which', async () => {
  const displays = [
    { id: 1, bounds: { x: 0, y: 0, width: 4, height: 2 }, scaleFactor: 1 },
    { id: 2, bounds: { x: 4, y: 0, width: 8, height: 4 }, scaleFactor: 1 },
  ];
  const sources = [
    { id: 'screen:0:0', display_id: '1', thumbnail: fakeImage({ width: 4, height: 2 }) },
    { id: 'screen:1:0', display_id: '2', thumbnail: fakeImage({ width: 8, height: 4 }) },
  ];
  const at = world({ displays, sources, cursor: { x: 6, y: 1 }, raw: [] });
  const seen = await at.eyes.lookAtDisplay();
  assert.deepEqual([seen.area, seen.picture.size], [displays[1].bounds, { width: 8, height: 4 }]);
  at.state.sources = sources.map((source) => ({ ...source, display_id: '' }));
  assert.equal(await at.eyes.lookAtDisplay(), null);
  // With one display there is nothing to mistake it for.
  const alone = world({ displays: TINY, sources: [{ id: 'screen:0:0', display_id: '', thumbnail: fakeImage({ width: 4, height: 2 }) }], raw: [] });
  assert.ok(await alone.eyes.lookAtDisplay());
});

test('on Windows the windows of Axiboard keep out of the picture by themselves, and only for its time', async () => {
  const said = [];
  const windowOf = (name, { isProtected = false, isDestroyed = false } = {}) => ({
    isDestroyed: () => isDestroyed,
    isContentProtected: () => isProtected,
    setContentProtection: (on) => {
      said.push(`${name} ${on}`);
    },
  });
  const { eyes, state, order } = world({ system: WINDOWS, displays: TINY, raw: [OURS], sources: [{ id: 'screen:1:0', display_id: '1', thumbnail: fakeImage({ width: 4, height: 2 }) }] });
  state.windows = [windowOf('main'), windowOf('drawing', { isProtected: true }), windowOf('closed', { isDestroyed: true })];
  const { getSources } = eyes.deps.electron.desktopCapturer;
  eyes.deps.electron.desktopCapturer.getSources = (options) => {
    said.push('look');
    return getSources(options);
  };
  const { picture } = await eyes.lookAtDisplay();
  assert.deepEqual(said, ['main true', 'look', 'main false']);
  assert.deepEqual(order, []);
  // Nothing to paint over.
  assert.equal(drawn(picture.image.toBitmap()), '..../....');
});

test('two who look at once do it one after the other: the first to end would uncover Axiboard for the second', async () => {
  let isProtected = false;
  const { eyes, state } = world({ system: WINDOWS, displays: TINY, raw: [], sources: [{ id: 'screen:1:0', display_id: '1', thumbnail: fakeImage({ width: 4, height: 2 }) }] });
  state.windows = [
    {
      isDestroyed: () => false,
      isContentProtected: () => isProtected,
      setContentProtection: (on) => {
        isProtected = on;
      },
    },
  ];
  const during = [];
  const { getSources } = eyes.deps.electron.desktopCapturer;
  let pause = 0;
  eyes.deps.electron.desktopCapturer.getSources = async (options) => {
    // The second takes longer than the first.
    pause += 20;
    await new Promise((resolve) => {
      setTimeout(resolve, pause);
    });
    during.push(isProtected);
    return getSources(options);
  };
  assert.equal((await Promise.all([eyes.lookAtDisplay(), eyes.lookAtDisplay()])).every(Boolean), true);
  assert.deepEqual([during, isProtected], [[true, true], false]);
});

test("on Wayland the user picks, in the system's dialog, and what they picked is all there is", async () => {
  const { eyes, state, asked } = world({ system: { ...X11, env: { XDG_SESSION_TYPE: 'wayland' } }, sources: [{ id: 'screen:9:0', thumbnail: fakeImage({ width: 1600, height: 1000 }) }] });
  assert.deepEqual((await eyes.lookAtPicked()).size, { width: 1600, height: 1000 });
  assert.deepEqual(asked, [{ types: ['screen', 'window'], thumbnailSize: { width: 1600, height: 1000 }, fetchWindowIcons: false }]);
  assert.deepEqual([await eyes.windows(), await eyes.lookAt(FIREFOX), await eyes.lookAtDisplay()], [[], null, null]);
  state.isBroken = true;
  assert.equal(await eyes.lookAtPicked(), null);
});
