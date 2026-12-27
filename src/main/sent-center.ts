// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Send: a text and files from this computer, by the user or by an agent
// (manage/device-tools.ts), to the paired devices, or from one of them to this
// computer and the others. Each that gets it has a line of its
// own in the notification center (notification-center.ts); the files wait here
// (sent-files.ts). A device that is offline finds it when it connects.

import { randomUUID } from 'node:crypto';
import { messageOf } from '../common/unknown-values';
import type { SentFile, UserNotification } from '../../shared/src/notifications-model';
import { DESKTOP, sendProblem, sentSummary, sentTitle } from '../../shared/src/send-model';
import type { SendAnswer, SendTarget, SendTo } from '../../shared/src/send-model';
import type { NotificationCenterLike } from './notification-center-types';
import type { SentFiles } from './sent-files';

export interface SentCenterDeps {
  files: Pick<SentFiles, 'copyIn' | 'send' | 'drop'>;
  center: () => Pick<NotificationCenterLike, 'receive' | 'sender'>;
  desktopName: string;
  /** The paired devices, connected or not. */
  devices: () => readonly { id: string; name: string; takesSent?: boolean }[];
  /** The ids of those connected now. */
  online: () => readonly string[];
  /** Tells a connected device what it was sent. */
  tell: (device: string, notification: UserNotification) => void;
}

/** What is sent: the files by the ids they got as they came here. */
export interface Outgoing {
  to: SendTo;
  text: string;
  files: readonly string[];
}

/** What goes from this computer: the files by where they are. */
export interface OutgoingFromHere {
  to: SendTo;
  text: string;
  paths: readonly string[];
}

/** An agent that sends: its session, or its app outside Axiboard, and the name it goes by. */
interface Agent {
  sessionId: string;
  name: string;
}

export class SentCenter {
  readonly #deps: SentCenterDeps;

  constructor(deps: SentCenterDeps) {
    this.#deps = deps;
  }

  /** Everyone but the sender, the computer first. */
  targets(sender: string): SendTarget[] {
    const { desktopName, devices, online } = this.#deps;
    const connected = new Set(online());
    return [{ id: DESKTOP, name: desktopName, online: true, ready: true }, ...devices().map(({ id, name, takesSent }) => ({ id, name, online: connected.has(id), ready: takesSent === true }))].filter((target) => target.id !== sender);
  }

  /** From a device, or from here once its files are in. */
  send(sender: string, outgoing: Outgoing): SendAnswer {
    return this.#deliver(sender, outgoing);
  }

  /** From this computer, its files copied in first. */
  sendFromHere(outgoing: OutgoingFromHere): Promise<SendAnswer> {
    return this.#copyAndDeliver(outgoing);
  }

  /** So too, from an agent: under its name, while the user takes notifications from agents and has not too many of its own to read. */
  async sendFromAgent(sessionId: string, outgoing: OutgoingFromHere): Promise<SendAnswer> {
    const sender = this.#deps.center().sender(sessionId);
    return 'error' in sender ? sender : this.#copyAndDeliver(outgoing, { sessionId, name: `${sender.name} on ${this.#deps.desktopName}` });
  }

  #deliver(sender: string, outgoing: Outgoing, agent?: Agent): SendAnswer {
    const chosen = this.#receivers(sender, outgoing);
    if ('error' in chosen) return chosen;
    const { files, center, tell } = this.#deps;
    const shareId = randomUUID();
    const sent = files.send(outgoing.files, sender, shareId);
    if (!sent) return { error: 'A file did not arrive. Try again.' };
    const text = outgoing.text.trim();
    const got = center().receive(chosen.ids, {
      title: sentTitle(agent?.name ?? this.#nameOf(sender)),
      body: text,
      summary: sentSummary(text, sent),
      shareId,
      ...(agent ? { sessionId: agent.sessionId } : {}),
    });
    for (const [device, notification] of got) if (device !== DESKTOP) tell(device, notification);
    return { sent: got.size };
  }

  async #copyAndDeliver({ to, text, paths }: OutgoingFromHere, agent?: Agent): Promise<SendAnswer> {
    const chosen = this.#receivers(DESKTOP, { to, text, files: paths });
    if ('error' in chosen) return chosen;
    const { files } = this.#deps;
    const copied: SentFile[] = [];
    const ids = (): string[] => copied.map((file) => file.id);
    try {
      for (const path of paths) copied.push(await files.copyIn(DESKTOP, path));
    } catch (err) {
      files.drop(ids());
      return { error: messageOf(err) };
    }
    const answer = this.#deliver(DESKTOP, { to: chosen.ids, text, files: ids() }, agent);
    if ('error' in answer) files.drop(ids());
    return answer;
  }

  #nameOf(sender: string): string {
    return sender === DESKTOP ? this.#deps.desktopName : (this.#deps.devices().find((device) => device.id === sender)?.name ?? 'a device');
  }

  /** Who gets it, or why it cannot go. The size of each file was checked as it came in. */
  #receivers(sender: string, { to, text, files }: Outgoing): { ids: string[] } | { error: string } {
    const problem = sendProblem({ to, text, files: files.map((name) => ({ name, size: 0 })) });
    if (problem) return { error: problem };
    const targets = this.targets(sender);
    const chosen = to === 'all' ? targets.filter((target) => target.ready) : targets.filter((target) => to.includes(target.id));
    if (to !== 'all' && chosen.length < new Set(to).size) return { error: 'One of these devices is not paired any more' };
    const old = chosen.find((target) => !target.ready);
    if (old) return { error: `The app on ${old.name} has to be updated to receive this` };
    return chosen.length ? { ids: chosen.map((target) => target.id) } : { error: 'There is no device to send it to' };
  }
}
