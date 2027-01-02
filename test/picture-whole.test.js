// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a picture is whole before anything decodes it: a PNG to its last row, the other kinds to their end.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');

const { wholePicture } = require(srcPaths.file('src/common/picture-whole.ts'));

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type, data = Buffer.alloc(0)) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const check = Buffer.alloc(4);
  check.writeUInt32BE(zlib.crc32(body));
  return Buffer.concat([length, body, check]);
}

function head({ width = 4, height = 2, depth = 8, colour = 2, compression = 0, filter = 0, interlace = 0 } = {}) {
  const data = Buffer.alloc(13);
  data.writeUInt32BE(width, 0);
  data.writeUInt32BE(height, 4);
  data.set([depth, colour, compression, filter, interlace], 8);
  return chunk('IHDR', data);
}

/** Rows of this many bytes, each after the byte of its filter. */
const rows = (count, bytes, filter = 0) => Buffer.concat(Array.from({ length: count }, () => Buffer.concat([Buffer.from([filter]), Buffer.alloc(bytes, 0x80)])));

const stream = (data = rows(2, 12)) => zlib.deflateSync(data);
const idat = (data = stream()) => chunk('IDAT', data);
const END = chunk('IEND');
const png = (...chunks) => Buffer.concat([SIGNATURE, ...chunks]);
const look = (bytes, tools = zlib) => wholePicture(bytes, tools);
const fault = (bytes, tools) => look(bytes, tools).fault;

test('a whole PNG goes to the decoder as it is, plain or interlaced, its data in one part or more', () => {
  const plain = png(head(), idat(), END);
  assert.equal(look(plain).bytes, plain);
  const data = stream();
  const split = png(head(), chunk('IDAT', data.subarray(0, 3)), chunk('IDAT', data.subarray(3)), END);
  assert.equal(look(split).bytes, split);
  // The seven passes of 5 by 3: the third has no pixel in a picture this small.
  const passes = [rows(1, 3), rows(1, 3), rows(1, 3), rows(1, 9), rows(2, 6), rows(1, 15)];
  const interlaced = png(head({ width: 5, height: 3, interlace: 1 }), idat(stream(Buffer.concat(passes))), END);
  assert.equal(look(interlaced).bytes, interlaced);
  // One bit a pixel: nine pixels take two bytes.
  const bits = png(head({ width: 9, depth: 1, colour: 0 }), idat(stream(rows(2, 2))), END);
  assert.equal(look(bits).bytes, bits);
});

test('the animation of a PNG, and what follows its end, is left out: the still picture alone is decoded', () => {
  const still = png(head(), idat(), END);
  const animated = png(head(), chunk('acTL', Buffer.alloc(8)), chunk('fcTL', Buffer.alloc(26)), idat(), chunk('fdAT', Buffer.from('frame')), END);
  assert.deepEqual(Buffer.from(look(animated).bytes), still);
  assert.deepEqual(Buffer.from(look(Buffer.concat([still, Buffer.from('more')])).bytes), still);
});

test('a PNG with a chunk cut or wrong is damaged', () => {
  const whole = png(head(), idat(), END);
  const wrongCheck = Buffer.from(whole);
  wrongCheck[wrongCheck.length - 1] ^= 1;
  for (const bytes of [
    Buffer.from('\u0089PNG, and nothing of one', 'latin1'),
    whole.subarray(0, 20),
    whole.subarray(0, -4),
    wrongCheck,
    png(idat(), END),
    png(chunk('IHDR', Buffer.alloc(12)), idat(), END),
    png(head({ colour: 1 }), idat(), END),
    png(head({ depth: 4 }), idat(), END),
    png(head({ compression: 1 }), idat(), END),
    png(head({ filter: 1 }), idat(), END),
    png(head({ interlace: 2 }), idat(), END),
    png(head({ width: 0 }), idat(), END),
    png(head({ height: 0 }), idat(), END),
  ]) {
    assert.equal(fault(bytes), 'damaged', bytes.toString('hex'));
  }
});

test('a PNG whose data is not that of its size is damaged', () => {
  const data = stream();
  for (const chunks of [
    [],
    [idat(Buffer.from('no stream at all'))],
    [idat(data.subarray(0, -2))],
    [idat(Buffer.concat([data, Buffer.from('junk')]))],
    // Rows missing, one too many, and far more than the header says.
    [idat(stream(rows(1, 12)))],
    [idat(stream(rows(3, 12)))],
    [idat(stream(rows(500, 12)))],
    // A filter there is none of.
    [idat(stream(rows(2, 12, 5)))],
    // Its parts apart.
    [chunk('IDAT', data.subarray(0, 3)), chunk('tEXt', Buffer.from('a\0b')), chunk('IDAT', data.subarray(3))],
  ]) {
    assert.equal(fault(png(head(), ...chunks, END)), 'damaged');
  }
  // What zlib answers is looked at, not trusted.
  const answering = (answer) => ({ crc32: zlib.crc32, inflateSync: () => answer });
  assert.equal(fault(png(head(), idat(), END), answering(undefined)), 'damaged');
  assert.equal(fault(png(head(), idat(), END), answering({ buffer: rows(2, 12) })), 'damaged');
});

