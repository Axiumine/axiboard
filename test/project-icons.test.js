// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { crc32, deflateSync } = require('node:zlib');
const { installProjectHelpers } = require('../testing/project-helpers-vm');

const { decodeIcon, decodeKeptIcon, findIcon, iconDataUrl, writeIcon, removeIcons } = require(srcPaths.file('project-icons'));
const { pictureHeader } = require(srcPaths.file('project-icon-header'));
const { createIconRenderer } = require(srcPaths.file('project-icon-render'));
const { PROJECT_ICON_SIZE, iconSourceKind, centerSquare, svgViewBox } = require(srcPaths.file('public/project-icon'));

/** The start of a PNG, as far as the checks read it: signature and IHDR size. */
function pngHeader(width, height, filler = 0) {
  const bytes = Buffer.alloc(33, filler);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes);
  bytes.writeUInt32BE(13, 8);
  bytes.write('IHDR', 12, 'latin1');
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

test('only a PNG of the icon size is taken', () => {
  const good = pngHeader(PROJECT_ICON_SIZE, PROJECT_ICON_SIZE);
  assert.deepEqual(decodeIcon(good.toString('base64')).bytes, good);
  for (const bad of [pngHeader(512, 512).toString('base64'), pngHeader(PROJECT_ICON_SIZE, 100).toString('base64'), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64'), '', undefined, 42, 'A'.repeat(2 * 1024 * 1024)]) {
    assert.match(decodeIcon(bad).error, /icon/, String(bad).slice(0, 40));
  }
});

/** A whole grey PNG of this size. */
function greyPng(width, height) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const ends = Buffer.alloc(8);
    ends.writeUInt32BE(data.length, 0);
    ends.writeUInt32BE(crc32(body), 4);
    return Buffer.concat([ends.subarray(0, 4), body, ends.subarray(4)]);
  };
  const head = pngHeader(width, height).subarray(16, 24);
  const pixels = deflateSync(Buffer.alloc((1 + width) * height));
  return Buffer.concat([pngHeader(1, 1).subarray(0, 8), chunk('IHDR', Buffer.concat([head, Buffer.from([8, 0, 0, 0, 0])])), chunk('IDAT', pixels), chunk('IEND', Buffer.alloc(0))]);
}

/** A JPEG as far as it is read: a segment of the camera's, a table, then the start of frame. */
function jpeg(width, height) {
  const frame = Buffer.from([0xff, 0xc2, 0, 11, 8, 0, 0, 0, 0, 1, 1, 0x11, 0]);
  frame.writeUInt16BE(height, 5);
  frame.writeUInt16BE(width, 7);
  // A restart marker has no length, and an FF may fill before a marker; C4 is a table and no frame.
  const before = [0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xd0, 0xff, 0x01, 0xff, 0xff, 0xc4, 0, 3, 0, 0xff, 0xc8, 0, 2, 0xff, 0xcc, 0, 2];
  return Buffer.concat([Buffer.from(before), frame]);
}

function gif(signature, width, height) {
  const bytes = Buffer.alloc(13);
  bytes.write(signature, 'latin1');
  bytes.writeUInt16LE(width, 6);
  bytes.writeUInt16LE(height, 8);
  return bytes;
}

/** A GIF with a colour table, two extensions and then its first picture, at this place and of this size. */
function framedGif(screen, { left, top, width, height }) {
  const head = gif('GIF89a', screen, screen);
  head[10] = 0x80;
  const colours = Buffer.alloc(6);
  const extensions = Buffer.from([0x21, 0xf9, 4, 0, 0, 0, 0, 0, 0x21, 0xfe, 2, 0x68, 0x69, 1, 0x21, 0]);
  const frame = Buffer.alloc(10);
  frame[0] = 0x2c;
  [left, top, width, height].forEach((value, at) => frame.writeUInt16LE(value, 1 + at * 2));
  return Buffer.concat([head, colours, extensions, frame]);
}

function webp(chunk, length = 30) {
  const bytes = Buffer.alloc(length);
  bytes.write('RIFF', 'latin1');
  bytes.writeUInt32LE(length - 8, 4);
  bytes.write('WEBP', 8, 'latin1');
  bytes.write(chunk, 12, 'latin1');
  bytes.writeUInt32LE(length - 20, 16);
  return bytes;
}

function extendedWebp(width, height) {
  const bytes = webp('VP8X');
  bytes.writeUIntLE(width - 1, 24, 3);
  bytes.writeUIntLE(height - 1, 27, 3);
  return bytes;
}

function losslessWebp(width, height) {
  const bytes = webp('VP8L', 25);
  bytes[20] = 0x2f;
  bytes.writeUInt32LE((width - 1) | ((height - 1) << 14), 21);
  return bytes;
}

