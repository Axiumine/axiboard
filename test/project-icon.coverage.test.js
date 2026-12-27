// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/common/project-icon.ts in a window made of stand-ins: a canvas and an image that record what is drawn, the
// file dialog's input, and jsdom's parser for the SVG.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const icon = require(srcPaths.file('src/common/project-icon.ts'));

const SVG = (attrs = '') => `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}><rect width="1" height="1"/></svg>`;

/** Installs the globals the module reads, runs `body(env)`, puts everything back. */
async function inWindow(body, { image = { width: 300, height: 100 }, parserOverride = null, context = true } = {}) {
  const win = new JSDOM('').window;
  const env = { drawn: [], images: [], inputs: [], revoked: [], canvas: null };
  class FakeImage {
    set src(value) {
      env.images.push(value);
      this.naturalWidth = image.width;
      this.naturalHeight = image.height;
      queueMicrotask(() => (image.fail ? this.onerror() : this.onload()));
    }
  }
  const document = {
    createElement(tag) {
      if (tag === 'input') {
        const input = {
          clicked: 0,
          click() {
            this.clicked++;
          },
        };
        env.inputs.push(input);
        return input;
      }
      env.canvas = {
        getContext: () =>
          context
            ? {
                drawImage: (...args) => env.drawn.push(args.slice(1)),
              }
            : null,
        toDataURL: (type) => `data:${type};base64,UE5H`,
      };
      return env.canvas;
    },
  };
  const saved = {};
  const set = { document, Image: FakeImage, DOMParser: parserOverride || win.DOMParser, XMLSerializer: win.XMLSerializer };
  for (const [name, value] of Object.entries(set)) {
    saved[name] = Object.getOwnPropertyDescriptor(globalThis, name);
    globalThis[name] = value;
  }
  const revoke = URL.revokeObjectURL;
  URL.revokeObjectURL = (url) => {
    env.revoked.push(url);
    return revoke.call(URL, url);
  };
  try {
    return await body(env);
  } finally {
    URL.revokeObjectURL = revoke;
    for (const [name, descriptor] of Object.entries(saved)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
}

const decode = (dataUrl) => decodeURIComponent(dataUrl.slice(dataUrl.indexOf(',') + 1));

test('makeProjectIcon refuses what is no picture, or too big', async () => {
  await inWindow(async () => {
    await assert.rejects(icon.makeProjectIcon(null), /Choose a PNG, JPG or SVG image\./);
    await assert.rejects(icon.makeProjectIcon({ name: 'notes.txt', size: 1 }), /Choose a PNG, JPG or SVG image\./);
    await assert.rejects(icon.makeProjectIcon({ name: 'big.png', size: 21 * 1024 * 1024 }), /larger than 20 MB/);
  });
});

test('makeProjectIcon crops a PNG at the centre onto the icon size, and frees its object URL', async () => {
  await inWindow(async (env) => {
    const png = await icon.makeProjectIcon(new File([new Uint8Array([1, 2, 3])], 'logo.PNG'));
    assert.equal(png, 'UE5H');
    assert.deepEqual(env.drawn, [[100, 0, 100, 100, 0, 0, 256, 256]], 'the middle square of 300 x 100');
    assert.equal(env.revoked.length, 1);
    assert.match(env.revoked[0], /^blob:/);
  });
});

test('makeProjectIcon fails on an empty image or one that does not load, and still frees the object URL', async () => {
  await inWindow(
    async (env) => {
      await assert.rejects(icon.makeProjectIcon(new File([new Uint8Array([1])], 'a.jpg')), /Could not read this image\./);
      assert.equal(env.revoked.length, 1);
    },
    { image: { width: 0, height: 0 } },
  );
  await inWindow(
    async (env) => {
      await assert.rejects(icon.makeProjectIcon(new File([new Uint8Array([1])], 'a.jpeg')), /Could not read this image\./);
      assert.equal(env.revoked.length, 1);
    },
    { image: { width: 10, height: 10, fail: true } },
  );
});

test('makeProjectIcon draws an SVG redrawn on a square, as a data URL', async () => {
  await inWindow(async (env) => {
    const file = { name: 'logo.svg', size: 10, text: async () => SVG('width="20" height="10"') };
    assert.equal(await icon.makeProjectIcon(file), 'UE5H');
    assert.deepEqual(env.drawn, [[0, 0, 256, 256]]);
    assert.match(env.images[0], /^data:image\/svg\+xml;charset=utf-8,/);
    const drawn = decode(env.images[0]);
    assert.match(drawn, /viewBox="0 0 20 10"/);
    assert.match(drawn, /width="256"/);
    assert.match(drawn, /preserveAspectRatio="xMidYMid slice"/);
  });
});

test('squareSvg keeps a viewBox, drops sizes in the style, and refuses what is no SVG', async () => {
  await inWindow(async () => {
    const out = icon.squareSvg(SVG('viewBox="0 0 40 40" width="5" height="5" style="width: 5px; height: 6px; color: red"'));
    assert.match(out, /viewBox="0 0 40 40"/);
    assert.match(out, /width="256" height="256"/);
    assert.doesNotMatch(out, /width: 5px|height: 6px/);
    assert.match(out, /color: red/, 'the rest of the style stays');
    assert.match(icon.squareSvg(SVG()), /viewBox="0 0 300 150"/, 'no size at all: the 300 x 150 of a browser');
    assert.throws(() => icon.squareSvg('<svg'), /not a readable SVG image/);
    assert.throws(() => icon.squareSvg('<a xmlns="http://www.w3.org/2000/svg"/>'), /not a readable SVG image/);
    assert.throws(() => icon.squareSvg(SVG().replace('<rect', '<parsererror/><rect')), /not a readable SVG image/, 'a parser error inside an SVG, as a browser reports it');
  });
  const noRoot = { parseFromString: () => ({ documentElement: null, getElementsByTagName: () => [] }) };
  await inWindow(
    async () => {
      assert.throws(() => icon.squareSvg('x'), /not a readable SVG image/);
    },
    {
      parserOverride: function Parser() {
        return noRoot;
      },
    },
  );
});

test('makeProjectIcon says so when the canvas gives no drawing context', async () => {
  await inWindow(
    async () => {
      await assert.rejects(icon.makeProjectIcon(new File([new Uint8Array([1])], 'a.png')), /Could not read this image\./);
    },
    { context: false },
  );
});

test('projectIconFromBase64 answers the words of what was thrown when it is no error', async () => {
  class Refusing {
    parseFromString() {
      throw 'the parser gave up';
    }
  }
  await inWindow(
    async () => {
      const svg = Buffer.from(SVG('width="4" height="4"')).toString('base64');
      assert.deepEqual(await icon.projectIconFromBase64('a.svg', svg), { error: 'the parser gave up' });
    },
    { parserOverride: Refusing },
  );
});

test('projectIconFromBase64 answers { png } or { error }', async () => {
  await inWindow(async () => {
    const base64 = (text) => Buffer.from(text).toString('base64');
    assert.deepEqual(await icon.projectIconFromBase64('a.png', base64('png bytes')), { png: 'UE5H' });
    assert.deepEqual(await icon.projectIconFromBase64('a.svg', base64(SVG('width="4" height="4"'))), { png: 'UE5H' });
    assert.deepEqual(await icon.projectIconFromBase64('a.txt', base64('x')), { error: 'Choose a PNG, JPG or SVG image.' });
    const broken = await icon.projectIconFromBase64('a.png', '***');
    assert.equal(typeof broken.error, 'string');
  });
});

test('pickProjectIconFile resolves the file the dialog gives, or null', async () => {
  await inWindow(async (env) => {
    const picked = icon.pickProjectIconFile();
    const [input] = env.inputs;
    assert.deepEqual([input.type, input.accept, input.clicked], ['file', '.png,.jpg,.jpeg,.svg', 1]);
    const file = new File(['x'], 'a.png');
    input.files = [file];
    input.onchange();
    assert.equal(await picked, file);

    const empty = icon.pickProjectIconFile();
    env.inputs[1].files = [];
    env.inputs[1].onchange();
    assert.equal(await empty, null);

    const none = icon.pickProjectIconFile();
    env.inputs[2].files = null;
    env.inputs[2].onchange();
    assert.equal(await none, null);

    const cancelled = icon.pickProjectIconFile();
    env.inputs[3].oncancel();
    assert.equal(await cancelled, null);
  });
});
