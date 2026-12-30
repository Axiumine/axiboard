// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who may connect to the remote-access server: the desktop's own key pair,
// the paired devices, and the one pairing that can be open at a time.
//
// Stored in the settings table, so no schema change is needed:
// `remoteAccessIdentity` ({ publicKey, secretKey }, base64), `remoteDevices`
// ([{ id, name, publicKey, pairedAt, lastSeenAt }]) and `remoteAccessKey`. The
// secret key never leaves this machine; a device is known by its public key.

import crypto from 'crypto';
import { toBase64, fromBase64, equalBytes, KEY_BYTES } from '../../shared/src/remote-protocol';
import { narrowed } from '../common/narrow';
import { fieldsOf } from '../common/unknown-values';

export const PAIRING_TTL_MS = 2 * 60 * 1000;
/** A code copied as a link has to reach the other computer first (a message, a shared clipboard). */
export const PAIRING_LINK_TTL_MS = 10 * 60 * 1000;
export const PAIRING_MAX_FAILURES = 5;
const MAX_DEVICE_NAME = 80;

const isText = (value: unknown): value is string => typeof value === 'string';

/** The desktop's key pair (tweetnacl's box.keyPair). */
export interface KeyPair {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
}

/** What this module uses of tweetnacl. */
export interface RemoteNacl {
  box: { keyPair(): KeyPair };
  randomBytes(length: number): Uint8Array;
}

/** A paired phone, as stored in the `remoteDevices` setting. */
export interface RemoteDevice {
  id: string;
  name: string;
  publicKey: string;
  pairedAt: number;
  lastSeenAt: number | null;
  /** Its app knows what another device sends it (send-model.ts). */
  takesSent?: boolean;
}

interface Pairing {
  code: Uint8Array;
  expiresAt: number;
  failures: number;
}

interface Settings {
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => void;
}

/** The desktop's key pair, made the first time it is asked for. */
function storedIdentity({ getSetting, setSetting }: Settings, nacl: RemoteNacl): KeyPair {
  const stored = fieldsOf(getSetting('remoteAccessIdentity'));
  if (stored.publicKey && stored.secretKey) {
    return { publicKey: fromBase64(narrowed(stored.publicKey, isText, 'a stored key')), secretKey: fromBase64(narrowed(stored.secretKey, isText, 'a stored key')) };
  }
  const pair = nacl.box.keyPair();
  setSetting('remoteAccessIdentity', { publicKey: toBase64(pair.publicKey), secretKey: toBase64(pair.secretKey) });
  return pair;
}

/**
 * The access key: random, made once, given to a phone only by the pairing QR
 * or inside its encrypted connection. A phone puts it in the address of every
 * connection, so the server can turn away anyone else before the handshake.
 */
function storedAccessKey({ getSetting, setSetting }: Settings): string {
  const stored = getSetting('remoteAccessKey');
  if (typeof stored === 'string' && stored) return stored;
  const key = crypto.randomBytes(16).toString('base64url');
  setSetting('remoteAccessKey', key);
  return key;
}

/** The list as this module stored it: what is in it is not looked at again. */
const isDeviceList = (list: unknown): list is RemoteDevice[] => Array.isArray(list);

function storedDevices({ getSetting }: Settings): RemoteDevice[] {
  const list = getSetting('remoteDevices');
  return isDeviceList(list) ? list : [];
}

