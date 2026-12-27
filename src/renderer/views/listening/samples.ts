// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The audio of a stream as the speech engines take it: 16 kHz, one channel, in
// pieces of a twentieth of a second. The browser converts it. No sound is
// played, so that no output opens for it.

const RATE = 16_000;
const PIECE = RATE / 20;

/** The samples of a frame, which is given back. */
function samplesOf(frame: SoundFrame): Float32Array {
  const samples = new Float32Array(frame.numberOfFrames);
  frame.copyTo(samples, { planeIndex: 0, format: 'f32-planar' });
  frame.close();
  return samples;
}

/** Gathers small frames into pieces worth a message. */
class Gatherer {
  private readonly onPiece: (piece: Float32Array) => void;
  private frames: Float32Array[] = [];
  private length = 0;
  private isOver = false;

  constructor(onPiece: (piece: Float32Array) => void) {
    this.onPiece = onPiece;
  }

  add(samples: Float32Array): void {
    if (this.isOver) return;
    this.frames.push(samples);
    this.length += samples.length;
    if (this.length < PIECE) return;
    const piece = new Float32Array(this.length);
    let at = 0;
    for (const frame of this.frames) {
      piece.set(frame, at);
      at += frame.length;
    }
    this.frames = [];
    this.length = 0;
    this.onPiece(piece);
  }

  /** What was gathered, and what is on its way, goes nowhere. */
  end(): void {
    this.isOver = true;
    this.frames = [];
  }
}

/** Reads the stream until what it gives back is called. */
export function readSamples(stream: MediaStream, onSamples: (samples: Float32Array) => void): () => void {
  const context = new AudioContext({ sampleRate: RATE, sinkId: { type: 'none' } });
  const mono = new MediaStreamAudioDestinationNode(context, { channelCount: 1 });
  context.createMediaStreamSource(stream).connect(mono);
  const track = mono.stream.getAudioTracks().at(0);
  if (!track) throw new Error('The stream has no audio.');
  const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
  const gatherer = new Gatherer(onSamples);
  const readOn = async (): Promise<void> => {
    for (let next = await reader.read(); !next.done; next = await reader.read()) gatherer.add(samplesOf(next.value));
  };
  const ended = readOn().catch(() => {
    /* the track is over, which its microphone tells */
  });
  return () => {
    gatherer.end();
    void reader
      .cancel()
      .then(() => ended)
      .then(() => context.close());
  };
}
