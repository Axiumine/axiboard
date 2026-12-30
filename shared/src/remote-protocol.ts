// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The remote-access wire protocol, shared by the desktop server and the mobile
// app (which copies this file). It only needs tweetnacl, passed in, and uses
// nothing from Node, so the same code runs on both ends.
//
// Every connection starts with a handshake in JSON text frames:
//
//   phone → desktop  hello     { t, v, mode: 'auth'|'pair', device, eph, name? }
//   desktop → phone  challenge { t, v, eph, nonce, box }
//                    box = nacl.box(challenge(32) ‖ desktopEph(32)) from the
//                    desktop's static key to the phone's key
//   phone → desktop  proof     { t, nonce, box }
//                    box = nacl.box(challenge(32) ‖ phoneEph(32) [‖ pairingCode(32)])
//                    from the phone's key to the desktop's static key
//
// Opening the challenge proves the desktop holds the key from the QR code;
// opening the proof proves the phone holds a paired key (or the pairing
// code). Both ephemeral keys are inside a box, so neither can be swapped, and
// the session key is nacl.box.before(phoneEph, desktopEph): new for every
// connection. A replayed proof fails because the challenge is new each time.
//
// After the handshake every frame is binary: nonce(24) ‖ ciphertext. The
// nonce's first byte is the direction and its last eight bytes a counter that
// must grow, so a frame cannot be replayed or reflected back.

type KeyPair = { publicKey: Uint8Array; secretKey: Uint8Array };

type Channel = {
  /** Encrypt a JSON-able value into one binary frame; throws when it is longer than MAX_MESSAGE_LENGTH. */
  seal(value: unknown): Uint8Array;
  /** Decrypt one binary frame into the value the other end sent, which nothing has checked; throws on tampering, replay or a wrong direction. */
  open(frame: Uint8Array | ArrayBuffer): unknown;
};

type HelloMessage = { t: 'hello'; v: number; mode: 'auth' | 'pair'; device: string; eph: string; name?: string };
type ChallengeMessage = { t: 'challenge'; v: number; eph: string; nonce: string; box: string };
type ProofMessage = { t: 'proof'; nonce: string; box: string };
type PhoneState = { mode: 'auth' | 'pair'; ephemeral: KeyPair };
/** What the desktop keeps between its challenge and the phone's proof. */
type DesktopState = {
  mode: 'auth' | 'pair';
  devicePublicKey: Uint8Array;
  phoneEph: Uint8Array;
  ephemeral: KeyPair;
  challenge: Uint8Array;
  name: string;
};

/** A message of the handshake as it arrives: parsed from the other end's text, so nothing in it is what its type promises. */
type Arrived<T> = { readonly [K in keyof T]?: unknown } | null | undefined;

/** What the phone answers a challenge with: its own keys, the desktop's key from the QR code, and the code when pairing. */
type AnswerKeys = { device: KeyPair; desktopPublicKey: Uint8Array; pairingCode?: Uint8Array | null };

type RemoteProtocol = {
  phoneHello(device: KeyPair, options?: { mode?: 'auth' | 'pair'; name?: string }): { message: HelloMessage; state: PhoneState };
  phoneAnswer(challenge: ChallengeMessage, state: PhoneState, keys: AnswerKeys): { message: ProofMessage; channel: Channel };
  desktopChallenge(hello: HelloMessage, identity: KeyPair): { message: ChallengeMessage; state: DesktopState };
  desktopVerifyProof(proof: ProofMessage, state: DesktopState, identity: KeyPair): { channel: Channel; devicePublicKey: Uint8Array; pairingCode: Uint8Array | null };
  createChannel(sharedKey: Uint8Array, sendDirection: number): Channel;
};

