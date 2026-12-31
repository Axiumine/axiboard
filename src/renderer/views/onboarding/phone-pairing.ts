// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pairing of a phone in the first steps: the access, the code that is shown and the devices there are. What the dialog
// of the phone's button has besides (the Internet, the port, removing a device) stays there (views/remote-access).
import type { RemoteDevice, RemotePairingAnswer } from '../../../common/ipc/p3-answers';
import { hasAccessFailed, isAccessOn } from '../remote-access/RemoteAccess';
import type { ShownPairing, Status } from '../remote-access/RemoteAccess';
import type { StepState } from './StepPage';

const TICK_MS = 1000;

export class PhonePairing {
  /** Null until it is known. */
  status: Status | null = null;
  devices: readonly RemoteDevice[] = [];
  pairing: ShownPairing | null = null;
  /** How the last code ended. */
  message = '';
  private isOpen = false;
  private isBusy = false;
  private version = 0;
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getVersion = (): number => this.version;

  private changed(): void {
    this.version += 1;
    for (const listener of [...this.listeners]) listener();
  }

  /** Follows the access until the returned function is called: a code that nobody sees any more pairs nobody. */
  start(): () => void {
    this.isOpen = true;
    const follow = (status: Status): void => {
      void this.follow(status);
    };
    const leave = window.api.onRemoteAccessStatus(follow);
    void window.api.remoteAccessStatus().then(follow);
    const ticker = setInterval(() => {
      this.tick();
    }, TICK_MS);
    return () => {
      this.isOpen = false;
      clearInterval(ticker);
      leave();
      if (this.pairing) void window.api.cancelRemotePairing();
      this.pairing = null;
    };
  }

  /** The time that is left goes down, to its end. */
  private tick(): void {
    if (!this.pairing) return;
    if (this.pairing.expiresAt <= Date.now()) this.end('The pairing code expired.');
    this.changed();
  }

  private end(message: string): void {
    this.pairing = null;
    this.message = message;
  }

  /** A device that was not there has used the code. */
  private async follow(status: Status): Promise<void> {
    this.status = status;
    this.changed();
    const devices = await window.api.listRemoteDevices();
    if (!this.isOpen) return;
    const added = devices.find(({ id }) => this.devices.every((device) => device.id !== id));
    if (this.pairing && added) this.end(`Paired with ${added.name}.`);
    else if (!isAccessOn(status)) this.pairing = null;
    this.devices = devices;
    this.changed();
  }

  /** Turned on with no device yet, it shows a code. */
  async setOn(isOn: boolean): Promise<void> {
    if (this.isBusy) return;
    this.isBusy = true;
    this.message = '';
    try {
      await this.follow(await window.api.setRemoteAccessEnabled(isOn));
    } finally {
      this.isBusy = false;
    }
    if (this.status && isAccessOn(this.status) && this.devices.length === 0) await this.pair();
  }

  async pair(): Promise<void> {
    this.show(await window.api.startRemotePairing(), false);
  }

  private show({ error, ...pairing }: RemotePairingAnswer, linkCopied: boolean): void {
    if (!this.isOpen) {
      void window.api.cancelRemotePairing();
      return;
    }
    this.pairing = error ? null : { ...pairing, linkCopied };
    this.message = error ?? '';
    this.changed();
  }

  /** The first copy is of a new code, which lasts longer, as it has a way to go; the next ones are of the same. */
  async copyLink(): Promise<void> {
    const shown = this.pairing;
    if (!shown?.linkCopied) this.show(await window.api.startRemotePairing(true), true);
    if (this.pairing?.link) await window.api.writeClipboard(this.pairing.link);
  }
}

function lineOf({ status, devices, pairing }: PhonePairing): string {
  if (!status) return '';
  if (hasAccessFailed(status)) return 'Not started';
  if (!isAccessOn(status)) return 'Off';
  if (pairing) return 'Waiting for a phone';
  return devices.map(({ name }) => name).join(', ') || 'On, with no phone';
}

export const phoneState = (phone: PhonePairing): StepState => ({ line: lineOf(phone), isSet: phone.status !== null && isAccessOn(phone.status) && phone.devices.length > 0 });