function lossyWebp(width, height) {
  const bytes = webp('VP8 ');
  bytes.writeUIntBE(0x9d012a, 23, 3);
  bytes.writeUInt16LE(width, 26);
  bytes.writeUInt16LE(height, 28);
  return bytes;
}

test("a picture's type and size are read from its first bytes", () => {
  const size = (bytes) => pictureHeader(bytes);
  assert.deepEqual(size(pngHeader(300, 200)), { type: 'png', width: 300, height: 200 });
  assert.deepEqual(size(jpeg(640, 480)), { type: 'jpeg', width: 640, height: 480 });
  assert.deepEqual(size(gif('GIF87a', 3, 4)), { type: 'gif', width: 3, height: 4 });
  assert.deepEqual(size(gif('GIF89a', 5, 6)), { type: 'gif', width: 5, height: 6 });
  assert.deepEqual(size(extendedWebp(5000, 7)), { type: 'webp', width: 5000, height: 7 });
  assert.deepEqual(size(losslessWebp(16000, 9)), { type: 'webp', width: 16000, height: 9 });
  assert.deepEqual(size(lossyWebp(800, 600)), { type: 'webp', width: 800, height: 600 });
});

test('what is none of the four, or is cut before its size, has no header', () => {
  const cut = [
    Buffer.alloc(0),
    Buffer.from('plain text, and nothing of a picture'),
    pngHeader(1, 1).subarray(0, 24),
    // A JPEG that ends before its frame, and one whose data is not where a marker is due.
    jpeg(1, 1).subarray(0, 20),
    Buffer.from([0xff, 0xd8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    gif('GIF89a', 1, 1).subarray(0, 9),
    gif('GIF90a', 1, 1),
    webp('VP8L', 25),
    webp('VP8X', 29),
    webp('VP8 '),
    webp('ALPH'),
    webp('VP8X', 24),
  ];
  for (const bytes of cut) assert.equal(pictureHeader(bytes), null, bytes.toString('hex'));
});

test('a picture that says one size and is drawn at another is not taken for the small one', () => {
  // A decoder draws a GIF as large as its first picture reaches, whatever its screen says.
  const size = (bytes) => pictureHeader(bytes);
  assert.deepEqual(size(framedGif(16, { left: 0, top: 0, width: 60000, height: 50000 })), { type: 'gif', width: 60000, height: 50000 });
  assert.deepEqual(size(framedGif(16, { left: 10, top: 20, width: 100, height: 200 })), { type: 'gif', width: 110, height: 220 });
  assert.deepEqual(size(framedGif(64, { left: 0, top: 0, width: 8, height: 8 })), { type: 'gif', width: 64, height: 64 });
  // Cut within its first picture's description: what the screen says.
  assert.deepEqual(size(framedGif(16, { left: 0, top: 0, width: 99, height: 99 }).subarray(0, -2)), { type: 'gif', width: 16, height: 16 });
  assert.match(decodeKeptIcon(framedGif(16, { left: 0, top: 0, width: 60000, height: 60000 }).toString('base64')).error, /^The picture is 60000 × 60000 pixels\./);

  // FF00 is no marker, and a decoder does not skip by the two bytes after it: the large frame it finds there is the
  // one it draws, so the small one behind is not believed.
  const hidden = jpeg(30000, 30000).subarray(2);
  const skip = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0, 0]);
  skip.writeUInt16BE(hidden.length + 2, 4);
  assert.equal(size(Buffer.concat([skip, hidden, jpeg(16, 16).subarray(2)])), null);
});

test('a server keeps a small picture as it is, whatever it is called', () => {
  // Whole ones: the JPEG with its scan and its end, the GIF with its trailer.
  const whole = [greyPng(1024, 1024), Buffer.concat([jpeg(64, 64), Buffer.from([0xff, 0xda, 0, 2, 0x11, 0xff, 0xd9])]), Buffer.concat([gif('GIF89a', 1, 1024), Buffer.from([0x3b])]), lossyWebp(1024, 1)];
  for (const bytes of whole) {
    assert.deepEqual(decodeKeptIcon(bytes.toString('base64')), { bytes });
  }
  // The header alone, and what a cut file is left with, are refused.
  const short = lossyWebp(1024, 1);
  short.writeUInt32LE(200, 4);
  for (const cut of [pngHeader(1024, 1024), jpeg(64, 64), gif('GIF89a', 1, 1024), short]) {
    assert.match(decodeKeptIcon(cut.toString('base64')).error, /^The picture is damaged: a part of it is cut off or wrong\. Use a PNG/);
  }
  assert.equal(iconDataUrl(jpeg(8, 8)), `data:image/jpeg;base64,${jpeg(8, 8).toString('base64')}`);
  assert.equal(iconDataUrl(pngHeader(8, 8)), `data:image/png;base64,${pngHeader(8, 8).toString('base64')}`);
  assert.equal(iconDataUrl(Buffer.from('x')), `data:image/png;base64,${Buffer.from('x').toString('base64')}`);
});

