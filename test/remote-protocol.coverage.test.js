// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What remote-protocol refuses: odd hellos, challenges, proofs and frames, and the constants it exports.
const test = require('node:test');
const assert = require('node:assert/strict');
const nacl = require('tweetnacl');

const P = require('../shared/src/remote-protocol.ts');

const protocol = P.createRemoteProtocol(nacl);
const desktop = nacl.box.keyPair();
const phone = nacl.box.keyPair();
const wire = (value) => JSON.parse(JSON.stringify(value));

/** The messages and states of a handshake, step by step. */
function steps(mode = 'auth', name = 'Test phone') {
  const hello = protocol.phoneHello(phone, { mode, name });
  const challenge = protocol.desktopChallenge(wire(hello.message), desktop);
  return { hello, challenge };
}

/** A proof for `challenge` with `plain` inside its box, signed by the phone for the desktop. */
function proofOf(plain) {
  const nonce = nacl.randomBytes(24);
  return { t: 'proof', nonce: P.toBase64(nonce), box: P.toBase64(nacl.box(plain, nonce, desktop.publicKey, phone.secretKey)) };
}

test('the protocol constants', () => {
  assert.equal(P.PROTOCOL_VERSION, 1);
  assert.equal(P.KEY_BYTES, 32);
  assert.equal(P.DIRECTION_TO_PHONE, 1);
  assert.equal(P.DIRECTION_TO_DESKTOP, 2);
});

test('equalBytes compares content and length, and a missing side is never equal', () => {
  assert.equal(P.equalBytes(Uint8Array.of(1, 2, 3), Uint8Array.of(1, 2, 3)), true);
  assert.equal(P.equalBytes(Uint8Array.of(1, 2, 3), Uint8Array.of(1, 2, 4)), false);
  assert.equal(P.equalBytes(Uint8Array.of(1, 2), Uint8Array.of(1, 2, 3)), false);
  assert.equal(P.equalBytes(Uint8Array.of(), Uint8Array.of()), true);
  assert.equal(P.equalBytes(undefined, Uint8Array.of(1)), false);
  assert.equal(P.equalBytes(Uint8Array.of(1), null), false);
});

test('a channel writes its own direction in each frame\'s nonce and counts up', () => {
  const key = nacl.randomBytes(32);
  const toPhone = protocol.createChannel(key, P.DIRECTION_TO_PHONE);
  const toDesktop = protocol.createChannel(key, P.DIRECTION_TO_DESKTOP);
  const first = toPhone.seal({ n: 1 });
  const second = toPhone.seal({ n: 2 });
  assert.equal(first[0], P.DIRECTION_TO_PHONE);
  assert.equal(first[23], 1);
  assert.equal(second[23], 2);
  assert.equal(toDesktop.seal({})[0], P.DIRECTION_TO_DESKTOP);
  assert.deepEqual(toDesktop.open(second), { n: 2 });
  assert.throws(() => toDesktop.open(first), /Replayed frame/, 'an older counter than the last one seen');
});

test('a channel opens a frame given as an ArrayBuffer, and refuses one with no body', () => {
  const key = nacl.randomBytes(32);
  const sender = protocol.createChannel(key, P.DIRECTION_TO_PHONE);
  const receiver = protocol.createChannel(key, P.DIRECTION_TO_DESKTOP);
  const frame = sender.seal({ ok: true });
  assert.deepEqual(receiver.open(frame.buffer.slice(frame.byteOffset, frame.byteOffset + frame.length)), { ok: true });
  assert.throws(() => receiver.open(new Uint8Array(24)), /Frame too short/);
  assert.throws(() => receiver.open(new ArrayBuffer(0)), /Frame too short/);
});

test('the desktop refuses a hello that is not one, has another mode, or carries a key of the wrong size', () => {
  const { hello } = steps();
  assert.throws(() => protocol.desktopChallenge(null, desktop), /Expected hello/);
  assert.throws(() => protocol.desktopChallenge({ ...hello.message, t: 'proof' }, desktop), /Expected hello/);
  assert.throws(() => protocol.desktopChallenge({ ...hello.message, mode: 'both' }, desktop), /Unknown mode/);
  const short = P.toBase64(nacl.randomBytes(16));
  assert.throws(() => protocol.desktopChallenge({ ...hello.message, device: short }, desktop), /Invalid key/);
  assert.throws(() => protocol.desktopChallenge({ ...hello.message, eph: short }, desktop), /Invalid key/);
  assert.throws(() => protocol.desktopChallenge({ ...hello.message, device: 'not base64!' }, desktop), /Invalid base64/);
});

