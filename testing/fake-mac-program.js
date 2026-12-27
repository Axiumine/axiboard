// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The program that sees the screen of a Mac (mac/screen), as the app sees it: a
// process with an input and an output. What it answers is up to the test.

const { EventEmitter } = require('node:events');

/** @typedef {{ id: number, do: string } & Record<string, unknown>} Command */
/** @typedef {{ body?: Buffer } & Record<string, unknown>} Said */

/**
 * A message as it goes over the channel, in either way.
 * @param {object} head
 * @param {Buffer} [body]
 */
function frameOf(head, body = Buffer.alloc(0)) {
  const text = Buffer.from(JSON.stringify(head));
  const lengths = Buffer.alloc(8);
  lengths.writeUInt32BE(text.length, 0);
  lengths.writeUInt32BE(body.length, 4);
  return Buffer.concat([lengths, text, body]);
}

/**
 * Programs that answer each command with what `answer` gives for it; nothing for one it gives null for. `answer` may be
 * changed on the way. What is not said is a yes.
 * @param {(command: Command) => Said | null} [answer]
 */
function fakeMacProgram(answer = () => ({})) {
  /** @type {(EventEmitter & { isKilled: boolean, kills: (string | undefined)[], stdin: EventEmitter, stdout: EventEmitter, say: (head: object, body?: Buffer) => void })[]} */
  const started = [];
  /** @type {Command[]} */
  const asked = [];
  /** `isStuck`: it does not end when it is told to, but by force. */
  const mac = { answer, started, asked, start, isStuck: false };

  function start() {
    const stdout = new EventEmitter();
    const say = (/** @type {object} */ head, /** @type {Buffer | undefined} */ body) => {
      stdout.emit('data', frameOf(head, body));
    };
    const hear = (/** @type {Buffer} */ bytes) => {
      /** @type {Command} */
      const command = JSON.parse(bytes.toString('utf8', 8));
      asked.push(command);
      const said = mac.answer(command);
      if (!said) return;
      const { body, ...head } = said;
      queueMicrotask(() => {
        say({ id: command.id, ok: !('why' in head), ...head }, body);
      });
    };
    const child = Object.assign(new EventEmitter(), {
      isKilled: false,
      kills: /** @type {(string | undefined)[]} */ ([]),
      stdout,
      say,
      stdin: Object.assign(new EventEmitter(), { write: hear }),
      kill: (/** @type {string | undefined} */ signal) => {
        child.isKilled = true;
        child.kills.push(signal);
        if (!mac.isStuck || signal === 'SIGKILL')
          queueMicrotask(() => {
            child.emit('exit', signal === 'SIGKILL' ? null : 0);
          });
        return true;
      },
    });
    started.push(child);
    return child;
  }
  return mac;
}

module.exports = { fakeMacProgram, frameOf };