test('a PNG past what OpenTUI takes is too large, and its data is not undone', () => {
  const none = { crc32: zlib.crc32, inflateSync: () => assert.fail('undone') };
  for (const size of [
    { width: 16_385, height: 1 },
    { width: 1, height: 16_385 },
    { width: 5001, height: 5000 },
  ]) {
    assert.equal(fault(png(head(size), idat(), END), none), 'large');
  }
});

const jpeg = (...parts) => Buffer.from([0xff, 0xd8, ...parts.flat()]);
const SCAN = [0xff, 0xda, 0, 2, 0x12, 0x34];
const EOI = [0xff, 0xd9];

test('a JPEG ends after its first scan', () => {
  // A segment, a byte that only fills, markers with no length.
  const before = [0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xff, 0x01, 0xff, 0xd0];
  const whole = jpeg(before, SCAN, EOI);
  assert.equal(look(whole).bytes, whole);
  assert.equal(fault(Buffer.concat([whole, Buffer.from('a film after it')])), undefined);
  // The end of a small picture inside a segment is not the end of the picture.
  assert.equal(fault(jpeg([0xff, 0xe1, 0, 4, ...EOI], SCAN)), 'damaged');
  assert.equal(fault(jpeg(before, SCAN)), 'damaged');
  // Cut before the scan: within a segment, and right after a marker.
  assert.equal(fault(jpeg([0xff, 0xe0, 0x10, 0])), 'damaged');
  assert.equal(fault(jpeg([0xff, 0xe0])), 'damaged');
  // What is no marker is the decoder's to judge.
  assert.equal(fault(jpeg([0xff, 0xe0, 0, 2, 0, 0, 0])), undefined);
});

/** A GIF of a colour table, an extension and a picture with colours of its own. */
const gif = (trailer = [0x3b]) => Buffer.from([...Buffer.from('GIF89a'), ...[1, 0, 1, 0, 0x80, 0, 0], ...Array.from({ length: 6 }, () => 0), ...[0x21, 0xf9, 4, 0, 0, 0, 0, 0], ...[0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0x80], ...Array.from({ length: 6 }, () => 0), ...[2, 2, 0x44, 1, 0], ...trailer]);

test('a GIF has its trailer after all that comes before it', () => {
  const whole = gif();
  assert.equal(look(whole).bytes, whole);
  assert.equal(fault(Buffer.concat([whole, Buffer.from('more')])), undefined);
  for (const bytes of [gif([]), gif([0, 0x3b]), whole.subarray(0, -3), whole.subarray(0, 30)]) assert.equal(fault(bytes), 'damaged', bytes.toString('hex'));
});

/** A WebP of these chunk lengths, whose header says `more` bytes than it has. */
function webp(lengths, { more = 0, unpadded = false } = {}) {
  const chunks = lengths.map((length, at) => {
    const pad = unpadded && at === lengths.length - 1 ? 0 : length % 2;
    const bytes = Buffer.alloc(8 + length + pad);
    bytes.write('VP8 ', 'latin1');
    bytes.writeUInt32LE(length, 4);
    return bytes;
  });
  const body = Buffer.concat([Buffer.from('WEBP'), ...chunks]);
  const header = Buffer.alloc(8);
  header.write('RIFF', 'latin1');
  header.writeUInt32LE(body.length + more, 4);
  return Buffer.concat([header, body]);
}

test('a WebP holds all that its header and its chunks say', () => {
  for (const whole of [webp([4]), webp([3, 4]), webp([3], { unpadded: true }), Buffer.concat([webp([4]), Buffer.from('more')])]) {
    assert.equal(look(whole).bytes, whole);
  }
  const long = webp([10]);
  long.writeUInt32LE(100, 16);
  for (const bytes of [webp([4], { more: 2 }), webp([4]).subarray(0, -1), long, Buffer.concat([webp([4], { more: 4 }), Buffer.alloc(4)])]) {
    assert.equal(fault(bytes), 'damaged', bytes.toString('hex'));
  }
});

test('what is none of the four kinds is left as it is', () => {
  const bytes = Buffer.from('<svg/>');
  assert.equal(look(bytes).bytes, bytes);
});