test('the desktop keeps the name a pairing phone gives, and none from one that sends a name that is not text', () => {
  assert.equal(steps('pair', 'My phone').challenge.state.name, 'My phone');
  assert.equal(steps('auth').challenge.state.name, '');
  const { hello } = steps('pair');
  assert.equal(protocol.desktopChallenge({ ...hello.message, name: 42 }, desktop).state.name, '');
});

test('a hello sets the name only when pairing', () => {
  assert.equal('name' in protocol.phoneHello(phone, { mode: 'auth', name: 'x' }).message, false);
  assert.equal(protocol.phoneHello(phone, { mode: 'pair' }).message.name, '');
  assert.equal(protocol.phoneHello(phone).message.mode, 'auth');
});

test('the desktop refuses a proof that is not one or has the wrong length', () => {
  const { challenge } = steps('auth');
  assert.throws(() => protocol.desktopVerifyProof(null, challenge.state, desktop), /Expected proof/);
  assert.throws(() => protocol.desktopVerifyProof({ t: 'hello' }, challenge.state, desktop), /Expected proof/);
  assert.throws(() => protocol.desktopVerifyProof(proofOf(nacl.randomBytes(40)), challenge.state, desktop), /wrong length/);
  assert.throws(() => protocol.desktopVerifyProof({ t: 'proof', nonce: P.toBase64(nacl.randomBytes(24)), box: P.toBase64(nacl.randomBytes(80)) }, challenge.state, desktop), /failed to decrypt/);
});

test('a pairing proof must carry the code, and a proof for the other mode is the wrong length', () => {
  const pairing = steps('pair').challenge;
  const auth = steps('auth').challenge;
  assert.throws(() => protocol.desktopVerifyProof(proofOf(nacl.randomBytes(64)), pairing.state, desktop), /wrong length/);
  assert.throws(() => protocol.desktopVerifyProof(proofOf(nacl.randomBytes(96)), auth.state, desktop), /wrong length/);
});

test('the desktop refuses a proof for another challenge or another ephemeral key', () => {
  const { challenge } = steps('auth');
  const wrongChallenge = Uint8Array.from([...nacl.randomBytes(32), ...challenge.state.phoneEph]);
  assert.throws(() => protocol.desktopVerifyProof(proofOf(wrongChallenge), challenge.state, desktop), /Wrong challenge/);
  const wrongEph = Uint8Array.from([...challenge.state.challenge, ...nacl.randomBytes(32)]);
  assert.throws(() => protocol.desktopVerifyProof(proofOf(wrongEph), challenge.state, desktop), /Ephemeral key mismatch/);
});

test('the phone refuses a challenge that is not one, is of another version, or is not from the desktop it expects', () => {
  const { hello, challenge } = steps('auth');
  const message = wire(challenge.message);
  const answer = (m, key = desktop.publicKey, code) => protocol.phoneAnswer(m, hello.state, { device: phone, desktopPublicKey: key, pairingCode: code });
  assert.throws(() => answer(null), /Expected challenge/);
  assert.throws(() => answer({ ...message, t: 'hello' }), /Expected challenge/);
  assert.throws(() => answer({ ...message, v: 2 }), /Unsupported protocol version 2/);
  assert.throws(() => answer(message, nacl.box.keyPair().publicKey), /not from this desktop/);
  assert.throws(() => answer({ ...message, eph: P.toBase64(nacl.randomBytes(32)) }), /Ephemeral key mismatch/);
  assert.throws(() => answer({ ...message, eph: P.toBase64(nacl.randomBytes(8)) }), /Invalid key/);
});

test('a phone that is pairing needs the 32-byte code from the QR', () => {
  const { hello, challenge } = steps('pair');
  const message = wire(challenge.message);
  const answer = (code) => protocol.phoneAnswer(message, hello.state, { device: phone, desktopPublicKey: desktop.publicKey, pairingCode: code });
  assert.throws(() => answer(undefined), /Pairing needs the code/);
  assert.throws(() => answer(null), /Pairing needs the code/);
  assert.throws(() => answer(nacl.randomBytes(8)), /Pairing needs the code/);
  const code = nacl.randomBytes(32);
  const proof = answer(code);
  const verified = protocol.desktopVerifyProof(wire(proof.message), challenge.state, desktop);
  assert.deepEqual(verified.pairingCode, code);
  assert.deepEqual(verified.devicePublicKey, phone.publicKey);
  assert.deepEqual(verified.channel.open(proof.channel.seal({ hi: 1 })), { hi: 1 });
});

test('an authenticated connection has no pairing code', () => {
  const { hello, challenge } = steps('auth');
  const proof = protocol.phoneAnswer(wire(challenge.message), hello.state, { device: phone, desktopPublicKey: desktop.publicKey });
  assert.equal(protocol.desktopVerifyProof(wire(proof.message), challenge.state, desktop).pairingCode, null);
});
