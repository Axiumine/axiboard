// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The language servers of each paired device: a client of its own for each (headless.ts), known to the manager by an owner
// no window has, whose servers stop with the device's connection.

import { createHeadlessLsp, DEVICE_OWNER, type HeadlessLsp, type HeadlessManager } from './headless';

export type SessionManager = HeadlessManager & { closeOwner: (ownerId: number) => unknown };
type ProblemsListener = (device: object, filePath: string, diagnostics: unknown) => void;

interface DeviceSession {
  ownerId: number;
  lsp: HeadlessLsp;
}

export class DeviceSessions {
  private readonly manager: () => SessionManager;
  private readonly sessions = new Map<object, DeviceSession>();
  private readonly left = new WeakSet<object>();
  private nextOwner = DEVICE_OWNER;
  private listener: ProblemsListener = () => {};

  constructor(manager: () => SessionManager) {
    this.manager = manager;
  }

  /** Who hears what the servers find in the files the devices keep open. */
  onProblems(listener: ProblemsListener): void {
    this.listener = listener;
  }

  /** The client of a device, made the first time it asks. */
  of(device: object): HeadlessLsp {
    const known = this.sessions.get(device);
    if (known) return known.lsp;
    const ownerId = this.nextOwner--;
    const lsp = createHeadlessLsp(() => this.managerFor(device), { ownerId, onProblems: (filePath, diagnostics) => this.listener(device, filePath, diagnostics) });
    if (!this.left.has(device)) this.sessions.set(device, { ownerId, lsp });
    return lsp;
  }

  /** The manager as a device reaches it: one that went starts no server, and a server that was starting for it stops. */
  private managerFor(device: object): HeadlessManager {
    const manager = this.manager();
    return {
      open: async (request) => {
        if (this.left.has(device)) return { unavailable: 'switched-off' };
        const info = await manager.open(request);
        if (!this.left.has(device)) return info;
        void manager.closeOwner(request.ownerId);
        return { unavailable: 'switched-off' };
      },
      fromClient: (...message) => {
        manager.fromClient(...message);
      },
    };
  }

  /** What the manager sends to an owner that is a device. */
  receive(ownerId: number, channel: string, ...[sessionId, payload]: unknown[]): void {
    for (const session of this.sessions.values()) if (session.ownerId === ownerId) session.lsp.receive(channel, sessionId, payload);
  }

  /** The device went: its servers stop. */
  gone(device: object): void {
    this.left.add(device);
    const session = this.sessions.get(device);
    if (!session) return;
    this.sessions.delete(device);
    void this.manager().closeOwner(session.ownerId);
  }
}
