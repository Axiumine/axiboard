// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The computer's microphone in the page that has it: it opens when the main
// process wants it and is let go when it does not. One that is unplugged
// leaves its place to another; the one the user chose is taken again when it
// is back.
import type { MicrophoneLoss, MicrophoneWanted } from '../../../common/ipc/listening-api';
import { fieldsOf } from '../../../common/unknown-values';

export interface CaptureDeps {
  media: Pick<MediaDevices, 'getUserMedia' | 'enumerateDevices' | 'addEventListener' | 'removeEventListener'>;
  /** Reads a stream until what it gives back is called (samples.ts). */
  read: (stream: MediaStream, onSamples: (samples: Float32Array) => void) => () => void;
  onSamples: (samples: Float32Array) => void;
  onLost: (why: MicrophoneLoss) => void;
  /** A microphone was plugged in, or out. */
  onDevicesChanged: () => void;
}

/** `name`: the one that was asked for; `isIt`: it is that one, and not another in its place. */
interface Open {
  name: string;
  isIt: boolean;
  letGo: () => void;
}

const LOSSES: Readonly<Record<string, MicrophoneLoss>> = { NotAllowedError: 'denied', NotFoundError: 'missing' };
const lossOf = (err: unknown): MicrophoneLoss => LOSSES[String(fieldsOf(err).name)] ?? 'failed';

export class Capture {
  private readonly deps: CaptureDeps;
  private wanted: MicrophoneWanted = { isWanted: false, name: '' };
  private open: Open | null = null;
  /** Of what was last asked: a microphone that opens for an older one is let go. */
  private turn = 0;
  private readonly plugged = (): void => {
    this.deps.onDevicesChanged();
    void this.takeBack();
  };

  constructor(deps: CaptureDeps) {
    this.deps = deps;
    deps.media.addEventListener('devicechange', this.plugged);
  }

  async set(wanted: MicrophoneWanted): Promise<void> {
    this.wanted = wanted;
    if (!wanted.isWanted) this.letGo();
    else if (this.open?.name !== wanted.name) await this.take(lossOf);
  }

  dispose(): void {
    this.deps.media.removeEventListener('devicechange', this.plugged);
    this.letGo();
  }

  private letGo(): void {
    this.turn += 1;
    this.open?.letGo();
    this.open = null;
  }

  private async idOf(name: string): Promise<string | undefined> {
    if (name === '') return undefined;
    const devices = await this.deps.media.enumerateDevices();
    return devices.find(({ kind, label }) => kind === 'audioinput' && label === name)?.deviceId;
  }

  /** Open the microphone that is wanted, in the place of the one that is open. `why`: what to say when it does not. */
  private async take(why: (err: unknown) => MicrophoneLoss): Promise<void> {
    this.letGo();
    const {
      turn,
      wanted: { name },
    } = this;
    try {
      const deviceId = await this.idOf(name);
      // The engines were made for voices as they are: cleaned of their noise they are written worse.
      const stream = await this.deps.media.getUserMedia({
        audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true, ...(deviceId !== undefined && { deviceId: { exact: deviceId } }) },
      });
      const open = { name, isIt: name === '' || deviceId !== undefined, letGo: this.listenTo(stream) };
      if (turn === this.turn) this.open = open;
      else open.letGo();
    } catch (err) {
      if (turn === this.turn) this.deps.onLost(why(err));
    }
  }

  private listenTo(stream: MediaStream): () => void {
    const tracks = stream.getTracks();
    let stopReading: () => void;
    try {
      stopReading = this.deps.read(stream, this.deps.onSamples);
    } catch (err) {
      // Nobody hears it: left open, nothing would show it.
      for (const track of tracks) track.stop();
      throw err;
    }
    const unplugged = (): void => {
      void this.take(() => 'unplugged');
    };
    for (const track of tracks) track.addEventListener('ended', unplugged);
    return () => {
      stopReading();
      for (const track of tracks) {
        track.removeEventListener('ended', unplugged);
        track.stop();
      }
    };
  }

  /** The microphone the user chose is there again. */
  private async takeBack(): Promise<void> {
    const { open } = this;
    if (!open || open.isIt || (await this.idOf(open.name)) === undefined || this.open !== open) return;
    await this.take(lossOf);
  }
}
