// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A tool that answers with an image (src/main/tool-image.ts): what MCP gets of
// it, what is refused, and that an app outside Axiboard never gets one.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { ImageAnswer, MAX_IMAGE_BYTES } = require(srcPaths.file('tool-image'));
const { createRpcHandler } = require(srcPaths.file('session-control-mcp'));
const { ExternalControl } = require(srcPaths.file('external/external-control'));
const { createSessionControl } = require(srcPaths.file('session-control'));

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 4, 5, 6]);
const quiet = {
  error: (...args) => {
    throw new Error(`logged: ${args.join(' ')}`);
  },
  info: () => {},
};

/** The result of a call to a tool that gives this value. */
async function resultOf(value, control = { givesImages: true }) {
  const handle = createRpcHandler({ control: { tools: () => [], call: async () => ({ ok: true, value }), ...control }, log: quiet, appVersion: '1.0.0' });
  const answer = await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'look' } }, { resolveCaller: () => ({ ok: true, callerId: 's1' }), signal: new AbortController().signal });
  return answer.result;
}

test('an image goes out as MCP has it, after the words that come with it', async () => {
  assert.deepEqual(await resultOf(new ImageAnswer('The main window.', PNG)), {
    content: [
      { type: 'text', text: 'The main window.' },
      { type: 'image', data: PNG.toString('base64'), mimeType: 'image/png' },
    ],
    isError: false,
  });
  assert.equal((await resultOf(new ImageAnswer('A photo.', JPEG))).content[1].mimeType, 'image/jpeg');
});

test('an image that is empty, or neither a PNG nor a JPEG, is an error for the agent', async () => {
  for (const bytes of [Buffer.alloc(0), Buffer.from('GIF89a'), PNG.subarray(0, 3)]) {
    const result = await resultOf(new ImageAnswer('Nothing.', bytes));
    assert.deepEqual(result, { content: [{ type: 'text', text: 'Axiboard could not make an image to show here.' }], isError: true });
  }
});

test('an image has a limit, and one over it says both sizes', async () => {
  const sized = (length) => Buffer.concat([PNG, Buffer.alloc(length - PNG.length)]);
  assert.equal((await resultOf(new ImageAnswer('Just right.', sized(MAX_IMAGE_BYTES)))).isError, false);
  assert.ok(sized(MAX_IMAGE_BYTES).toString('base64').length <= 5_000_000);
  assert.deepEqual(await resultOf(new ImageAnswer('Too much.', sized(5_000_000))), {
    content: [{ type: 'text', text: 'The image is too big to be sent: 5.0 MB, of 3.75 MB at most.' }],
    isError: true,
  });
});

test('a connection that does not say it gives images gives none', async () => {
  const refused = { content: [{ type: 'text', text: 'Axiboard gives no images here.' }], isError: true };
  assert.deepEqual(await resultOf(new ImageAnswer('Secret.', PNG), {}), refused);
  assert.deepEqual(await resultOf(new ImageAnswer('Secret.', PNG), { givesImages: false }), refused);
});

test("the sessions' tools give images, and those of the apps outside Axiboard do not", () => {
  const nothing = () => undefined;
  const control = createSessionControl({ db: {}, projects: {}, liveStates: () => [], liveState: nothing, settingsFor: nothing, squads: {}, log: quiet });
  assert.equal(control.givesImages, true);
  const external = new ExternalControl({ host: { db: {} }, core: {}, clients: { get: nothing }, log: quiet });
  assert.equal('givesImages' in external, false);
});
