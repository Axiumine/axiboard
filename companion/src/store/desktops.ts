// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as SecureStore from 'expo-secure-store';

import { fromBase64, toBase64, type KeyPair } from '@axiboard/shared/remote-protocol';
import type { DesktopLink, Hello, InternetRoutes, RouteName } from '@/remote/client';
import { screenKeyName } from '@/screen-yes/key';

import { removeSigningKey } from '../../modules/axiboard-signing';

// The computers this phone is paired with, in the keychain (iOS) or the
// Keystore-backed store (Android): each holds this phone's secret key for it.

export type SavedDesktop = {
  /** This phone's id on that computer. */
  deviceId: string;
  name: string;
  addresses: string[];
  port: number;
  desktopKey: string;
  devicePublicKey: string;
  deviceSecretKey: string;
  pairedAt: number;
  lastAddress?: string;
  /** The computer's access key, carried by every connection. */
  accessKey?: string;
  /** Its ways in from the Internet. */
  internet?: InternetRoutes;
  /** The way chosen at the top of the sessions: the local network when not set. */
  route?: RouteName;
  /** `name` was given here, not by the computer: pairing with it again keeps it. */
  renamed?: boolean;
};

const INDEX_KEY = 'desktops';
const ACTIVE_KEY = 'desktops.active';
const itemKey = (deviceId: string) => `desktop.${deviceId}`;

// The index is read, changed and written back: one change at a time, in the order asked.
let changes: Promise<unknown> = Promise.resolve();
function inTurn<T>(change: () => Promise<T>): Promise<T> {
  const done = changes.then(change, change);
  changes = done.catch(() => {});
  return done;
}