/** The few functions of tweetnacl this file calls (tweetnacl itself is passed in). */
type NaclLike = {
  box: {
    (message: Uint8Array, nonce: Uint8Array, publicKey: Uint8Array, secretKey: Uint8Array): Uint8Array;
    open: {
      (box: Uint8Array, nonce: Uint8Array, publicKey: Uint8Array, secretKey: Uint8Array): Uint8Array | null;
      after(box: Uint8Array, nonce: Uint8Array, key: Uint8Array): Uint8Array | null;
    };
    after(message: Uint8Array, nonce: Uint8Array, key: Uint8Array): Uint8Array;
    before(publicKey: Uint8Array, secretKey: Uint8Array): Uint8Array;
    keyPair(): KeyPair;
  };
  randomBytes(length: number): Uint8Array;
};

const PROTOCOL_VERSION = 1;
const KEY_BYTES = 32;
/** The longest message either end sends, in characters of its JSON: past it the other end could not take it in anyway. */
const MAX_MESSAGE_LENGTH = 64 * 1024 * 1024;
const NONCE_BYTES = 24;
const DIRECTION_TO_PHONE = 1;
const DIRECTION_TO_DESKTOP = 2;

// --- base64 (no Buffer on the phone) ---

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_INDEX = new Map<string, number>(Array.from(B64, (c, i): [string, number] => [c, i]));

/** The byte at `at`; past the end, 0. */
const byteAt = (bytes: Uint8Array, at: number): number => bytes.at(at) ?? 0;

function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (byteAt(bytes, i) << 16) | (byteAt(bytes, i + 1) << 8) | byteAt(bytes, i + 2);
    out += B64.charAt((n >> 18) & 63) + B64.charAt((n >> 12) & 63);
    out += i + 1 < bytes.length ? B64.charAt((n >> 6) & 63) : '=';
    out += i + 2 < bytes.length ? B64.charAt(n & 63) : '=';
  }
  return out;
}

function fromBase64(text: unknown): Uint8Array {
  if (typeof text !== 'string' || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) {
    throw new Error('Invalid base64');
  }
  // One byte less for each = at the end: the text has two of them at most.
  const padding = Number(text.endsWith('=')) + Number(text.endsWith('=='));
  const bytes = new Uint8Array((text.length / 4) * 3 - padding);
  let j = 0;
  // The padding is no digit: it counts as 0.
  const sextet = (at: number): number => B64_INDEX.get(text.charAt(at)) ?? 0;
  for (let i = 0; i < text.length; i += 4) {
    const n = (sextet(i) << 18) | (sextet(i + 1) << 12) | (sextet(i + 2) << 6) | sextet(i + 3);
    if (j < bytes.length) bytes[j++] = (n >> 16) & 255;
    if (j < bytes.length) bytes[j++] = (n >> 8) & 255;
    if (j < bytes.length) bytes[j++] = n & 255;
  }
  return bytes;
}

// --- UTF-8 (React Native's engine is not guaranteed a TextDecoder) ---

/** The code point at `i`: a surrogate pair is one, and a lone surrogate is U+FFFD. */
function pointAt(text: string, i: number): number {
  const unit = text.charCodeAt(i);
  if (unit < 0xd800 || unit > 0xdfff) return unit;
  const low = text.charCodeAt(i + 1);
  return unit < 0xdc00 && low >= 0xdc00 && low <= 0xdfff ? 0x10000 + ((unit - 0xd800) << 10) + (low - 0xdc00) : 0xfffd;
}

function utf8Length(text: string): number {
  let length = 0;
  for (let i = 0; i < text.length; i++) {
    const code = pointAt(text, i);
    if (code < 0x80) length += 1;
    else if (code < 0x800) length += 2;
    else if (code < 0x10000) length += 3;
    else {
      length += 4;
      i++;
    }
  }
  return length;
}

