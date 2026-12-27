// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A local server that holds one file, for the tests of the speech models' downloads: it resumes as Hugging Face does,
// and can be told to behave badly. The tests never reach the real one.
const crypto = require('node:crypto');
const http = require('node:http');

/**
 * The bytes a test downloads: the same for every run, and not the same everywhere, so a wrong offset shows.
 * @param {number} length
 */
function sampleBytes(length) {
  const bytes = Buffer.alloc(length);
  for (let at = 0; at < length; at++) bytes[at] = (at * 31 + (at >> 8)) & 0xff;
  return bytes;
}

/** @param {Uint8Array} bytes */
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

/**
 * Serve `bytes`. `behave` may be changed while it runs:
 *   status       answer with this status and nothing else
 *   noResume     answer 200 with the whole file, whatever was asked
 *   wrongRange   answer 206 from the start of the file, whatever was asked
 *   cutAfter     close the connection after this many bytes of an answer, once they had the time to arrive
 *   stallAfter   stop sending after this many bytes, and keep the connection open
 *   send         the bytes to send in place of the file's
 * @typedef {{ status?: number, noResume?: boolean, wrongRange?: boolean, cutAfter?: number, stallAfter?: number, send?: Buffer }} Behaviour
 * @param {{ after: (clean: () => void) => void }} t
 * @param {Buffer} bytes
 */
async function serveFile(t, bytes) {
  /** @type {Behaviour} */
  const behave = {};
  /** @type {(string | null)[]} */
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push(req.headers.range ?? null);
    if (behave.status) {
      res.writeHead(behave.status).end('no');
      return;
    }
    const whole = behave.send ?? bytes;
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored digits, asked by the tests alone
    const from = Number(/^bytes=(\d+)-$/.exec(req.headers.range ?? '')?.[1] ?? 0);
    if (from > 0 && !behave.noResume && !behave.wrongRange && from >= whole.length) {
      res.writeHead(416).end();
      return;
    }
    const start = behave.noResume || behave.wrongRange ? 0 : from;
    const partial = from > 0 && !behave.noResume;
    const body = whole.subarray(start);
    res.writeHead(partial ? 206 : 200, {
      'content-length': body.length,
      ...(partial ? { 'content-range': `bytes ${start}-${whole.length - 1}/${whole.length}` } : {}),
    });
    const stop = behave.cutAfter ?? behave.stallAfter;
    if (stop === undefined) {
      res.end(body);
      return;
    }
    res.write(body.subarray(0, stop), () => {
      if (behave.cutAfter !== undefined)
        setTimeout(() => {
          res.destroy();
        }, 50);
    });
  });
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve(null);
    });
  });
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return { address: `http://127.0.0.1:${server.address().port}/model.gguf`, behave, asked };
}

module.exports = { sampleBytes, serveFile, sha256 };