/** Rejects when the keychain does not give it: taken for empty, the next change would lose every computer. */
async function readIndex(): Promise<string[]> {
  const stored = await SecureStore.getItemAsync(INDEX_KEY);
  try {
    const list = JSON.parse(stored || '[]');
    return Array.isArray(list) ? list.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/** One computer of the index, or null when it is not there or cannot be read. */
async function readDesktop(id: string): Promise<SavedDesktop | null> {
  try {
    const raw = await SecureStore.getItemAsync(itemKey(id));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function loadDesktops(): Promise<SavedDesktop[]> {
  const desktops: SavedDesktop[] = [];
  for (const id of await readIndex()) {
    const desktop = await readDesktop(id);
    if (desktop) desktops.push(desktop);
  }
  return desktops;
}

/**
 * One entry per Axiboard, known by its key: pairing again with the same one used
 * to leave the old entry behind. The one in use stays, else the last paired.
 */
export function onePerComputer(desktops: readonly SavedDesktop[], activeId?: string | null): SavedDesktop[] {
  const kept = new Map<string, SavedDesktop>();
  for (const desktop of desktops) {
    const other = kept.get(desktop.desktopKey);
    if (!other || desktop.deviceId === activeId || (other.deviceId !== activeId && desktop.pairedAt > other.pairedAt)) {
      kept.set(desktop.desktopKey, desktop);
    }
  }
  return [...kept.values()];
}

/** The paired computers, in the order they were paired, and the one to connect to. */
export async function loadPaired(): Promise<{ desktops: SavedDesktop[]; active: SavedDesktop | null }> {
  const activeId = await SecureStore.getItemAsync(ACTIVE_KEY);
  const desktops = onePerComputer(await loadDesktops(), activeId);
  return { desktops, active: desktops.find((d) => d.deviceId === activeId) || desktops[0] || null };
}

export function saveDesktop(desktop: SavedDesktop, { makeActive = false } = {}): Promise<void> {
  return inTurn(async () => {
    await SecureStore.setItemAsync(itemKey(desktop.deviceId), JSON.stringify(desktop));
    const index = await readIndex();
    if (!index.includes(desktop.deviceId)) await SecureStore.setItemAsync(INDEX_KEY, JSON.stringify([...index, desktop.deviceId]));
    if (makeActive) await SecureStore.setItemAsync(ACTIVE_KEY, desktop.deviceId);
  });
}

/** The computer to connect to from now on, also after the app starts again. */
export function setActiveDesktop(deviceId: string): Promise<void> {
  return inTurn(() => SecureStore.setItemAsync(ACTIVE_KEY, deviceId));
}

/**
 * Forget a computer on this phone, with every older entry of it (hidden by
 * onePerComputer: left there, one would come back in its place). It stays
 * paired there until removed on the computer.
 */
export async function removeDesktop({ deviceId, desktopKey }: Pick<SavedDesktop, 'deviceId' | 'desktopKey'>): Promise<void> {
  await removeSigningKey(screenKeyName(desktopKey)).catch(() => {});
  await removeWhere((id, desktop) => id === deviceId || desktop?.desktopKey === desktopKey);
}

/** Forget the entries another pairing with the same computer left behind: `desktop` took their place. */
export function removeOlder({ deviceId, desktopKey }: Pick<SavedDesktop, 'deviceId' | 'desktopKey'>): Promise<void> {
  return removeWhere((id, desktop) => id !== deviceId && desktop?.desktopKey === desktopKey);
}

function removeWhere(goes: (id: string, desktop: SavedDesktop | null) => boolean): Promise<void> {
  return inTurn(async () => {
    const index = await readIndex();
    const gone: string[] = [];
    for (const id of index) if (goes(id, await readDesktop(id))) gone.push(id);
    if (!gone.length) return;
    for (const id of gone) await SecureStore.deleteItemAsync(itemKey(id));
    await SecureStore.setItemAsync(INDEX_KEY, JSON.stringify(index.filter((id) => !gone.includes(id))));
    const active = await SecureStore.getItemAsync(ACTIVE_KEY);
    if (active && gone.includes(active)) await SecureStore.deleteItemAsync(ACTIVE_KEY);
  });
}

/** Start again with no computer, when the keychain does not give those saved. */
export function removeAllDesktops(): Promise<void> {
  return inTurn(async () => {
    await SecureStore.setItemAsync(INDEX_KEY, '[]');
    await SecureStore.deleteItemAsync(ACTIVE_KEY);
  });
}

/** Where a computer is, to tell apart two of the same name (or two Axiboards on one computer). */
export function placeOf(desktop: Pick<SavedDesktop, 'addresses' | 'port' | 'lastAddress'>): string {
  const address = desktop.lastAddress && desktop.addresses.includes(desktop.lastAddress) ? desktop.lastAddress : desktop.addresses[0];
  return address ? `${address}:${desktop.port}` : `port ${desktop.port}`;
}

export function desktopFromPairing(pairing: { desktopName: string; addresses: string[]; port: number; desktopKey: Uint8Array; accessKey?: string; routes?: InternetRoutes }, device: KeyPair, hello: Hello, address: string, route: RouteName = 'lan'): SavedDesktop {
  return {
    deviceId: hello.device.id,
    name: hello.desktop || pairing.desktopName,
    addresses: pairing.addresses,
    port: pairing.port,
    desktopKey: toBase64(pairing.desktopKey),
    devicePublicKey: toBase64(device.publicKey),
    deviceSecretKey: toBase64(device.secretKey),
    pairedAt: Date.now(),
    lastAddress: address,
    // The hello is newer than the QR code.
    accessKey: hello.accessKey ?? pairing.accessKey,
    internet: hello.routes ?? pairing.routes ?? {},
    route,
  };
}

/**
 * The computer as its hello describes it: a newer access key and Internet
 * routes. Null when nothing changed, or when the computer (from before them)
 * says nothing about them.
 */
export function withHello(desktop: SavedDesktop, hello: Hello): SavedDesktop | null {
  const accessKey = hello.accessKey ?? desktop.accessKey;
  const internet = hello.routes ?? desktop.internet ?? {};
  if (accessKey === desktop.accessKey && JSON.stringify(internet) === JSON.stringify(desktop.internet ?? {})) return null;
  return { ...desktop, accessKey, internet };
}

export function linkOf(desktop: SavedDesktop): DesktopLink {
  // The address that worked last goes first.
  const addresses = desktop.lastAddress && desktop.addresses.includes(desktop.lastAddress) ? [desktop.lastAddress, ...desktop.addresses.filter((a) => a !== desktop.lastAddress)] : desktop.addresses;
  return {
    addresses,
    port: desktop.port,
    desktopKey: fromBase64(desktop.desktopKey),
    accessKey: desktop.accessKey,
    internet: desktop.internet,
    route: desktop.route,
  };
}

export function keyPairOf(desktop: SavedDesktop): KeyPair {
  return { publicKey: fromBase64(desktop.devicePublicKey), secretKey: fromBase64(desktop.deviceSecretKey) };
}