/** Written straight into bytes: an array of numbers takes many times the memory, and V8 stops one at 2^27 elements. */
function encodeUtf8(text: string): Uint8Array {
  const bytes = new Uint8Array(utf8Length(text));
  let j = 0;
  for (let i = 0; i < text.length; i++) {
    const code = pointAt(text, i);
    if (code < 0x80) {
      bytes[j++] = code;
      continue;
    }
    if (code < 0x800) bytes[j++] = 0xc0 | (code >> 6);
    else {
      if (code < 0x10000) bytes[j++] = 0xe0 | (code >> 12);
      else {
        bytes[j++] = 0xf0 | (code >> 18);
        bytes[j++] = 0x80 | ((code >> 12) & 63);
        i++;
      }
      bytes[j++] = 0x80 | ((code >> 6) & 63);
    }
    bytes[j++] = 0x80 | (code & 63);
  }
  return bytes;
}

function decodeUtf8(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const b = byteAt(bytes, i);
    let code: number, extra: number;
    if (b < 0x80) {
      code = b;
      extra = 0;
    } else if (b >= 0xf0) {
      code = b & 7;
      extra = 3;
    } else if (b >= 0xe0) {
      code = b & 15;
      extra = 2;
    } else if (b >= 0xc0) {
      code = b & 31;
      extra = 1;
    } else {
      out += '\ufffd';
      i++;
      continue;
    }
    // A sequence cut off at the end of the input.
    if (extra && i + extra >= bytes.length) {
      out += '\ufffd';
      break;
    }
    for (let k = 1; k <= extra; k++) code = (code << 6) | (byteAt(bytes, i + k) & 63);
    i += extra + 1;
    out += String.fromCodePoint(code);
  }
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function equalBytes(a: Uint8Array | null | undefined, b: Uint8Array | null | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= byteAt(a, i) ^ byteAt(b, i);
  return diff === 0;
}

function keyFromBase64(text: unknown): Uint8Array {
  const key = fromBase64(text);
  if (key.length !== KEY_BYTES) throw new Error('Invalid key');
  return key;
}

/** The JSON of a message, refused when it is too long to send. */
function messageText(value: unknown): string {
  const text = JSON.stringify(value);
  if (text.length > MAX_MESSAGE_LENGTH) throw new Error(`The message is too large to send (${Math.round(text.length / (1024 * 1024))} MB)`);
  return text;
}

/** A nonce for a frame: direction byte, zeros, then the counter (big-endian). */
function frameNonce(direction: number, counter: number): Uint8Array {
  const nonce = new Uint8Array(NONCE_BYTES);
  nonce[0] = direction;
  // Counters stay well below 2^53; split into two 32-bit halves.
  const high = Math.floor(counter / 0x100000000);
  const low = counter >>> 0;
  nonce[16] = (high >>> 24) & 255;
  nonce[17] = (high >>> 16) & 255;
  nonce[18] = (high >>> 8) & 255;
  nonce[19] = high & 255;
  nonce[20] = (low >>> 24) & 255;
  nonce[21] = (low >>> 16) & 255;
  nonce[22] = (low >>> 8) & 255;
  nonce[23] = low & 255;
  return nonce;
}

function nonceCounter(nonce: Uint8Array): number {
  let high = 0,
    low = 0;
  for (let i = 16; i < 20; i++) high = high * 256 + byteAt(nonce, i);
  for (let i = 20; i < 24; i++) low = low * 256 + byteAt(nonce, i);
  return high * 0x100000000 + low;
}

/**
 * The encrypted channel after the handshake. `sendDirection` is the
 * direction this end writes; the other end's frames must carry the other one.
 */