/** The one pairing that can be open at a time. */
function createPairings(nacl: RemoteNacl, now: () => number) {
  let pairing: Pairing | null = null; // { code, expiresAt, failures }

  /** Open a pairing: a fresh one-time code, valid for two minutes, or ten when it travels as a link. Replaces any open one. */
  function start({ asLink = false }: { asLink?: boolean } = {}): { code: Uint8Array; expiresAt: number } {
    pairing = { code: nacl.randomBytes(KEY_BYTES), expiresAt: now() + (asLink ? PAIRING_LINK_TTL_MS : PAIRING_TTL_MS), failures: 0 };
    return { code: pairing.code, expiresAt: pairing.expiresAt };
  }

  function cancel(): void {
    pairing = null;
  }

  function isOpen(): boolean {
    if (pairing && now() > pairing.expiresAt) pairing = null;
    return !!pairing;
  }

  /**
   * Uses up the open pairing with a code from a proof; why not, when it cannot.
   * The code works once. Too many wrong codes close the pairing.
   */
  function take(code: Uint8Array | null): string | null {
    if (!isOpen() || !pairing) return 'No pairing is open';
    if (!code || !equalBytes(code, pairing.code)) {
      pairing.failures += 1;
      if (pairing.failures >= PAIRING_MAX_FAILURES) pairing = null;
      return 'Wrong pairing code';
    }
    pairing = null;
    return null;
  }

  return { start, cancel, isOpen, take };
}

const asText = (value: unknown): string => String(value);

/** The name a phone gives itself, cut to what is kept; "Phone" for none. */
const deviceName = (name: unknown): string =>
  asText(name || '')
    .trim()
    .slice(0, MAX_DEVICE_NAME) || 'Phone';

/** The paired devices, as the settings keep them. */
function createDevices(settings: Settings, now: () => number) {
  const devices = (): RemoteDevice[] => storedDevices(settings);

  /** The paired device with this public key, or null. */
  function findDevice(publicKey: Uint8Array): RemoteDevice | null {
    const key = toBase64(publicKey);
    return devices().find((d) => d.publicKey === key) || null;
  }

  /** The device that just paired with this key, added unless it was paired before. */
  function addDevice(publicKey: Uint8Array, name: unknown): RemoteDevice {
    const key = toBase64(publicKey);
    const existing = devices().find((d) => d.publicKey === key);
    if (existing) return existing;
    const device: RemoteDevice = {
      id: crypto.randomUUID(),
      name: deviceName(name),
      publicKey: key,
      pairedAt: now(),
      lastSeenAt: null,
    };
    settings.setSetting('remoteDevices', [...devices(), device]);
    return device;
  }

  function changeDevice(id: string, change: Partial<RemoteDevice>): void {
    settings.setSetting(
      'remoteDevices',
      devices().map((d) => (d.id === id ? { ...d, ...change } : d)),
    );
  }

  /** Forget a device. It cannot connect again until it is paired again. */
  function revokeDevice(id: string): boolean {
    const list = devices();
    const kept = list.filter((d) => d.id !== id);
    if (kept.length === list.length) return false;
    settings.setSetting('remoteDevices', kept);
    return true;
  }

  /** Devices as the desktop UI shows them: no keys. */
  function listDevices() {
    return devices().map(({ id, name, pairedAt, lastSeenAt }) => ({ id, name, pairedAt, lastSeenAt }));
  }

  return { devices, findDevice, addDevice, changeDevice, revokeDevice, listDevices };
}

export function createRemoteAuth({ nacl, getSetting, setSetting, now = () => Date.now() }: { nacl: RemoteNacl; getSetting: (key: string) => unknown; setSetting: (key: string, value: unknown) => void; now?: () => number }) {
  const settings = { getSetting, setSetting };
  const pairings = createPairings(nacl, now);
  const { devices, findDevice, addDevice, changeDevice, revokeDevice, listDevices } = createDevices(settings, now);

  /** Check a pairing code from a proof and, if it matches, add the device. */
  function completePairing(code: Uint8Array | null, publicKey: Uint8Array, name?: unknown): { ok: false; error: string } | { ok: true; device: RemoteDevice } {
    const refused = pairings.take(code);
    if (refused) return { ok: false, error: refused };
    return { ok: true, device: addDevice(publicKey, name) };
  }

  return {
    identity: (): KeyPair => storedIdentity(settings, nacl),
    accessKey: (): string => storedAccessKey(settings),
    devices,
    findDevice,
    startPairing: pairings.start,
    cancelPairing: pairings.cancel,
    pairingOpen: pairings.isOpen,
    completePairing,
    changeDevice,
    touchDevice: (id: string) => changeDevice(id, { lastSeenAt: now() }),
    revokeDevice,
    listDevices,
  };
}