test('a server says the limits of what it cannot keep, and why an SVG is not taken', () => {
  const why = (bytes) => decodeKeptIcon(bytes.toString('base64')).error;
  const limits = /at most 1024 × 1024 pixels and 1 MB\.$/;
  for (const large of [jpeg(1025, 10), gif('GIF89a', 10, 1025), extendedWebp(4096, 4096)]) {
    assert.match(why(large), /^The picture is \d+ × \d+ pixels\. Axiboard Server cannot draw it smaller/);
    assert.match(why(large), limits);
  }
  const heavy = Buffer.concat([pngHeader(10, 10), Buffer.alloc(1024 * 1024)]);
  assert.match(why(heavy), /^The picture is larger than 1 MB\./);
  assert.match(why(heavy), limits);
  assert.match(why(Buffer.from('\n <?xml version="1.0"?><svg/>')), /^An SVG picture has to be drawn, which Axiboard Server cannot do\./);
  for (const unreadable of [Buffer.from('notes'), gif('GIF89a', 0, 5), gif('GIF89a', 5, 0)]) assert.match(why(unreadable), /^Could not read this image\./);
  for (const nothing of ['', undefined, 7]) assert.deepEqual(decodeKeptIcon(nothing), { error: 'The file is empty' });
});

test('a new picture gets a new file, and the old one goes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'project-icons-'));
  try {
    const first = writeIcon(dir, 'p1', pngHeader(256, 256, 1));
    const other = writeIcon(dir, 'p1-b', pngHeader(256, 256, 1));
    const second = writeIcon(dir, 'p1', pngHeader(256, 256, 2));
    assert.notEqual(first, second);
    assert.deepEqual(fs.readFileSync(findIcon(dir, 'p1', second)), pngHeader(256, 256, 2));

    removeIcons(dir, 'p1', second);
    assert.equal(findIcon(dir, 'p1', first), null);
    assert.ok(findIcon(dir, 'p1', second));
    assert.ok(findIcon(dir, 'p1-b', other), "another project's picture stays");

    removeIcons(dir, 'p1');
    assert.deepEqual(fs.readdirSync(dir), [`p1-b-${other}.png`]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('what is not a picture of the project is left where it is', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'project-icons-'));
  try {
    const version = writeIcon(dir, 'p1', pngHeader(256, 256, 1));
    fs.writeFileSync(path.join(dir, 'p1-notes.txt'), 'mine');
    fs.writeFileSync(path.join(dir, `p1-${version}.png.bak`), 'mine');
    removeIcons(dir, 'p1');
    assert.deepEqual(fs.readdirSync(dir).sort(), [`p1-${version}.png.bak`, 'p1-notes.txt']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a version that is not one, or a folder not there, finds nothing', () => {
  const dir = path.join(os.tmpdir(), 'project-icons-missing');
  assert.equal(findIcon(dir, 'p1', null), null);
  assert.equal(findIcon(dir, 'p1', '../../etc/passwd'), null);
  assert.equal(findIcon(dir, 'p1', '0123456789abcdef'), null);
  removeIcons(dir, 'p1');
});

test('PNG, JPG and SVG are taken, by their extension', () => {
  assert.equal(iconSourceKind('logo.PNG'), 'png');
  assert.equal(iconSourceKind('photo.jpg'), 'jpeg');
  assert.equal(iconSourceKind('photo.JPEG'), 'jpeg');
  assert.equal(iconSourceKind('drawing.svg'), 'svg');
  for (const name of ['anim.gif', 'photo.webp', 'png', 'logo.png.exe', 'x.constructor', '']) assert.equal(iconSourceKind(name), null, name);
});

test('a picture that is not square is cropped at its centre', () => {
  assert.deepEqual(centerSquare(1000, 400), { x: 300, y: 0, side: 400 });
  assert.deepEqual(centerSquare(300, 801), { x: 0, y: 250.5, side: 300 });
  assert.deepEqual(centerSquare(64, 64), { x: 0, y: 0, side: 64 });
});

test("an SVG's box: its viewBox, else its size, else a browser's default", () => {
  assert.equal(svgViewBox({ viewBox: '0,0, 24 48', width: '100', height: '100' }), '0 0 24 48');
  assert.equal(svgViewBox({ viewBox: null, width: '120px', height: '60' }), '0 0 120 60');
  assert.equal(svgViewBox({ viewBox: '', width: '1in', height: '72pt' }), '0 0 96 96');
  assert.equal(svgViewBox({ viewBox: '0 0 0 10', width: '100%', height: '2em' }), '0 0 300 150');
});

test('the project square shows the picture, else the initials', () => {
  // markHtml and its identity helpers, now views/projects/helpers.ts (escapeHtml and escapeAttr are ui/utils.ts's).
  const context = vm.createContext({});
  installProjectHelpers(context);
  const project = { id: 'p1', name: 'Billing Portal', iconUrl: null };
  assert.match(context.markHtml(project), />BP<\/span>$/);
  const withPicture = context.markHtml({ ...project, iconUrl: 'file:///data/project-icons/p1-0123456789abcdef.png' }, 38, 'proj-mark--lg');
  assert.match(withPicture, /class="proj-mark proj-mark--icon proj-mark--lg" style="width:38px;height:38px;"/);
  assert.match(withPicture, /<img src="file:\/\/\/data\/project-icons\/p1-0123456789abcdef\.png" alt="" draggable="false">/);
  assert.doesNotMatch(withPicture, />BP</);
});

/** A hidden window that draws nothing: it answers `answer`, and tells what was asked of it. */
function fakeWindow(answer) {
  const seen = { windows: 0, destroyed: 0, scripts: [], options: null };
  class BrowserWindow {
    constructor(options) {
      seen.windows++;
      seen.options = options;
      this.gone = false;
      this.webContents = {
        executeJavaScript: async (script) => {
          seen.scripts.push(script);
          return answer();
        },
      };
    }
    async loadFile(file) {
      seen.page = path.basename(file);
    }
    isDestroyed() {
      return this.gone;
    }
    destroy() {
      this.gone = true;
      seen.destroyed++;
    }
  }
  return { BrowserWindow, seen };
}

test("a phone's file is drawn in a hidden window of its own, closed afterwards", async () => {
  const { BrowserWindow, seen } = fakeWindow(() => ({ png: 'UE5H' }));
  const render = createIconRenderer({ BrowserWindow });
  assert.deepEqual(await render('my "logo".svg', 'PHN2Zy8+'), { png: 'UE5H' });
  assert.equal(seen.options.show, false);
  assert.deepEqual(seen.options.webPreferences, { sandbox: true, contextIsolation: true, nodeIntegration: false });
  assert.equal(seen.page, 'project-icon.html');
  assert.deepEqual(seen.scripts, ['projectIconFromBase64("my \\"logo\\".svg", "PHN2Zy8+")']);
  assert.equal(seen.destroyed, 1);
});

test('a file that is not a picture opens no window; a failing or endless one closes it', async () => {
  const refused = fakeWindow(() => ({ png: 'UE5H' }));
  const render = createIconRenderer({ BrowserWindow: refused.BrowserWindow });
  assert.match((await render('notes.txt', 'aGk=')).error, /PNG, JPG or SVG/);
  assert.match((await render('logo.png', '')).error, /empty/);
  assert.equal(refused.seen.windows, 0);

  const failing = fakeWindow(() => {
    throw new Error('gone');
  });
  assert.match((await createIconRenderer({ BrowserWindow: failing.BrowserWindow })('logo.png', 'aGk=')).error, /gone/);
  assert.equal(failing.seen.destroyed, 1);

  const endless = fakeWindow(() => new Promise(() => {}));
  assert.match((await createIconRenderer({ BrowserWindow: endless.BrowserWindow, timeoutMs: 10 })('logo.png', 'aGk=')).error, /too long/);
  assert.equal(endless.seen.destroyed, 1);
});

test("the sidebar's square is a button that changes the picture", () => {
  const context = vm.createContext({
    PICONS: { camera: () => '<svg></svg>' },
  });
  installProjectHelpers(context);
  const html = context.markButtonHtml({ id: 'p1', name: 'A "B"', iconUrl: null });
  assert.match(html, /^<button type="button" class="proj-mark-btn"[^>]*aria-label="Change the icon of A &quot;B&quot;"><span class="proj-mark /);
  assert.match(html, /<span class="proj-mark-camera" aria-hidden="true"><svg><\/svg><\/span><\/button>$/);
});

test("the icon window's page only loads project-icon.js, under a CSP that allows its pictures and nothing else; that script gives projectIconFromBase64", () => {
  const page = fs.readFileSync(srcPaths.file('public/project-icon.html'), 'utf8');
  assert.deepEqual(
    [...page.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]),
    ['project-icon.js'],
  );
  assert.doesNotMatch(page.replace(/<script src="[^"]+"><\/script>/g, ''), /<script/);
  assert.match(page, /content="default-src 'none'; script-src 'self'; img-src data: blob:; style-src 'unsafe-inline'"/);
  assert.equal(typeof require(srcPaths.file('public/project-icon')).projectIconFromBase64, 'function');
});