function createChannel(nacl: NaclLike, sharedKey: Uint8Array, sendDirection: number): Channel {
  const receiveDirection = sendDirection === DIRECTION_TO_PHONE ? DIRECTION_TO_DESKTOP : DIRECTION_TO_PHONE;
  let sent = 0;
  let lastReceived = 0;
  return {
    /** Encrypt a JSON-able value into one binary frame. */
    seal(value: unknown): Uint8Array {
      sent += 1;
      const nonce = frameNonce(sendDirection, sent);
      const box = nacl.box.after(encodeUtf8(messageText(value)), nonce, sharedKey);
      return concat(nonce, box);
    },
    /** Decrypt one binary frame; throws on tampering, replay or a wrong direction. */
    open(frame: Uint8Array | ArrayBuffer): unknown {
      const bytes = frame instanceof Uint8Array ? frame : new Uint8Array(frame);
      if (bytes.length <= NONCE_BYTES) throw new Error('Frame too short');
      const nonce = bytes.subarray(0, NONCE_BYTES);
      if (nonce[0] !== receiveDirection) throw new Error('Frame from the wrong direction');
      const counter = nonceCounter(nonce);
      if (counter <= lastReceived) throw new Error('Replayed frame');
      const plain = nacl.box.open.after(bytes.subarray(NONCE_BYTES), nonce, sharedKey);
      if (!plain) throw new Error('Frame failed to decrypt');
      lastReceived = counter;
      return JSON.parse(decodeUtf8(plain));
    },
  };
}

// --- Desktop side ---

/**
 * Answer a phone's hello. Returns the challenge message to send and the
 * state needed to check the proof.
 */
function desktopChallenge(nacl: NaclLike, hello: Arrived<HelloMessage>, identity: KeyPair): { message: ChallengeMessage; state: DesktopState } {
  if (!hello || hello.t !== 'hello') throw new Error('Expected hello');
  if (hello.v !== PROTOCOL_VERSION) throw new Error(`Unsupported protocol version ${String(hello.v)}`);
  if (hello.mode !== 'auth' && hello.mode !== 'pair') throw new Error('Unknown mode');
  const devicePublicKey = keyFromBase64(hello.device);
  const phoneEph = keyFromBase64(hello.eph);
  const ephemeral = nacl.box.keyPair();
  const challenge = nacl.randomBytes(KEY_BYTES);
  const nonce = nacl.randomBytes(NONCE_BYTES);
  const box = nacl.box(concat(challenge, ephemeral.publicKey), nonce, devicePublicKey, identity.secretKey);
  return {
    message: { t: 'challenge', v: PROTOCOL_VERSION, eph: toBase64(ephemeral.publicKey), nonce: toBase64(nonce), box: toBase64(box) },
    state: { mode: hello.mode, devicePublicKey, phoneEph, ephemeral, challenge, name: typeof hello.name === 'string' ? hello.name : '' },
  };
}

/**
 * Check a phone's proof. Returns { channel, devicePublicKey, pairingCode }
 * (the code only when pairing, for the caller to check), or throws.
 */
function desktopVerifyProof(nacl: NaclLike, proof: Arrived<ProofMessage>, state: DesktopState, identity: KeyPair): { channel: Channel; devicePublicKey: Uint8Array; pairingCode: Uint8Array | null } {
  if (!proof || proof.t !== 'proof') throw new Error('Expected proof');
  const plain = nacl.box.open(fromBase64(proof.box), fromBase64(proof.nonce), state.devicePublicKey, identity.secretKey);
  if (!plain) throw new Error('Proof failed to decrypt');
  const expected = state.mode === 'pair' ? 3 * KEY_BYTES : 2 * KEY_BYTES;
  if (plain.length !== expected) throw new Error('Proof has the wrong length');
  if (!equalBytes(plain.subarray(0, KEY_BYTES), state.challenge)) throw new Error('Wrong challenge');
  if (!equalBytes(plain.subarray(KEY_BYTES, 2 * KEY_BYTES), state.phoneEph)) throw new Error('Ephemeral key mismatch');
  const sharedKey = nacl.box.before(state.phoneEph, state.ephemeral.secretKey);
  return {
    channel: createChannel(nacl, sharedKey, DIRECTION_TO_PHONE),
    devicePublicKey: state.devicePublicKey,
    pairingCode: state.mode === 'pair' ? plain.subarray(2 * KEY_BYTES) : null,
  };
}

// --- Phone side ---

