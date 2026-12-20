// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A paired phone for the tests of the remote server: a real server on a free port with `api` behind it, and a phone that pairs with it
// over a real socket and sends encrypted requests. `log` is what the server writes its lines to.
const nacl = require('tweetnacl');
const WebSocket = require('ws');
const srcPaths = require('./paths');

const { createRemoteProtocol } = require(srcPaths.file('shared/src/remote-protocol'));
const { createRemoteAuth } = require(srcPaths.file('remote-auth'));
const { createRemoteServer, WS_PATH } = require(srcPaths.file('remote-server'));

const protocol = createRemoteProtocol(nacl);

/** A server with its pairing, over in-memory settings. */
async function startServer(api, log) {
  const settings = new Map();
  const auth = createRemoteAuth({
    nacl,
    getSetting: (key) => (settings.has(key) ? JSON.parse(settings.get(key)) : null),
    setSetting: (key, value) => settings.set(key, JSON.stringify(value)),
  });
  const server = createRemoteServer({ protocol, auth, api, log, appVersion: '9.9.9', desktopName: 'Test Mac' });
  const { port } = await server.start(0);
  return { server, auth, port };
}

/** A phone that pairs with the server and is ready (the hello is in `phone.hello`). */
function pairPhone({ auth, port }) {
  const device = nacl.box.keyPair();
  const { code } = auth.startPairing();
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}`);
    const phone = { ws, replies: new Map(), nextId: 1 };
    let pending = null;
    ws.on('open', () => {
      const hello = protocol.phoneHello(device, { mode: 'pair', name: 'Test phone' });
      pending = hello.state;
      ws.send(JSON.stringify(hello.message));
    });
    ws.on('message', (data, isBinary) => {
      if (!isBinary) {
        const answer = protocol.phoneAnswer(JSON.parse(data.toString()), pending, device, auth.identity().publicKey, code);
        phone.channel = answer.channel;
        ws.send(JSON.stringify(answer.message));
        return;
      }
      const message = phone.channel.open(data);
      if (message.event === 'remote-access-hello') {
        phone.hello = message.args[0];
        resolve(phone);
      } else if (!message.event) {
        phone.replies.get(message.id)?.(message);
      }
    });
    ws.on('error', reject);
  });
}

/** One request of the phone, and its answer (`{ id, result }` or `{ id, error }`). */
function callOf(phone, method, params) {
  return new Promise((resolve) => {
    const id = phone.nextId++;
    phone.replies.set(id, resolve);
    phone.ws.send(phone.channel.seal({ id, method, params }));
  });
}

module.exports = { callOf, pairPhone, startServer };
