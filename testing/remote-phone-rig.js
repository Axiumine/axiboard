// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A paired phone for the tests of the remote server: a real server on a free port with `api` behind it, and a phone that pairs with it
// over a real socket and sends encrypted requests. `log` is what the server writes its lines to.
/** @type {typeof import('tweetnacl')} */
const nacl = require('tweetnacl');
/** @type {typeof import('ws').WebSocket} */
const WebSocket = require('ws');
const srcPaths = require('./paths');

/** @type {typeof import('../shared/src/remote-protocol')} */
const { createRemoteProtocol } = require(srcPaths.file('shared/src/remote-protocol'));
/** @type {typeof import('../src/main/remote-auth')} */
const { createRemoteAuth } = require(srcPaths.file('remote-auth'));
/** @type {typeof import('../src/main/remote-server')} */
const { createRemoteServer, WS_PATH } = require(srcPaths.file('remote-server'));

/** @typedef {Parameters<typeof createRemoteServer>[0]} ServerOptions */
/** @typedef {import('../shared/src/remote-protocol').RemoteProtocol} Protocol */
/** @typedef {{ event?: string, id?: number, args?: unknown[], result?: unknown, error?: unknown }} Received what the server sends a paired phone */
/**
 * @typedef {object} Phone
 * @property {import('ws').WebSocket} ws
 * @property {Map<number | undefined, (message: Received) => void>} replies
 * @property {number} nextId
 * @property {ReturnType<Protocol['createChannel']>} [channel]
 * @property {unknown} [hello]
 */

const protocol = createRemoteProtocol(nacl);

/** A server with its pairing, over in-memory settings. */
async function startServer(/** @type {ServerOptions['api']} */ api, /** @type {ServerOptions['log']} */ log) {
  /** @type {Map<string, string>} */
  const settings = new Map();
  const auth = createRemoteAuth({
    nacl,
    getSetting: (key) => { const saved = settings.get(key); return saved === undefined ? null : JSON.parse(saved); },
    setSetting: (key, value) => settings.set(key, JSON.stringify(value)),
  });
  const server = createRemoteServer({ protocol, auth, api, log, appVersion: '9.9.9', desktopName: 'Test Mac' });
  const { port } = await server.start(0);
  return { server, auth, port };
}

/** A phone that pairs with the server and is ready (the hello is in `phone.hello`). */
function pairPhone(/** @type {{ auth: ReturnType<typeof createRemoteAuth>, port: number }} */ { auth, port }) {
  const device = nacl.box.keyPair();
  const { code } = auth.startPairing();
  /** @type {Promise<Phone>} */
  const paired = new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}`);
    /** @type {Phone} */
    const phone = { ws, replies: new Map(), nextId: 1 };
    /** @type {ReturnType<Protocol['phoneHello']>['state'] | null} */
    let pending = null;
    ws.on('open', () => {
      const hello = protocol.phoneHello(device, { mode: 'pair', name: 'Test phone' });
      pending = hello.state;
      ws.send(JSON.stringify(hello.message));
    });
    ws.on('message', (/** @type {Buffer} */ data, /** @type {boolean} */ isBinary) => {
      if (!isBinary) {
        if (!pending) throw new TypeError('the server answered before the hello');
        /** @type {Parameters<Protocol['phoneAnswer']>[0]} */
        const challenge = JSON.parse(data.toString());
        const answer = protocol.phoneAnswer(challenge, pending, device, auth.identity().publicKey, code);
        phone.channel = answer.channel;
        ws.send(JSON.stringify(answer.message));
        return;
      }
      /** @type {Received} */
      const message = channelOf(phone).open(data);
      if (message.event === 'remote-access-hello') {
        phone.hello = message.args?.[0];
        resolve(phone);
      } else if (!message.event) {
        phone.replies.get(message.id)?.(message);
      }
    });
    ws.on('error', reject);
  });
  return paired;
}

/** The encrypted channel of a phone that has paired. */
function channelOf(/** @type {Phone} */ phone) {
  if (!phone.channel) throw new TypeError('the phone has no channel yet');
  return phone.channel;
}

/** One request of the phone, and its answer (`{ id, result }` or `{ id, error }`). */
function callOf(/** @type {Phone} */ phone, /** @type {string} */ method, /** @type {unknown} */ params) {
  /** @type {Promise<Received>} */
  const answered = new Promise((resolve) => {
    const id = phone.nextId++;
    phone.replies.set(id, resolve);
    phone.ws.send(channelOf(phone).seal({ id, method, params }));
  });
  return answered;
}

module.exports = { callOf, pairPhone, startServer };
