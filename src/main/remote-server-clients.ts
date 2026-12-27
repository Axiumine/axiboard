// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the remote-access server (remote-server.ts) does with all its connected phones: events forwarded, connections
// closed.

import type { createRemoteApi } from './remote-api';
import { CLOSE, closeClient, forPhones, sendEvent, type Client, type ClientHandle, type Logger } from './remote-server-client';

// projects-changed fires several times a minute per running session; a phone
// gets it at most this often.
const PROJECTS_CHANGED_INTERVAL_MS = 1000;

function sendProjectsChanged(log: Logger, client: Client): void {
  client.projectsTimer = undefined;
  client.lastProjectsChangedAt = Date.now();
  const reason = client.pendingProjectsReason;
  client.pendingProjectsReason = null;
  sendEvent(log, client, 'projects-changed', [reason]);
}

/** projects-changed for one phone: now, or with the others of the same second. */
function queueProjectsChanged(log: Logger, client: Client, reason: unknown): void {
  // A 'project' change outranks a 'sessions' one.
  client.pendingProjectsReason = client.pendingProjectsReason === 'project' || reason === 'project' ? 'project' : 'sessions';
  if (client.projectsTimer) return;
  const wait = PROJECTS_CHANGED_INTERVAL_MS - (Date.now() - client.lastProjectsChangedAt);
  if (wait <= 0) sendProjectsChanged(log, client);
  else
    client.projectsTimer = setTimeout(() => {
      sendProjectsChanged(log, client);
    }, wait);
}

/** Close every connection, as the server stops. */
export function closeAll(clients: Set<Client>, log: Logger, onClientClosed: (handle: ClientHandle) => void): void {
  for (const client of [...clients]) closeClient(client, CLOSE.SHUTDOWN, 'Remote access turned off');
  for (const client of clients) {
    try {
      onClientClosed(client.handle);
    } catch (err) {
      log.error('[remote] cleanup on stop failed', err);
    }
  }
  clients.clear();
}

export function createClientEvents(clients: Set<Client>, log: Logger, api: Pick<ReturnType<typeof createRemoteApi>, 'forwardsEvent'>) {
  /** A broadcast.js destination: forward the events a phone receives, each as phones may have it. */
  function eventSink(channel: string, args: unknown[]): void {
    if (!api.forwardsEvent(channel)) return;
    for (const client of clients) {
      if (channel === 'projects-changed') queueProjectsChanged(log, client, args[0]);
      else sendEvent(log, client, channel, forPhones(channel, args));
    }
  }

  /** An event for one device alone, in every connection it has: Axiboard Remote has one for each window. */
  function sendTo(deviceId: string, event: string, args: unknown[]): void {
    for (const client of clients) if (client.device.id === deviceId) sendEvent(log, client, event, args);
  }

  /** Disconnect a device's open connections, after it is revoked. */
  function disconnectDevice(id: string): void {
    for (const client of [...clients]) {
      if (client.device.id === id) closeClient(client, CLOSE.REVOKED, 'Device revoked');
    }
  }

  return { eventSink, sendTo, disconnectDevice };
}