/** Start a connection: the hello to send and the state for the challenge. */
function phoneHello(nacl: NaclLike, device: KeyPair, { mode = 'auth', name = '' }: { mode?: 'auth' | 'pair'; name?: string } = {}): { message: HelloMessage; state: PhoneState } {
  const ephemeral = nacl.box.keyPair();
  const hello: HelloMessage = { t: 'hello', v: PROTOCOL_VERSION, mode, device: toBase64(device.publicKey), eph: toBase64(ephemeral.publicKey) };
  if (mode === 'pair') hello.name = name;
  return { message: hello, state: { mode, ephemeral } };
}

/** What the proof seals: the desktop's challenge and the phone's key of this connection, then the code when pairing. */
function proofParts(challenge: Uint8Array, { mode, ephemeral }: PhoneState, pairingCode: Uint8Array | null): Uint8Array[] {
  const parts = [challenge, ephemeral.publicKey];
  if (mode !== 'pair') return parts;
  if (!pairingCode || pairingCode.length !== KEY_BYTES) throw new Error('Pairing needs the code from the QR');
  return [...parts, pairingCode];
}

/**
 * Check the desktop's challenge against the key from the QR code and build
 * the proof. Returns { message, channel }, or throws.
 */
function phoneAnswer(nacl: NaclLike, challengeMessage: Arrived<ChallengeMessage>, state: PhoneState, keys: AnswerKeys): { message: ProofMessage; channel: Channel } {
  const { device, desktopPublicKey, pairingCode = null } = keys;
  if (!challengeMessage || challengeMessage.t !== 'challenge') throw new Error('Expected challenge');
  if (challengeMessage.v !== PROTOCOL_VERSION) throw new Error(`Unsupported protocol version ${String(challengeMessage.v)}`);
  const plain = nacl.box.open(fromBase64(challengeMessage.box), fromBase64(challengeMessage.nonce), desktopPublicKey, device.secretKey);
  if (!plain || plain.length !== 2 * KEY_BYTES) throw new Error('Challenge is not from this desktop');
  const challenge = plain.subarray(0, KEY_BYTES);
  const desktopEph = plain.subarray(KEY_BYTES);
  if (!equalBytes(desktopEph, keyFromBase64(challengeMessage.eph))) throw new Error('Ephemeral key mismatch');
  const parts = proofParts(challenge, state, pairingCode);
  const nonce = nacl.randomBytes(NONCE_BYTES);
  const box = nacl.box(concat(...parts), nonce, desktopPublicKey, device.secretKey);
  const sharedKey = nacl.box.before(desktopEph, state.ephemeral.secretKey);
  return {
    message: { t: 'proof', nonce: toBase64(nonce), box: toBase64(box) },
    channel: createChannel(nacl, sharedKey, DIRECTION_TO_DESKTOP),
  };
}

function createRemoteProtocol(nacl: NaclLike): RemoteProtocol {
  return {
    desktopChallenge: (hello, identity) => desktopChallenge(nacl, hello, identity),
    desktopVerifyProof: (proof, state, identity) => desktopVerifyProof(nacl, proof, state, identity),
    phoneHello: (device, options = {}) => phoneHello(nacl, device, options),
    phoneAnswer: (challengeMessage, state, keys) => phoneAnswer(nacl, challengeMessage, state, keys),
    createChannel: (sharedKey, sendDirection) => createChannel(nacl, sharedKey, sendDirection),
  };
}

export type { AnswerKeys, KeyPair, Channel, HelloMessage, ChallengeMessage, ProofMessage, PhoneState, DesktopState, RemoteProtocol, NaclLike };

export { PROTOCOL_VERSION, KEY_BYTES, MAX_MESSAGE_LENGTH, DIRECTION_TO_PHONE, DIRECTION_TO_DESKTOP, createRemoteProtocol, toBase64, fromBase64, encodeUtf8, decodeUtf8, equalBytes };
